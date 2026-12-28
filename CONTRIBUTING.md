# Contributing to Galway 2664

Developer setup, local Git hooks, automated checks, headless browser verification, WebAssembly rebuilds and Calendar Versioning deployments for Galway 2664.

[Live player](https://charlesroper.github.io/C64_music/) | [README](README.md) | [THE STORY](NARRATIVE.md) | [Development log](DEVLOG.md)

## Repository boundaries

- **Frozen historical sources:** Never modify Martin Galway's seven original files (`wizball.asm`, `arkanoid.asm`, `arkadrum.asm`, `gameover.asm`, `greenberet.asm`, `rambload.asm`, `ocean_assembler_directives.txt`). Place all fixes in `src/` or `src/tracks_catalog.js`.
- **Engineering standards:** Read [CODING_STANDARDS.md](CODING_STANDARDS.md) for architecture, rendering, CalVer, testing and CSS module rules.
- **Writing policy:** Read [docs/agents/writing-policy.md](docs/agents/writing-policy.md) before edits to prose, UI copy or catalogue descriptions.
- **Domain vocabulary:** Check [GLOSSARY.md](GLOSSARY.md) and [docs/adr/](docs/adr/) before changes to documented seams.

## Set up the repository

Prerequisites: Git and Node.js 26 or later (see `engines.node` in `package.json`).

1. Clone the repository:

   ```bash
   git clone https://github.com/charlesroper/C64_music.git
   ```

2. Enter the repository directory:

   ```bash
   cd C64_music
   ```

3. Install dev dependencies for Biome and `playwright-core`:

   ```bash
   npm ci
   ```

4. Install local Git hooks:

   ```bash
   npm run hooks:install
   ```

To run the player locally over HTTP, follow the quick start in [README.md](README.md#run-the-player-locally).

## Use Git worktrees

Use the worktree helper scripts so each worktree resolves `node_modules/` cleanly for ESM dependencies.

- Add a worktree:

  ```bash
  npm run worktree:add -- <path> <branch> [base]
  ```

- Remove a worktree:

  ```bash
  npm run worktree:remove -- <path>
  ```

## Install and use local Git hooks

Git does not track `.git/hooks`. Run `npm run hooks:install` after you clone the repository.

- **`pre-commit`:** Runs `npm run check:lint` on every commit. Runs the full `npm test` suite when staged files touch `src/`, `scripts/`, `tests/helpers/`, `index.html` or package files. Runs only the staged test files when edits touch `tests/*.test.mjs`. Runs `tests/repo_rules.test.mjs` when Markdown docs change. Announces a version-only fast path for release bumps.
- **`commit-msg`:** Enforces Chris Beams commit rules (capitalised imperative subject, 50 characters or fewer, no trailing full stop, blank line before body, 72-character body wrap, zero em-dashes).

Project memory churn lines are filtered from the hook output because active files exceed the tool's fixed four-change threshold. Stale-memory, failed-attempt and open-issue warnings still print.

CAUTION: Bypass hooks only when you have a clear reason. Unchecked commits break CI or release gates.

```bash
git commit --no-verify
```

## Lint and format

[Biome](https://biomejs.dev/) lints and formats JavaScript, JSON, CSS and HTML. It ignores Markdown, the seven historical `.asm` and `.txt` files, the C sound core and local tool directories (`node_modules`, `.agents`, `.codegraph`, `.projectmem`).

- Check the working tree without edits:

  ```bash
  npm run check:lint
  ```

- Format files and apply safe fixes:

  ```bash
  npm run format
  ```

Run `npm run format` then `npm run check:lint` before you run tests. Always use `npm run check:lint` rather than `npm run lint`.

## Run the automated test suite

The test suite uses the built-in Node.js test runner (`node:test`) on Node.js 26+ with zero external runtime dependencies.

```bash
npm test
```

To run one file during iteration:

```bash
node --test tests/repo_rules.test.mjs
```

### Test suite inventory

The suite executes all 15 files under `tests/*.test.mjs`:

- `tests/assembly_prewarm.test.mjs`: Verifies module worker prewarm across all six sources, source index rehydration, cache fill and synchronous fallback when no worker is available.
- `tests/audio_worklet.test.mjs`: Runs `AudioWorkletProcessor` with a compiled `WebAssembly.Module` across 128-frame stereo quanta. Covers pre-ready command queues, silence before instantiation, 62.5Hz telemetry throttling, `createAudioLifecycle` context ownership, gesture unlock, Audio mode replacement, transferable buffer recycling, late-block diagnostics and default `playback` latency hint.
- `tests/boot_sequence.test.mjs`: Covers the static boot-pending state, first-paint boot overlay, Boot Sequence phases, PRESS PLAY gate, `createTapeLoadingSound` preload and disarm rules, cancellable `waitBeforeFade` handles, skip path, reduced-motion path and Boot Handoff permutations.
- `tests/browser_engines.test.mjs`: Checks the browser engine resolver and cleanup plan. Covers Chromium 153 preference, fallback warnings, path overrides, missing-engine errors, dry-run cleanup and non-zero `check:browsers` exit codes.
- `tests/c64_screen.test.mjs`: Verifies the shared PETSCII screen rasteriser for border colours, glyph rows, colour RAM, screen placement and `ImageData` reuse.
- `tests/engine_core.test.mjs`: Tests the Engine Core message protocol, `arkadrum.asm` companion payload loading, playback controls, hardware options, key injection, telemetry, sample-rate updates, frozen clock at frame 0, queued load commands, fast-forward scaling and full Rambo Morse decoding.
- `tests/issue_close_guard.test.mjs`: Verifies that `npm run issue:close` blocks closure when acceptance checkboxes are unchecked or missing, and retries transient GitHub API errors.
- `tests/mobile_ui_layout.test.mjs`: Discovers linked stylesheets in cascade order and parses `@layer` and `@media` blocks across desktop, laptop, tablet and mobile viewports. Checks touch targets, mobile tabs, bottom sheets, 256-glyph C64 character ROM decoding, chip states, SID register layout, oscilloscope card geometry and scoped `.winampTheme` rules.
- `tests/narrative.test.mjs`: Tests `src/markdown.js`, checks verbatim quotations in [NARRATIVE.md](NARRATIVE.md) against Galway's sources and verifies cited line numbers and equates.
- `tests/player_audio_and_pitch.test.mjs`: Uses Hann-windowed DFTs to verify MOS 6581 pitches at 44.1kHz PAL, 48kHz PAL and 48kHz NTSC across all 73 tracks and sound effects. Covers `$D418` drums, pause and mute, catalogue metadata rules, `GAME_LOADERS`, on-demand assembly and Track Session descriptors.
- `tests/repo_rules.test.mjs`: Enforces CalVer monotonicity, seven-location version sync, clean-tree, remote and `DEVLOG.md` commit-link deploy preflight guards, live deploy verification, worktree linking, Node 26 targets, zero em-dashes (U+2014), SHA-256 hashes for Galway's seven files, `CONTRIBUTING.md` test-file and hook coverage, README control names, retired UI labels, retired public symbols, `GLOSSARY.md` `_Avoid_` terms, `[HASH]` checks in `NARRATIVE.md` and `DEVLOG.md`, `check:lint` naming, hook installer rules, release-only browser gates and CSS module guardrails.
- `tests/source_viewer.test.mjs`: Checks the private Source Viewer seam (`src/source_viewer.js`) for syntax formatting, HTML escaping, DOM row reuse, adaptive smooth scrolling, four-state voice chips, live highlights, symbol jump, search and inline edit recovery.
- `tests/spa_boot_and_play.test.mjs`: Boots the single-page application in `tests/helpers/browser_harness.mjs`. Covers Boot Sequence and Boot Handoff flows, Audio Lifecycle unlock, SID and Audio mode switches, help popovers, Stats for Nerds layout and help copy, live assembly status and recovery, unsaved edit protection, keyboard shortcut isolation, voice follow chips, idle render suspension, action labels and Winamp Edition toggle state.
- `tests/telemetry_buffer.test.mjs`: Verifies transferable `ArrayBuffer` snapshot packing and clean reuse without stale data.
- `tests/telemetry_display.test.mjs`: Checks the private telemetry display seam (`src/telemetry_display.js`) for SID Register Strip rendering, detached-cell recovery, per-field change guards, C64 Monitor blitting, HUD row guide output, oscilloscope colours and Morse Transmission updates.

## Verify AudioWorklet in a headless browser

WebKit 27.2 and Chromium 153 load `AudioWorklet` modules, run `process()` callbacks and keep `AudioContext` active inside the PRoot Linux sandbox. Chromium 156 and later exit at startup with `SIGTRAP` under PRoot. Firefox 159 loads worklet modules for UI checks, while its `AudioContext` stays suspended without a hardware audio device.

See [docs/agents/browser-verification.md](docs/agents/browser-verification.md) for engine paths, verification scripts and release-only gate rationale.

- Report the resolved browser engines:

  ```bash
  npm run check:browsers
  ```

- Print a dry-run cleanup plan for stale browser revisions:

  ```bash
  npm run clean:browsers
  ```

- Delete stale browser revisions after you review the dry-run plan:

  ```bash
  npm run clean:browsers -- --yes
  ```

- Run the release-only browser gates before deploy:

  ```bash
  npm run check:help-popovers
  npm run check:layout
  ```

## Bump the version and deploy to GitHub Pages

Releases use Calendar Versioning (`YYYY.MM.DD` or `YYYY.MM.DD.MICRO`) and deploy to GitHub Pages at [https://charlesroper.github.io/C64_music/](https://charlesroper.github.io/C64_music/).

1. Update all seven version locations:

   ```bash
   npm run bump
   ```

   To set an explicit UTC date, run `node scripts/bump_version.mjs YYYY.MM.DD`. A second run on the same UTC date appends `.1`, `.2` and so on.

2. Commit the release:

   ```bash
   git commit -am "Release YYYY.MM.DD"
   ```

3. Verify that the latest `DEVLOG.md` entry links its commit SHA(s).

4. Push the release to `fork/main`:

   ```bash
   npm run deploy
   ```

   `scripts/deploy.mjs` verifies a clean tree, the `fork` remote and the latest `DEVLOG.md` commit link. It then runs `npm run check:lint`, `npm test`, `npm run check:help-popovers` and `npm run check:layout` before push.

5. Verify the GitHub Pages workflow and push the `deploy-v<CalVer>` tag:

   ```bash
   npm run deploy:verify
   ```

To verify a deploy manually, run these commands instead:

```bash
gh run list -R charlesroper/C64_music --limit 5
gh run view <run-id> -R charlesroper/C64_music --json headSha,status,conclusion,jobs
curl -s https://charlesroper.github.io/C64_music/src/version.js
```

Confirm that the `pages build and deployment` run matches the release commit and its `deploy` job succeeded. Use the workflow run as the source of truth because `pages/builds/latest` can lag. Create `known-good-v<CalVer>` only after the user confirms the live build.

## Rebuild the WebAssembly sound core

`wasm/c64_engine.wasm` (about 25KB) is pre-compiled and committed to the repository. Rebuild it only after you edit `src/wasm/c64_engine.c`.

1. Install Clang with `wasm32` target support and the `wasm-ld` linker.

   - On Debian or Ubuntu:

     ```bash
     sudo apt update && sudo apt install clang lld
     ```

   - On macOS with Homebrew:

     ```bash
     brew install llvm
     ```

2. Compile `src/wasm/c64_engine.c` into `wasm/c64_engine.wasm`:

   ```bash
   clang --target=wasm32 -O3 -nostdlib -c src/wasm/c64_engine.c -o wasm/c64_engine.o
   wasm-ld --no-entry --export-dynamic -O3 wasm/c64_engine.o -o wasm/c64_engine.wasm
   rm wasm/c64_engine.o
   ```

   On Android or Termux, pass `-fintegrated-cc1` to `clang`.
