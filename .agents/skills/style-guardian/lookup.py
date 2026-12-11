#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Look up Guardian style guide entries by headword.

Reads the volumes in references/ directly, so results are always in
sync with the markdown: no index to rebuild after the weekly refresh.
The corpus is small (four volumes, about 11,000 lines), so parsing it
in memory on every run costs milliseconds and removes the stale-index
class of bugs entirely. Only the Python standard library is used, so
the script runs anywhere the skill's downloader already runs.

Usage:
    python3 lookup.py internet "Muammar Gaddafi" judgement licence

Run from the skill directory (or pass --references-dir). Quote
multi-word terms so the shell passes them as single arguments.
Windows: use py -3 lookup.py or python lookup.py when python3 is
not on the path.

Each term resolves to exactly one kind, tried in this order:

    MATCH       exact headword under a normalised key: case, accents,
                hyphens, spacing and punctuation are ignored, and
                surname-first headwords also answer in natural order.
    SUGGESTION  no exact key, but a headword form is a close fuzzy
                match (similarity at least FUZZY_CUTOFF). The entry
                is printed with its score; verify it covers the draft
                term before applying the ruling.
    BODY-HIT    the term occurs in the body of an entry (or several);
                the nearest preceding headword owns the ruling, and
                that entry is printed with the matched line.
    NO HIT      no entry covers the term; callers fall back to the
                core mechanics in SKILL.md.

Exit codes: 0 on success (or a passing --selftest), 1 on a failing
--selftest, 2 on a usage error (no terms given).
"""

from __future__ import annotations

import argparse
import bisect
import difflib
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_REFERENCE_DIR = SCRIPT_DIR / "references"
HEADWORD_RE = re.compile(r"^\*\*(.+?)\*\*")
# Fuzzy suggestions must clear a high similarity bar: at this corpus
# size a loose cutoff surfaces unrelated neighbours (the internet /
# interned class) faster than it finds genuine spelling variants.
FUZZY_CUTOFF = 0.85
MAX_SUGGESTIONS = 3
MAX_BODY_OWNERS = 3


def fold(text: str) -> str:
    """Lowercase and strip accents, so Galapagos matches Galápagos.

    Args:
        text: Any headword, query term or heading fragment.

    Returns:
        ASCII-folded lowercase text. Characters with no ASCII
        decomposition (for example ß) are dropped by the encode step.
    """
    decomposed = unicodedata.normalize("NFKD", text)
    return decomposed.encode("ascii", "ignore").decode("ascii").lower()


def compact(text: str) -> str:
    """Match key ignoring case, hyphens, spacing and punctuation.

    This is the exact-match key: `knee-jerk`, `kneejerk` and
    `Knee Jerk` all reduce to the same key. Distinct entries can
    collide under it (a spaced compound versus its joined form), so
    the index maps each key to a list of entries rather than one.

    Args:
        text: A headword form or a query term.

    Returns:
        Folded text with every non-alphanumeric character removed.
    """
    return re.sub(r"[^a-z0-9]", "", fold(text))


def spaced(text: str) -> str:
    """Readable folded form, used for fuzzy matching.

    Unlike compact(), word boundaries survive as single spaces, which
    keeps difflib scores meaningful for multi-word queries and makes
    printed suggestion forms recognisable.

    Args:
        text: A headword form or a query term.

    Returns:
        Folded lowercase text with whitespace runs collapsed.
    """
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", fold(text))).strip()


def headword_forms(headword: str) -> list[str]:
    """All queryable forms of a headword.

    Splits variant lists (`licence or license?`, `gamechanger, gamechanging`)
    and adds the reversed order for surname-first names
    (`Gaddafi, Muammar` is also indexed as `Muammar Gaddafi`).

    Details that matter:
    - A trailing "etc" in lists such as `great-aunt, great-grandfather,
      great-great-grandmother, etc` is dropped; it is punctuation of
      the list, not a headword anyone queries.
    - The reversed form is generated only when the part after the
      comma starts with a capital letter, so entries such as
      `Gambia, the` do not acquire a nonsense reversed form.
    - Forms are deduplicated by compact key (see compact()), keeping
      the first spelling for display.

    Args:
        headword: The raw bold headword text from an entry line.

    Returns:
        Display forms to index, in first-seen order.
    """
    raw = headword.strip()
    forms: list[str] = []
    for part in re.split(r"\s*,\s*|\s+or\s+", raw):
        part = part.strip().rstrip("?").strip()
        if part and part.lower().rstrip(".") != "etc":
            forms.append(part)
    match = re.match(r"^([^,]+),\s+([A-Z][\w'’-]*(?:\s+[A-Z][\w'’-]*)*)$", raw)
    if match:
        forms.append(f"{match.group(2)} {match.group(1)}")
    seen: set[str] = set()
    unique: list[str] = []
    for form in forms:
        key = compact(form)
        if key and key not in seen:
            seen.add(key)
            unique.append(form)
    return unique


@dataclass
class Entry:
    """One style guide entry: a headword line plus everything up to
    the next headword or letter heading.

    Attributes:
        headword: Raw bold text of the headword line.
        forms: Queryable forms derived by headword_forms().
        filename: Volume file the entry lives in (basename only).
        line: 1-based line number of the headword, for display and
            for readers who want to open the source at the entry.
        start: 0-based line index within its file, used to resolve
            body-text hits to their owning entry by bisection.
        text: Full entry text, headword line included, trailing
            blank lines removed.
    """

    headword: str
    forms: list[str]
    filename: str
    line: int  # 1-based line of the headword
    start: int  # 0-based line index within its file
    text: str = field(default="")


@dataclass
class Index:
    """Inverted indexes over the parsed entries, built once per run.

    Attributes:
        entries: All entries in file order; list positions are the
            entry IDs used by every other table.
        by_compact: compact form -> entry positions, for MATCH.
        forms_spaced: spaced form -> entry positions, the candidate
            pool for fuzzy SUGGESTION matching.
        file_lines: Raw lines per volume, for BODY-HIT scanning
            (includes lines before the first entry, which parse_entries
            deliberately does not turn into entries).
        file_starts: Headword line indexes per volume, sorted, for
            bisect-based owner resolution.
        file_entry_offset: Position of each volume's first entry in
            entries, converting a per-file owner position to a global
            entry position.
    """

    entries: list[Entry]
    by_compact: dict[str, list[int]]
    forms_spaced: dict[str, list[int]]
    file_lines: dict[str, list[str]]
    file_starts: dict[str, list[int]]
    file_entry_offset: dict[str, int]


def parse_entries(reference_dir: Path = DEFAULT_REFERENCE_DIR) -> list[Entry]:
    """Parse every volume in reference_dir into entries, in file order.

    An entry starts at a line beginning with a bold headword and ends
    just before the next headword or `## ` letter heading, whichever
    comes first. Files matching guardian-style-guide-*.md are read in
    sorted filename order; unreadable characters are ignored rather
    than aborting the parse, matching how the volumes are consumed
    as reference text.

    Args:
        reference_dir: Directory holding the volume files.

    Returns:
        Entries with forms populated and text joined by newlines.
    """
    entries: list[Entry] = []
    for path in sorted(reference_dir.glob("guardian-style-guide-*.md")):
        lines = path.read_text(encoding="utf-8", errors="ignore").splitlines()
        boundaries = sorted(
            [i for i, line in enumerate(lines) if HEADWORD_RE.match(line)]
            + [i for i, line in enumerate(lines) if line.startswith("## ")]
        )
        for start in boundaries:
            if not HEADWORD_RE.match(lines[start]):
                continue
            # Entries end at the next headword or letter heading.
            following = [b for b in boundaries if b > start]
            end = following[0] if following else len(lines)
            headword = HEADWORD_RE.match(lines[start]).group(1).strip()  # type: ignore[union-attr]
            text = "\n".join(lines[start:end]).rstrip()
            entries.append(
                Entry(
                    headword=headword,
                    forms=headword_forms(headword),
                    filename=path.name,
                    line=start + 1,
                    start=start,
                    text=text,
                )
            )
    return entries


def load_file_lines(reference_dir: Path) -> dict[str, list[str]]:
    """Read each volume as raw lines, keyed by basename.

    Kept separate from parse_entries() because BODY-HIT ownership is
    resolved against headword positions (see Index.file_starts), and
    the raw lines include pre-entry matter (titles, contents) that
    must not become entries but can still be scanned.

    Args:
        reference_dir: Directory holding the volume files.

    Returns:
        Mapping of volume basename to its lines, in sorted file order.
    """
    return {
        path.name: path.read_text(encoding="utf-8", errors="ignore").splitlines()
        for path in sorted(reference_dir.glob("guardian-style-guide-*.md"))
    }


def build_index(
    entries: list[Entry], file_lines: dict[str, list[str]]
) -> Index:
    """Build the inverted indexes used by resolve().

    Each entry position appears at most once per form key, even when
    several of its forms normalise to the same key (for example a
    surname-first headword and its reversed form under a spaced key
    collision). File start lists stay sorted because entries arrive
    in file order, which bisect relies on.

    Args:
        entries: Parsed entries, in file order.
        file_lines: Raw volume lines from load_file_lines().

    Returns:
        An Index ready for resolve().
    """
    by_compact: dict[str, list[int]] = {}
    forms_spaced: dict[str, list[int]] = {}
    for idx, entry in enumerate(entries):
        for form in entry.forms:
            for key, table in ((compact(form), by_compact), (spaced(form), forms_spaced)):
                if key and idx not in table.setdefault(key, []):
                    table[key].append(idx)
    file_starts: dict[str, list[int]] = {}
    file_entry_offset: dict[str, int] = {}
    for idx, entry in enumerate(entries):
        if entry.filename not in file_starts:
            file_starts[entry.filename] = []
            file_entry_offset[entry.filename] = idx
        file_starts[entry.filename].append(entry.start)
    return Index(entries, by_compact, forms_spaced, file_lines, file_starts, file_entry_offset)


def load_index(reference_dir: Path = DEFAULT_REFERENCE_DIR) -> Index:
    """Parse the volumes in reference_dir and build their Index.

    Args:
        reference_dir: Directory holding the volume files.

    Returns:
        A ready-to-query Index. This is the normal entry point;
        parse_entries() plus build_index() exist separately so tests
        and tooling can reuse the parser without the inverted tables.
    """
    return build_index(parse_entries(reference_dir), load_file_lines(reference_dir))


def resolve(term: str, index: Index) -> tuple[str, list[tuple[Entry, str]]]:
    """Resolve one term to (kind, [(entry, detail), ...]).

    Resolution order is deliberate: exact MATCH first (certain and
    cheap), then fuzzy SUGGESTION (covers spelling variants whose
    queried string never occurs in the volumes, where a plain text
    search would miss outright), then BODY-HIT (the term lives inside
    another entry's ruling), then NO HIT.

    detail is the fuzzy similarity score for SUGGESTION, the matched
    body line for BODY-HIT, and empty for MATCH. SUGGESTION results
    keep the best-ranked form's score per entry: candidates arrive
    sorted by similarity, so the first sighting of an entry wins and
    later forms of the same entry are dropped. BODY-HIT returns at
    most MAX_BODY_OWNERS owning entries, in first-hit order.

    Args:
        term: One query term; quote multi-word terms at the CLI.
        index: Index from load_index() or build_index().

    Returns:
        (kind, hits) where kind is MATCH, SUGGESTION, BODY-HIT or
        NO HIT, and hits pairs each Entry with its detail string.
    """
    hits = index.by_compact.get(compact(term))
    if hits:
        return "MATCH", [(index.entries[i], "") for i in hits]

    query = spaced(term)
    candidates = difflib.get_close_matches(
        query, list(index.forms_spaced), n=MAX_SUGGESTIONS, cutoff=FUZZY_CUTOFF
    )
    if candidates:
        seen: set[int] = set()
        results: list[tuple[Entry, str]] = []
        for form in candidates:
            score = difflib.SequenceMatcher(None, query, form).ratio()
            for entry_idx in index.forms_spaced[form]:
                if entry_idx not in seen:
                    seen.add(entry_idx)
                    results.append((index.entries[entry_idx], f"{score:.3f}"))
        return "SUGGESTION", results[:MAX_SUGGESTIONS]

    pattern = re.compile(
        r"\b" + re.escape(term.strip()) + r"\b"
        if len(term.strip().split()) == 1
        else re.escape(term.strip()),
        re.IGNORECASE,
    )
    seen_owners: dict[int, str] = {}
    for filename, lines in index.file_lines.items():
        starts = index.file_starts[filename]
        for lineno, line in enumerate(lines):
            if pattern.search(line):
                # The nearest preceding headword owns the ruling.
                owner_pos = bisect.bisect_right(starts, lineno) - 1
                if owner_pos < 0:
                    continue
                entry_idx = index.file_entry_offset[filename] + owner_pos
                if entry_idx not in seen_owners:
                    seen_owners[entry_idx] = line.strip()
                if len(seen_owners) >= MAX_BODY_OWNERS:
                    break
        if len(seen_owners) >= MAX_BODY_OWNERS:
            break
    if seen_owners:
        return "BODY-HIT", [
            (index.entries[i], line) for i, line in seen_owners.items()
        ]
    return "NO HIT", []


def format_result(term: str, kind: str, hits: list[tuple[Entry, str]]) -> str:
    """Render one term's resolution as plain text for the terminal.

    Output grammar per term, designed to be skimmed in batches:
    a `== term` header, then per hit a labelled line (MATCH with
    headword and file:line, SUGGESTION with score and target, or
    BODY-HIT with the matched line shown indented), followed by the
    full entry text. NO HIT renders as the header plus `NO HIT`.

    Args:
        term: The original query term, echoed in the header.
        kind: Resolution kind from resolve().
        hits: (entry, detail) pairs from resolve().

    Returns:
        The formatted block, without a trailing newline.
    """
    lines = [f"== {term}"]
    if kind == "NO HIT":
        lines.append("NO HIT")
        return "\n".join(lines)
    for entry, detail in hits:
        where = f"{entry.filename}:{entry.line}"
        if kind == "MATCH":
            lines.append(f"MATCH **{entry.headword}** ({where})")
        elif kind == "SUGGESTION":
            lines.append(f"SUGGESTION ({detail}) -> **{entry.headword}** ({where})")
        else:  # BODY-HIT
            lines.append(f"BODY-HIT in **{entry.headword}** ({where})")
            lines.append(f"  matched: {detail[:200]}")
        lines.append(entry.text)
        lines.append("")
    return "\n".join(lines).rstrip()


def selftest(index: Index) -> int:
    """Run offline verification cases covering every resolution kind.

    Cases: a plain exact headword (internet), natural-order lookup of
    a surname-first headword (Muammar Gaddafi), a spelling variant
    with no in-volume occurrence (judgement, which must surface as a
    SUGGESTION, never a MATCH), hyphen normalisation (knee-jerk),
    a multi-form headword (licence or license?), and a guaranteed
    miss (NO HIT). Headwords are asserted exactly, so a parser or
    volumes change that breaks a case fails loudly.

    Args:
        index: Index built from the real volumes.

    Returns:
        0 if every case passes, 1 otherwise.
    """
    cases = [
        ("internet", "MATCH", "internet"),
        ("Muammar Gaddafi", "MATCH", "Gaddafi, Muammar"),
        ("judgement", "SUGGESTION", "judgment"),
        ("knee-jerk", "MATCH", "kneejerk"),
        ("licence", "MATCH", "licence or license?"),
        ("zzqqnotaword", "NO HIT", None),
    ]
    failures = 0
    for term, want_kind, want_headword in cases:
        kind, hits = resolve(term, index)
        ok = kind == want_kind and (
            want_headword is None
            or any(entry.headword == want_headword for entry, _ in hits)
        )
        print(f"{'PASS' if ok else 'FAIL'}  {term!r}: got {kind}, want {want_kind}/{want_headword}")
        failures += 0 if ok else 1
    print(f"selftest: {len(cases) - failures}/{len(cases)} passed")
    return 1 if failures else 0


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse command-line arguments.

    Terms are positional and may be quoted phrases; --selftest runs
    the offline cases and ignores terms. --references-dir exists for
    tests and for running the script from outside the skill directory.

    Args:
        argv: Argument list to parse; defaults to sys.argv[1:].

    Returns:
        Parsed namespace with terms, references_dir and selftest.
    """
    parser = argparse.ArgumentParser(
        description="Look up Guardian style guide entries by headword."
    )
    parser.add_argument(
        "terms",
        nargs="*",
        help="Headwords to look up; quote multi-word terms.",
    )
    parser.add_argument(
        "--references-dir",
        type=Path,
        default=DEFAULT_REFERENCE_DIR,
        help="Directory holding guardian-style-guide-*.md volumes.",
    )
    parser.add_argument(
        "--selftest", action="store_true", help="Run offline verification cases."
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    """Entry point: load the index once, then resolve each term.

    Loading once matters for batched use: parsing four volumes per
    term would still be fast, but pointless. With --selftest, terms
    are ignored. Without terms (and without --selftest) this is a
    usage error.

    Args:
        argv: Argument list forwarded to parse_args().

    Returns:
        Process exit code: 0 on success, 1 on selftest failure,
        2 on usage error.
    """
    args = parse_args(argv)
    index = load_index(args.references_dir)
    if args.selftest:
        return selftest(index)
    if not args.terms:
        print("error: give at least one term, or pass --selftest", file=sys.stderr)
        return 2
    for term in args.terms:
        kind, hits = resolve(term, index)
        print(format_result(term, kind, hits))
        print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
