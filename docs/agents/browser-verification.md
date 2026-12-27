# Browser Verification

How to check the workbench in a browser on this development machine. The machine is Debian under PRoot on Android, so browser support depends on the engine build, not only on the app.

This page is the single source of truth. [README.md](../../README.md), [NARRATIVE.md](../../NARRATIVE.md) and the ADRs point here instead of repeating the matrix. The [audio latency guide](../audio-latency.md) explains the listener-facing trade-off, and the [Firefox latencyHint research](../research/firefox-audiocontext-latencyhint.md) records the source links.

## Host profiles

This page records the Termux plus PRoot Android host. The `/sdcard` paths and the Chromium 153 revision belong to that host, not to the project. On another host, use the platform Playwright cache, set `CHROME_PATH` when a specific Chromium is required, and write screenshots to the directory the user names or the OS temporary directory. Keep device paths in the machine's global agent config, never in the repository.

## Engine matrix

Tested on 6 November 2026 with Playwright 1.65.0 and 1.63.0.

| Engine | Build | Boot and DOM | Worklet module | Worklet `process()` ticks | AudioContext |
| --- | --- | --- | --- | --- | --- |
| WebKit | 27.2 | yes | yes | yes | running |
| Chromium | 153.0.8010.12, revision 1243 | yes | yes | yes | running |
| Chromium | 156.0.8078.4, revision 1248 | no, SIGTRAP | no | no | dead |
| Chromium | 158.0.8127.18, revision 1254 | no, SIGTRAP | no | no | dead |
| Firefox | 159.0 | yes | yes | no | suspended |

The worklet probes loaded an HTTP module, a blob URL, and a data URL. All three loaded in WebKit, Chromium 153, and Firefox. WebKit and Chromium 153 then ran about 500 `process()` calls in 1.5 seconds. Firefox created the node but never ran it because the context stayed suspended.

No engine produces audible output here. The sandbox has no audio device. A real phone remains the final audio gate.

## Install

`playwright-core` is a pinned dev dependency. It provides the engine API and executable paths but never downloads browsers during `npm ci`. Ad-hoc browser scripts must import `playwright-core` (never `playwright`), `resolveBrowserEngine` from `scripts/browser_engines.mjs`, and `createStaticServer` / `waitForWorkbenchReady` from `scripts/browser_harness.mjs` instead of duplicating server boilerplate or hand-scanning browser caches:

```js
const { path: executablePath } = resolveBrowserEngine("chromium");
const browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
const context = await browser.newContext({ reducedMotion: "reduce" }); // skip CSS transitions for style checks
```

```bash
npm ci
npm run check:browsers
```

`check:browsers` prints each engine's revision, source, readiness and path. It exits non-zero with the install command and expected revision when one is missing. Resolution order is `CHROME_PATH`, `FIREFOX_PATH` or `WEBKIT_PATH`, then the standard Playwright cache, then a system Chromium. Set `PLAYWRIGHT_BROWSERS_PATH` when the cache lives elsewhere.

This host already holds Chromium 153 revision 1243, Firefox 1572 and WebKit 2388. Other hosts can install the Playwright engines with:

```bash
npx playwright-core install firefox webkit
```

Chromium 153 is host-specific because Playwright 1.65 ships Chromium 158, which crashes under PRoot. Put a working headless shell in `CHROME_PATH`. The release gate and any future browser script call the resolver, so they do not embed cache paths.

## Clean the browser cache

```bash
npm run clean:browsers
npm run clean:browsers -- --yes
```

The first command prints the keep and remove plan. The second deletes stale Playwright revisions and reports the space freed. Cleanup touches only known browser entries in the Playwright cache; unknown directories and symlinks are left alone.

## Contract

The checks below use the app's own browser contract. They do not depend on Playwright beyond launching a page.

1. Serve the repository over HTTP. Open it from `http://127.0.0.1:<port>/`, never from `file://`.
2. Wait for `document.body.dataset.workbenchReady === "true"`. Boot is complete when this attribute is set and `#play-label` is not `LOADING...`. Headless WebKit audio probes can read the live **Player Engine** handle from `window.__workbenchPlayer`.
3. For UI checks, assert against the mounted DOM. Track rows use `.tunesPanel-item`. Source rows use `.sourceViewer-line`. The C64 monitor is `#c64-monitor-canvas`.
4. For engine audio, call `player.pullAudioBlock(left, right)` with two `Float32Array` buffers. Playback must be active first. A valid track yields nonzero samples. A peak above 0.1 is the current sanity threshold.
5. For worklet checks, call `audioContext.audioWorklet.addModule(url)`, create an `AudioWorkletNode`, connect it through a near-silent gain to `destination`, and count `process()` ticks posted over the node port.
6. For the real app, the first tap starts the worklet. `player.getState().audioBackend` changes to `"worklet"` when the processor owns audio. `player.getTelemetry().frameCount` must advance while the page plays.
7. Open the top-right workbench menu and click Stats for Nerds to show process timing, late blocks, missed quanta, telemetry drops, context state, telemetry rate and latency. `lateQuanta` counts blocks over the 2.67ms quantum budget; `lateWindow` shows the current diagnostics window. Session peaks persist until reload. The overlay groups Context, Latency, Process, Deadlines, Telemetry and Events; each metric is one label/value unit, and the Process group includes audio sub-phase and main-thread frame peaks. Click `?` to expand plain-English descriptions for every group and every metric except Events, which reuses its group description. Confirm the Stats latency mode help has an **Audio delay help** link to the audio latency guide, the guide scrolls, closes back to compact mode, and does not overflow at phone widths. Add `?audioDebug=1` to open the same overlay on load. Audio Mode defaults to `PLAYBACK` for clean audio. Toggle it to `INTERACTIVE` for lower delay, or add `?latency=interactive` to override the stored choice for one load. Chromium playback is about 192ms and clean; Chromium interactive is about 16ms and can pop on low-end devices. Firefox ignores the hint, so `out` does not change. The choice is stored in `localStorage` under `galway2664.audioMode.v1`, and a URL override does not overwrite it. Confirm the SID chip and Audio Mode `?` help buttons are visible and their inline hint sentences stay hidden across desktop and mobile. Open the Audio Mode help and confirm **Firefox buffer setting** targets the Firefox section of the audio delay guide in a new tab. Confirm that the stored choice survives a reload, and that `?latency=interactive` changes the mode for that load only. Telemetry runs at a fixed 62.5Hz. The `30Hz` option and stop-snapshot debug flags are removed, and Stats always shows the rate.
8. For the Boot Sequence, load without `?skipBoot=1`. Confirm the full-screen power-on, exact BASIC screen, typed `LOAD""`, PRESS PLAY ON TAPE gate, tape loader, tape sound, `READY.`, CRT collapse and Wizball playback. The boot screen must be visible from first paint with no workbench flash. Normal completion starts audio and fades the boot overlay into the workbench over 2.4 seconds. The collapsed CRT must stay aligned with the monitor through the fade. Skip and reduced motion must hide the boot screen and reveal the workbench from first paint. Check the gate hint, skip path and reduced-motion path. Write Playwright screenshots to the directory the user names or the OS temporary directory; on this Android host that is `/sdcard/Download/tmp`.
9. Open the SID chip and Audio Mode help panels at 360px, 390px, 820px, 1280x600 and 1440x900. Confirm the phone view is a bottom sheet, the wider view anchors near the trigger and clamps to the viewport, opening one panel closes the other, and there is no horizontal overflow. Check the close icon, icon centring, the cleared trigger border after close, Tab, Enter or Space, the Audio delay link, Escape with focus return, outside tap and reduced motion. Run `npm run check:help-popovers` for the repeatable Chromium 153 matrix.

### Firefox audio buffer check

Firefox Beta and Nightly expose `about:config`. Stable hides the `about:config` name, but the same editor may open at `chrome://geckoview/content/config.xhtml`. That route is unsupported and can change between builds.

1. Open Firefox Beta or Nightly.
2. Open `about:config`.
3. Tap **+**.
4. Add `media.cubeb_latency_mtg_frames` as a **Number**.
5. Set the value to `4096`.
6. Force-stop Firefox and reopen it.
7. Open the app and Stats. Confirm `out` is around 190ms.
8. Play for two minutes and listen for pops.

A value of `2048` did not help on the test device. `out` stayed around 11ms and the pops remained. Android's audio backend switches to the deep-buffer path above 4,000 frames, so `2048` stays in low-latency mode and the buffer does not grow.

Firefox is adding `latencyHint` support in [Bug 2020377](https://bugzilla.mozilla.org/show_bug.cgi?id=2020377). It has not landed yet. The [research note](../research/firefox-audiocontext-latencyhint.md) records the source links.

Expected audio results:

| Browser and mode | `out` | Result |
| --- | --- | --- |
| Chromium playback | about 192ms | clean |
| Chromium interactive | about 16ms | pops |
| Firefox default | about 11ms | pops |
| Firefox, 2048-frame buffer | about 11ms | pops |
| Firefox, 4096-frame buffer | about 190ms | clean |

Measurements come from a Samsung Galaxy A16 using Firefox Nightly and Chromium 153. Results vary by device, Android version and browser build. See [Audio delay and clean playback](../audio-latency.md) for the plain-English explanation.

Minimal worklet probe:

```js
class Probe extends AudioWorkletProcessor {
  process() {
    this.port.postMessage("tick");
    return true;
  }
}
registerProcessor("probe", Probe);
```

## Release-only checks

`npm run check:help-popovers` and `npm run check:layout` are release gates, not CI jobs. `scripts/deploy.mjs` runs both before every push to `fork/main`. They stay out of `.github/workflows/checks.yml` for three reasons:

- It needs a real Chromium build with the Popover API. `scripts/check_help_popovers.mjs` launches a browser, drives DevTools over a websocket and navigates five viewports. The GitHub runner supplies whichever Chrome version the image carries that week.
- It asserts pixel geometry. The bottom-sheet tolerance is 14px and icon centring is 1px. Those numbers were tuned against this machine's fonts; a runner without JetBrains Mono and Inter falls back to different metrics.
- A release gate catches the regression when it matters and keeps per-push CI fast and deterministic. A flaky check that people learn to ignore is worse than no check.

Re-adding it to CI needs a pinned Chromium, `CHROME_PATH`, and font-independent tolerances. Until then, keep it in the deploy preflight. `tests/repo_rules.test.mjs` enforces that split.

## Engine guidance

- **WebKit**: use for full headless verification, including the worklet pipeline.
- **Chromium 153**: use when a Chromium result is required. The resolver prefers it; set `CHROME_PATH` on a host with a different build.
- **Firefox**: use for boot, DOM, layout, and track switching. Do not use it to judge audio thread behaviour.
- **Chromium 156 and later**: do not use in this sandbox until the SIGTRAP regression is fixed.

## Resource limits

The host has 3.4 GB of RAM. Run one browser at a time, and run `npm test` and Chromium gates (`npm run check:layout`, `npm run check:help-popovers`) sequentially rather than concurrently to avoid CPU contention flakes. Close each browser after its check. Firefox and Chromium both survive normal UI and worklet probes, but memory pressure can kill a run during long audio experiments.
