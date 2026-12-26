# Workbench View Boundary

Mount the workbench view behind one interface and separate asset loading from presentation.

## Context

Importing `src/app.js` previously triggered immediate side effects. The module executed `initWorkbench()` unconditionally at file evaluation time, executing network asset fetches, compiling WebAssembly, creating the audio player, and attaching DOM handlers across more than 100 elements. Automated UI test suites had to mock global network, window, and audio APIs before importing the file, and could not mount or test rendering without running a complete engine boot cycle.

## Decision

Extract presentation, telemetry visualization, and UI event listeners into `src/workbench_view.js` behind `createWorkbenchView({ document, root, player, assets, elements, onFirstInteraction })`. Move asset fetching, WebAssembly compilation, and player creation into `bootWorkbench` in `src/app.js`, and browser startup into `src/main.js`.

The workbench view exposes a focused interface:
- `renderSession(session)`: Updates catalogue selection, track metadata, and on-screen assembly source.
- `renderTelemetry(telemetry)`: Refreshes CRT monitor, voice scopes, register cells, and line follow highlights.
- `renderSource(sourceFile)`: Formats and displays assembly source lines using pre-cached DOM nodes.
- `setPlaying(isPlaying)`: Synchronizes play/pause button state and status LED indicator.
- `getFrameDiagnostics()`: Returns main-thread frame work percentiles and session peaks for Stats for Nerds.
- `setRenderingPaused(paused)`: Skips rendering work while the Boot Sequence covers the workbench, then resets telemetry caches on resume.
- `destroy()`: Cancels animation frames, smooth scrolling, and removes attached global listeners.

Element lookups move behind a unified element registry. Automated UI tests drive the view directly using `createFakePlayer` and harness element maps without triggering network fetches or WebAssembly compilation. First-tap mobile audio unlocking is preserved via the `onFirstInteraction` callback.

## Consequences

Importing `src/workbench_view.js` and `src/app.js` produces zero top-level side effects. Browser bootstrapping is decoupled from presentation logic, allowing UI tests to mount and exercise view behaviors deterministically in milliseconds.

Update (ADR-0012): the `onFirstInteraction` callback on `createWorkbenchView` is superseded by **Audio Lifecycle** (`src/audio_lifecycle.js`), which owns session-wide capture-phase gesture listeners (`pointerdown`, `pointerup`, `touchend`, `click`, `keydown`).

Update (26 December 2026): Tighten `createWorkbenchView` to its 12 operational methods (`renderSession`, `renderTelemetry`, `renderSource`, `setPlaying`, `setPlayer`, `setDiagnostics`, `setAssets`, `setRenderingPaused`, `selectGameAndTrack`, `getFrameDiagnostics`, `isPendingPlayOnBoot`, `destroy`), removing `state`, `elements`, `renderSidHexStripSkeleton`, `stepTrack`, the dead `sourceHtmlCache`, and the smooth-scroll re-exports from `src/app.js`. Split its internals into two private modules (`src/source_viewer.js` and `src/telemetry_display.js`) while keeping shell wiring and the **Idle Render Path** in `src/workbench_view.js`, reading hardware and session state from **Player Engine** instead of mirroring it. Replace `window.__workbenchState` with `document.body.dataset.workbenchReady = "true"` (set alongside `#status-led` inside `setPlayer(player)`) for browser gates, and expose only a minimal `window.__workbenchPlayer` handle from `src/app.js` so headless WebKit audio probes can inspect the live player without leaking view internals.
