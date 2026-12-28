# Galway 2664 Coding Standards

This document defines the engineering standards and quality gates for the Galway 2664 Commodore 64 music workbench. Code review agents and human contributors must evaluate all pull requests and commits against these rules.

---

## 1. Historical Source Code Integrity (Frozen Baseline)

Martin Galway's original Commodore 64 assembly source files and directives are historic artifacts. They must remain authentic and unmodified:

* `wizball.asm`
* `arkanoid.asm`
* `arkadrum.asm`
* `gameover.asm`
* `greenberet.asm`
* `rambload.asm`
* `ocean_assembler_directives.txt`

**Rule 1.1**: Never edit, patch, reformat, or re-encode these seven files.
**Rule 1.2**: All assembler bug fixes, label resolutions, syntax accommodations, and catalog adjustments belong in the assembler (`src/ocean_assembler.js`), player engine (`src/player_engine.js`), web presentation driver (`src/workbench_view.js`), or track catalog metadata (`src/tracks_catalog.js`).
**Rule 1.3**: Authenticity is guarded by SHA-256 cryptographic verification in the test suite.

---

## 2. Typography and Prose Rules

**Rule 2.1 (Zero Em-Dashes)**: Never use literal em-dash characters (Unicode U+2014) anywhere in this repository. This applies without exception across markdown documentation, source code, comments, commit messages, and HTML. En-dashes (U+2013) are allowed in Markdown prose; otherwise use commas, colons, parentheses, or periods.
**Rule 2.2 (William Zinsser Prose)**: Keep all documentation concise, active, and direct. Avoid marketing hype, jargon, buzzwords, and redundant filler.

---

## 3. Architecture and Deep Modules

The system follows John Ousterhout's philosophy of deep modules: small, simple interfaces that hide substantial internal complexity behind clean seams.

**Rule 3.1 (Architectural Seams)**:
* Presentation (`src/workbench_view.js`) must not import or invoke WebAssembly, Web Audio, or raw emulator internals directly. It mounts behind `createWorkbenchView(container, options)` and accepts a player adapter interface.
* Automated UI tests must drive the presentation layer using `createFakePlayer` rather than instantiating the real emulator, keeping test runtimes under 100 milliseconds.
**Rule 3.2 (Domain Vocabulary)**:
* Contributors must adhere to domain concepts defined in `GLOSSARY.md` (e.g. *Player Engine*, *Telemetry Snapshot*, *Workbench View*, *Track Session*, *Loader Adapter*, *Source Index*, *Idle Render Path*, *Seam*).
* Avoid inventing ad-hoc terms or synonyms.
* When naming shipped controls in `README.md`, visible sentence-case UI labels required by `tests/repo_rules.test.mjs` (for example, `HUD row guide`) override `GLOSSARY.md` title case.
**Rule 3.3 (Architectural Decisions)**:
* Significant architectural seams and trade-offs must be recorded as Architectural Decision Records under `docs/adr/` using the template specified in `.agents/skills/domain-modeling/ADR-FORMAT.md`.

---

## 4. State, Performance, and Rendering

**Rule 4.1 (Idle Render Throttling)**:
* When playback is paused or the document is backgrounded (`document.hidden`), the animation loop must skip C64 monitor pixel transfers (`putImageData`), oscilloscope path strokes, and telemetry DOM writes.
* Display refresh rates must clamp to 60 Hz to avoid wasting cycles on high-refresh panels (120 Hz / 144 Hz) for 50 Hz PAL emulation.
**Rule 4.2 (Telemetry Change Guards)**:
* Presentation updates must check previous values before modifying DOM elements, hexadecimal register cells, voice classes, or dataset attributes. Redundant identical writes must be zero.
* Update change-guard caches only after verifying required data and DOM elements exist, so early calls never suppress later valid renders.
* Check connectivity on cached DOM nodes and canvases (including late-mounted `null` slots) before skipping updates or reusing renderers.
* Morse code subtitle strings must only re-render when the decoded character index advances.
**Rule 4.3 (Lazy Assembly and Cache Reuse)**:
* Historical assembly files must assemble lazily on demand when a game is selected, not eagerly on boot.
* Formatted source viewer HTML must be cached per file to eliminate redundant tokenization when switching back and forth between games.
**Rule 4.4 (Zero Allocation Telemetry)**:
* Engine telemetry snapshots (`player.getTelemetry()`) must populate a pre-allocated object and reuse typed array buffers to prevent garbage collection pauses during live audio synthesis.

---

## 5. Calendar Versioning (CalVer)

Deployments are identified by Calendar Versioning (`YYYY.MM.DD` or `YYYY.MM.DD.MICRO`).

**Rule 5.1 (Seven-Location Synchronization)**: Every version change must update all seven locations in lockstep:
1. `package.json`: `"version": "YYYY.MM.DD"` or `"YYYY.MM.DD.MICRO"`
2. `package-lock.json`: root package `"version": "YYYY.MM.DD"`
3. `index.html`: document title (`(1985-87) vYYYY.MM.DD`)
4. `index.html`: header badge (`#app-version`, e.g. `<span class="topBar-version" id="app-version">vYYYY.MM.DD</span>`)
5. `index.html`: every linked CSS stylesheet query string (`href="./src/styles/*.css?v=YYYY.MM.DD"`)
6. `index.html`: script query string (`src="./src/main.js?v=YYYY.MM.DD"`)
7. `src/version.js`: `export const APP_VERSION = "YYYY.MM.DD";`
**Rule 5.2 (Same-Day Micro Increments)**: Multiple releases on the same date append `.1`, `.2`, `.3`. A new calendar day resets to `YYYY.MM.DD`.
**Rule 5.3 (Monotonicity Guard)**: Version bump scripts must refuse to lower a version if local machine time skew reports a date earlier than the current version in `package.json`.

---

## 6. Deployment and Preflight Guardrails

**Rule 6.1 (Clean Tree Preflight)**: Automated deployment (`scripts/deploy.mjs`) must refuse to deploy if the git working tree has uncommitted or untracked changes.
**Rule 6.2 (Remote Verification)**: Deployment must verify that the target git remote (`fork`) exists before attempting a push.
**Rule 6.3 (Quality Gate Preflight)**: Deployment must execute `npm run check:lint` and `npm test` before pushing to `fork/main`. If any check fails, the deployment must abort immediately and distinguish push failure from success.
**Rule 6.4 (Release-Only Browser Checks)**: Release-only Chromium checks (`npm run check:help-popovers` and `npm run check:layout`) run in the deploy preflight only. They need a real Chromium build and assert font-sensitive pixel geometry across viewports, so a GitHub runner without pinned browser and fonts makes them flaky. Do not add them to `.github/workflows/checks.yml` without pinning Chromium and removing the font-dependent tolerances. The rationale lives in `docs/agents/browser-verification.md` and a test enforces the split.

---

## 7. Documentation and Dev Log Synchronization

**Rule 7.1 (Four-Document Ownership)**:
* `README.md` is the front door: plain-English hook, six-file music overview, focused workbench highlights, shipped control coverage (inside expandable `<details>`), and local server quick start.
* `NARRATIVE.md` is **THE STORY** essay. Update it only when the historical or architectural story changes. Routine pixel or spacing fixes, workflow script updates, and test-only hardening are exempt from `NARRATIVE.md` updates.
* `CONTRIBUTING.md` holds developer setup, local hook installation, the automated test suite inventory (every `tests/*.test.mjs` file), linting and formatting, WebAssembly rebuilds, and Calendar Versioning deployment procedures. Update `CONTRIBUTING.md` whenever a test file, script, or contributor workflow step changes.
* `DEVLOG.md` holds the chronological commit-by-commit build history.
**Rule 7.2 (Milestone Dev Log Entries)**:
* Append dated entries (`### DD Month YYYY: title`) to `DEVLOG.md` only when wrapping up a parent spec or when requested, not automatically per sub-issue or `/implement` ticket.
* Commit code changes first, then write the `DEVLOG.md` entry linking those commit SHAs so every entry ships with valid commit links in one commit.
* Exclude routine maintenance, chores, pixel or spacing corrections, test-only hardening, and CalVer version bumps from `DEVLOG.md`.
**Rule 7.3 (Documentation Accuracy)**:
* Name a control by its visible label. When the accessible name differs, say so explicitly.
* A `DEVLOG.md` entry must describe only verified changes present in its linked commits.
* Give each UI concept one term and one explanation. Follow `docs/agents/writing-policy.md` for reader tiers, progressive disclosure, glossary splits, and Stage 2 verification.

---

## 8. Commit Message Standards

Commit messages must adhere to Chris Beams' guidelines:

1. Separate subject from body with a blank line.
2. Limit the subject line to 50 characters.
3. Capitalize the subject line.
4. Do not end the subject line with a period.
5. Use the imperative mood in the subject line (e.g. "Add...", "Fix...", "Refactor...").
6. Wrap the body at 72 characters.
7. Use the body to explain *what* and *why* vs. *how*.
8. Ensure zero em-dashes appear in the subject or body.

---

## 9. Test-Driven Development (TDD)

**Rule 9.1 (Test-First Bug Fixes)**: Every bug fix must begin with a reproduction that fails at the baseline commit before any fix code is written. For a visual defect, a repeatable rendered check that measures the defect counts as the reproduction.
**Rule 9.2 (Seam-Driven Assertions)**: Tests must assert on external caller-observable behavior through module seams. Tests must not inspect internal private state or duplicate the implementation in assertions. When implementing a spec or `ready-for-agent` issue whose `Testing Decisions` or acceptance criteria list the seams under test, treat those seams as pre-agreed.
**Rule 9.3 (Strict Element Identification)**: Browser harness mocks must throw on missing element IDs to prevent silent drift between test doubles and production markup.
**Rule 9.4 (Bounded Failure Output)**: When asserting against a large fixture such as `index.html` or a full document, extract the relevant tag or slice first. A failing assertion must print the fragment under test, not the whole file.
**Rule 9.5 (Static Markup Assertions)**: Static `index.html` tests may inspect markup when no DOM seam exists. Assert a representative set of text and class values, tolerate formatter whitespace with `\s*` or a fragment helper, and avoid copies of full attribute order.
**Rule 9.6 (Complete Guardrail Coverage)**: Static repository checks in `tests/repo_rules.test.mjs` must discover target files from the directory or `index.html` links rather than partial opt-in allowlists, and must pair each guardrail with negative unit tests proving violations fail.

---

## 10. Accessibility

**Rule 10.1 (Control Names)**: Icon-only controls need an `aria-label`. Controls with visible text keep that text as the name, and decorative glyphs inside them use `aria-hidden="true"`.
**Rule 10.2 (Toggle Button State)**: Press-toggle buttons (such as voice mute and solo controls) must synchronize `aria-pressed` (`"true"` / `"false"`) alongside their visual `-isState` class.

---

## 11. CSS Modules

Styles live as parallel zero-build modules under `src/styles/` governed by `docs/adr/0011-css-module-architecture.md`.

**Rule 11.1 (Module Scope and Line Budget)**: Keep each module stylesheet single-responsibility and under 450 lines, with its responsive `@media` blocks co-located inside the owning file.
**Rule 11.2 (Cascade and Selectors)**: Wrap module rules in `@layer modules`, reserve `@layer state` for visibility and reduced-motion overrides, and use zero `!important` declarations and zero `#id` style selectors. Preserve `id` attributes needed for DOM and ARIA wiring. Prefer single-class `.module-component` selectors over tag descendants on interactive controls and nestable containers; reserve tag descendant selectors (such as `strong` or `p`) for leaf prose blocks.
**Rule 11.3 (Tokens and Pixel-Locked Exemptions)**: Prefer `:root` design tokens from `src/styles/foundation.css` for colours, typography, spacing, radii, and z-index tiers, while preserving pixel-locked Oscilloscopes Panel and SID Register Strip geometry checked by `npm run check:layout`.
**Rule 11.4 (STE-80 CSS Comments)**: Write module headers and defensive comments in Simplified Technical English (active present tense, <= 25 words per descriptive sentence, noun clusters <= 3 words, zero `-ing` participles). Place `CAUTION: [Preventive action]. [Consequence].` notices directly above layout-sensitive rules.
