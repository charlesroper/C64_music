// ============================================================================
// Galway 2664 // Ocean 6502-SID Workbench Application Bootstrap
// ============================================================================

import { createAudioDiagnosticsOverlay } from "./audio_diagnostics.js";
import { createAudioLifecycle } from "./audio_lifecycle.js";
import { createBootHandoff } from "./boot_handoff.js";
import { createBootSequence } from "./boot_sequence.js";
import { createWorkbenchPlayer, resolveAudioMode } from "./player_engine.js";
import { createTapeLoadingSound } from "./tape_loading_sound.js";
import { GAME_FILES } from "./tracks_catalog.js";
import { createWorkbenchView } from "./workbench_view.js";

export async function bootWorkbench(options = {}) {
  const doc = options.document || (typeof document !== "undefined" ? document : null);
  const win = options.window || (typeof window !== "undefined" ? window : globalThis);
  if (!doc) return null;

  const params = new URLSearchParams(win?.location?.search || "");
  const latencyHint = resolveAudioMode({
    override: params.get("latency"),
    window: win,
  });
  const navigatorObj = typeof navigator !== "undefined" ? navigator : null;
  const audioLifecycle = createAudioLifecycle({
    document: doc,
    window: win,
    navigator: navigatorObj,
    latencyHint,
  });
  const reducedMotion =
    options.reducedMotion === true ||
    Boolean(win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  const skipBoot = options.skipBoot === true || params.get("skipBoot") === "1";
  const fetchFn = options.fetch || (typeof fetch !== "undefined" ? fetch : globalThis.fetch);
  const tapeSound =
    options.tapeSound ||
    createTapeLoadingSound({
      audioLifecycle,
      fetchFn,
    });
  if (!skipBoot && !reducedMotion) tapeSound.preload?.();

  const handoff = createBootHandoff({ audioLifecycle });
  const boot = createBootSequence({
    document: doc,
    target: { gameId: "wizball.asm", trackId: "wiz-title", title: "WIZBALL" },
    reducedMotion,
    skip: skipBoot,
    tapeSound,
    ...(options.schedule ? { schedule: options.schedule } : {}),
    ...(options.cancel ? { cancel: options.cancel } : {}),
    ...(options.setIntervalFn ? { setIntervalFn: options.setIntervalFn } : {}),
    ...(options.clearIntervalFn ? { clearIntervalFn: options.clearIntervalFn } : {}),
    onGate: handoff.handleGate,
    waitBeforeFade: handoff.waitBeforeFade,
    onComplete: handoff.handleComplete,
  });
  handoff.attachBoot(boot);
  boot.start();

  const fileNames = GAME_FILES.map((game) => game.id);
  const fetchAsset = async (url) => {
    const resp = await fetchFn(url);
    if (!resp || resp.ok === false) {
      throw new Error(`Failed to load ${url} (${resp?.status ?? "no response"})`);
    }
    return resp;
  };
  const getEl = (id) => options.elements?.get?.(id) || doc.getElementById(id);

  // Mount view early so UI handlers are active before async asset fetching completes.
  const view = createWorkbenchView({
    document: doc,
    elements: options.elements,
    player: null,
    latencyHint,
  });
  handoff.attachView(view);

  let wasmModule;
  let instance;
  let directivesText;
  let narrativeText;
  const rawSources = {};

  try {
    const [wasmResp, directivesResp, narrativeResp, ...asmResps] = await Promise.all([
      fetchAsset("./wasm/c64_engine.wasm"),
      fetchAsset("./ocean_assembler_directives.txt"),
      fetchAsset("./NARRATIVE.md"),
      ...fileNames.map((f) => fetchAsset(`./${f}`)),
    ]);

    const wasmBytes = await wasmResp.arrayBuffer();
    wasmModule = await WebAssembly.compile(wasmBytes);
    instance = await WebAssembly.instantiate(wasmModule, {});

    directivesText = await directivesResp.text();
    narrativeText = await narrativeResp.text();

    const decoder = new TextDecoder("utf-8");
    for (let i = 0; i < fileNames.length; i++) {
      const buf = await asmResps[i].arrayBuffer();
      rawSources[fileNames[i]] = decoder.decode(buf);
    }
  } catch (error) {
    handoff.destroy();
    boot?.destroy?.();
    view.setRenderingPaused?.(false);
    const badgeEl = getEl("asm-compile-badge");
    const stateEl = getEl("asm-compile-state");
    const detailEl = getEl("asm-compile-detail");
    const recoveryEl = getEl("asm-compile-recovery");
    if (badgeEl) badgeEl.classList.add("panel-badge-isError");
    if (stateEl) stateEl.textContent = "Load failed:";
    if (detailEl) detailEl.textContent = ` ${error?.message || String(error)}`;
    if (recoveryEl) {
      recoveryEl.textContent = "Check your connection and reload the page.";
      recoveryEl.classList.remove("hidden");
    }
    throw error;
  }

  const player = createWorkbenchPlayer({
    wasm: instance.exports,
    wasmModule,
    workletUrl: new URL("./audio_worklet.js", import.meta.url).href,
    latencyHint,
    window: win,
    rawSources,
    audioLifecycle,
    navigatorObj,
  });
  const prewarm = player.prewarmAssemblies();

  view.setAssets({ directivesText, narrativeText });
  view.setPlayer(player);
  if (win) win.__workbenchPlayer = player;

  const diagnostics = createAudioDiagnosticsOverlay({
    document: doc,
    player,
    window: win,
    getFrameDiagnostics: view.getFrameDiagnostics,
    onClose: () => doc.getElementById("btn-stats-nerds")?.classList.remove("button-isToggled"),
  });
  view.setDiagnostics(diagnostics);

  handoff.attachPlayer(player, prewarm);

  return { player, view, diagnostics, boot, audioLifecycle, handoff };
}

export { bootWorkbench as initWorkbench, createWorkbenchView };
