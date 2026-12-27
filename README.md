# Galway 2664: Commodore 64 audio workbench and assembly sources

[Live web player](https://charlesroper.github.io/C64_music/) | [The story: history, architecture and assembly](NARRATIVE.md) | [Martin Galway's original repository](https://github.com/MartinGalway/C64_music)

Galway 2664 is a browser-based Commodore 64 audio workbench and 6502 cross-assembler for Martin Galway's Ocean Software game music (1985-87).

It compiles Galway's original assembly source code in the browser and runs it clock by clock inside a WebAssembly 6510 and SID emulator. Play all 73 tracks and sound effects without a desktop emulator. Edit and reassemble the code while it plays.

The workbench recreates Galway's live debugging screen. In his original sound drivers, Galway wrote internal music engine diagnostics directly into Commodore 64 text screen RAM at `$0400`. The C64 Monitor decodes this 1,000-character telemetry block with authentic C64 character ROM glyphs.

Galway published his original source files on GitHub in April and May 2026. The repository was forked in October 2026 and built using Gemini 4 Argon and 3.8 Flash in Google Antigravity CLI and DeepSeek v4.1 Flash in OpenCode.

Read [NARRATIVE.md](NARRATIVE.md) or click **THE STORY** in the player for the historical context, hardware architecture and build log.

## Martin Galway's release note (14 April 2026)

> Music source files from 1980's Commodore 64 games
>
> So that folks can read through, analyse & understand the music players and how I went about doing my work. Feel free to re-assemble, modify & generate new music. Please credit the original author of this work, Martin Galway. I am the current copyright owner in all this music & programming code, but was not the owner at the time it was created in the 1980's. I acquired the rights from Infogrames later. "Wizball" used the "1st Generation" player, whose design had been in use since 1984 thu about mid-1987. The 2nd Generation player was first used on "Athena" - written for that game, in fact - and later on games like Times Of Lore and Insects In Space
>
> -Martin Galway April 14th 2026

## Original assembly sources

* `wizball.asm` (composed 10 February to 23 April 1987): The peak implementation of Galway's first-generation sound driver (an architecture he evolved at Ocean from 1984 to mid-1987), featuring a 200Hz fractional raster clock, fast arpeggios and a live `$0400` telemetry monitor.
* `arkanoid.asm` (composed 23 January to 6 February 1987): Arcade conversion soundtrack (composed with Taito) containing the opening jingle and in-game sound effects. The arcade original had no in-game background music.
* `arkadrum.asm` (completed 5 February 1987): Real-time algorithmic drum synthesis through the SID master volume register (`$D418`). Written as a companion overlay to run alongside `arkanoid.asm` in memory.
* `gameover.asm` (composed 10 February to 9 July 1987): Title theme, Game Over tune and sound effects, featuring rock drum accompaniment streamed from embedded 4-bit digitised PCM samples via a 50Hz raster interrupt.
* `greenberet.asm` (completed 5 April 1986): Arcade conversion soundtrack (composed with Konami) containing the title march, siren cues, high-score and completion themes, a five-part victory suite and eight sound effects. It contains game audio only and no loader music.
* `rambload.asm` (completed 12 November 1985): Ocean loader music for Rambo (First Blood Part II), featuring Galway's secret Morse code transmitter. It contains cassette and disk loading music only, not the in-game soundtrack.
* `ocean_assembler_directives.txt`: Galway's 2026 notes on the syntax and directives of Ocean Software's in-house 6502 cross-assembler (`ORG`, `ENT`, `DFS`, `DFB`, `DFW`, `DFM`, `DFH`, `DFL`, `DSP`, `DFC`, `EQU`, `ADD`, `SUB`).

## How the workbench works

* **Boot Sequence and Boot Handoff** (`src/boot_sequence.js`, `src/boot_handoff.js`, `src/tape_loading_sound.js`): Every full page load opens on a full-screen C64 CRT, with a power-on flash, the exact BASIC screen, typed `LOAD""`, a PRESS PLAY ON TAPE gate and a `GALWAY 2664` tape loader for Wizball. **Boot Handoff** coordinates gate activation, background assembly prewarm, **Player Engine** audio preparation, first-frame telemetry readiness through a cancellable `waitBeforeFade` handle and initial **Load Target** startup. **Tape Loading Sound** (`assets/c64_loading_noise.m4a`) subscribes directly to **Audio Lifecycle** readiness so delayed touch unlocks play cleanly and `stop()` disarms before unlock. The boot-pending state stays in the static HTML, so the boot screen is visible from first paint and Firefox never flashes the workbench. Normal completion starts audio, then crossfades the boot overlay into the workbench over 2.4 seconds. `?skipBoot=1` and reduced motion use a static immediate mode that reveals the workbench from first paint and starts paused.
* **Cross-assembler and source index** (`src/ocean_assembler.js`, `src/source_index.js`): Parses Galway's source text and Ocean's directives in the browser with no external dependencies. It resolves symbols in three passes, outputs a 64KB memory image with line-to-address maps and indexes symbols and lines for search and navigation.
* **WebAssembly 6510 and SID core** (`src/wasm/c64_engine.c`): Emulates the MOS 6510 CPU, the VIC-II raster timer (63 cycles per line on PAL, 65 on NTSC) and the MOS 6581/8580 SID synthesiser in freestanding C. It runs Galway's 200Hz polled raster loop alongside a 50Hz VIC-II interrupt harness for the drum drivers in `arkadrum.asm` and `gameover.asm`. The audio path uses a 2x-oversampled Chamberlin state-variable filter, a 15Hz high-pass filter modelled on the C64 motherboard output capacitor and a cubic soft saturation curve (`soft_saturate`).
* **Engine Core** (`src/engine_core.js`): Wraps the WebAssembly instance, the six game loader adapters (`GAME_LOADERS`), audio rendering and telemetry collection behind an ordered message interface (`init`, `loadTrack`, `play`, `pause`, `setHardwareOptions`, `injectKey`, `requestTelemetry`). The same core runs inside the browser `AudioWorkletProcessor` (`src/audio_worklet.js`) and in-thread for Node.js tests.
* **Audio Lifecycle, Player Engine and telemetry pool** (`src/audio_lifecycle.js`, `src/player_engine.js`, `src/audio_worklet.js`, `src/telemetry_buffer.js`, `src/assembly_worker.js`): **Audio Lifecycle** owns the single active `AudioContext` for the session, managing capture-phase gesture unlock with auto-detach when running, option-rejection fallback, `navigator.audioSession.type`, subscriber notifications and clean context replacement on Audio mode switches. **Player Engine** keeps the assembler and source index on the main thread, resolves Audio mode (`playback` or `interactive`) with `Stored Audio Mode` persistence in `localStorage`, consumes **Audio Lifecycle** directly, sends compiled bytecode to the worklet over a `MessagePort` and recycles a pool of six transferable `ArrayBuffer` snapshots so telemetry crosses threads without allocation pauses. It prewarms all six assemblies, plus the Arkanoid payload, in a module Web Worker during the Boot Sequence.
* **C64 character ROM** (`src/c64_charset.js`): Decodes 8x8 bitmap glyphs for all 256 C64 character ROM codes and renders Galway's `$0400` screen memory onto the CRT canvas. Most sources display light grey text; `greenberet.asm` mixes medium grey, light grey and white, and `rambload.asm` uses a custom colour HUD.
* **Workbench UI and catalogue** (`src/workbench_view.js`, `src/app.js`, `src/main.js`, `src/tracks_catalog.js`, `src/markdown.js`): Composes the startup pipeline in `bootWorkbench` and mounts the UI behind `createWorkbenchView`, including the `$D020` border raster profiler, four-channel oscilloscopes, a full-width SID register strip with V1, V2, V3 and Filter + Drums groups in balanced rows of four, two or one and register cells that stretch between 18px and 34px, live assembly tracking that follows each voice's program counter (`PC0` to `PC2`, `seqPC`), in-browser code editing with live hot-reload, metadata for all 73 tracks and the story modal.

## Workbench controls

* **Transport.** **Previous track**, **Play** or **Pause**, **Restart**, **Next track** and **Fast-forward 4x** drive playback. Shortcut hints use the form `(press <key>)`.
* **Tracks and voices.** The **All**, **Music** and **SFX / drums** pills filter the tune list. Each voice card has **M** (mute) and **S** (solo) buttons; assistive technology reads **Mute voice 1** to **Mute voice 3** and **Solo voice 1** to **Solo voice 3**. The filter and digi-drum card has **DIGI M** (mute digi drums).
* **Source.** **Edit source** opens the editor and **View source** returns to the read-only view. **Assemble and run** reassembles the active file and hot-reloads it. The V1, V2, V3 and DRM chips each show four states: a grey dot when disabled, a coloured dot when enabled, a neutral highlight when selected and a coloured border when following. Tapping an unselected chip selects it and turns following on, tapping the selected chip toggles following on or off, and **Follow voice** stays synchronised with that toggle. **Jump to symbol or label** and **Search source** navigate the active file, and **Ocean assembler docs** opens the directive reference.
* **Hardware.** **SID chip** switches between the 6581 and 8580. **Audio mode** switches between **Playback** and **Interactive**. **Drum boost (`$D418`)** sets the digi-drum level. **HUD row guide** and **CRT scanlines** control the monitor overlays.
* **Winamp Edition.** Open the top-right workbench menu and select **Llama's ass edition** to switch the workbench to a classic Winamp 2 look without changing layout: gunmetal bevels, gold pinstripe titlebars, black playlist wells with phosphor-green tracks and royal-blue selection, a green-to-red drum boost slider, green-to-red oscilloscope traces and metallic bevel buttons with embedded green LED indicators. Silkscreen and Pixelify Sans pixel fonts style its titles, labels, controls, readouts and badges; both fonts are self-hosted under `assets/fonts/` with their `OFL.txt` licence files. Playlists, the source viewer, help text and prose keep Arial. The same button becomes **Galway 2664 edition** while the theme is active. The choice persists across reloads in `localStorage` under `galway2664.winampTheme.v1`.
* **C64 key injection.** The **Inject C64 key** bar sends PETSCII keystrokes to the running routine.
* **Mobile tabs.** **All panels**, **Monitor**, **Tunes** and **Source** switch the visible panels on narrow screens.

## Run the player locally

Browsers block WebAssembly modules and `.asm` source fetches over `file://` URLs. Serve the repository over HTTP using Node.js 18+ or Python 3.6+. No package installation or build step is required to run the player.

1. Clone the repository and enter the directory:

   ```bash
   git clone https://github.com/charlesroper/C64_music.git
   cd C64_music
   ```

2. Start a static HTTP server from the repository root with Node.js:

   ```bash
   npx serve .
   ```

   Or start one with Python:

   ```bash
   python3 -m http.server 8080
   ```

3. Open `http://localhost:8080` (or the port printed by your server) in your browser and click **PLAY**.

The first load runs the C64 Boot Sequence and ends with Wizball playing. Add `?skipBoot=1` to bypass the boot and land on the workbench with Wizball loaded paused.

### Stats for Nerds

* Click **STATS FOR NERDS** in the header to show or hide the live audio and main-thread frame-timing readout.
* Append `?audioDebug=1` to the URL to open the same overlay on load.
* Click **?** in the overlay title row to expand a scrollable plain-English guide. Each metric gains a description under its value, except the Events row, which reuses its group description. The guide defines the engine as worklet (normal) or in-thread (fallback). The expanded guide has a flush, frosted title bar and a circular help button. Click **×** to return to the compact overlay.
* The overlay groups Context, Latency, Process, Deadlines, Telemetry and Events. Each group has its own colour and left border. Text titles remain, so colour is not the only cue.
* Values are health-coded: green is normal, amber is under pressure and red is bad. A dot repeats the state. The expanded guide carries the legend. Group titles keep their category colours.
* Health uses the 2.67ms callback budget, frame work limits, deadline counts, drop counts and output latency. Cumulative totals and unlisted values stay neutral because they mix old and current events.
* Each metric is one label and value unit. Whole units wrap on narrow screens, so a value never drops below its label.
* A **window** is 375 `process()` calls, about one second. Window values reset.
* A **peak** is the worst value since page load. Peaks survive window resets and audio-context restarts.
* **Late** means a callback finished over the 2.67ms budget. **Missed** means the browser dropped a 128-frame audio block entirely.
* **Drops** means a telemetry snapshot was dropped because no telemetry buffer was free. Audio is unaffected.
* The Process group reports window max and session peak for audio render, telemetry pack, message post, gain application and main-thread frame work.
* The Deadlines group reports late blocks and missed quanta as cumulative totals, current-window counts and session peaks.
* The Telemetry group reports cumulative, windowed and peak telemetry drops.
* `out` is total output delay, not the callback buffer. Very low values can cause clicks. See [Audio delay and clean playback](docs/audio-latency.md), the [browser verification guide](docs/agents/browser-verification.md) and the [Firefox latencyHint research](docs/research/firefox-audiocontext-latencyhint.md).
* The Stats latency mode help links to the audio delay guide. The link has visible text, **Audio delay help**, and works from the keyboard.

### Telemetry rate

* Telemetry runs at a fixed `62.5Hz`.
* The six-buffer telemetry pool absorbs the update rate.
* The earlier `30Hz` option and the stop-snapshot debug flags are removed.

### Audio mode

* Toggle **Audio mode** between **Interactive** and **Playback**.
* **Playback** is the default. On Chromium it asks for a larger buffer, reports about 192ms and played cleanly in testing. Use it when clean audio matters more than delay.
* **Interactive** is the opt-in lower-latency choice. On Chromium it reports about 16ms and is more likely to crackle. It keeps the source follow closer to the sound.
* Changing mode closes and recreates the audio context and reloads the current track, so audio stops briefly.
* The app remembers your choice in `localStorage` under `galway2664.audioMode.v1`. It does not use cookies.
* Append `?latency=interactive` or `?latency=playback` to override the stored choice for one load. A URL override is not saved.
* The SID chip and Audio mode controls each have a **?** help icon. Each button opens a non-modal help panel with the full explanation and a close icon. On phones the panel is a bottom sheet; on wider screens it anchors near the button and stays inside the viewport.
* The SID chip panel covers the 1982 and 1987 chips and the filter difference. Its summary notes that most Galway tracks were written for the 6581.
* The Audio mode panel covers the buffer, the 0.2-second playback delay, the interactive crackle risk and the Firefox setting. It explains that all live readouts lead the sound, including the monitor, oscilloscopes, register readouts and source follow.
* The Audio mode panel links **Firefox buffer setting** to the Firefox section of [the audio delay guide](docs/audio-latency.md#firefox) in a new tab. Following it does not change the mode.
* Firefox ignores Audio mode. Use the **Firefox buffer setting** below.

### Audio delay and clean playback

[Audio delay and clean playback](docs/audio-latency.md) explains buffers and the Firefox setting in plain English.

Measurements in testing are below.

| Browser and mode | `out` | Result |
| --- | --- | --- |
| Chromium playback | about 192ms | clean |
| Chromium interactive | about 16ms | pops |
| Firefox default | about 11ms | pops |
| Firefox, 2048-frame buffer | about 11ms | pops |
| Firefox, 4096-frame buffer | about 190ms | clean |

* **Chromium:** keep **Audio mode** on **Playback**. Use **Interactive** only if low latency matters more than the crackles.
* **Firefox:** Audio mode does nothing. Firefox discards `latencyHint` and asks Android for minimum latency.
* **Why `4096` works:** Android's audio backend switches to the deep-buffer path above 4,000 frames. `2048` stays in low-latency mode and does not enlarge the buffer.
* **Firefox Beta and Nightly:** `about:config` is available. Follow the steps below.
* **Firefox stable:** `about:config` is hidden. The same editor may open at `chrome://geckoview/content/config.xhtml`. That route is unsupported and can change between builds. Test it before relying on it. Otherwise use Chromium playback or install Beta or Nightly.

**Firefox Beta or Nightly:**

1. Open `about:config`.
2. Tap **+**.
3. Add `media.cubeb_latency_mtg_frames` as a **Number**.
4. Set `4096`.
5. Force-stop Firefox and reopen it.
6. Confirm Stats shows `out` around 190ms.

* A value of `2048` did not help on the test device. `out` stayed around 11ms and the pops remained.
* **What the setting means:** `media.cubeb_latency_mtg_frames` is Firefox's MediaTrackGraph audio batch size. `mtg` means MediaTrackGraph. The value is in frames, not milliseconds. At 48kHz, 4096 frames is about 85ms of sound. Stats can report `out` around 190ms because the phone adds more buffering.
* Firefox is adding `latencyHint` support in [Bug 2020377](https://bugzilla.mozilla.org/show_bug.cgi?id=2020377). When it lands, **Playback** may work on Firefox without this preference. It has not landed yet.
* Measurements come from a Samsung Galaxy A16 using Firefox Nightly and Chromium 153. Results vary by device, Android version and browser build. A faster device may play cleanly with a smaller buffer.
* Clean playback carries a delay of about 190ms. The source viewer follow leads the sound by roughly the same amount.
* The [Firefox latencyHint research](docs/research/firefox-audiocontext-latencyhint.md) records the source links for the WebIDL, MediaTrackGraph, Android threshold and `about:config` findings.

## Edit and reassemble music live

You can modify any track's assembly code in the browser and hear the changes immediately in running Commodore 64 memory.

### Quick example: customise the Wizball title theme

To test a live code modification, use the default startup track (`wizball.asm`, **Title Screen (1987)**):

1. Click **Edit source** above the source viewer (or the **Source** tab on mobile) to switch from the read-only source view to an editable text area.
2. Make a sample edit in `wizball.asm`:

   * **Opening pitch (line 3520):** Find label `TITLE0` and change `DFL 58,32` on line 3525 to `DFL 70,32` (an octave up) or `DFL 34,32` (deep sub-bass):

     ```asm
     TITLE0         DFL FLoad,VRC
                    DFW TD00
                    DFL Master
                    DFL Filter
                    DFW TC00
                    DFL 70,32 ; was 58,32
     ```

   * **Pitch bend and vibrato (line 3448):** Find label `TD00` and exaggerate the bend offsets (or set them to `+0,+0,+0,+0` to flatten the bend completely):

     ```asm
     TD00           DFW +600,-600,+600,+600 ; was +25,-25,+25,+10
     ```

3. Select **Assemble and run**.

The in-browser cross-assembler parses the Ocean directives, resolves symbols in three passes and sends the updated 64KB memory image to the running sound core. The status badge confirms `Assembled and playing` and the active track restarts with your changes. If your edits contain syntax errors, the badge reports `Assembly failed:` with the error detail, keeps the editor open with your unsaved text and shows recovery guidance (`Fix the source, then select Assemble and run.`).

## Run the test suite

The test suite uses the built-in Node.js test runner (`node:test`) on Node.js 26+ with zero external dependencies:

```bash
npm test
```

The test runner executes the automated suite across `tests/*.test.mjs`:

* `tests/engine_core.test.mjs`: Tests the Engine Core message protocol. It loads assembled bytecode (`mem` and `symbols`), passes the extra `arkanoid.asm` payload for `arkadrum.asm` tracks, renders stereo blocks and checks playback controls, hardware options, key injection, telemetry and sample-rate updates. It also checks that track loads freeze the clock at frame 0 without pre-rendering audio, apply queued commands in order after loading, scale fast-forward to three extra frames per 2048 samples across 128-frame and 2048-frame blocks, and report every Rambo Morse character through to transmission complete.
* `tests/c64_screen.test.mjs`: Checks the shared PETSCII screen rasteriser used by the workbench CRT monitor and the Boot Sequence. It verifies border colours, glyph rows, colour RAM, screen placement and ImageData reuse.
* `tests/assembly_prewarm.test.mjs`: Checks the module worker assembler prewarm. It verifies all six sources are assembled, source indexes are rehydrated, the cache is filled and the synchronous fallback works when no worker is available.
* `tests/boot_sequence.test.mjs`: Checks the static boot-pending state, visible boot overlay at first paint, Boot Sequence phases, PRESS PLAY gate, Boot Sequence omitting tape-retry methods, `createTapeLoadingSound` preloading, looping, subscriber disarmament on `stop()` before unlock, delayed mobile unlock and race-free decode cancellation, cancellable `waitBeforeFade` handles, telemetry-primed normal crossfade, collapsed frame position during the fade, skip path, reduced-motion path and in-process Boot Handoff permutations and timeout fallback without WebAssembly compilation.
* `tests/audio_worklet.test.mjs`: Runs `AudioWorkletProcessor` with a compiled `WebAssembly.Module` across 128-frame stereo quanta and exercises Audio Lifecycle and Player Engine integration. It checks command queueing before readiness, silence before instantiation, telemetry throttling at the fixed 62.5Hz rate, the two audio modes reaching the AudioContext, Audio mode resolution order and `Stored Audio Mode` persistence, single-owner `createAudioLifecycle` context creation, option-rejection fallback, capture-phase gesture attach/auto-detach/destroy, re-arming when a replaced context starts suspended, subscriber notifications, Player Engine adoption and context replacement when the latency mode changes, forced track-load telemetry, transferable buffer recycling, late-block and process timing diagnostics, persistent window peaks, audio sub-phase timings, telemetry-drop windows, queued playback startup and the default `playback` latency hint.
* `tests/telemetry_buffer.test.mjs`: Checks that telemetry snapshots pack screen RAM, oscilloscope samples, SID registers, scanline border colours, voice states and filter values into one transferable `ArrayBuffer` and unpack cleanly without stale data on reuse.
* `tests/issue_close_guard.test.mjs`: Checks that `npm run issue:close` blocks issue closure when any definition-of-done or acceptance-criteria checkbox is unchecked or missing, and that transient GitHub API errors are retried while permanent errors are not.
* `tests/repo_rules.test.mjs`: Checks CalVer monotonicity in `scripts/bump_version.mjs`, clean-tree, remote, Section 8 commit-link, help-popover and layout preflight guards in `scripts/deploy.mjs`, live deployment verification and scoped proxy routing in `scripts/verify_deploy.mjs`, worktree dependency linking and cleanup in `scripts/worktree.mjs`, Node 26 workflow and `engines.node` targets, zero literal em-dashes (U+2014), SHA-256 checksums for all seven historical files, that every `tests/*.test.mjs` file is documented in `README.md`, README workbench control names, retired UI labels, retired public symbols and `GLOSSARY.md` `_Avoid_` terms in current documentation, that behavioural test suites avoid reading `src/*.js` directly, no `[HASH]` placeholders in `NARRATIVE.md`, version synchronisation across all seven release locations, including multi-link CSS `?v=` query strings and the `updateHtmlVersion` title rewrite that keeps the 1985-87 range, the `check:lint` script name that harness proxies leave alone, the executable `pre-commit` and `commit-msg` hook installer with version-only diff fast path, release-only browser gates staying out of CI, and CSS module guardrails across linked stylesheets and HTML markup (under-450-line budget, `@layer` rules, `--z-*` tokens, zero `!important` declarations, zero ID style selectors, STE-80 comments, MaintainableCSS `lowerCamelCase` naming and `-isState:hover` specificity parity, plus the scoped Winamp theme module selectors, self-hosted Winamp font assets with OFL licences and zero Google Fonts requests).
* `tests/browser_engines.test.mjs`: Checks the browser engine resolver and cleanup planner. It verifies Chromium 153 preference, the fallback warning, `CHROME_PATH` and engine path overrides, the missing-engine install command, the unsupported-Chromium error, system Chromium fallback, the host keep set, stale revision removal, symlink skipping, readiness output, dry-run cleanup and the non-zero exit from `check:browsers` when an engine is missing.
* `tests/player_audio_and_pitch.test.mjs`: Uses Hann-windowed Discrete Fourier Transforms (DFT) to check that MOS 6581 oscillator pitches match the hardware datasheet formula at 44.1kHz PAL, 48kHz PAL and 48kHz NTSC. It sweeps all 73 tracks and sound effects for alternating-current (AC) oscillation without clipping or DC lock. It also tests `$D418` drum synthesis in `arkadrum.asm`, pause and mute controls, catalogue metadata and copy rules, game loader adapters (`GAME_LOADERS`), on-demand assembly and track session descriptors.
* `tests/source_viewer.test.mjs`: Checks the private Source Viewer seam (`src/source_viewer.js`). It verifies syntax formatting and HTML quote escaping, cached DOM row reuse across file switches, instance-scoped adaptive smooth scrolling with input and teardown cancellation, four-state voice legend chips, live line highlighting, symbol jump, text search highlights and inline editing with assembly error recovery.
* `tests/telemetry_display.test.mjs`: Checks the private telemetry display seam (`src/telemetry_display.js`). It verifies SID Register Strip skeleton rendering and detached-cell recovery on the next frame, per-field change guards, cache resets, C64 Monitor blitting and mobile visibility gating, HUD row guide rendering, shared voice oscilloscope colours with Winamp Edition gradient caching and Morse Transmission banner updates.
* `tests/spa_boot_and_play.test.mjs`: Boots the single-page application in a shared browser harness (`tests/helpers/browser_harness.mjs`). It tests the Boot Sequence and Boot Handoff across early gate taps, mobile `pointerdown` and `pointerup` unlock, skipped boot, reduced motion, worklet scope readiness before fade and `destroy()` timer cancellation, SID and audio mode switches, the retired PAL/NTSC control, the removed music-only controls, render pause, SID and drum boost preservation, the fixed telemetry rate, audio mode default, storage and explainers, the SID and Audio mode help popovers with open, close, focus return and dismissal, the Stats for Nerds overlay button, the grouped Stats layout, Stats health colours and legend, Stats help mode, the latency mode help link and copy, the plain-language Stats help for windows, percentiles, the worklet and in-thread engine, dropped audio blocks and Events, label/value pairing, main-thread frame timing peaks, workbench render pause and resume, capture-phase `AudioContext` gesture unlock directly through Audio Lifecycle, silent tape disarmament when boot skips before unlock, playback queued during asset downloads, live assembly status, failure recovery guidance and polite live-region announcements, unsaved edit protection on track load, keyboard shortcut isolation when modals are open, four-state voice follow chips and checkbox synchronisation, drum program-counter tracking, `$0000` gutter rendering, symbol jump and source search, cached source row reuse and idle render-loop suspension when paused or hidden. It also asserts the Workbench View action labels, sentence case, accessible names and keyboard shortcut attributes for transport, voice and source controls, that chrome labels gain uppercase through the `.c64Caps` rule, that the brand subtitle, document title and package description agree on the 1985-87 range, and that the Winamp edition toggle swaps the body theme class, `aria-pressed` state and reverse label before cleanup restores the default edition.
* `tests/mobile_ui_layout.test.mjs`: Discovers all stylesheets linked from `index.html` in cascade order and parses `@layer` and `@media` blocks across desktop, laptop (1024x768, 1100x700), two-column (980x1600) and mobile (375x812, 390x844) viewports. It checks vertical scrolling, minimum touch targets (36px on transport buttons, hardware switches and modal buttons, 34px on key buttons), mobile tab switching, the help-panel bottom sheet at phone width, 256-glyph C64 character ROM decoding, startup toggle state, voice follow chips, Source Files Panel priority, metadata card sizing, tight `.sidStrip` padding, responsive `#sid-group-*` register stacking, fixed two-row oscilloscope card headers, fixed 2x2 oscilloscope card footers, `tabular-nums` telemetry widths, smooth source scrolling, the Winamp theme modules loading last with every selector scoped under `.winampTheme` and the pixel font faces and assignments at crisp sizes.
* `tests/narrative.test.mjs`: Tests `src/markdown.js`, checks that every quotation in [NARRATIVE.md](NARRATIVE.md) matches Galway's source files verbatim and verifies cited line numbers and equates against the assembly sources.

### Verify AudioWorklet in a headless browser

WebKit 27.2 and Chromium 153 load `AudioWorklet` modules, run `process()` callbacks and keep `AudioContext` running inside the PRoot Linux sandbox. Chromium 156 and later exit at startup with `SIGTRAP` under PRoot. Firefox 159 loads worklet modules for UI checks, but its `AudioContext` stays suspended without a hardware audio device. See [docs/agents/browser-verification.md](docs/agents/browser-verification.md) for the browser paths and verification scripts.

`npm run check:browsers` reports the resolved engines. `npm run clean:browsers` prints a dry-run cleanup plan; add `--yes` to delete.

## Lint and format the code

[Biome](https://biomejs.dev/) lints and formats JavaScript, JSON, CSS and HTML. It ignores Markdown, the historical `.asm` files, the C sound core and machine-local directories (`node_modules`, `.agents`, `.codegraph`, `.projectmem`).

Check the working tree without modifying files:

```bash
npm run check:lint
```

Format files and apply safe fixes:

```bash
npm run format
```

Install the local `pre-commit` and `commit-msg` hooks after cloning. Git does not track `.git/hooks`, so this command is the tracked source:

```bash
npm run hooks:install
```

The `pre-commit` hook runs `npm run check:lint` on every commit, and `commit-msg` enforces Chris Beams' commit format and zero em-dashes. When a staged file is under `src/`, `tests/helpers/`, `scripts/`, or is `index.html` or a package file, `pre-commit` runs the full `npm test` suite. When only `tests/*.test.mjs` files change, it runs just those files. Project memory churn lines are hidden because this repository's active files always exceed the tool's fixed four-change threshold; stale-memory, failed-attempt and open-issue warnings still print. Bypass it once with `git commit --no-verify`.

## Bump the version and deploy to GitHub Pages

Releases use calendar versioning (`YYYY.MM.DD` or `YYYY.MM.DD.MICRO`) and deploy to GitHub Pages at [https://charlesroper.github.io/C64_music/](https://charlesroper.github.io/C64_music/).

1. Update the version across `package.json`, `package-lock.json`, `src/version.js` and the four version references in `index.html`:

   ```bash
   npm run bump
   ```

   Running `npm run bump` again on the same UTC date increments the `.MICRO` suffix (`.1`, `.2`).

2. Commit the release (`pre-commit` and `npm run deploy` run lint and tests):

   ```bash
   git commit -am "Release YYYY.MM.DD"
   ```

3. Push the release to `fork/main`:

   ```bash
   npm run deploy
   ```

   `scripts/deploy.mjs` checks that the working tree is clean and the `fork` remote exists, runs `npm run check:lint`, `npm test` and the release-only browser gates listed in [docs/agents/browser-verification.md](docs/agents/browser-verification.md#release-only-checks), pushes `HEAD` to `fork/main` and prints the deployed commit SHA.

4. Verify the Pages workflow and live build (`npm run deploy:verify` automates these checks and pushes `deploy-v<CalVer>`):

   ```bash
   gh run list -R charlesroper/C64_music --limit 5
   gh run view <run-id> -R charlesroper/C64_music --json headSha,status,conclusion,jobs
   curl -s https://charlesroper.github.io/C64_music/src/version.js
   ```

   Confirm the `pages build and deployment` run is for the release commit, completed successfully and its `deploy` job passed. Use the workflow run as the source of truth. The `pages/builds/latest` API can lag or attribute the build to the previous commit.

## Rebuild the WebAssembly sound core

`wasm/c64_engine.wasm` (about 25KB) is pre-compiled and committed to the repository. Rebuild it only when you edit `src/wasm/c64_engine.c`.

1. Install Clang with `wasm32` target support and the `wasm-ld` linker.

   On Debian or Ubuntu:

   ```bash
   sudo apt update && sudo apt install clang lld
   ```

   On macOS with Homebrew:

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

## Licence and credits

* Original music and 6502 assembly code: Copyright (C) Martin Galway, published under the GNU General Public License v3.0 (GPL-3.0).
* WebAssembly emulator, cross-assembler and workbench interface: GNU General Public License v3.0 (GPL-3.0). See [LICENSE](LICENSE).
