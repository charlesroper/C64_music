// ============================================================================
// Galway 2664 // Ocean 6502-SID Workbench View Module
// Presentation, Telemetry Visualization, Source Rendering & UI Wiring
// ============================================================================

import { createC64ScreenRenderer } from "./c64_screen.js";
import { createHelpPopover } from "./help_popover.js";
import { renderMarkdownToHtml } from "./markdown.js";
import { AUDIO_MODE_DEFAULT, getSessionSourceFile, resolveLatencyHint } from "./player_engine.js";
import { createSourceViewer } from "./source_viewer.js";
import { GAME_FILES } from "./tracks_catalog.js";

const NOTE_NAMES = ["C-", "C#", "D-", "D#", "E-", "F-", "F#", "G-", "G#", "A-", "A#", "B-"];

export const WINAMP_THEME_STORAGE_KEY = "galway2664.winampTheme.v1";

function readStoredWinampTheme(win) {
  try {
    return win?.localStorage?.getItem(WINAMP_THEME_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeStoredWinampTheme(win, active) {
  try {
    if (active) win?.localStorage?.setItem(WINAMP_THEME_STORAGE_KEY, "1");
    else win?.localStorage?.removeItem(WINAMP_THEME_STORAGE_KEY);
  } catch {
    // Storage can be unavailable or full. The theme still applies for this load.
  }
}

const nowMs = () =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

export function createDomRegistry(doc, customElements) {
  const cache = new Map();
  return {
    get(id) {
      if (customElements && typeof customElements.get === "function") {
        const customEl = customElements.get(id);
        if (customEl) return customEl;
      }
      let el = cache.get(id);
      if (!el && doc) {
        el = doc.getElementById(id);
        if (el) cache.set(id, el);
      }
      return el;
    },
    has(id) {
      return Boolean(this.get(id));
    },
    clear() {
      cache.clear();
    },
  };
}

export function createWorkbenchView({
  document: doc = typeof document !== "undefined" ? document : null,
  player = null,
  assets = null,
  elements = null,
  latencyHint = AUDIO_MODE_DEFAULT,
} = {}) {
  const win = doc?.defaultView || (typeof window !== "undefined" ? window : globalThis);
  const registry = createDomRegistry(doc, elements);
  const getEl = (id) => registry.get(id);

  const state = {
    player: player || null,
    pendingPlayOnBoot: false,
    directivesText: assets?.directivesText || "",
    narrativeText: assets?.narrativeText || "",

    activeGameId: "wizball.asm",
    activeTrackId: "wiz-title",
    currentSession: null,
    activeFilter: "all",

    sidModel8580: false,
    // Dormant NTSC plumbing: the engine and player support remain; the UI switch is retired.
    videoNtsc: false,
    digiBoost: 1.3,
    latencyHint: resolveLatencyHint(player?.getState?.().latencyHint ?? latencyHint),
    diagnostics: null,

    muteMask: 0,
    soloVoice: -1,
  };

  const sourceViewer = createSourceViewer({
    document: doc,
    getEl,
    getPlayer: () => state.player,
    getSession: () => state.currentSession,
    getActiveGameId: () => state.activeGameId,
    onTrackRestart: () => selectGameAndTrack(state.activeGameId, state.activeTrackId, true),
  });

  if (typeof window !== "undefined") {
    window.__workbenchState = state;
  }
  if (typeof globalThis !== "undefined") {
    globalThis.__workbenchState = state;
  }

  let c64Renderer = null;
  let c64RamView = null;
  let c64ScreenRam = null;
  let c64ColorRam = null;

  function ensureC64ScreenCanvas() {
    if (c64Renderer) return true;
    const canvas = getEl("c64-monitor-canvas");
    if (!canvas || typeof canvas.getContext !== "function") return false;
    c64Renderer = createC64ScreenRenderer(canvas);
    return Boolean(c64Renderer);
  }

  const domCache = {
    telFrame: null,
    telPc: null,
    telD418: null,
    sidCells: null,
    voices: null,
    fltMode: null,
    fltFc: null,
    fltRes: null,
    fltRout: null,
    fltVol: null,
    fltGrp: null,
    seqPc: null,
    grid: null,
    viewer: null,
  };

  function isNodeConnected(node) {
    if (!node) return false;
    if (typeof node.isConnected === "boolean") return node.isConnected;
    if (doc && typeof doc.contains === "function") return doc.contains(node);
    return true;
  }

  function getDom() {
    if (!domCache.telFrame || !isNodeConnected(domCache.telFrame)) {
      domCache.telFrame = getEl("tel-frame");
      domCache.telPc = getEl("tel-pc");
      domCache.telD418 = getEl("tel-d418");
      domCache.sidCells = null;
      lastSidRegs.fill(-1);
      domCache.voices = [0, 1, 2].map((v) => ({
        note: getEl(`v${v}-note`),
        wf: getEl(`v${v}-wf`),
        pw: getEl(`v${v}-pw`),
        adsr: getEl(`v${v}-adsr`),
        env: getEl(`v${v}-env`),
        pc: getEl(`v${v}-pc`),
        grp: getEl(`sid-group-v${v}`),
      }));
      domCache.fltMode = getEl("filter-mode-tag");
      domCache.fltFc = getEl("flt-fc");
      domCache.fltRes = getEl("flt-res");
      domCache.fltRout = getEl("flt-rout");
      domCache.fltVol = getEl("flt-vol");
      domCache.fltGrp = getEl("sid-group-flt");
      domCache.seqPc = getEl("seq-pc");
      domCache.grid = getEl("workbench-grid");
      domCache.viewer = getEl("source-viewer");
    }
    if (!domCache.sidCells) {
      domCache.sidCells = Array.from({ length: 25 }, (_, i) => getEl(`sid-reg-${i}`));
    }
    return domCache;
  }

  const scopeCache = {};
  function getScopeCanvas(id) {
    if (!scopeCache[id]) {
      const c = getEl(id);
      if (c && typeof c.getContext === "function") {
        scopeCache[id] = { canvas: c, ctx: c.getContext("2d") };
      }
    }
    return scopeCache[id];
  }

  const lastSidRegs = new Int16Array(25).fill(-1);
  const lastTelemetryText = {
    frame: null,
    pc: null,
    d418: null,
    seqPc: null,
  };
  const lastFilterText = {
    mode: null,
    fc: null,
    res: null,
    rout: null,
    vol: null,
  };
  const lastVoiceText = [
    { note: null, wf: null, pw: null, adsr: null, env: null, pc: null },
    { note: null, wf: null, pw: null, adsr: null, env: null, pc: null },
    { note: null, wf: null, pw: null, adsr: null, env: null, pc: null },
  ];
  const lastVoiceActive = [null, null, null];
  let lastFilterActive = null;

  let lastRenderedFrame = -1;
  let lastRenderedSessionId = null;
  let lastWasPlaying = false;

  function resetTelemetryCaches() {
    lastSidRegs.fill(-1);
    lastTelemetryText.frame = null;
    lastTelemetryText.pc = null;
    lastTelemetryText.d418 = null;
    lastTelemetryText.seqPc = null;
    lastFilterText.mode = null;
    lastFilterText.fc = null;
    lastFilterText.res = null;
    lastFilterText.rout = null;
    lastFilterText.vol = null;
    for (let v = 0; v < 3; v++) {
      lastVoiceText[v].note = null;
      lastVoiceText[v].wf = null;
      lastVoiceText[v].pw = null;
      lastVoiceText[v].adsr = null;
      lastVoiceText[v].env = null;
      lastVoiceText[v].pc = null;
      lastVoiceActive[v] = null;
    }
    lastFilterActive = null;
    lastMorseActiveIndex = -1;
    lastRenderedFrame = -1;
  }

  function renderC64Monitor(ram, scanlineBorder) {
    if (!ensureC64ScreenCanvas() || !scanlineBorder || !ram) return;

    if (c64RamView !== ram) {
      c64RamView = ram;
      c64ScreenRam = ram.subarray(0x0400, 0x0400 + 1000);
      c64ColorRam = ram.subarray(0xd800, 0xd800 + 1000);
    }

    c64Renderer.render({
      screenRam: c64ScreenRam,
      colorRam: c64ColorRam,
      border: scanlineBorder,
    });
  }

  function sidFreqToNoteString(freqReg) {
    if (freqReg < 100) return "---";
    const clock = state.videoNtsc ? 1022727 : 985248;
    const hz = (freqReg * clock) / 16777216;
    if (hz < 16) return "---";
    const midi = Math.round(12 * Math.log2(hz / 440) + 69);
    if (midi < 12 || midi > 119) return `${Math.round(hz)}Hz`;
    const note = NOTE_NAMES[midi % 12];
    const oct = Math.floor(midi / 12) - 1;
    return `${note}${oct} (${Math.round(hz)}Hz)`;
  }

  function decodeControlWaveforms(ctrl) {
    const tags = [];
    if (ctrl & 0x10) tags.push("TRI");
    if (ctrl & 0x20) tags.push("SAW");
    if (ctrl & 0x40) tags.push("PUL");
    if (ctrl & 0x80) tags.push("NOI");
    if (ctrl & 0x04) tags.push("RNG");
    if (ctrl & 0x02) tags.push("SYN");
    if (tags.length === 0) return "OFF";
    return tags.join("+");
  }

  let isWinampThemeActive = readStoredWinampTheme(win);

  function getWinampScopeGradients(cached, h) {
    const { ctx } = cached;
    if (typeof ctx.createLinearGradient !== "function") {
      return { stroke: "#00ff00", fill: "rgba(0, 255, 0, 0.14)" };
    }
    if (cached.winampGradHeight !== h) {
      const stroke = ctx.createLinearGradient(0, 0, 0, h);
      stroke.addColorStop(0, "#ff2200");
      stroke.addColorStop(0.28, "#ff8800");
      stroke.addColorStop(0.55, "#e8e800");
      stroke.addColorStop(0.8, "#32e632");
      stroke.addColorStop(1, "#00ff00");

      const fill = ctx.createLinearGradient(0, 0, 0, h);
      fill.addColorStop(0, "rgba(255, 68, 0, 0.22)");
      fill.addColorStop(0.45, "rgba(232, 232, 0, 0.16)");
      fill.addColorStop(1, "rgba(0, 255, 0, 0.14)");

      cached.winampGradHeight = h;
      cached.winampStrokeGrad = stroke;
      cached.winampFillGrad = fill;
    }
    return { stroke: cached.winampStrokeGrad, fill: cached.winampFillGrad };
  }

  function drawWinampScopeGrid(ctx, w, h) {
    ctx.strokeStyle = "#102810";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 16; x < w; x += 16) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    ctx.moveTo(0, h * 0.25);
    ctx.lineTo(w, h * 0.25);
    ctx.moveTo(0, h * 0.75);
    ctx.lineTo(w, h * 0.75);
    ctx.stroke();

    ctx.strokeStyle = "#1c481c";
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
  }

  function drawVoiceScope(canvasId, scopeData, chOffset, colorHex) {
    const cached = getScopeCanvas(canvasId);
    if (!cached) return;
    const { canvas, ctx } = cached;
    const w = canvas.width;
    const h = canvas.height;

    if (isWinampThemeActive) {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);
      drawWinampScopeGrid(ctx, w, h);
    } else {
      ctx.fillStyle = "#080b11";
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = "#161f30";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
    }

    const base = chOffset * 512;
    let trigger = 0;
    for (let i = 1; i < 200; i++) {
      if (scopeData[base + i - 1] < 0 && scopeData[base + i] >= 0) {
        trigger = i;
        break;
      }
    }

    ctx.strokeStyle = isWinampThemeActive ? getWinampScopeGradients(cached, h).stroke : colorHex;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const samplesToDraw = 256;
    for (let i = 0; i < samplesToDraw; i++) {
      const sample = scopeData[base + ((trigger + i) & 511)];
      const x = (i / (samplesToDraw - 1)) * w;
      const y = h / 2 - sample * (h * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  function drawMasterAndFilterScope(scopeData, fcReg, resReg, modeBits) {
    const cached = getScopeCanvas("scope-master");
    if (!cached) return;
    const { canvas, ctx } = cached;
    const w = canvas.width;
    const h = canvas.height;

    if (isWinampThemeActive) {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);
      drawWinampScopeGrid(ctx, w, h);
    } else {
      ctx.fillStyle = "#080b11";
      ctx.fillRect(0, 0, w, h);
    }

    const normCutoff = Math.min(1, Math.max(0.05, fcReg / 2047));
    const resPeak = (resReg / 15) * 0.38;

    if (isWinampThemeActive) {
      ctx.fillStyle = getWinampScopeGradients(cached, h).fill;
      ctx.strokeStyle = "rgba(232, 232, 0, 0.55)";
    } else {
      ctx.fillStyle = "rgba(69, 240, 139, 0.10)";
      ctx.strokeStyle = "rgba(69, 240, 139, 0.45)";
    }
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, h);

    for (let x = 0; x <= w; x += 3) {
      const f = x / w;
      let gain = 0.2;
      const dist = f - normCutoff;
      const bell = Math.exp(-(dist * dist) / 0.008) * resPeak;

      if (modeBits === 0) {
        gain = 0.5;
      } else {
        let resp = 0;
        if (modeBits & 0x10) {
          resp = Math.max(resp, f <= normCutoff ? 0.55 : 0.55 * Math.exp(-((f - normCutoff) * 9)));
        }
        if (modeBits & 0x20) {
          resp = Math.max(resp, 0.55 * Math.exp(-(dist * dist) / 0.025));
        }
        if (modeBits & 0x40) {
          resp = Math.max(resp, f >= normCutoff ? 0.55 : 0.55 * Math.exp(-((normCutoff - f) * 9)));
        }
        gain = Math.min(0.92, resp + bell);
      }

      const y = h - gain * h;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const base = 3 * 512;
    ctx.strokeStyle = isWinampThemeActive ? getWinampScopeGradients(cached, h).stroke : "#45f08b";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 256; i++) {
      const sample = scopeData[base + i];
      const x = (i / 255) * w;
      const y = h / 2 - sample * (h * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  function renderGameMetaCard(game) {
    const card = getEl("game-meta-card");
    if (!card) return;
    card.innerHTML = `
      <div><strong>File:</strong> ${game.id} (${game.date})</div>
      <div><strong>Memory Map:</strong> ${game.architecture.org}</div>
      <div><strong>Zero Page:</strong> ${game.architecture.zeroPage}</div>
      <div style="margin-top:4px;">${game.summary}</div>
    `;
  }

  function renderGameList() {
    const container = getEl("game-list");
    if (!container) return;
    container.innerHTML = "";

    for (const game of GAME_FILES) {
      const div = doc.createElement("div");
      div.classList.add("sourceFiles-item");
      if (game.id === state.activeGameId) {
        div.classList.add("sourceFiles-item-isActive");
      }
      div.innerHTML = `
        <div class="sourceFiles-itemMain">
          <span class="sourceFiles-itemTitle">${game.title} (${game.year})</span>
          <span class="sourceFiles-itemFile">${game.id}</span>
        </div>
        <span class="sourceFiles-itemBadge">${game.badge}</span>
      `;
      div.addEventListener("click", () => {
        selectGameAndTrack(game.id, game.tracks[0].id, true);
      });
      container.appendChild(div);
    }
  }

  function renderTrackList() {
    const container = getEl("track-list");
    if (!container) return;
    container.innerHTML = "";

    const game = GAME_FILES.find((g) => g.id === state.activeGameId);
    if (!game) return;

    const filtered = game.tracks.filter((t) => {
      if (state.activeFilter === "all") return true;
      return t.category === state.activeFilter;
    });

    for (const track of filtered) {
      const div = doc.createElement("div");
      div.classList.add("tunesPanel-item");
      if (track.id === state.activeTrackId) {
        div.classList.add("tunesPanel-item-isActive");
      }

      const hzClass =
        track.hz === 200
          ? "tunesPanel-badge--hz200"
          : track.hz === 100
            ? "tunesPanel-badge--hz100"
            : "tunesPanel-badge--hz50";
      const hzText = track.withDrums ? `${track.hz}Hz + DIGI` : `${track.hz}Hz`;
      const keyBadge = track.key
        ? `<span class="tunesPanel-badge tunesPanel-badge--key">KEY [${track.key}]</span>`
        : "";
      const durBadge = track.durationHint
        ? `<span class="tunesPanel-badge">${track.durationHint}</span>`
        : "";

      div.innerHTML = `
        <div class="tunesPanel-rowTop">
          <span class="tunesPanel-name">${track.name}</span>
          <div class="tunesPanel-badges">
            ${keyBadge}
            <span class="tunesPanel-badge ${hzClass}">${hzText}</span>
            ${durBadge}
          </div>
        </div>
        <div class="tunesPanel-desc">${track.description}</div>
      `;

      div.addEventListener("click", () => {
        selectGameAndTrack(game.id, track.id, true);
      });
      container.appendChild(div);
    }
  }

  function renderKeypadButtons() {
    const container = getEl("c64-keypad-buttons");
    if (!container) return;
    const keys = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""), "+", "-", "@", "*", "RET"];
    container.innerHTML = "";
    for (const k of keys) {
      const btn = doc.createElement("button");
      btn.className = "button c64KeyInjector-button";
      btn.textContent = k;
      btn.title =
        k === "RET"
          ? "Inject RETURN (13) to cycle channel mask RF"
          : k === "+" || k === "-"
            ? `Inject '${k}' to adjust Refsp refresh speed`
            : k === "@"
              ? "Inject '@' for 200Hz ($0100) speed"
              : k === "*"
                ? "Inject '*' for $0001 slow-motion inspection"
                : `Inject key '${k}' into C64 driver ($F13E / KeyScan)`;
      btn.addEventListener("click", () => {
        if (!state.player) return;
        if (!state.player.getState().isPlaying) setPlaying(true);
        const code = k === "RET" ? 13 : k.charCodeAt(0);
        state.player.injectKey(code);
      });
      container.appendChild(btn);
    }
  }

  function renderSidHexStripSkeleton() {
    const container = getEl("sid-hex-cells");
    if (!container) return;
    container.innerHTML = "";

    const groups = [
      {
        id: "v0",
        label: "V1",
        title: "Voice 1 registers $D400-$D406 (V1)",
        start: 0,
        count: 7,
        cls: "v0",
      },
      {
        id: "v1",
        label: "V2",
        title: "Voice 2 registers $D407-$D40D (V2)",
        start: 7,
        count: 7,
        cls: "v1",
      },
      {
        id: "v2",
        label: "V3",
        title: "Voice 3 registers $D40E-$D414 (V3)",
        start: 14,
        count: 7,
        cls: "v2",
      },
      {
        id: "flt",
        label: "FILTER + DRUMS (FLT)",
        title: "Filter cutoff, resonance and routing, master volume and $D418 digi drums (FLT)",
        start: 21,
        count: 4,
        cls: "flt",
      },
    ];

    const regNames = [
      "V1 Freq Lo",
      "V1 Freq Hi",
      "V1 PW Lo",
      "V1 PW Hi",
      "V1 Ctrl",
      "V1 Att/Dec",
      "V1 Sus/Rel",
      "V2 Freq Lo",
      "V2 Freq Hi",
      "V2 PW Lo",
      "V2 PW Hi",
      "V2 Ctrl",
      "V2 Att/Dec",
      "V2 Sus/Rel",
      "V3 Freq Lo",
      "V3 Freq Hi",
      "V3 PW Lo",
      "V3 PW Hi",
      "V3 Ctrl",
      "V3 Att/Dec",
      "V3 Sus/Rel",
      "Flt Cut Lo",
      "Flt Cut Hi",
      "Flt Res/Route",
      "Mode and volume",
    ];

    for (const g of groups) {
      const grpEl = doc.createElement("div");
      grpEl.className = `sidStrip-group sidStrip-group--${g.cls}`;
      grpEl.id = `sid-group-${g.id}`;
      grpEl.title = g.title;

      const tag = doc.createElement("span");
      tag.className = "sidStrip-groupTag";
      tag.textContent = g.label;
      grpEl.appendChild(tag);

      const cellsWrap = doc.createElement("div");
      cellsWrap.className = "sidStrip-groupCells";

      for (let i = g.start; i < g.start + g.count; i++) {
        const span = doc.createElement("span");
        span.className = `sidStrip-cell sidStrip-cell--${g.cls}`;
        span.id = `sid-reg-${i}`;
        const hex = i.toString(16).toUpperCase().padStart(2, "0");
        span.title = `$D4${hex}: ${regNames[i]}`;
        span.textContent = "00";
        cellsWrap.appendChild(span);
      }

      grpEl.appendChild(cellsWrap);
      container.appendChild(grpEl);
    }
    domCache.sidCells = null;
    lastSidRegs.fill(-1);
  }

  function renderHudGuideOverlay() {
    const overlay = getEl("hud-guide-overlay");
    if (!overlay) return;
    const chkHud = getEl("chk-hud-overlay");
    if (chkHud) {
      overlay.classList.toggle("hidden", !chkHud.checked);
    }
    const session = state.currentSession || state.player?.getSession?.();
    const rows = session?.hudRows || [];

    overlay.innerHTML = "";
    for (const r of rows) {
      const tag = doc.createElement("div");
      tag.className = `hudGuide-tag${r.right ? " hudGuide-tag--right" : ""}`;
      const topPct = ((36 + r.row * 8) / 272) * 100;
      tag.style.top = `${topPct.toFixed(2)}%`;
      tag.textContent = r.text;
      overlay.appendChild(tag);
    }
  }

  let lastMorseActiveIndex = -1;

  function renderMorseStream(activeIndex) {
    if (activeIndex === lastMorseActiveIndex) return;
    lastMorseActiveIndex = activeIndex;

    const session = state.currentSession || state.player?.getSession?.();
    const secret = session?.morse?.secret;
    if (!secret) return;
    const container = getEl("morse-stream");
    const readout = getEl("morse-state-readout");
    if (!container || !readout) return;

    let html = "";
    for (let i = 0; i < secret.length; i++) {
      const cls =
        i < activeIndex
          ? "morseBanner-char morseBanner-char-isDone"
          : i === activeIndex
            ? "morseBanner-char morseBanner-char-isCurrent"
            : "morseBanner-char";
      html += `<span class="${cls}">${secret[i]}</span>`;
    }
    container.innerHTML = html;
    if (activeIndex < secret.length) {
      readout.textContent = `CHAR ${activeIndex + 1}/${secret.length}: '${secret[activeIndex]}'`;
    } else {
      readout.textContent = "TRANSMISSION COMPLETE (LEAD MELODY ACTIVE)";
    }
  }

  function setMobileView(view) {
    const grid = getEl("workbench-grid");
    if (grid) {
      grid.dataset.mobileView = view;
    }
    const tabButtons = doc.querySelectorAll ? doc.querySelectorAll("[data-mobile-tab]") : [];
    tabButtons.forEach((btn) => {
      btn.classList.toggle("button-isActive", btn.dataset.mobileTab === view);
    });
  }

  function renderSource(gameId, _options = {}) {
    sourceViewer.renderSource(gameId);
  }

  function renderTelemetry(tel) {
    if (!tel) return;
    const session = state.currentSession || state.player?.getSession();
    const ram = tel.ram;
    const currentFile =
      sourceViewer.getCurrentSourceFile() || (session ? session.sourceFile : null);
    const currentAsm = state.player && currentFile ? state.player.getAssembled(currentFile) : null;
    const d = getDom();

    if (tel.morseIndex >= 0) {
      renderMorseStream(tel.morseIndex);
    }

    const isMonitorVisible =
      !d.grid?.dataset?.mobileView ||
      d.grid.dataset.mobileView === "all" ||
      d.grid.dataset.mobileView === "monitor";

    if (isMonitorVisible && ram) {
      renderC64Monitor(ram, tel.scanlineBorder);
    }

    if (d.telFrame && lastTelemetryText.frame !== tel.frameCount) {
      lastTelemetryText.frame = tel.frameCount;
      d.telFrame.textContent = tel.frameCount;
    }
    if (d.telPc && lastTelemetryText.pc !== tel.cpuPc) {
      lastTelemetryText.pc = tel.cpuPc;
      d.telPc.textContent = `$${tel.cpuPc.toString(16).toUpperCase().padStart(4, "0")}`;
    }
    if (d.telD418 && lastTelemetryText.d418 !== tel.d418) {
      lastTelemetryText.d418 = tel.d418;
      d.telD418.textContent = tel.d418;
    }

    const sidRegs = tel.sidRegs;
    if (sidRegs) {
      for (let i = 0; i <= 0x18; i++) {
        if (lastSidRegs[i] !== sidRegs[i]) {
          lastSidRegs[i] = sidRegs[i];
          const cell = d.sidCells[i];
          if (cell) {
            cell.textContent = sidRegs[i].toString(16).toUpperCase().padStart(2, "0");
          }
        }
      }
    }

    const scopeData = tel.scopeData;
    const colors = ["#38e2ff", "#ff56b1", "#ffaa00"];
    const pcSyms = session?.pcSymbols || ["PC0", "PC1", "PC2"];
    const activeLines = [];

    if (tel.voices) {
      for (let v = 0; v < 3; v++) {
        const voice = tel.voices[v];
        const freq = voice.freq;
        const pw = voice.pw;
        const ctrl = voice.ctrl;
        const env = voice.env;
        const ad = sidRegs ? sidRegs[v * 7 + 5] : 0;
        const sr = sidRegs ? sidRegs[v * 7 + 6] : 0;

        const vDom = d.voices[v];
        const noteStr = sidFreqToNoteString(freq);
        if (vDom.note && lastVoiceText[v].note !== noteStr) {
          lastVoiceText[v].note = noteStr;
          vDom.note.textContent = noteStr;
        }
        const wfStr = decodeControlWaveforms(ctrl);
        if (vDom.wf && lastVoiceText[v].wf !== wfStr) {
          lastVoiceText[v].wf = wfStr;
          vDom.wf.textContent = wfStr;
        }
        const pwStr = `$${pw.toString(16).toUpperCase().padStart(3, "0")}`;
        if (vDom.pw && lastVoiceText[v].pw !== pwStr) {
          lastVoiceText[v].pw = pwStr;
          vDom.pw.textContent = pwStr;
        }
        const adsrStr = `${ad.toString(16).toUpperCase().padStart(2, "0")}/${sr.toString(16).toUpperCase().padStart(2, "0")}`;
        if (vDom.adsr && lastVoiceText[v].adsr !== adsrStr) {
          lastVoiceText[v].adsr = adsrStr;
          vDom.adsr.textContent = adsrStr;
        }
        const envStr = env.toString(16).toUpperCase().padStart(2, "0");
        if (vDom.env && lastVoiceText[v].env !== envStr) {
          lastVoiceText[v].env = envStr;
          vDom.env.textContent = envStr;
        }

        if (isMonitorVisible && scopeData) {
          drawVoiceScope(`scope-v${v}`, scopeData, v, colors[v]);
        }

        const isVoiceActive = env > 0 || (ctrl & 0x01) !== 0;
        if (vDom.grp && lastVoiceActive[v] !== isVoiceActive) {
          lastVoiceActive[v] = isVoiceActive;
          vDom.grp.classList.toggle("sidStrip-group-isActive", isVoiceActive);
        }

        const symSource =
          (state.player && session && state.player.getAssembled(session.sourceFile)) || currentAsm;
        if (symSource && pcSyms[v] && symSource.symbols[pcSyms[v]] !== undefined && ram) {
          const zpAddr = symSource.symbols[pcSyms[v]];
          const seqPtr = ram[zpAddr] | (ram[zpAddr + 1] << 8);
          const pcText = `PC${v}: $${seqPtr.toString(16).toUpperCase().padStart(4, "0")}`;
          if (vDom.pc && lastVoiceText[v].pc !== pcText) {
            lastVoiceText[v].pc = pcText;
            vDom.pc.textContent = pcText;
          }
          if (currentAsm?.sourceIndex) {
            const lineNo = currentAsm.sourceIndex.lineForAddress(seqPtr);
            if (lineNo) {
              if (vDom.pc && vDom.pc.dataset.line !== String(lineNo)) {
                vDom.pc.dataset.line = lineNo;
              }
              activeLines.push({ lineNo, cls: `sourceViewer-line-isVoice${v}` });
            }
          }
        }
      }
    }

    const flt = tel.filter;
    if (flt) {
      const fc = flt.fc;
      const res = flt.res;
      const rout = flt.rout;
      const mode = flt.mode;
      const vol = flt.vol;

      const modeTags = [];
      if (mode & 0x10) modeTags.push("LP");
      if (mode & 0x20) modeTags.push("BP");
      if (mode & 0x40) modeTags.push("HP");
      if (mode & 0x80) modeTags.push("3OFF");
      const modeStr = modeTags.length ? modeTags.join("+") : "BYPASS";
      if (d.fltMode && lastFilterText.mode !== modeStr) {
        lastFilterText.mode = modeStr;
        d.fltMode.textContent = modeStr;
      }

      const cutoffHz = Math.round(30 + (fc / 2047) * 10000);
      const fcStr = `$${fc.toString(16).toUpperCase().padStart(3, "0")} (${cutoffHz}Hz)`;
      if (d.fltFc && lastFilterText.fc !== fcStr) {
        lastFilterText.fc = fcStr;
        d.fltFc.textContent = fcStr;
      }
      if (d.fltRes && lastFilterText.res !== res) {
        lastFilterText.res = res;
        d.fltRes.textContent = res;
      }

      const routStr =
        [rout & 1 ? "V1" : "", rout & 2 ? "V2" : "", rout & 4 ? "V3" : ""]
          .filter(Boolean)
          .join("+") || "NONE";
      if (d.fltRout && lastFilterText.rout !== routStr) {
        lastFilterText.rout = routStr;
        d.fltRout.textContent = routStr;
      }
      if (d.fltVol && lastFilterText.vol !== vol) {
        lastFilterText.vol = vol;
        d.fltVol.textContent = vol;
      }

      const isFltActive = vol > 0 && rout > 0;
      if (d.fltGrp && lastFilterActive !== isFltActive) {
        lastFilterActive = isFltActive;
        d.fltGrp.classList.toggle("sidStrip-group-isActive", isFltActive);
      }

      if (isMonitorVisible && scopeData) {
        drawMasterAndFilterScope(scopeData, fc, res, mode);
      }
    }

    if (session?.drum.available && ram) {
      const drumAsm = state.player ? state.player.getAssembled(session.drum.sourceFile) : null;
      const drumSym = session.drum.symbol;
      const seqSymAddr =
        drumSym && drumAsm?.symbols?.[drumSym] !== undefined
          ? drumAsm.symbols[drumSym]
          : session.drum.fallbackAddr;
      if (seqSymAddr !== undefined && seqSymAddr !== null) {
        const seqPtr = ram[seqSymAddr] | (ram[seqSymAddr + 1] << 8);
        const drumText = `DRUM: $${seqPtr.toString(16).toUpperCase().padStart(4, "0")}`;
        if (d.seqPc && lastTelemetryText.seqPc !== drumText) {
          lastTelemetryText.seqPc = drumText;
          d.seqPc.textContent = drumText;
        }
        if (currentAsm?.sourceIndex && currentFile === session.drum.sourceFile) {
          const lineNo = currentAsm.sourceIndex.lineForAddress(seqPtr);
          if (lineNo) {
            if (d.seqPc && d.seqPc.dataset.line !== String(lineNo)) {
              d.seqPc.dataset.line = lineNo;
            }
            activeLines.push({ lineNo, cls: "sourceViewer-line-isVoiceSeq" });
          }
        }
      }
    } else if (d.seqPc && lastTelemetryText.seqPc !== "DRUM: ----") {
      lastTelemetryText.seqPc = "DRUM: ----";
      d.seqPc.textContent = "DRUM: ----";
    }

    sourceViewer.updateLiveSourceHighlights(activeLines);
  }

  function setPlaying(playing) {
    if (state.player) {
      if (playing) state.player.play();
      else state.player.pause();
    }

    const btnPlay = getEl("btn-play");
    const playIcon = getEl("play-icon");
    const playLabel = getEl("play-label");
    const led = getEl("status-led");

    if (playing) {
      if (btnPlay) btnPlay.classList.add("button-isPlaying");
      if (playIcon) playIcon.innerHTML = "&#10074;&#10074;";
      if (playLabel) playLabel.textContent = "Pause";
      if (led) {
        led.classList.remove("topBar-led-isReady");
        led.classList.add("topBar-led-isPlaying");
      }
    } else {
      if (btnPlay) btnPlay.classList.remove("button-isPlaying");
      if (playIcon) playIcon.innerHTML = "&#9654;";
      if (playLabel) playLabel.textContent = "Play";
      if (led) {
        led.classList.remove("topBar-led-isPlaying");
        led.classList.add("topBar-led-isReady");
      }
    }
  }

  function renderSession(session) {
    if (!session) return;
    resetTelemetryCaches();
    const prevGameId = state.activeGameId;
    state.currentSession = session;
    const { game, track } = session;
    state.activeGameId = game.id;
    state.activeTrackId = track.id;

    renderGameList();
    renderTrackList();
    renderGameMetaCard(game);

    const targetFile = getSessionSourceFile(session, sourceViewer.getFollowVoice());
    const viewer = getEl("source-viewer");
    const viewerEmpty = !viewer || (viewer.children && viewer.children.length === 0);

    if (
      prevGameId !== game.id ||
      sourceViewer.getCurrentSourceFile() !== targetFile ||
      viewerEmpty
    ) {
      renderSource(targetFile);
    }

    const morseBanner = getEl("morse-banner");
    if (morseBanner) {
      if (session.morse?.available) {
        morseBanner.classList.remove("hidden");
        renderMorseStream(0);
      } else {
        morseBanner.classList.add("hidden");
      }
    }

    const nowPlaying = getEl("now-playing-pill");
    if (nowPlaying) {
      nowPlaying.textContent = `${game.title}: ${track.name}`;
    }

    renderHudGuideOverlay();
    sourceViewer.syncLegendChips();
  }

  function selectGameAndTrack(gameId, trackId, autoPlay = true) {
    if (!state.player) return;
    const session = state.player.selectTrack(gameId, trackId, { autoPlay });
    renderSession(session);
    setPlaying(autoPlay);
  }

  function stepTrack(delta) {
    const game = GAME_FILES.find((g) => g.id === state.activeGameId);
    if (!game) return;
    const idx = game.tracks.findIndex((t) => t.id === state.activeTrackId);
    const nextIdx = (idx + delta + game.tracks.length) % game.tracks.length;
    selectGameAndTrack(game.id, game.tracks[nextIdx].id, true);
  }

  function setPlayer(newPlayer) {
    state.player = newPlayer;
    const playerMode = newPlayer?.getState?.().latencyHint;
    if (playerMode) {
      state.latencyHint = resolveLatencyHint(playerMode);
      syncLatencyMode();
    }
    sourceViewer.syncLegendChips();
    renderGameList();
  }

  function syncStatsButton(visible = state.diagnostics?.isVisible()) {
    const button = getEl("btn-stats-nerds");
    if (button) button.classList.toggle("button-isToggled", Boolean(visible));
  }

  function setDiagnostics(diagnostics) {
    state.diagnostics = diagnostics || null;
    syncStatsButton(Boolean(diagnostics?.isVisible()));
  }

  function syncLatencyMode() {
    const interactive = state.latencyHint === "interactive";
    const chkLatency = getEl("chk-latency-interactive");
    if (chkLatency) chkLatency.checked = interactive;
    const valueEl = getEl("latency-mode-value");
    if (valueEl) valueEl.textContent = interactive ? "INTERACTIVE" : "PLAYBACK";
  }

  function setAssets(newAssets) {
    if (newAssets.directivesText) {
      state.directivesText = newAssets.directivesText;
      const dirPre = getEl("directives-pre");
      if (dirPre) dirPre.textContent = state.directivesText;
    }
    if (newAssets.narrativeText) {
      state.narrativeText = newAssets.narrativeText;
      const narrativeBody = getEl("narrative-modal-body");
      if (narrativeBody) {
        narrativeBody.innerHTML = renderMarkdownToHtml(state.narrativeText);
      }
    }
  }

  const attachedListeners = [];
  function addListener(target, type, fn, opts) {
    if (!target || typeof target.addEventListener !== "function") return;
    target.addEventListener(type, fn, opts);
    attachedListeners.push({ target, type, fn, opts });
  }

  function setupUIHandlers() {
    const btnPlay = getEl("btn-play");
    if (btnPlay) {
      addListener(btnPlay, "click", () => {
        if (!state.player) {
          state.pendingPlayOnBoot = !state.pendingPlayOnBoot;
          const playLabel = getEl("play-label");
          if (playLabel) {
            playLabel.textContent = state.pendingPlayOnBoot ? "Loading..." : "Play";
          }
          return;
        }
        setPlaying(!state.player.getState().isPlaying);
      });
    }

    const btnRestart = getEl("btn-restart");
    if (btnRestart) {
      addListener(btnRestart, "click", () => {
        selectGameAndTrack(state.activeGameId, state.activeTrackId, true);
      });
    }

    const btnPrev = getEl("btn-prev");
    if (btnPrev) {
      addListener(btnPrev, "click", () => {
        stepTrack(-1);
      });
    }

    const btnNext = getEl("btn-next");
    if (btnNext) {
      addListener(btnNext, "click", () => {
        stepTrack(1);
      });
    }

    const btnFfwd = getEl("btn-ffwd");
    if (btnFfwd) {
      const startFfwd = (e) => {
        if (e?.preventDefault) e.preventDefault();
        if (!state.player) return;
        state.player.setHardwareOptions({ isFastForward: true });
        btnFfwd.classList.add("button-isActive");
      };
      const stopFfwd = () => {
        if (!state.player?.getState().isFastForward) return;
        state.player.setHardwareOptions({ isFastForward: false });
        btnFfwd.classList.remove("button-isActive");
      };
      addListener(btnFfwd, "pointerdown", startFfwd);
      addListener(btnFfwd, "mousedown", startFfwd);
      addListener(btnFfwd, "touchstart", startFfwd);
      if (win) {
        addListener(win, "pointerup", stopFfwd);
        addListener(win, "mouseup", stopFfwd);
        addListener(win, "touchend", stopFfwd);
      }
    }

    const chkSid = getEl("chk-sid-8580");
    if (chkSid) {
      addListener(chkSid, "change", (e) => {
        state.sidModel8580 = Boolean(e.target.checked);
        const valueEl = getEl("sid-model-value");
        if (valueEl) valueEl.textContent = state.sidModel8580 ? "8580" : "6581";
        if (state.player) state.player.setHardwareOptions({ sidModel8580: state.sidModel8580 });
      });
    }

    const chkLatency = getEl("chk-latency-interactive");
    if (chkLatency) {
      addListener(chkLatency, "change", (e) => {
        state.latencyHint = e.target.checked ? "interactive" : "playback";
        syncLatencyMode();
        if (state.player?.setLatencyMode) state.player.setLatencyMode(state.latencyHint);
      });
    }

    const sidHelp = createHelpPopover({
      document: doc,
      trigger: getEl("sid-model-help-trigger"),
      panel: getEl("sid-model-help-panel"),
      closeButton: getEl("sid-model-help-close"),
    });
    if (sidHelp) {
      cleanups.push(() => sidHelp.destroy());
    }

    const latencyHelp = createHelpPopover({
      document: doc,
      trigger: getEl("latency-mode-help-trigger"),
      panel: getEl("latency-mode-help-panel"),
      closeButton: getEl("latency-mode-help-close"),
    });
    if (latencyHelp) {
      cleanups.push(() => latencyHelp.destroy());
    }

    const topBarMenu = createHelpPopover({
      document: doc,
      trigger: getEl("btn-topbar-menu"),
      panel: getEl("topbar-menu-panel"),
      closeButton: getEl("topbar-menu-close"),
      alwaysAnchor: true,
    });
    if (topBarMenu) {
      cleanups.push(() => topBarMenu.destroy());
      for (const itemId of ["btn-directives-modal", "btn-narrative-modal"]) {
        const item = getEl(itemId);
        if (item) {
          addListener(item, "click", () => topBarMenu.close({ focus: false }));
        }
      }
      for (const itemId of ["btn-stats-nerds", "btn-winamp-theme"]) {
        const item = getEl(itemId);
        if (item) {
          addListener(item, "click", () => topBarMenu.close());
        }
      }
    }

    const sliderDigi = getEl("slider-digi-boost");
    if (sliderDigi) {
      addListener(sliderDigi, "input", (e) => {
        state.digiBoost = parseFloat(e.target.value);
        const valEl = getEl("digi-boost-val");
        if (valEl) valEl.textContent = `${state.digiBoost.toFixed(1)}x`;
        if (state.player) state.player.setHardwareOptions({ digiBoost: state.digiBoost });
      });
    }

    const filterPills = doc.querySelectorAll ? doc.querySelectorAll(".tunesFilter-pill") : [];
    filterPills.forEach((pill) => {
      addListener(pill, "click", () => {
        filterPills.forEach((p) => {
          p.classList.remove("button-isActive");
        });
        pill.classList.add("button-isActive");
        state.activeFilter = pill.dataset.filter;
        renderTrackList();
      });
    });

    const chkHud = getEl("chk-hud-overlay");
    if (chkHud) {
      addListener(chkHud, "change", (e) => {
        const hudOverlay = getEl("hud-guide-overlay");
        if (hudOverlay) hudOverlay.classList.toggle("hidden", !e.target.checked);
      });
    }

    const chkCrt = getEl("chk-crt-scanlines");
    if (chkCrt) {
      addListener(chkCrt, "change", (e) => {
        const crtOverlay = getEl("crt-overlay");
        if (crtOverlay) crtOverlay.classList.toggle("hidden", !e.target.checked);
      });
    }

    const muteButtons = doc.querySelectorAll ? doc.querySelectorAll("[data-mute]") : [];
    muteButtons.forEach((btn) => {
      addListener(btn, "click", () => {
        const ch = parseInt(btn.dataset.mute, 10);
        state.muteMask ^= 1 << ch;
        const isMuted = Boolean(state.muteMask & (1 << ch));
        btn.classList.toggle("voiceCard-button-isMuted", isMuted);
        btn.setAttribute("aria-pressed", String(isMuted));
        const card = btn.closest ? btn.closest(".voiceCard") : null;
        if (card && ch < 3) {
          card.classList.toggle("voiceCard-isMuted", isMuted);
        }
        if (state.player) state.player.setHardwareOptions({ muteMask: state.muteMask });
      });
    });

    const soloButtons = doc.querySelectorAll ? doc.querySelectorAll("[data-solo]") : [];
    soloButtons.forEach((btn) => {
      addListener(btn, "click", () => {
        const ch = parseInt(btn.dataset.solo, 10);
        state.soloVoice = state.soloVoice === ch ? -1 : ch;
        soloButtons.forEach((b) => {
          const isSolo = parseInt(b.dataset.solo, 10) === state.soloVoice;
          b.classList.toggle("voiceCard-button-isSolo", isSolo);
          b.setAttribute("aria-pressed", String(isSolo));
        });
        if (state.player) state.player.setHardwareOptions({ soloVoice: state.soloVoice });
      });
    });

    const mobileTabs = doc.querySelectorAll ? doc.querySelectorAll("[data-mobile-tab]") : [];
    mobileTabs.forEach((btn) => {
      addListener(btn, "click", () => {
        if (btn.dataset.mobileTab) {
          setMobileView(btn.dataset.mobileTab);
        }
      });
    });

    const syncUiControls = () => {
      sourceViewer.syncLegendChips();

      const chkH = getEl("chk-hud-overlay");
      const hudOverlay = getEl("hud-guide-overlay");
      if (chkH && hudOverlay) {
        hudOverlay.classList.toggle("hidden", !chkH.checked);
      }

      const chkC = getEl("chk-crt-scanlines");
      const crtOverlay = getEl("crt-overlay");
      if (chkC && crtOverlay) {
        crtOverlay.classList.toggle("hidden", !chkC.checked);
      }

      const sDigi = getEl("slider-digi-boost");
      if (sDigi) {
        state.digiBoost = parseFloat(sDigi.value) || 1.3;
        const digiVal = getEl("digi-boost-val");
        if (digiVal) digiVal.textContent = `${state.digiBoost.toFixed(1)}x`;
      }
    };
    syncUiControls();

    const directivesModal = getEl("directives-modal");
    const btnDirectives = getEl("btn-directives-modal");
    const btnCloseDirectives = getEl("btn-close-modal");

    if (btnDirectives && directivesModal) {
      addListener(btnDirectives, "click", () => directivesModal.classList.remove("hidden"));
    }
    if (btnCloseDirectives && directivesModal) {
      addListener(btnCloseDirectives, "click", () => directivesModal.classList.add("hidden"));
    }
    if (directivesModal) {
      addListener(directivesModal, "click", (e) => {
        if (e.target === directivesModal) directivesModal.classList.add("hidden");
      });
    }

    const btnStats = getEl("btn-stats-nerds");
    if (btnStats) {
      addListener(btnStats, "click", () => {
        if (!state.diagnostics) return;
        const visible = state.diagnostics.toggle();
        syncStatsButton(visible);
      });
    }

    const narrativeModal = getEl("narrative-modal");
    const btnNarrative = getEl("btn-narrative-modal");
    const btnCloseNarrative = getEl("btn-close-narrative-modal");
    if (btnNarrative && narrativeModal) {
      addListener(btnNarrative, "click", () => narrativeModal.classList.remove("hidden"));
    }
    if (btnCloseNarrative && narrativeModal) {
      addListener(btnCloseNarrative, "click", () => narrativeModal.classList.add("hidden"));
    }
    if (narrativeModal) {
      addListener(narrativeModal, "click", (e) => {
        if (e.target === narrativeModal) narrativeModal.classList.add("hidden");
      });
    }

    const topBarLogo = doc.querySelector ? doc.querySelector(".topBar-logo") : null;
    if (topBarLogo) {
      let sparkleTimer = null;
      const triggerSparkle = () => {
        topBarLogo.classList.remove("topBar-logo-isSparkling");
        void topBarLogo.offsetWidth;
        topBarLogo.classList.add("topBar-logo-isSparkling");
        if (sparkleTimer) clearTimeout(sparkleTimer);
        sparkleTimer = setTimeout(() => {
          topBarLogo.classList.remove("topBar-logo-isSparkling");
        }, 1000);
      };

      addListener(topBarLogo, "click", triggerSparkle);
      addListener(topBarLogo, "keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          triggerSparkle();
        }
      });

      const intervalId = setInterval(triggerSparkle, 10000);
      const timeoutId = setTimeout(triggerSparkle, 1200);
      cleanups.push(() => {
        clearInterval(intervalId);
        clearTimeout(timeoutId);
        if (sparkleTimer) clearTimeout(sparkleTimer);
      });
    }

    const btnWinampTheme = getEl("btn-winamp-theme");
    const winampThemeLabel = getEl("winamp-theme-label");
    if (btnWinampTheme) {
      const repaintScopes = () => {
        const tel = state.player?.getTelemetry?.();
        if (!tel?.scopeData) return;
        const colors = ["#38e2ff", "#ff56b1", "#ffaa00"];
        for (let v = 0; v < 3; v++) {
          drawVoiceScope(`scope-v${v}`, tel.scopeData, v, colors[v]);
        }
        const flt = tel.filter;
        drawMasterAndFilterScope(tel.scopeData, flt?.fc ?? 0, flt?.res ?? 0, flt?.mode ?? 0);
      };
      const syncWinampTheme = (shouldRepaintScopes = false) => {
        doc.body?.classList?.toggle("winampTheme", isWinampThemeActive);
        btnWinampTheme.setAttribute("aria-pressed", String(isWinampThemeActive));
        if (winampThemeLabel) {
          winampThemeLabel.textContent = isWinampThemeActive
            ? "Galway 2664 edition"
            : "Llama's ass edition";
        }
        if (shouldRepaintScopes) repaintScopes();
      };
      addListener(btnWinampTheme, "click", () => {
        isWinampThemeActive = !isWinampThemeActive;
        writeStoredWinampTheme(win, isWinampThemeActive);
        syncWinampTheme(true);
      });
      syncWinampTheme(false);
      cleanups.push(() => {
        isWinampThemeActive = false;
        syncWinampTheme(false);
      });
    }

    if (win) {
      addListener(win, "keydown", (e) => {
        const active = doc.activeElement;
        const tag = active ? active.tagName : "";
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          tag === "BUTTON" ||
          tag === "A"
        ) {
          return;
        }

        const dirMod = getEl("directives-modal");
        const narMod = getEl("narrative-modal");
        const isModalOpen =
          (dirMod && !dirMod.classList.contains("hidden")) ||
          (narMod && !narMod.classList.contains("hidden")) ||
          Boolean(doc.querySelector?.(".modal:not(.hidden)"));
        if (isModalOpen) return;

        if (e.code === "Space") {
          e.preventDefault();
          if (state.player) setPlaying(!state.player.getState().isPlaying);
        } else if (e.key === "[") {
          stepTrack(-1);
        } else if (e.key === "]") {
          stepTrack(1);
        } else if (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4") {
          const ch = parseInt(e.key, 10) - 1;
          const btn = doc.querySelector ? doc.querySelector(`[data-mute="${ch}"]`) : null;
          if (btn) btn.click();
        } else if (/^[a-zA-Z+\-@*]$/.test(e.key)) {
          if (state.player) {
            if (!state.player.getState().isPlaying) setPlaying(true);
            state.player.injectKey(e.key.toUpperCase().charCodeAt(0));
          }
        }
      });
    }
  }

  const cleanups = [];
  setupUIHandlers();
  syncLatencyMode();
  renderKeypadButtons();
  renderSidHexStripSkeleton();
  renderHudGuideOverlay();
  sourceViewer.syncLegendChips();

  if (state.directivesText) {
    const dirPre = getEl("directives-pre");
    if (dirPre) dirPre.textContent = state.directivesText;
  }
  if (state.narrativeText) {
    const narrativeBody = getEl("narrative-modal-body");
    if (narrativeBody) {
      narrativeBody.innerHTML = renderMarkdownToHtml(state.narrativeText);
    }
  }

  if (win?.innerWidth && win.innerWidth <= 640) {
    const chkHud = getEl("chk-hud-overlay");
    const hudOverlay = getEl("hud-guide-overlay");
    if (chkHud && hudOverlay) {
      chkHud.checked = false;
      hudOverlay.classList.add("hidden");
    }
  }

  if (state.player) {
    renderGameList();
    selectGameAndTrack("wizball.asm", "wiz-title", false);
  }

  let rafId = null;
  let isDestroyed = false;
  let renderingPaused = false;
  let lastFrameTimestamp = 0;
  const MIN_FRAME_INTERVAL_MS = 1000 / 60 - 1; // 60fps throttle target
  const FRAME_SAMPLE_SIZE = 60;
  const frameSamples = new Float64Array(FRAME_SAMPLE_SIZE);
  let frameSampleIndex = 0;
  let frameSampleCount = 0;
  let framePeakMs = 0;

  function recordFrameWork(elapsedMs) {
    frameSamples[frameSampleIndex] = elapsedMs;
    frameSampleIndex = (frameSampleIndex + 1) % FRAME_SAMPLE_SIZE;
    frameSampleCount = Math.min(frameSampleCount + 1, FRAME_SAMPLE_SIZE);
    if (elapsedMs > framePeakMs) framePeakMs = elapsedMs;
  }

  function percentileFromSamples(samples, fraction) {
    if (samples.length === 0) return 0;
    const index = Math.min(samples.length - 1, Math.ceil(samples.length * fraction) - 1);
    return samples[index];
  }

  function getFrameDiagnostics() {
    const count = frameSampleCount;
    if (count === 0) {
      return { frameCalls: 0, frameP50Ms: 0, frameP95Ms: 0, frameMaxMs: 0, framePeakMs };
    }
    const samples = Array.from(frameSamples.slice(0, count)).sort((a, b) => a - b);
    return {
      frameCalls: count,
      frameP50Ms: percentileFromSamples(samples, 0.5),
      frameP95Ms: percentileFromSamples(samples, 0.95),
      frameMaxMs: samples[samples.length - 1],
      framePeakMs,
    };
  }

  function isRenderLoopActive() {
    return !isDestroyed && !renderingPaused && !doc?.hidden;
  }

  function scheduleRenderFrame() {
    if (!isRenderLoopActive() || !win || typeof win.requestAnimationFrame !== "function") return;
    if (rafId !== null) return;
    rafId = win.requestAnimationFrame(renderFrameLoop);
  }

  function renderFrameLoop(timestamp) {
    rafId = null;
    if (!isRenderLoopActive()) return;
    scheduleRenderFrame();

    if (typeof timestamp === "number") {
      const minFrameInterval = MIN_FRAME_INTERVAL_MS;
      if (lastFrameTimestamp && timestamp - lastFrameTimestamp < minFrameInterval) {
        return;
      }
      lastFrameTimestamp = timestamp;
    }

    if (!state.player) return;
    const frameStarted = nowMs();
    const isPlaying = Boolean(state.player.getState().isPlaying);
    const tel = state.player.getTelemetry();
    const sessionId = state.player.getSession?.()?.id ?? state.currentSession?.id ?? null;

    if (
      !isPlaying &&
      !lastWasPlaying &&
      tel &&
      lastRenderedFrame === tel.frameCount &&
      lastRenderedSessionId === sessionId
    ) {
      return;
    }

    lastWasPlaying = isPlaying;
    if (tel) {
      lastRenderedFrame = tel.frameCount;
      lastRenderedSessionId = sessionId;
      renderTelemetry(tel);
    }
    recordFrameWork(nowMs() - frameStarted);
  }

  function paintCurrentTelemetry() {
    if (!state.player) return;
    const tel = state.player.getTelemetry();
    if (!tel) return;
    lastRenderedFrame = tel.frameCount;
    lastRenderedSessionId = state.player.getSession?.()?.id ?? state.currentSession?.id ?? null;
    renderTelemetry(tel);
  }

  function handleVisibilityChange() {
    if (!isRenderLoopActive()) return;
    resetTelemetryCaches();
    paintCurrentTelemetry();
    scheduleRenderFrame();
  }

  if (doc && typeof doc.addEventListener === "function") {
    doc.addEventListener("visibilitychange", handleVisibilityChange);
    attachedListeners.push({ target: doc, type: "visibilitychange", fn: handleVisibilityChange });
  }

  if (win && typeof win.requestAnimationFrame === "function") {
    scheduleRenderFrame();
  }

  function setRenderingPaused(paused) {
    const next = Boolean(paused);
    if (renderingPaused === next) return;
    renderingPaused = next;
    if (!renderingPaused) {
      resetTelemetryCaches();
      lastFrameTimestamp = 0;
      paintCurrentTelemetry();
      scheduleRenderFrame();
    }
  }

  function destroy() {
    isDestroyed = true;
    if (rafId && win && typeof win.cancelAnimationFrame === "function") {
      win.cancelAnimationFrame(rafId);
      rafId = null;
    }
    sourceViewer.destroy();
    for (const { target, type, fn, opts } of attachedListeners) {
      if (target && typeof target.removeEventListener === "function") {
        target.removeEventListener(type, fn, opts);
      }
    }
    attachedListeners.length = 0;
    for (const fn of cleanups) {
      fn();
    }
    cleanups.length = 0;
  }

  return {
    state,
    elements: registry,
    renderSession,
    renderTelemetry,
    renderSource,
    renderSidHexStripSkeleton,
    setPlaying,
    setPlayer,
    setDiagnostics,
    setAssets,
    setRenderingPaused,
    selectGameAndTrack,
    stepTrack,
    getFrameDiagnostics,
    isPendingPlayOnBoot() {
      return state.pendingPlayOnBoot;
    },
    destroy,
  };
}
