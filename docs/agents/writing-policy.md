# Galway 2664 writing policy

Project subclass of `/root/.config/agent/writing-policy.md`. Inherit its section routing, Stage 2 `style-guardian` gate and readiness checks, then apply the Galway 2664 rules below. Where a rule here conflicts with the global policy or a skill, this file wins.

## Scope and label sources

Read shipped UI labels before describing any control:

- `index.html`: static labels, tooltips, panel titles and accessible names.
- `src/workbench_view.js`: dynamic labels, assembly status and recovery copy.
- `src/audio_diagnostics.js`: Stats for Nerds help and metric descriptions.
- `src/tracks_catalog.js`: track descriptions and summaries.

## Reader tiers

Pitch all prose visible without expanding `<details>` blocks (and all of Act 1 in `NARRATIVE.md`) at **Tier 1**.

- **Tier 1 (curious general reader):** Sets the plain-English readability floor. Wants to hear the music, grasp why it matters and spot visual landmarks with zero background in 1980s computers, assembly or emulators.
- **Tier 2 (retro-computing enthusiast):** Reached through Bite/Snack highlights, expandable `<details>` blocks and Act 2 of `NARRATIVE.md`. Enjoys C64 hardware, 6502 assembly, raster timing and emulation depth.
- **Tier 3 (contributor and maintainer):** Reached through `CONTRIBUTING.md`, `DEVLOG.md`, `docs/adr/` and `docs/agents/`. Needs exact commands, tests, seams and history.

## Surface-to-audience map

Extend global section routing with these project surfaces:

| Surface | Primary tier | Stage 1 focus |
|---|---|---|
| `README.md` (front door) | Tier 1 above `<details>`; Tier 2 inside | Bite/Snack/Meal interactive guide (`writing-well`); local server quick start (`ste-80`). |
| `NARRATIVE.md` (**THE STORY**) | Act 1: Tier 1; Act 2: Tier 2 | Web-native two-act feature essay in Guardian Long Read voice with light Paul Ford warmth and dry wit (`writing-well`, Web & Content Design). Keep short screen paragraphs and question-answering headings; omit controls-manual repetition. |
| `DEVLOG.md` (development log) | Tier 3 | Chronological commit-linked milestone entries (`project-narrative`). Append only at parent-spec wrap-up or on request. |
| `CONTRIBUTING.md` (contributor guide) | Tier 3 | Developer setup, hooks, test inventory, linting, WebAssembly rebuilds and CalVer deployment (`ste-80` for steps). |
| UI copy and `src/tracks_catalog.js` | Tier 1 and Tier 2 | Concise, concrete microcopy (`writing-well`). |
| `AGENTS.md`, `docs/agents/*.md`, `.agents/skills/` | Agent | Sharp pointers and checkable gates (`writing-for-agents`). |

## Progressive disclosure (Bite, Snack and Meal)

- **`README.md`:** Open with **Bite** (hero screenshot, subtitle, live-player link, two-sentence hook, quick-jump bar and scannable six-file music table). Follow with **Snack** (outcome-first highlights paired with focused screenshots and the three-step local quick start). Place **Meal** inside expandable `<details>` blocks (complete **Workbench controls** reference, hardware/Audio Mode depth and **Stats for Nerds** internals).
- **`NARRATIVE.md`:** Open Act 1 with **Bite** (April 2026 release hook) and **Snack** (five musical hacks, why the monitor looks like a crash and Galway's own words). Place a visible "Going deeper" bridge into Act 2 (**Meal**: driver mechanics, emulation pipeline and human build epilogue linking to `DEVLOG.md`). Tuck heavy register, state-machine and emulator internals inside `<details>` blocks and GitHub-spec alert callouts (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`).

## Assumed vs grounded vocabulary

- **Assumed for Tier 1 (safe without explanation):** Commodore 64 (C64), 1980s home computer, video game soundtrack, web browser, speaker, cassette tape, morse code, waveform/line graph, source code as a general idea.
- **Ground on first use or move to `<details>` / Act 2:** MOS 6510/6502, SID chip, hexadecimal and `$`-prefixed addresses (`$0400`, `$D020`, `$D400`, `$D418`), raster interrupt, `50Hz` PAL / `200Hz` loop timing, digi-drums, zero page, `ORG` and cross-assembler, WebAssembly, `AudioWorklet`, `MCREFR`, `MWK`.

## Public-versus-internal glossary split

Follow `GLOSSARY.md` terms and never reintroduce its multi-word `_Avoid_` terms in public prose (`tests/repo_rules.test.mjs` enforces them).

- **Public reader-useful terms (ground in plain English on first use):** **C64 Monitor**, **HUD Row Guide**, **Source Viewer**, **SID Register Strip**, **Stats for Nerds**, **Winamp Edition**, **Boot Sequence**, **Playback Mode**, **Interactive Mode**.
- **Internal architecture terms (keep inside `<details>`, Act 2, `CONTRIBUTING.md`, `DEVLOG.md` and `docs/adr/`):** **Engine Core**, **Player Engine**, **Audio Lifecycle**, **Telemetry Snapshot**, **Boot Handoff**, **Idle Render Path**, **Loader Adapter**, **Source Index**, **Track Session**, **Seam**.
- **Shipped control override:** Visible sentence-case UI labels required by `tests/repo_rules.test.mjs` (for example, `HUD row guide`) override `GLOSSARY.md` title case when naming shipped controls.

## Galway house rules

- **British English tokens:** Use `licence` (noun) and `licensed` (verb). Use `catalogue`, `analogue`, `colour`, `centre`, `artefact`, `modelled`, `labelled`, `focused`, `synthesise`, `synthesiser`, `digitised`, `synchronise`, `synchronisation` and `program` for computer code.
- **Typography and punctuation:** Zero literal em-dashes (U+2014) anywhere in the repository; en-dashes (U+2013) are permitted in Markdown prose. Use commas, colons, parentheses or full stops for pauses. Use `->` instead of arrow glyphs. Wrap code identifiers and registers in backticks (for example `$D400`, `requestAnimationFrame`).
- **Sentence and list style:** Use sentence case for headings, tooltips and descriptive labels. Omit Oxford commas in straightforward lists. End every bullet with a full stop. Avoid exclamation marks. Spell out one to nine in general prose; use numerals from 10 upward, with units and for UI counters or badges.
- **Dates, times and units:** Format dates as `23 April 1987` and times as `4.31pm`. Omit spaces before abbreviated units (`50Hz`, `200Hz`, `44.1kHz`, `1.023MHz`, `20ms`, `40px`); keep a space before spelled-out units (`40 pixels`).
- **Martin Galway verbatim exemption:** Preserve quotations from the seven frozen `.asm`/`.txt` files and Galway's 14 April 2026 release note verbatim. Exempt them from British English normalisation, `style-guardian` edits and house-rule rewrites.
- **Technical-doc scannability:** In `README.md`, `CONTRIBUTING.md` and reference lists, use bold lead-in tags, numbered action-verb steps and fenced code blocks for before/after examples.
- **Images and captions:** Write authoritative `alt` text through `alt-text` (purpose-led, zero "Screenshot of..." filler, distinct from the visible caption). Place one concise Guardian-style italic editorial caption directly beneath each standalone image explaining why it matters.
- **Story Markdown parity:** Keep `NARRATIVE.md` valid on both GitHub and the in-app **THE STORY** modal (`src/markdown.js`): full `https://` external URLs, valid `#section` anchor links, existing relative image paths and clean GFM tables, `<details>` blocks and GitHub alert callouts.

## Completion criteria

An authored prose or docs change is done only when every applicable check passes:

1. Every edited human-facing prose section passed its Stage 1 specialist and the Stage 2 `style-guardian` gate, including one batched `style-guardian/lookup.py` check on new or edited terms.
2. Every content image resolves to an existing asset, carries `alt-text`-verified `alt` text distinct from its caption and has an italic editorial caption directly underneath.
3. Zero literal em-dashes (U+2014) and zero `GLOSSARY.md` `_Avoid_` violations appear in edited docs.
4. `npm run check:lint` and `npm test` pass.
5. Changes to `NARRATIVE.md` or `src/markdown.js` pass the in-app **THE STORY** modal verification (valid anchors, images and zero horizontal overflow across desktop and mobile in both default and **Winamp Edition** themes).
