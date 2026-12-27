// ============================================================================
// Galway 2664 // Private Telemetry Display Module
// C64 Monitor blitting, HUD Row Guide, Oscilloscopes Panel, SID Register Strip,
// Morse Transmission banner, DOM cache reconnection and change guards.
// ============================================================================

import { createC64ScreenRenderer } from "./c64_screen.js";

const NOTE_NAMES = ["C-", "C#", "D-", "D#", "E-", "F-", "F#", "G-", "G#", "A-", "A#", "B-"];

export const VOICE_SCOPE_COLORS = ["#38e2ff", "#ff56b1", "#ffaa00"];

const SID_STRIP_GROUPS = [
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

const SID_REG_NAMES = [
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

export function createTelemetryDisplay({
  document: doc = typeof document !== "undefined" ? document : null,
  getEl = () => null,
  getPlayer = () => null,
  getSession = () => null,
  getCurrentSourceFile = () => null,
  isNtsc = () => false,
  isWinampTheme = () => false,
} = {}) {
  let c64Canvas = null;
  let c64Renderer = null;
  let c64RamView = null;
  let c64ScreenRam = null;
  let c64ColorRam = null;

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
  };

  const scopeCache = {};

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
  let lastMorseActiveIndex = -1;
  let lastMorseSecret = null;

  function isNodeConnected(node) {
    if (!node) return false;
    if (typeof node.isConnected === "boolean") return node.isConnected;
    if (doc && typeof doc.contains === "function") return doc.contains(node);
    return true;
  }

  function hasDetachedSidCell(cells) {
    if (!cells) return true;
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i] || !isNodeConnected(cells[i])) return true;
    }
    return false;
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
    }
    if (hasDetachedSidCell(domCache.sidCells)) {
      const prevCells = domCache.sidCells;
      const nextCells = Array.from({ length: 25 }, (_, i) => getEl(`sid-reg-${i}`));
      for (let i = 0; i < nextCells.length; i++) {
        if (!prevCells || prevCells[i] !== nextCells[i]) {
          lastSidRegs[i] = -1;
        }
      }
      domCache.sidCells = nextCells;
    }
    return domCache;
  }

  function getScopeCanvas(id) {
    let cached = scopeCache[id];
    if (!cached || !isNodeConnected(cached.canvas)) {
      const c = getEl(id);
      if (c && typeof c.getContext === "function") {
        cached = { canvas: c, ctx: c.getContext("2d") };
        scopeCache[id] = cached;
      } else {
        delete scopeCache[id];
        cached = undefined;
      }
    }
    return cached;
  }

  function ensureC64ScreenCanvas() {
    if (c64Renderer && isNodeConnected(c64Canvas)) return true;
    const canvas = getEl("c64-monitor-canvas");
    if (!canvas || typeof canvas.getContext !== "function") {
      c64Canvas = null;
      c64Renderer = null;
      return false;
    }
    c64Canvas = canvas;
    c64Renderer = createC64ScreenRenderer(canvas);
    return Boolean(c64Renderer);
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
    const clock = isNtsc() ? 1022727 : 985248;
    const hz = (freqReg * clock) / 16777216;
    if (hz < 16) return "---";
    const midi = Math.round(12 * Math.log2(hz / 440) + 69);
    if (midi < 12 || midi > 119) return `${Math.round(hz)}Hz`;
    const note = NOTE_NAMES[midi % 12];
    const oct = Math.floor(midi / 12) - 1;
    return `${note}${oct} (${Math.round(hz)}Hz)`;
  }

  function drawVoiceScope(canvasId, scopeData, chOffset, colorHex) {
    const cached = getScopeCanvas(canvasId);
    if (!cached) return;
    const { canvas, ctx } = cached;
    const w = canvas.width;
    const h = canvas.height;
    const winampActive = Boolean(isWinampTheme());

    if (winampActive) {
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

    ctx.strokeStyle = winampActive ? getWinampScopeGradients(cached, h).stroke : colorHex;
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
    const winampActive = Boolean(isWinampTheme());

    if (winampActive) {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);
      drawWinampScopeGrid(ctx, w, h);
    } else {
      ctx.fillStyle = "#080b11";
      ctx.fillRect(0, 0, w, h);
    }

    const normCutoff = Math.min(1, Math.max(0.05, fcReg / 2047));
    const resPeak = (resReg / 15) * 0.38;

    if (winampActive) {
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
    ctx.strokeStyle = winampActive ? getWinampScopeGradients(cached, h).stroke : "#45f08b";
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

  function repaintScopes(tel) {
    if (!tel?.scopeData) return;
    for (let v = 0; v < 3; v++) {
      drawVoiceScope(`scope-v${v}`, tel.scopeData, v, VOICE_SCOPE_COLORS[v]);
    }
    const flt = tel.filter;
    drawMasterAndFilterScope(tel.scopeData, flt?.fc ?? 0, flt?.res ?? 0, flt?.mode ?? 0);
  }

  function renderSidHexStripSkeleton() {
    const container = getEl("sid-hex-cells");
    if (!container) return;
    container.innerHTML = "";

    for (const g of SID_STRIP_GROUPS) {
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
        span.title = `$D4${hex}: ${SID_REG_NAMES[i]}`;
        span.textContent = "00";
        cellsWrap.appendChild(span);
      }

      grpEl.appendChild(cellsWrap);
      container.appendChild(grpEl);
    }
    domCache.sidCells = null;
    lastSidRegs.fill(-1);
  }

  function resolveSession() {
    return getSession() || getPlayer()?.getSession?.();
  }

  function renderHudGuideOverlay() {
    const overlay = getEl("hud-guide-overlay");
    if (!overlay) return;
    const chkHud = getEl("chk-hud-overlay");
    if (chkHud) {
      overlay.classList.toggle("hidden", !chkHud.checked);
    }
    const rows = resolveSession()?.hudRows || [];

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

  function renderMorseStream(activeIndex) {
    const secret = resolveSession()?.morse?.secret;
    if (!secret) return;
    const container = getEl("morse-stream");
    const readout = getEl("morse-state-readout");
    if (!container || !readout) return;
    if (activeIndex === lastMorseActiveIndex && secret === lastMorseSecret) return;
    lastMorseActiveIndex = activeIndex;
    lastMorseSecret = secret;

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

  function resetCaches() {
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
    lastMorseSecret = null;
  }

  function renderTelemetry(tel) {
    if (!tel) return null;
    const player = getPlayer();
    const session = resolveSession();
    const ram = tel.ram;
    const currentFile = getCurrentSourceFile() || (session ? session.sourceFile : null);
    const currentAsm = player && currentFile ? player.getAssembled(currentFile) : null;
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
          drawVoiceScope(`scope-v${v}`, scopeData, v, VOICE_SCOPE_COLORS[v]);
        }

        const isVoiceActive = env > 0 || (ctrl & 0x01) !== 0;
        if (vDom.grp && lastVoiceActive[v] !== isVoiceActive) {
          lastVoiceActive[v] = isVoiceActive;
          vDom.grp.classList.toggle("sidStrip-group-isActive", isVoiceActive);
        }

        const symSource =
          (player && session && player.getAssembled(session.sourceFile)) || currentAsm;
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
      const drumAsm = player ? player.getAssembled(session.drum.sourceFile) : null;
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

    return activeLines;
  }

  return {
    renderTelemetry,
    repaintScopes,
    renderHudGuideOverlay,
    renderMorseStream,
    renderSidHexStripSkeleton,
    resetCaches,
  };
}
