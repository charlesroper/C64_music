# Galway 2664: history, architecture and source code

[This repository](https://github.com/charlesroper/C64_music) | [Martin Galway's original source](https://github.com/MartinGalway/C64_music) | [Live player](https://charlesroper.github.io/C64_music/)

---

## 1. What this project is

Galway 2664 is a web workbench for Martin Galway's Commodore 64 game music. The name is a nod to Martin releasing his source code on GitHub in 2026 and writing the music for the Commodore 64, echoing four-digit chip numbers like the MOS 6502 processor and 6581 SID. It is built from the source code he wrote for Ocean Software from 1985 to 1987.

The player runs Galway's 6502 code live rather than playing an audio recording. Galway wrote his music as a program for the Commodore 64. Your browser turns that program into machine code and runs it on a software model of the C64's processor and sound chip, computing every note live through your audio hardware.

Galway uploaded the initial source files in April and May 2026. In October 2026, I forked the repository to build this player, working initially with Google Gemini 4 Argon and 3.8 Flash, then Hydrogen and Neon, mostly in Antigravity CLI (`agy`). I also made good use of DeepSeek v4.1 Flash 1017 in OpenCode.

The archive holds the music and sound effects for Wizball, Arkanoid, Rambo: First Blood Part II, Green Beret and Game Over, plus Galway's notes on the custom assembler Ocean used.

The first sections need no technical background. The later ones we dig into the code.

---

## 2. Why Galway's code is worth reading

The Commodore 64 had a sound chip called the SID, with three voices and a filter. It had no way to play recorded sound (samples). Music was written by setting the chip's registers directly, at the right moments, from a program that also had to share the processor with the game.

Galway's sources show him working around those limits:

* **Faster timing.** One update per television frame gives 50 updates a second on a PAL machine. His Wizball program updates four times per frame, which allows much quicker note changes.
* **Drums from a volume knob.** The chip could not play samples. He changed its master volume thousands of times a second to produce drum sounds.
* **A hidden message.** The Rambo loading music secretly taps out the development team's names in Morse code.
* **A built-in performance meter.** He changed the screen border colour while the music program ran, so the thickness of the coloured band showed how much processor time it used.
* **A compact score format.** Each voice reads a stream of notes and commands, with loops and reusable phrases, rather than a long list of notes.

---

## 3. What you see in the player

* **Boot Sequence.** Every full page load opens on a C64 CRT that types `LOAD""` and waits at a PRESS PLAY ON TAPE prompt. Clicking, tapping or pressing a key unlocks audio and runs a `GALWAY 2664` Wizball tape loader with credits, loading bars, border raster stripes and tape audio before shrinking into the workbench monitor.
* **Header, logo and version.** The white Galway 2664 logo uses Commodore 64 PETSCII glyphs that sparkle through VIC-II palette colours, beside the WebAssembly status light and CalVer version badge.
* **Winamp Edition.** **Llama's ass edition** in the top-right workbench menu applies a classic Winamp 2 aesthetic without moving the workbench layout: gunmetal bevels, gold pinstripe titlebars, black playlist wells with phosphor-green tracks and royal-blue selection, a green-to-red drum boost slider, green-to-red oscilloscope traces and silver buttons with embedded green LEDs. The Pixelify Sans pixel font, self-hosted with its OFL licence file, styles Winamp titles, labels, controls, readouts and badges while playlists, the source viewer, help text and prose keep Arial. The same button reads **Galway 2664 edition** while the theme is active, and the choice persists across reloads in `localStorage` under `galway2664.winampTheme.v1`.
* **Tune list and transport.** Choose a tune, pause, restart or fast-forward, or filter the list with the **All**, **Music** and **SFX / drums** pills. Per-voice Mute (`M`), Solo (`S`) and `DIGI M` buttons isolate or silence individual voices.
* **Oscilloscopes.** Live waveform cards for the three voices and the Filter and Digi-Drum Card.
* **Monitor and overlays.** The C64 Monitor displays Galway's live text screen with authentic C64 glyphs and a raster border showing processor load. **HUD row guide** labels the active game's diagnostic rows, and **CRT scanlines** switches the scanline effect. Beneath the monitor, **Inject C64 key** sends PETSCII keystrokes to the running routine, and the Morse banner decodes the hidden team credits during the Rambo loader.
* **Source viewer and register strip.** Galway's assembly source highlights each active line as the music plays. Voice chips (`V1`, `V2`, `V3` and `DRM`) select which voice to follow alongside **Follow voice** (in Arkanoid Digi-Drums, `DRM` tracks `arkadrum.asm` while the voice chips stay on `arkanoid.asm`). **Edit source**, **View source**, **Assemble and run**, **Jump to symbol or label**, **Search source** and **Ocean assembler docs** let you edit, search and reassemble live. Below the columns, **SID registers (`$D400-$D418`)** shows live hex values in four lit groups: `V1`, `V2`, `V3` and Filter + Drums (`FLT`).
* **Stats for nerds.** Toggles live audio and frame-timing readouts in six colour-coded health groups: green for normal, amber under pressure and red for bad. Select **?** for plain-English help on each metric, the one-second window and session peaks.
* **Hardware and audio controls.** Switch chip models, change buffering delay or boost digital percussion:
  * **SID chip.** Most Galway tracks were written for the 6581. Toggle between the 1982 MOS 6581 (analogue filter with mild saturation and combined-waveform quirks) and the 1987 MOS 8580 (cleaner switched-capacitor filter). Select **?** to read the full chip comparison.
  * **Audio mode.** Defaults to **Playback** (waiting about 0.2 seconds for clean audio) and offers **Interactive** (lower delay, higher crackle risk) as an opt-in. Changing it restarts audio and reloads the current track; select **?** for the full trade-off and Firefox guidance.
  * **PAL timing.** The workbench runs the PAL machine (50Hz, 985.2kHz and 312 lines). Wizball waits for PAL line 266, which lands at line 10 of the next frame on a 263-line NTSC display and runs about 20% fast and unevenly, while the PAL frequency table raises pitch by about 4%.
  * **Drum boost (`$D418`).** Adjusts the volume boost (0.0x to 2.5x, default 1.3x) for Galway's 4-bit digital-to-analogue percussion on register `$D418`. It affects only pieces with dedicated drum routines (`arkadrum.asm` and `gameover.asm`), from 0.0x (silent) to 2.5x (boosted over musical chords).

### Why the monitor looks like a crash

At first glance, the flickering symbols on the C64 Monitor look like corrupted text from a crashed computer. Those glyphs are live numbers from Martin Galway's music program.

A Commodore 64 text screen has 25 rows and 40 columns (1,000 slots). Each slot holds one number from `0` to `255`, and the video chip turns each number into a symbol on the screen: a letter, a digit, a graphic shape or an inverted light-on-dark character.

While the music plays, Galway's program tracks hundreds of values, including note timers, volume levels, pitch settings and song positions. To watch those values live, he copied them straight into the 1,000 screen slots. Because the video chip draws every number as a character, a timer counting up looks like a letter stepping from `A` to `B` to `C`, and a pitch value looks like shifting shapes.

The Commodore 64 was too slow to convert more than 200 numbers into readable text 50 times a second, and multi-digit numbers would have taken two or three slots each and overflowed the single screen. Copying one raw number into one screen slot was fast and kept the music on time.

Galway read the symbols through a fixed layout, visual motion and slow-motion stepping:

* **Row 0.** Main timers and song pointers from Zero Page, the computer's fast workspace. At the top right, he converted the song speed into a readable number and printed `Y` or `N` for each of the three voices.
* **Rows 3, 6 and 9.** Instrument settings for Voice 1, Voice 2 and Voice 3.
* **Rows 15, 17 and 19.** Live playing state for Voice 1, Voice 2 and Voice 3.
* **Rows 12 and 21.** Sound filter settings.
* **Movement rather than spelling.** A slot that cycles through `@`, `A`, `B` and `C` is a working timer, a slot that freezes shows that a part of the music has stopped and a slot that flashes between normal and inverted colours shows an on/off switch flipping.
* **Slow-motion inspection.** In Wizball, Arkanoid and Game Over, pressing the `*` key slows the music to a crawl so each symbol change can be watched one step at a time.

A short glossary for the sections below:

* **6502 / 6510.** The processor family in the Commodore 64.
* **Assembly language.** Human-readable text that maps almost one-to-one to processor instructions.
* **Register.** A memory address that controls hardware. `$D418` is the SID's master volume register. The `$` means the number is hexadecimal.
* **Raster.** The beam that draws the television picture line by line. The VIC-II is the video chip that tracks it.
* **PAL and NTSC.** The European and North American television standards. PAL runs at 50 frames a second and NTSC at about 60.

---

## 4. Galway's techniques in detail

### Four updates per frame (200Hz)

In `wizball.asm`, the routine `DREFRESH` (lines 608 to 624) waits for the video chip's raster line counter to reach a set line, runs the music update, then waits for the next line. It does this four times per frame, at lines 32, 110, 188 and 266. That is 200 updates a second on a PAL machine.

```assembly
DREFRESH       LDA #32
               JSR WAITCLOCK00
               JSR REFRESH
               JSR RefScreen1
REF2           LDA #110
               JSR WAITCLOCK00
               JSR REFRESH
               JSR RefScreen2
```

The listing shows the first two of the four steps. The waiting happens in `WAITCLOCK00` and `WAITCLOCK80`, which compare `$D012` with the target line. Line 266 is reached by waiting for line 10 with the high bit of `$D011` set. Whitespace in all listings is condensed.

Tempo is set by a 16-bit speed value, `Refsp`. On every tick, `WAITCLOCKb` adds it to a running total, `CREFSP`. The music routine runs only when the high byte of the total changes:

```assembly
WAITCLOCKb     LDA Refsp
               ADC CREFSP
               STA CREFSP
               LDA CREFSP+1
               PHA
               ADC Refsp+1
               STA CREFSP+1
               PLA
               CMP CREFSP+1
               RTS
```

A value of `$0100` runs the music on every tick, `$0080` on every second tick and `$0040` on every fourth. The starting values differ by file:

* `wizball.asm` sets `refsp EQU $100` (line 3773).
* `arkanoid.asm` sets `refsp EQU $080`, commented "Opening Sequence (100Hz P.A.L.)".
* `gameover.asm` sets `refsp EQU $0040`.

Wizball and the non-drum Game Over routines share the same `DREFRESH` raster lines (32, 110, 188 and 266). Only Arkanoid uses a different set (57, 117, 172 and 237), which stays below line 263 and therefore works on both PAL and NTSC frames. In Wizball, Arkanoid and Game Over, the asterisk key sets `Refsp` to 1, which slows the music to a crawl for inspection.

### Drums from the volume register

The SID's master volume is the low four bits of `$D418`, giving 16 levels. Writing new values to it at audio rates turns the volume control into a crude 4-bit digital-to-analogue converter. Galway used it two ways:

* **Calculated drums in `arkadrum.asm`.** Drum routines such as `HIHAT` (line 138 onward) compute each value with arithmetic, adding a constant to a running total and masking it to four bits (`AND #15`), then write the result to `$D418`. The routine `PLEY` starts whichever drum the score has requested.
* **Stored samples in `gameover.asm`.** The tables `ROCKBASS` and `ROCKSNARE` hold recorded sounds, two 4-bit values per byte. The playback loop shifts out the high four bits and writes them, then writes the low four bits after a few padding `NOP` instructions that keep the timing even.

### The Morse code in the Rambo loader

`rambload.asm` contains four `Code` commands that jump to machine-code routines in the middle of the score. `STARTMC` (line 885) begins the Morse section, `MCFC1` (line 888) and `MCFC2` (line 891) step the carrier down to follow the bass and `YNCREMENT` (line 953) transposes Voice 1 upward inside a 64-step loop. `STARTMC` (line 1232) points the music driver at a different routine, `MCREFR`:

```assembly
STARTMC        LDA #$A0:STA $D406
               LDX #$4B:STX $D400
               LDY #$22:STY $D401
               LDX #MCREFR
               LDY ^MCREFR
               STX MUS+1
               STY MUS+2
```

The excerpt stops before the lines that clear Voice 1's other registers. Voice 1's frequency starts at `$224B`, about 516Hz on PAL and 535Hz on NTSC. `MCFC1` and `MCFC2` later step the carrier down to `$1B38` (about 409Hz PAL, 425Hz NTSC) and `$19B1` (about 386Hz PAL, 401Hz NTSC).

`MCREFR` reads the table at `Secret` one letter at a time, looks up each letter's dots and dashes in `CodeTab` and switches Voice 1's gate on (control value 33) and off (32) for each. The table stores the names without spaces and spells:

BILL BARNA, DAVID COLLIER, MARTIN GALWAY, TONY POMFRET, STEVE WAHID

When the table ends, the routine restores the normal music driver.

### The border as a profiler

In 1987, developers had no performance profilers or debugging overlays. To measure how many clock cycles his music routines used, Galway turned the Commodore 64's video border into an oscilloscope.

The VIC-II video chip drew the television picture line by line from top to bottom (312 scanlines per frame on a European PAL display). Wizball disables interrupts with `SEI` (line 427) and calls `REFRESH` from the polled `DREFRESH` raster loop. At the start of the update, `REFRESH` increments the border colour register, `BDR` (`$D020`), turning the border white. At the end of the update, it decrements the register back to black:

```assembly
REFRESH        PHP
               INC ClkAdd
               PLP
               BEQ xit
               INC BDR
               JSR FILTER
               ; ... (Voice routines MUSIC0..2 and SOUND0..2)
xit            DEC BDR
               RTS
```

While the processor computed music tables and updated SID registers, the television electron beam kept sweeping downwards. Turning the border white at entry and black at exit painted a horizontal stripe across the border, whose height in scanlines showed exactly how much processor time the music used per frame.

If the white bar grew too tall, the music was stealing too many cycles from game graphics and sprite routines.

The WebAssembly emulator (`src/wasm/c64_engine.c`) reproduces this by recording the active border colour for each of the 312 scanlines into a buffer whenever code writes to `$D020`. The web canvas draws visible scanlines 20 to 291 from that PAL buffer, so Galway's debug raster bars flicker and resize in real time as they did on his workbench monitor in 1987.

In the same file, `DREFCOLOUR EQU 15` in `wizball.asm` (line 418) temporarily turns the border light grey while copying debug telemetry (voice pointers, clocks and filter values) into screen memory at `$0400`. The Arkanoid and Game Over files set `DREFCOLOUR` to 0.

### A bytecode score

Each voice has a 16-bit pointer (`PC0`, `PC1`, `PC2`) into its own score. Values from `$C0` (`COM`) upward are commands, dispatched through the jump tables `vt0`, `vt1` and `vt2`. Lower values are notes, with `$5F` (`Rest`) as a rest. The commands, defined as offsets from `COM` in `wizball.asm`, include:

* `Call` and `Ret` for reusable phrases.
* `For` and `Next` for loops.
* `Filter` for the SID filter.
* `Code` for a jump to arbitrary machine code, as the Morse routine uses.
* Others include `FLoad`, `Freq`, `Transp` and `Master`.

---

### Community analysis: toolchains and modern reassembly

When Galway released the source files in April 2026, a [Hacker News discussion](https://news.ycombinator.com/item?id=47900398) examined the history, toolchains and preservation hurdles behind the code:

* **Cross-development on host machines.** For most 1986 and 1987 projects, Ocean developers assembled code on dedicated host machines, primarily the Tatung Einstein or early MS-DOS PCs, running proprietary cross-assemblers and piping binaries over a cable to test on the C64. The November 1985 `rambload.asm` loader is the exception: Galway developed it natively on a C64 with Zeus 64 Assembler. Host development stopped code loss whenever an experimental routine crashed the machine.
* **Proprietary assembler directives.** Galway's source used in-house Ocean assembler syntax, including directives such as `ORG`, `DSP`, `DFS`, `ADD` (which combined `CLC` and `ADC`), `SUB` (combining `SEC` and `SBC`) and caret notation (`^`) for high bytes.
* **Modern reassembly hurdles.** Developers attempting to assemble Galway's original files found that modern open-source 6502 toolchains (such as `acme`, `xa65` or `ca65`) rejected Ocean's custom directives. Compiling Galway's raw source required syntax translation or a dedicated assembler written for Ocean's 1980s dialect.
* **Early browser experiments.** Within hours of the release, readers used large language models to transcribe Galway's custom bytecode tables and build experimental JavaScript and Web Audio players.
* **Legal provenance.** Commenters praised Galway for securing a clean rights recovery from Infogrames and publishing the work under GPL-3.0, avoiding the corporate archive limbo typical of vintage commercial games.

---

## 5. How the player works

### Assembler (`src/ocean_assembler.js`)

A JavaScript assembler reads Galway's `.asm` files. It implements the directives in `ocean_assembler_directives.txt`: `ORG`, `ENT`, `DFS`, `DFB`, `DFW`, `DFL`, `DFH`, `DFM`, `DSP`, `DFC`, `ADD`, `SUB` and `EQU`, plus the expression operators `MOD`, `OR`, `XOR`, `DIV`, `AND`, `#` and `^`. It resolves labels in three passes and produces a memory image plus a map from addresses to source lines, which the source viewer uses.

### Emulator (`src/wasm/c64_engine.c`)

The emulator is written in C and compiled to WebAssembly, a compact binary format that browsers run at near-native speed. The file is about 25KB. It contains:

* A 6510 processor that counts cycles for each instruction.
* A VIC-II raster counter, at 63 cycles per line (PAL) or 65 (NTSC), so the raster waits above behave as they did on the machine.
* A SID with three oscillators, envelope generators, a noise source, the `$D418` volume channel and a filter.

The filter is a 2x-oversampled Chamberlin state-variable design. The output stage has a high-pass at about 15Hz, modelled on the capacitor that blocks direct current on a real machine's audio output and a soft saturation curve (`soft_saturate`) in place of hard clipping.

### Boot Sequence and Boot Handoff (`src/boot_sequence.js`, `src/boot_handoff.js`)

The Boot Sequence mounts before the WASM engine and source files finish downloading, using a static boot-pending state in the HTML to hide the workbench from first paint. `src/boot_sequence.js` steps through power-on, BASIC, typing, PRESS PLAY, tape load, READY and collapse while the Workbench View skips rendering.

The PRESS PLAY gate is the user gesture that unlocks browser audio through **Audio Lifecycle**, while **Tape Loading Sound** (`src/tape_loading_sound.js`) subscribes directly to Audio Lifecycle readiness and disarms immediately on `stop()`.

**Boot Handoff** (`src/boot_handoff.js`) coordinates gate activation, Web Worker assembly prewarm, Player Engine audio preparation, cancellable first-frame readiness (`waitBeforeFade`) and initial **Load Target** playback. Normal completion starts audio, clears the boot-pending state and fades the overlay over 2.4 seconds, while `?skipBoot=1` and reduced motion reveal the workbench immediately and start paused.

### Engine core (`src/engine_core.js`)

The Engine Core owns the WebAssembly emulator, the Loader Adapters, audio rendering and the Telemetry Snapshot. The main thread sends it ordered messages to initialise the sample rate, load a track from assembled bytecode, play, pause, change hardware options, inject a key or request telemetry.

A Track Load freezes the emulator clock and emits silence until the Loader Adapter finishes, so the tune starts at frame 0. Commands that arrive during a load wait in a queue and apply in order afterwards, and the same core interface runs in-thread for tests and inside the AudioWorklet for live audio.

### Browser audio (`src/audio_lifecycle.js`, `src/player_engine.js`)

**Audio Lifecycle** (`src/audio_lifecycle.js`) owns the single active Web Audio context for the session. It handles constructor option fallback, sets `navigator.audioSession.type`, attaches one capture-phase document gesture listener set that auto-detaches when running (and re-arms if a replaced context opens suspended), notifies subscribers and replaces the context on Audio mode switches.

**Player Engine** (`src/player_engine.js`) consumes Audio Lifecycle, keeps the assembler and Source Index on the main thread, compiles `c64_engine.wasm` once and sends assembled bytecode and symbols to the Engine Core over the worklet `MessagePort`. On phones, Audio Lifecycle unlocks audio on the first gesture and prepares the worklet immediately, while the worklet queues commands until its Engine Core is ready and picks up the hardware sample rate (44.1kHz or 48kHz) without resetting loaded C64 RAM.

Reusable telemetry buffers move hardware state back at a fixed 62.5Hz from a six-buffer pool, so the rendering loop never touches emulator internals directly. Diagnostics count late blocks (over the 2.67ms budget) separately from missed quanta, keep session peaks until reload and report audio sub-phase and main-thread frame costs beside the audio totals.

Audio mode is stored in `localStorage` under `galway2664.audioMode.v1`, and `?latency=interactive` or `?latency=playback` overrides it for one load without saving. Output delay (`out` in Stats for nerds) is separate from telemetry:

* **Chromium Playback.** Reported about 192ms output delay and played cleanly.
* **Chromium Interactive.** Reported about 16ms output delay and popped under load.
* **Firefox.** Discards `latencyHint` and reported about 11ms with pops by default; setting `media.cubeb_latency_mtg_frames=4096` in Beta or Nightly `about:config` switches Android's audio backend above its 4,000-frame deep-buffer threshold, raising output delay to about 190ms for clean playback (`2048` does not). Stable hides `about:config`, and `chrome://geckoview/content/config.xhtml` is unsupported.

All live readouts share the same telemetry snapshot, so the monitor, oscilloscopes, register readouts and source follow lead the sound by roughly the output delay. See [Audio delay and clean playback](https://github.com/charlesroper/C64_music/blob/main/docs/audio-latency.md), the [browser verification guide](https://github.com/charlesroper/C64_music/blob/main/docs/agents/browser-verification.md) and the [Firefox latencyHint research](https://github.com/charlesroper/C64_music/blob/main/docs/research/firefox-audiocontext-latencyhint.md).

### Interface

The workbench layout adapts to the screen size:

* **Desktop.** Three columns show the tunes and controls on the left, the live C64 monitor and oscilloscopes in the centre and the assembly source viewer on the right. Viewports shorter than 1200px keep the three columns and scroll vertically.
* **Laptop and tablet.** From 821px to 1200px wide, the monitor and tune controls sit side by side and the assembly source spans the full width below.
* **Mobile.** Narrow screens stack into one column with four tabs: **All panels**, **Monitor**, **Tunes** and **Source**.
* **Voice chip states.** The `V1`, `V2`, `V3` and `DRM` chips track four states: grey dot when disabled, coloured dot when unselected, neutral border when selected and voice-coloured border when following. Selecting an unselected chip starts following; selecting the active chip toggles following while keeping **Follow voice** synchronised.
* **Adaptive source viewer.** Assembly tracking uses `requestAnimationFrame` interpolation tailored to step distance: up to 120px eases over 90ms, 121px to 500px eases over 130ms and larger jumps pre-position near the target and ease the final 40 pixels over 70ms. Touch or mouse scrolling cancels active transitions at once.
* **Character display and logo.** Screen memory at `$0400` and the Galway 2664 header logo render with authentic 8x8 glyphs for all 256 PETSCII characters (`src/c64_charset.js`), supporting uppercase and lowercase text. The white logo sparkles through Commodore 64 palette colours 1.2 seconds after boot, on click and every 10 seconds.

---

## 6. In Galway's words

These are exact quotations from the source files.

From `ocean_assembler_directives.txt`, on `DFM`:

> "This is where you would put text into your program like 'Hello Mum' or 'I Love Gary Bracey.' Or something more useful & relevant to your program lol."

On `ADD`:

> "Packages a CLC with an ADC to save you some typing"

On `DFS` with a fill value, he describes `$DD` as:

> "a common random/magic number I used which would not crop up as a result of code running... so I could assume it was untouched RAM"

From `wizball.asm`, the comment beside the memory budget (line 3768):

> "I've currently got 7.5K to play with"

And the comment that closes the file (line 3775):

> "This is the end of the source file... (or is it?)"

The header of `gameover.asm` reads:

> "Design, code, music & arrangements by Martin Galway"

---

## 7. How it was made and tested

Martin Galway uploaded his original assembly files to GitHub in April and May 2026. In October 2026, Charles Roper forked the repository to build this player. It was built by vibe coding with Gemini 4 Argon and 3.8 Flash in Google Antigravity CLI and DeepSeek v4.1 Flash in OpenCode, with Roper listening, testing on a phone and directing changes. The assembler, emulator and interface were written that way. Errors are likely and corrections are welcome.

`npm test` runs the built-in Node.js test suite on Node.js 26+ across all 13 `tests/*.test.mjs` files with zero external dependencies. Unit and seam suites verify the WebAssembly 6510/SID pitch accuracy across all 73 tracks, Engine Core message ordering and Morse decoding, in-thread and AudioWorklet telemetry pooling, Audio Lifecycle gesture unlock and mode replacement, Boot Sequence and Boot Handoff permutations, Workbench View rendering and idle throttling, CSS module architecture and repository integrity rules. See [Run the test suite](https://github.com/charlesroper/C64_music/blob/main/README.md#run-the-test-suite) for the per-file inventory.

Headless WebKit and Chromium 153 under PRoot verify the real browser `AudioWorklet`, help popover and responsive layout gates, while a manual listen on a real mobile browser provides the final audio check. These checks show that the player behaves consistently. They do not prove it is identical to a real Commodore 64.

---

## 8. Development log

The chronological commit-by-commit build history now lives in [DEVLOG.md](https://github.com/charlesroper/C64_music/blob/main/DEVLOG.md).
