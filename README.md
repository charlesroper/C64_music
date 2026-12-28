# Galway 2664

Play, watch and edit Martin Galway's original 1985-87 Commodore 64 game music in your web browser.

![Desktop web player running Wizball with the C64 text monitor in the centre, four live waveform cards below it, the source-file list on the left and highlighted 6502 code on the right.](assets/screenshots/workbench-wizball-hero.png)

*Galway 2664 running Wizball (1987) in the browser: the live monitor, waveform scopes and original source code run side by side.*

**[Open the live web player](https://charlesroper.github.io/C64_music/)** | [The music](#the-music) | [Explore the workbench](#explore-the-workbench) | [Controls](#workbench-controls) | [Run locally](#run-the-player-locally) | [Read THE STORY](NARRATIVE.md)

Galway 2664 compiles Martin Galway's original Ocean Software music code live in the browser and runs it on a simulated Commodore 64 (C64). Listen to all 73 tracks and sound effects with no downloads or setup, watch the sound chip work in real time, and edit the code while the music plays.

## The music

Martin Galway published his original C64 music source files on GitHub in April and May 2026. This workbench assembles and plays all six music files:

| Source file | Game | Year | Tracks | Signature trick |
| --- | --- | --- | --- | --- |
| `wizball.asm` | Wizball | 1987 | 10 (9 music, 1 SFX) | Variable-speed timing up to `200Hz`, fast arpeggios and a live text monitor in screen memory. |
| `arkanoid.asm` | Arkanoid | 1987 | 18 (6 music, 12 SFX) | Opening jingle and arcade sound effects (the arcade original had no in-game music). |
| `arkadrum.asm` | Arkanoid (digi-drums) | 1987 | 4 (2 music, 2 SFX) | Real-time drums made by pulsing the sound chip's master volume control. |
| `gameover.asm` | Game Over | 1987 | 18 (5 music, 13 SFX) | Rock drum backing streamed from short digitised samples stored inside the code. |
| `greenberet.asm` | Green Beret (Rush'n Attack) | 1986 | 20 (12 music, 8 SFX) | Title march, sirens, a five-part victory suite and eight sound effects. |
| `rambload.asm` | Rambo: First Blood Part II (loader) | 1985 | 3 (2 music, 1 SFX) | Cassette and disk loading music with a hidden morse code message. |

A seventh text file, `ocean_assembler_directives.txt`, holds Galway's 2026 notes on Ocean Software's in-house syntax rules. All seven original files remain unchanged in this repository.

### Martin Galway's release note (14 April 2026)

> Music source files from 1980's Commodore 64 games
>
> So that folks can read through, analyse & understand the music players and how I went about doing my work. Feel free to re-assemble, modify & generate new music. Please credit the original author of this work, Martin Galway. I am the current copyright owner in all this music & programming code, but was not the owner at the time it was created in the 1980's. I acquired the rights from Infogrames later. "Wizball" used the "1st Generation" player, whose design had been in use since 1984 thu about mid-1987. The 2nd Generation player was first used on "Athena" - written for that game, in fact - and later on games like Times Of Lore and Insects In Space
>
> -Martin Galway April 14th 2026

## Explore the workbench

Every panel in Galway 2664 shows a different angle on the running 1980s music program.

### See inside the C64 monitor

When Galway wrote these sound drivers, he displayed live debugging numbers directly on the C64 text screen (`$0400`). The **C64 Monitor** renders those characters with authentic C64 letter shapes, and the **HUD row guide** overlays plain-English labels for each row while `$D020` border stripes measure how much processor time the music uses.

![Close-up of the black C64 text monitor filled with grey characters, horizontal white timing stripes along the outer border and blue guide tags marking rows 0, 1, 3, 6, 9, 12, 15, 17, 19, 21 and 24.](assets/screenshots/c64-monitor-hud-guide.png)

*Martin Galway wrote live engine diagnostics straight into C64 screen memory. Turning on the HUD row guide labels every row while the sound driver plays.*

### Watch the sound chip work

The C64's sound chip (the SID, short for Sound Interface Device) plays three musical voices plus a shared filter. The **Oscilloscopes Panel** draws each waveform live alongside the **SID Register Strip**, a row of hexadecimal numbers showing every setting written to the chip (`$D400` to `$D418`).

![Four live cards showing cyan, pink and amber square-wave traces for voices 1 to 3 alongside a green low-pass filter waveform, above a full-width strip of hexadecimal register values from $D400 to $D418.](assets/screenshots/oscilloscopes-sid-registers.png)

*Watch each sound channel draw its waveform in real time while the hexadecimal strip tracks the values sent to the C64's sound chip.*

### Edit Galway's code while it plays

The **Source Viewer** follows the active line of each musical voice inside Galway's original source text. Change a note or pitch bend directly in the browser while the music plays, and hear the result inside the simulated C64 seconds later.

![Dark code panel displaying lines 1936 to 1976 of gameover.asm with line 1956 at $3046 highlighted in cyan, a symbol dropdown, a search box and four voice chips with V1 selected.](assets/screenshots/source-viewer-live.png)

*Live playback highlights each voice's current line inside Martin Galway's original source code. Switch to Edit source to change a line and reassemble on the spot.*

#### Try a 30-second Wizball edit

1. Click **Edit source** above the source viewer (or tap the **Source** tab on mobile) while `wizball.asm` **Title Screen (1987)** is loaded.
2. Find label `TITLE0` near line 3520 and change `DFL 58,32` on line 3525 to `DFL 70,32` (one octave higher) or `DFL 34,32` (deep sub-bass):

   ```asm
   TITLE0         DFL FLoad,VRC
                  DFW TD00
                  DFL Master
                  DFL Filter
                  DFW TC00
                  DFL 70,32 ; was 58,32
   ```

3. Optional: find label `TD00` near line 3448 and change its bend values to `+600,-600,+600,+600` to exaggerate the pitch wobble (or `+0,+0,+0,+0` to flatten it).
4. Select **Assemble and run**.

The status badge reports `Assembled and playing` and Wizball restarts with your edit. If you introduce a syntax error, the badge reports `Assembly failed:` with the error detail and keeps your edited text open so you can fix it and run again.

### Switch to Winamp Edition

Open the top-right menu and select **Llama's ass edition** to restyle the workbench after the classic late-1990s Winamp 2 player. Layout and controls stay identical, and your choice persists in `localStorage` under `galway2664.winampTheme.v1`.

![The full workbench restyled with grey Winamp 2 bevelled panels, gold pinstripe titlebars, pixel headings, a green-to-red drum boost slider and green-to-red waveform traces during Wizball playback.](assets/screenshots/winamp-edition.png)

*Switch to Winamp Edition ("Llama's ass edition") from the top-right menu for a classic 1990s player look with the same layout and controls.*

## Workbench controls

<details>
<summary>Show the full list of shipped buttons, toggles, shortcuts and panels</summary>

- **Transport:** **Previous track**, **Play** or **Pause**, **Restart**, **Next track** and **Fast-forward 4x** control playback. Shortcut hints appear as `(press <key>)`.
- **Tracks and voices:** the **All**, **Music** and **SFX / drums** pills filter the tune list. Each voice card has **M** (mute) and **S** (solo) buttons; screen readers announce **Mute voice 1** to **Mute voice 3** and **Solo voice 1** to **Solo voice 3**. The filter and digi-drum card has **DIGI M** (mute digi drums).
- **Source:** **Edit source** opens the editor and **View source** returns to read-only view. **Assemble and run** compiles the active file and restarts it live. The `V1`, `V2`, `V3` and `DRM` chips show four states: a grey dot when disabled, a coloured dot when enabled, a neutral highlight when selected and a coloured border when following. Clicking an unselected chip selects it and enables following; clicking the selected chip toggles following on or off, kept in sync with **Follow voice**. **Jump to symbol or label** and **Search source** navigate the active file, and **Ocean assembler docs** opens the syntax reference.
- **Hardware:** **SID chip** switches between the 6581 (1982) and 8580 (1987). **Audio mode** switches between **Playback** and **Interactive**. **Drum boost (`$D418`)** sets the digi-drum level. **HUD row guide** and **CRT scanlines** toggle the monitor overlays.
- **Winamp Edition:** open the top-right workbench menu and select **Llama's ass edition** for the Winamp 2 look (gunmetal bevels, gold pinstripe titlebars, phosphor-green tracks with royal-blue selection, green-to-red drum boost slider and oscilloscope traces, and metallic bevel buttons with green LEDs). It uses self-hosted Pixelify Sans under `assets/fonts/` (with `OFL.txt`) for titles, labels, controls, readouts and badges; prose and source code keep Arial. While active, the menu item reads **Galway 2664 edition**.
- **C64 key injection:** the **Inject C64 key** bar sends simulated PETSCII keystrokes into the running routine.
- **Mobile tabs:** **All panels**, **Monitor**, **Tunes** and **Source** switch visible panels on narrow screens.

</details>

## Deep dive: hardware, audio delay and internals

<details>
<summary>Audio mode, Firefox buffer fix and Stats for Nerds</summary>

### Audio mode

- Toggle **Audio mode** between **Playback** (default) and **Interactive**.
- **Playback** requests a larger buffer on Chromium (about 192ms output delay) for clean audio.
- **Interactive** requests a smaller buffer on Chromium (about 16ms output delay) so source following tracks the sound more closely, but it is more likely to crackle.
- Changing mode closes and recreates the audio context and reloads the current track, pausing audio briefly. Your choice persists in `localStorage` under `galway2664.audioMode.v1`.
- Append `?latency=interactive` or `?latency=playback` to override the mode for one page load without saving it.
- The **?** buttons beside **SID chip** and **Audio mode** open non-modal help panels (bottom sheets on phones, anchored panels on wider screens) explaining the 6581/8580 filter difference, audio buffers and the Firefox setting.

### Firefox buffer setting

Firefox ignores `latencyHint` and asks Android for minimum latency. Measurements from a Samsung Galaxy A16 (Firefox Nightly and Chromium 153):

| Browser and mode | `out` | Result |
| --- | --- | --- |
| Chromium playback | about 192ms | clean |
| Chromium interactive | about 16ms | pops |
| Firefox default | about 11ms | pops |
| Firefox, 2048-frame buffer | about 11ms | pops |
| Firefox, 4096-frame buffer | about 190ms | clean |

Android switches to its deep-buffer path above 4,000 frames, so `4096` works where `2048` does not. On Firefox Beta or Nightly:

1. Open `about:config`.
2. Tap **+**.
3. Add `media.cubeb_latency_mtg_frames` as a **Number**.
4. Set `4096`.
5. Force-stop Firefox and reopen it.
6. Confirm **Stats for Nerds** shows `out` around 190ms.

See [Audio delay and clean playback](docs/audio-latency.md) and the [Firefox latencyHint research](docs/research/firefox-audiocontext-latencyhint.md) for details and [Bug 2020377](https://bugzilla.mozilla.org/show_bug.cgi?id=2020377). On Firefox stable, `about:config` is hidden (`chrome://geckoview/content/config.xhtml` may open it, but that path is unsupported).

### Stats for Nerds

- Click **STATS FOR NERDS** in the header (or append `?audioDebug=1` to the URL) to show live audio and main-thread timing.
- Click **?** in the overlay title row for a plain-English guide to every metric. Click **×** to return to the compact readout.
- Groups cover Context, Latency, Process, Deadlines, Telemetry and Events, each with a category colour and text title.
- Health states use green (normal), amber (under pressure) and red (bad), paired with a dot, against the 2.67ms callback budget, frame work limits, deadline counts, drop counts and output latency.
- A **window** is 375 `process()` calls (about one second). A **peak** is the worst value since page load and survives resets.
- **Late** means a callback exceeded 2.67ms. **Missed** means a 128-frame audio block was dropped. **Drops** means a telemetry snapshot was dropped because the six-buffer pool was full (audio is unaffected).
- Telemetry runs at a fixed `62.5Hz`. `out` is total output delay, not the callback buffer. See [Audio delay and clean playback](docs/audio-latency.md) and the [browser verification guide](docs/agents/browser-verification.md).

</details>

<details>
<summary>How the workbench works under the hood</summary>

- **Boot Sequence and Boot Handoff** (`src/boot_sequence.js`, `src/boot_handoff.js`, `src/tape_loading_sound.js`): opens on a full-screen C64 CRT with typed `LOAD""`, a press-play gate and a `GALWAY 2664` tape loader for Wizball. **Boot Handoff** coordinates gate activation, background assembly prewarm, **Player Engine** startup, first-frame readiness (`waitBeforeFade`) and the initial **Load Target**. **Tape Loading Sound** (`assets/c64_loading_noise.m4a`) follows **Audio Lifecycle** readiness. Add `?skipBoot=1` (or enable reduced motion) to skip straight to the paused workbench.
- **Cross-assembler and Source Index** (`src/ocean_assembler.js`, `src/source_index.js`): parses Galway's source text and Ocean directives in three passes with zero external dependencies, producing a 64KB memory image, line-to-address maps and searchable indexes.
- **WebAssembly 6510 and SID core** (`src/wasm/c64_engine.c`): freestanding C emulator for the MOS 6510 CPU, VIC-II raster timer (63 cycles per line on PAL, 65 on NTSC) and MOS 6581/8580 SID chip. Runs Galway's `200Hz` polled loop alongside a `50Hz` VIC-II interrupt harness for `arkadrum.asm` and `gameover.asm`, with a 2x-oversampled Chamberlin state-variable filter, `15Hz` motherboard high-pass filter and cubic soft saturation (`soft_saturate`).
- **Engine Core** (`src/engine_core.js`): wraps the WebAssembly module, the six game **Loader Adapters** (`GAME_LOADERS`), audio rendering and telemetry collection behind an ordered message interface (`init`, `loadTrack`, `play`, `pause`, `setHardwareOptions`, `injectKey`, `requestTelemetry`). The same core runs in the browser `AudioWorkletProcessor` (`src/audio_worklet.js`) and in-thread for Node.js tests.
- **Audio Lifecycle, Player Engine and telemetry pool** (`src/audio_lifecycle.js`, `src/player_engine.js`, `src/audio_worklet.js`, `src/telemetry_buffer.js`, `src/assembly_worker.js`): **Audio Lifecycle** owns the single active `AudioContext`. **Player Engine** keeps assembly and indexing on the main thread, resolves **Audio mode**, transfers compiled bytecode over a `MessagePort`, recycles six transferable `ArrayBuffer` **Telemetry Snapshots** and prewarms all six assemblies plus the Arkanoid payload in a module Web Worker.
- **C64 character ROM** (`src/c64_charset.js`): decodes 8x8 bitmap glyphs for all 256 C64 character codes and draws `$0400` screen RAM onto the canvas.
- **Workbench View and catalogue** (`src/workbench_view.js`, `src/app.js`, `src/main.js`, `src/tracks_catalog.js`, `src/markdown.js`): composes startup in `bootWorkbench` and mounts the UI behind `createWorkbenchView`, including the `$D020` border profiler, four-channel oscilloscopes, the balanced **SID Register Strip** (register cells 18px to 34px), live voice-tracking code highlights, metadata for all 73 tracks and **THE STORY** modal.

</details>

## Run the player locally

Browsers block WebAssembly and `.asm` fetches over `file://` URLs. Serve the repository over HTTP with Node.js 18+ or Python 3.6+ (no install or build step is required).

1. Clone the repository and move into it:

   ```bash
   git clone https://github.com/charlesroper/C64_music.git && cd C64_music
   ```

2. Start a local HTTP server from the repository root with Python (or run `npx serve .`):

   ```bash
   python3 -m http.server 8080
   ```

3. Open `http://localhost:8080` in your browser and select **Play**.

Add `?skipBoot=1` to bypass the C64 **Boot Sequence** and land directly on the paused workbench.

## Read more

- **[THE STORY (`NARRATIVE.md`)](NARRATIVE.md):** how Martin Galway bent the C64 sound chip in 1985-87, how the browser workbench runs his code live and his own words from the source files.
- **[Contributing guide (`CONTRIBUTING.md`)](CONTRIBUTING.md):** developer setup, Git hooks, test inventory, linting, WebAssembly rebuilds and Calendar Versioning releases.
- **[Development log (`DEVLOG.md`)](DEVLOG.md):** chronological commit-by-commit build history.

Galway's original files were forked in October 2026 and this workbench was built using Gemini 4 Argon and 3.8 Flash in Google Antigravity CLI and DeepSeek v4.1 Flash in OpenCode.

## Licence and credits

- Original music and 6502 assembly code: copyright (C) Martin Galway, licensed under GNU General Public License v3.0 (GPL-3.0).
- WebAssembly emulator, cross-assembler and workbench interface: GNU General Public License v3.0 (GPL-3.0). See [LICENSE](LICENSE).
