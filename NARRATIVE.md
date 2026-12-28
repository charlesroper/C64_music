# Galway 2664: the code behind the music

[This repository](https://github.com/charlesroper/C64_music) | [Live player](https://charlesroper.github.io/C64_music/) | [Jump to Act 2: going deeper](#going-deeper) | [Martin Galway's source](https://github.com/MartinGalway/C64_music) | [Development log](https://github.com/charlesroper/C64_music/blob/main/DEVLOG.md)

---

## Act 1: five tricks inside a 1980s sound chip

### Why does this site run 1987 code instead of playing an MP3?

In April and May 2026, Martin Galway put the source code for his Commodore 64 game music on GitHub. For nearly 40 years, those tracks survived as recordings or opaque binary files pulled from old game disks. Now you can read the actual instructions he typed for Ocean Software between 1985 and 1987.

Galway 2664 does not stream a recording of those tunes. Every time you press play, your web browser compiles Galway's original program into machine code and runs it live on a software model of a Commodore 64. The notes, volume swells and flickering screen symbols are calculated in real time, straight from his 1980s text files.

The archive holds the music and sound effects for Wizball, Arkanoid, Rambo: First Blood Part II, Green Beret and Game Over, plus Galway's notes on the custom assembler Ocean used to build them. The name "Galway 2664" nods to the 2026 release year and the Commodore 64, echoing four-digit chip numbers of the era.

![Blue Commodore 64 BASIC startup screen reading 64K RAM SYSTEM 38911 BASIC BYTES FREE, READY., LOAD"" and PRESS PLAY ON TAPE, surrounded by a lighter blue scanline border.](assets/screenshots/boot-press-play-gate.webp)

*The opening screen borrows the familiar cassette prompt of a real 1980s home computer to unlock browser audio before loading Wizball.*

You do not need any background in vintage computers, programming or electronics to follow Act 1. If you want the register addresses, assembly listings and emulator plumbing afterwards, [jump straight to Act 2](#going-deeper).

---

### How did a home computer sound this good?

The Commodore 64 came with a sound chip called the SID. It offered three musical voices, a simple filter and a master volume control. Unlike modern computers, it had no way to play recorded sound files. Worse, the music program had to share one modest processor with the whole video game: graphics, enemies, collision checks and joystick input all fought for the same slice of time.

Galway treated those limits like a set of puzzles. Across the five games in this archive, his source code keeps pulling off five practical tricks:

* **Faster timing:** a European television redraws its picture 50 times a second, so most game music updated at that pace. In Wizball, Galway ran his music engine four times per television frame, giving him 200 updates a second for razor-sharp note changes and shimmering chords.
* **Drums from a volume knob:** because the sound chip could not play recordings, Galway turned its master volume knob up and down thousands of times a second. Rapid volume flickers fool the human ear into hearing crisp hi-hats, snares and kick drums.
* **A hidden message:** while the Rambo cassette loader played its tune, the music secretly tapped out the development team's names in morse code using a single square-wave beep.
* **A stopwatch made of paint:** with no modern profiling tools to measure how much processor time his music consumed, Galway told the computer to paint the television screen border white while his music code ran and black when it finished. A thicker white stripe meant slower code.
* **A tiny score language:** instead of storing every note in a song one after another, each voice read a compact stream of commands, loops and reusable phrases. That kept an entire soundtrack small enough to squeeze into spare corners of a 64KB machine.

![Four oscilloscope cards during Wizball playback: cyan, pink and amber pulse waveforms for Voice 1, Voice 2 and Voice 3 alongside a green low-pass filter curve and output trace.](assets/screenshots/oscilloscopes-panel.webp)

*Three simple musical voices and one shared filter drive the entire soundtrack; each card draws its live sound wave as the tune plays.*

Beneath those waveforms sits the **SID Register Strip**, a live view of the 25 control slots (called registers) built into the C64's sound chip. Each slot holds one byte of data, written as a two-character hexadecimal number from `00` to `FF` (0 to 255 in everyday decimal).

* **Voices 1 to 3 (`V1`, `V2`, `V3`):** each voice gets seven slots in a row. Together they set the note's pitch (two slots), the shape of its pulse wave (two slots), the switch that picks the wave shape and turns the note on or off (one slot) and how quickly the note rises, fades and lets go (two slots).
* **Filter and drums (`FLT`):** the final four slots steer the shared tone filter (two slots for cutoff frequency, one for resonance and which voices pass through it) plus a final slot holding the filter mode and master volume. That last slot is the volume knob Galway flickered thousands of times a second to fake drums.

![Stacked mobile view of the SID Register Strip showing four colour-coded rows: seven cyan cells for V1, seven pink cells for V2, seven amber cells for V3 and four green cells for FILTER + DRUMS (FLT), each holding a two-character hexadecimal byte.](assets/screenshots/sid-register-strip-mobile.webp)

*Every flickering pair of characters is one tiny dial on the 1980s sound chip: seven per voice, plus four for the shared filter and master volume.*

---

### Why does the monitor look like a crash?

Open the player and the centre panel looks alarming: a black box full of jittering letters, blocks and punctuation marks, flanked by flashing grey-and-white stripes. It looks like a computer failing in real time.

In fact, you are looking directly at Martin Galway's own workbench screen. A Commodore 64 text display holds 25 rows of 40 characters: 1,000 slots in total. Each slot stores a single number from 0 to 255, and the video chip turns that number into a symbol on screen.

While the music plays, Galway's program tracks hundreds of fast-moving values: note timers, volume levels, pitch bends and song positions. Converting 200 numbers into tidy decimal digits 50 times a second would have been too slow, and multi-digit readouts would not have fitted on one screen. So Galway copied each raw number straight into a screen slot.

![Live C64 text monitor filled with shifting white and grey glyphs, bright horizontal white raster stripes across the top, bottom and sides, and overlaid blue guide tags naming Row 0 through Row 24 plus an amber speed indicator.](assets/screenshots/c64-monitor-hud-guide.webp)

*Turning on the HUD row guide maps Galway's cryptic grid of moving symbols back to the timers, voice blocks and filter settings underneath.*

Reading the screen takes a small shift in habit. A slot cycling from `A` to `B` to `C` is a healthy timer ticking forward. A frozen slot means a voice has stopped. A symbol flashing between light-on-dark and dark-on-light is an on/off switch flipping. Across Wizball, Galway kept a fixed layout:

* **Row 0:** main timers and song positions, with a readable speed number and three `Y`/`N` voice flags at the top right.
* **Rows 3, 6 and 9:** instrument settings for voices 1, 2 and 3.
* **Rows 15, 17 and 19:** live playback state for voices 1, 2 and 3.
* **Rows 12 and 21:** sound filter presets and live cutoff values.

When something looked wrong in 1987, Galway did not stare at a blur. In Wizball, Arkanoid and Game Over, pressing the `*` key slows the music down to a crawl so every shifting symbol can be watched one step at a time.

---

### In Martin Galway's own words

The nicest surprise in these files is not just the music. It is the dry British humour tucked into the margins of 40-year-old source code and comments.

In his 14 April 2026 release note, Galway explained why he freed the archive:

> Music source files from 1980's Commodore 64 games
>
> So that folks can read through, analyse & understand the music players and how I went about doing my work. Feel free to re-assemble, modify & generate new music. Please credit the original author of this work, Martin Galway. I am the current copyright owner in all this music & programming code, but was not the owner at the time it was created in the 1980's. I acquired the rights from Infogrames later. "Wizball" used the "1st Generation" player, whose design had been in use since 1984 thu about mid-1987. The 2nd Generation player was first used on "Athena" - written for that game, in fact - and later on games like Times Of Lore and Insects In Space
>
> -Martin Galway April 14th 2026

The quotations below appear word for word in the original source files.

From `ocean_assembler_directives.txt`, explaining the `DFM` text directive:

> "This is where you would put text into your program like 'Hello Mum' or 'I Love Gary Bracey.' Or something more useful & relevant to your program lol."

On Ocean's `ADD` shorthand:

> "Packages a CLC with an ADC to save you some typing"

On filling unused memory with the placeholder byte 221 (`$DD` in hexadecimal) using the `DFS` reserve-space directive:

> "a common random/magic number I used which would not crop up as a result of code running... so I could assume it was untouched RAM"

From `wizball.asm`, noting the remaining room in memory (line 3768):

> "I've currently got 7.5K to play with"

And the closing line of `wizball.asm` (line 3775):

> "This is the end of the source file... (or is it?)"

And the credit at the top of `gameover.asm`:

> "Design, code, music & arrangements by Martin Galway"

---

## Going deeper

Up to here, everything works on plain English and intuition. Act 2 opens the bonnet for retro-computing enthusiasts and curious programmers: exact MOS 6510/6502 assembly excerpts, SID register addresses (`$` marks hexadecimal), raster line numbers and the WebAssembly pipeline that keeps the music running inside your browser.

---

## Act 2: inside the drivers and the emulator

### How do the music routines keep time at 200Hz?

The Commodore 64 ran on two television standards: European PAL (50 frames a second, 312 scanlines per frame, 985.2kHz CPU clock) and North American NTSC (about 60 frames a second, 263 scanlines). Rather than relying on a single once-per-frame interrupt, `wizball.asm` polls the VIC-II video chip's raster line counter (`$D012` and the high bit of `$D011`) four times during every PAL frame.

In `wizball.asm`, the routine `DREFRESH` (lines 608 to 624) waits for lines 32, 110, 188 and 266, calling `REFRESH` and updating the `$0400` screen memory at each stop. Four stops per 50Hz frame gives a steady 200Hz heartbeat.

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

Tempo lives inside a 16-bit fractional accumulator: on every tick, `WAITCLOCKb` adds the speed constant `Refsp` to a running total `CREFSP`. The driver advances a musical step only when the high byte carries over.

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

| Source file | Default `Refsp` | Effective rate (PAL) | `DREFRESH` raster lines |
| --- | --- | --- | --- |
| `wizball.asm` | `$100` (line 3773) | 200Hz | 32, 110, 188, 266 |
| `arkanoid.asm` | `$080` ("100Hz P.A.L.") | 100Hz | 57, 117, 172, 237 |
| `gameover.asm` | `$0040` | 50Hz | 32, 110, 188, 266 |

> [!NOTE]
> Line 266 of `wizball.asm` waits for line 10 with the high bit of `$D011` set. On a 263-line NTSC television, that wait wraps past the end of the frame and runs roughly 20% faster and unevenly, while the PAL frequency table nudges pitch up by about 4%. Only `arkanoid.asm` stays below line 263 on all four ticks.

---

### How do you make drums out of a volume register?

The SID's master volume lives in the bottom four bits of register `$D418`, offering 16 loudness levels from 0 to 15. Writing new levels to `$D418` fast enough turns the volume control into a crude 4-bit digital-to-analogue converter (DAC).

Galway built two completely different drum engines around that single register:

* **Calculated percussion (`arkadrum.asm`):** routines such as `HIHAT` (line 138 onward) generate each sample on the fly using integer arithmetic, adding a constant to a running accumulator, masking it down to four bits with `AND #15` and writing straight to `$D418`.
* **Stored 4-bit samples (`gameover.asm`):** the tables `ROCKBASS` and `ROCKSNARE` pack two 4-bit drum samples into every byte. The interrupt loop shifts out the upper nibble, writes it to `$D418`, burns a few padding `NOP` cycles to keep pitch even and writes the lower nibble.

In the player, the **Drum boost (`$D418`)** slider scales those 4-bit writes from 0.0x (silent) up to 2.5x (default 1.3x), making the percussion audible over louder chords on modern speakers without distorting the rest of the mix.

---

### How does Rambo hide morse code inside its loader?

`rambload.asm` slips four `Code` commands straight into its score data, allowing the music to jump directly into custom 6502 machine code mid-tune. `STARTMC` (line 885) kicks off the transmission, `MCFC1` (line 888) and `MCFC2` (line 891) step the carrier pitch down to follow the bass line and `YNCREMENT` (line 953) transposes voice 1 upward in a 64-step loop.

```assembly
STARTMC        LDA #$A0:STA $D406
               LDX #$4B:STX $D400
               LDY #$22:STY $D401
               LDX #MCREFR
               LDY ^MCREFR
               STX MUS+1
               STY MUS+2
```

![Rambo loader monitor showing the decoded team credits BILL BARNA, DAVID COLLIER, MARTIN GALWAY, TONY POMFRET and STEVE WAHID above a green status banner reading SECRET MORSE TRANSMITTER ACTIVE (STARTMC / $D400-$D401) and CHAR 22/54: 'M'.](assets/screenshots/rambo-morse-banner.webp)

*The morse banner decodes Galway's hidden team roll call letter by letter as `MCREFR` toggles voice 1 on and off.*

<details>
<summary>Inspect the `MCREFR` state machine and carrier frequencies</summary>

The excerpt stops before `STARTMC` (line 1232) clears voice 1's remaining registers. Voice 1 starts at `$224B` (about 516Hz on PAL, 535Hz on NTSC), then `MCFC1` and `MCFC2` step the carrier down to `$1B38` (409Hz PAL, 425Hz NTSC) and `$19B1` (386Hz PAL, 401Hz NTSC).

`MCREFR` walks the table at `Secret` one byte per character, stored as `2*letter`, so the pointer `MWK` counts characters while tracking the next letter. It looks up each letter's dots and dashes in `CodeTab` and toggles voice 1's gate register between 33 (on) and 32 (off). When `READ` hits the terminator, `MCREFR` restores `MUS` back to `REFRESH` and `MWK` equals the full 54-character message:

`BILL BARNA, DAVID COLLIER, MARTIN GALWAY, TONY POMFRET, STEVE WAHID`

</details>

---

### How does the border turn into a performance profiler?

In 1987, the Commodore 64 had no software profiler. Galway measured CPU budget by writing to the border colour register `BDR` (`$D020`). In `wizball.asm`, `REFRESH` disables interrupts with `SEI` (line 427), increments `$D020` to turn the border white on entry and decrements it back to black on exit:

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

Because the electron beam keeps sweeping down the 312 PAL scanlines while the CPU computes music tables, the height of that white horizontal bar measures the exact cycle cost of each frame. In the same file, `DREFCOLOUR EQU 15` (line 418) paints the border light grey while copying debug telemetry into `$0400` (Arkanoid and Game Over set `DREFCOLOUR` to 0).

Our WebAssembly core captures the active border colour at each of the 312 scanlines whenever code writes to `$D020`, and the monitor renders visible lines 20 to 291. Those jittering stripes are accurate cycle-cost bars, behaving as they did on Galway's CRT in 1987.

---

### How is the score encoded, and why won't modern assemblers touch it?

Every voice holds a 16-bit pointer (`PC0`, `PC1`, `PC2`) into a compact bytecode stream. Bytes from `$C0` (`COM`) upward are commands dispatched through jump tables (`vt0`, `vt1` and `vt2`): `Call` and `Ret` reuse phrases, `For` and `Next` loop sections, `Filter` updates the SID filter, `Code` escapes to raw machine code and commands such as `FLoad`, `Freq`, `Transp` and `Master` shape phrasing. Lower bytes are notes, with `$5F` (`Rest`) marking silence.

When the source files landed in April 2026, a [Hacker News thread](https://news.ycombinator.com/item?id=47900398) highlighted why modern 6502 assemblers such as `acme`, `xa65` and `ca65` rejected them out of the box. Galway wrote most of the 1986 and 1987 files on dedicated host machines (primarily the Tatung Einstein or early MS-DOS PCs) using Ocean Software's proprietary cross-assembler, piping binaries over a cable to the C64. Only the November 1985 `rambload.asm` loader was written natively on a C64 with Zeus 64 Assembler.

Ocean's dialect introduces custom directives (`ORG`, `DSP`, `DFS`, `ADD` combining `CLC` and `ADC`, `SUB` combining `SEC` and `SBC`) and caret syntax (`^`) for high bytes. Commenters also noted the unusual legal clarity: Galway recovered the rights from Infogrames and released the archive under GPL-3.0.

---

### How does the browser workbench emulate the whole machine?

Galway 2664 runs as a zero-build static web app. Everything from compiling the assembly source to synthesising the audio happens inside your browser:

1. **Ocean cross-assembler (`src/ocean_assembler.js`):** reads Galway's original `.asm` text directly, implementing every directive in `ocean_assembler_directives.txt` (`ORG`, `ENT`, `DFS`, `DFB`, `DFW`, `DFL`, `DFH`, `DFM`, `DSP`, `DFC`, `ADD`, `SUB` and `EQU`) plus the operators `MOD`, `OR`, `XOR`, `DIV`, `AND`, `#` and `^`. Three passes resolve labels into a 64KB memory image and an address-to-line map.
2. **Source Index (`src/source_index.js`):** binds the assembled line map to the **Source Viewer** so each active voice (`V1`, `V2`, `V3` and `DRM`) highlights the exact instruction running right now.
3. **WebAssembly 6510/VIC-II/SID core (`src/wasm/c64_engine.c`):** about 25KB of freestanding C compiled to WebAssembly. It emulates cycle-counted MOS 6510 instructions, the VIC-II raster counter (63 cycles per line on PAL, 65 on NTSC) and a SID model with three oscillators, envelopes, noise, `$D418` DAC output and a 2x-oversampled Chamberlin state-variable filter. A 15Hz high-pass stage mirrors the motherboard output capacitor, and a cubic `soft_saturate` curve replaces hard clipping.

![Source viewer displaying gameover.asm with Follow voice checked, voice chip V1 selected in cyan and line 1956 highlighted inside the TITLE0 loop.](assets/screenshots/source-viewer-live.webp)

*Because the assembler records the exact source line for every byte it emits, the workbench follows Galway's loops live as the music plays.*

<details>
<summary>Deep dive: Engine Core, AudioWorklet, Boot Handoff and latency</summary>

The **Engine Core** (`src/engine_core.js`) wraps the WebAssembly emulator, six game-specific **Loader Adapters**, audio rendering and **Telemetry Snapshots** behind an ordered message interface. During a **Track Load**, the clock freezes and emits silence until the **Loader Adapter** finishes, guaranteeing every tune starts cleanly at frame 0. The same core runs inside the browser `AudioWorkletProcessor` (`src/audio_worklet.js`) for live audio and in-thread for automated Node.js tests.

**Audio Lifecycle** (`src/audio_lifecycle.js`) owns the single active `AudioContext`, managing capture-phase gesture unlock, `navigator.audioSession.type` and clean replacement when switching between **Playback Mode** and **Interactive Mode**. **Player Engine** (`src/player_engine.js`) keeps assembling on the main thread, compiles `c64_engine.wasm` once, prewarms assemblies in a Web Worker and exchanges six pooled transferable `ArrayBuffer` telemetry snapshots at a fixed 62.5Hz.

The **Boot Sequence** (`src/boot_sequence.js`) stays visible from first paint using a static boot-pending flag so browsers never flash the unstyled workbench. Clicking the **Press Play Gate** unlocks **Audio Lifecycle**, arms tape loading audio (`src/tape_loading_sound.js`) and hands off through **Boot Handoff** (`src/boot_handoff.js`) once first-frame telemetry is ready, fading over 2.4 seconds. `?skipBoot=1` and reduced motion reveal the workbench immediately and start paused.

</details>

> [!TIP]
> **Audio latency trade-off:** **Playback Mode** (the default, stored in `localStorage` under `galway2664.audioMode.v1`) waits about 192ms on Chromium for glitch-free audio. Opt-in **Interactive Mode** (or `?latency=interactive` for a single load) drops delay to about 16ms but can crackle under load. Firefox ignores `latencyHint` and defaults to about 11ms; setting `media.cubeb_latency_mtg_frames=4096` in Beta or Nightly `about:config` switches Android to its deep-buffer path (~190ms). Read the full [audio delay guide](https://github.com/charlesroper/C64_music/blob/main/docs/audio-latency.md) or [Firefox latencyHint research](https://github.com/charlesroper/C64_music/blob/main/docs/research/firefox-audiocontext-latencyhint.md).

> [!IMPORTANT]
> **Source viewer responsiveness:** scrolling follows the active line with `requestAnimationFrame` easing (90ms up to 120px, 130ms for 121px to 500px and pre-positioning plus a 70ms ease across the final 40 pixels for larger jumps). Touch or mouse scrolling cancels transitions immediately.

---

### Epilogue: how this workbench was built

In October 2026, Charles Roper forked Martin Galway's repository to build Galway 2664. The assembler, emulator and interface were built with Google's new Gemini 4 models and DeepSeek v4.1 Flash in Antigravity and OpenCode, with Roper listening, testing on a phone and steering every decision.

Because the project was built that way, errors are likely and corrections are welcome. Every commit-linked milestone sits in [DEVLOG.md](https://github.com/charlesroper/C64_music/blob/main/DEVLOG.md), and the full automated test suite, browser verification matrix and release procedures live in [CONTRIBUTING.md](https://github.com/charlesroper/C64_music/blob/main/CONTRIBUTING.md). Headless WebKit and Chromium 153 check the `AudioWorklet`, help popovers and responsive layout; a real phone speaker remains the final audio test. Those checks show the player behaves consistently. They do not prove it is identical to a real Commodore 64.
