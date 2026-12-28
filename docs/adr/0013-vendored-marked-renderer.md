---
status: accepted
---

# Vendored Marked ES Module for Story Rendering

Vendor a single self-contained, zero-dependency, MIT-licensed `marked` ES module (`src/vendor/marked/marked.esm.js`) behind the existing `src/markdown.js` renderer seam instead of growing a custom regex parser or adding a build step.

## Context

The in-app **THE STORY** modal renders `NARRATIVE.md` directly in the browser over static ES modules. The previous hand-written renderer in `src/markdown.js` covered only headings up to H3, flat paragraphs, fenced code, simple blockquotes, horizontal rules, nested lists, and three inline syntaxes.

The documentation overhaul (#124) brings full GitHub-Flavoured Markdown to **THE STORY**: tables, task lists, strikethrough, autolinks, raw `<details>/<summary>` disclosure blocks, GitHub-spec alert callouts (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`), deterministic `#anchor` heading IDs, and captioned figures. Maintaining those rules with custom regexes would be brittle and would diverge from GitHub rendering.

## Decision

- **Vendor one runtime ES module:** Store `marked` v18.4.4 (`lib/marked.esm.js` and `LICENSE`, MIT) under `src/vendor/marked/`. Strip the trailing `sourceMappingURL` comment so browsers do not request a missing map file. Exclude `src/vendor` from Biome formatting and linting in `biome.json`.
- **Keep the existing renderer seam:** Wrap `Marked` inside `src/markdown.js` while keeping `escapeHtml`, `formatMarkdownInline`, and `renderMarkdownToHtml` as the sole public exports. Callers (`src/workbench_view.js` and `src/source_viewer.js`) require zero changes.
- **Customise rendering for Story UX and safety:**
  - Enable GFM (`gfm: true`).
  - Assign deterministic GitHub-style slug IDs to headings with per-document duplicate suffixes (`-1`, `-2`, ...).
  - Open `http://` and `https://` links in a new tab with `target="_blank" rel="noopener noreferrer"`, keep `#anchor` and relative links in-page, and block unsafe URL schemes (`javascript:`, `vbscript:`, `data:`).
  - Render GitHub-spec blockquote alerts (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) as semantic `.narrativeAlert` callout containers.
  - Wrap tables in `.narrativeProse-tableWrap` for safe horizontal scroll containment on narrow screens.
  - Promote standalone images (and any immediately following italic caption paragraph) into `<figure class="narrativeFigure">` with `<figcaption class="narrativeFigure-caption">`.
- **Preserve zero-build deployment:** Load `marked.esm.js` via native relative ES module import in both Node.js tests and GitHub Pages with no bundler and zero runtime CDN requests.

## Considered Options

- **Extend the hand-rolled renderer in `src/markdown.js`:** Rejected. Tables, inline nesting, escaped punctuation, alert callouts, and raw HTML blocks quickly become fragile and diverge from GitHub's parser.
- **Load `marked` from a CDN at runtime:** Rejected. Adds an external runtime dependency, breaks offline local use, and weakens supply-chain predictability compared with a pinned local file.
- **Install `marked` as an npm dependency with a bundler:** Rejected. Contradicts the zero-build static ES module deployment architecture used across the repository.

## Consequences

- **THE STORY** renders identically on GitHub and inside the in-app modal with zero runtime network requests.
- Upgrading `marked` is an explicit copy of `lib/marked.esm.js` and `LICENSE` into `src/vendor/marked/`.
- The repository carries one audited third-party runtime file (about 66 KB uncompressed, zero transitive dependencies, MIT-licensed).
