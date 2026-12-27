import assert from "node:assert/strict";
import test from "node:test";
import { createTelemetryDisplay, VOICE_SCOPE_COLORS } from "../src/telemetry_display.js";
import { createBrowserHarness, createFakePlayer } from "./helpers/browser_harness.mjs";

function makeSnapshot(overrides = {}) {
  return {
    frameCount: 10,
    cpuPc: 0x1000,
    d418: 0,
    sidRegs: new Uint8Array(25).fill(0x10),
    scopeData: new Float32Array(4 * 512),
    voices: [
      { freq: 0x1168, pw: 0x800, ctrl: 0x11, env: 0x80 },
      { freq: 0x08b4, pw: 0x400, ctrl: 0x21, env: 0x40 },
      { freq: 0x045a, pw: 0x200, ctrl: 0x41, env: 0x20 },
    ],
    filter: { fc: 0x400, res: 8, rout: 7, mode: 0x10, vol: 15 },
    scanlineBorder: new Uint8Array(312),
    ram: new Uint8Array(65536),
    morseIndex: -1,
    ...overrides,
  };
}

function makeCustomSession(overrides = {}) {
  return {
    id: "custom.asm:main",
    game: { id: "custom.asm", title: "Custom" },
    track: { id: "main", name: "Main" },
    sourceFile: "custom.asm",
    hudRows: [
      { row: 1, text: "ROW 1: LEFT" },
      { row: 3, text: "ROW 3: RIGHT", right: true },
    ],
    drum: { available: false, symbol: null, fallbackAddr: null, sourceFile: null },
    pcSymbols: ["PC0", "PC1", "PC2"],
    morse: { available: true, secret: "GALWAY" },
    ...overrides,
  };
}

test("SID Register Strip skeleton builds 25 cells and recovers when nodes are detached", () => {
  const harness = createBrowserHarness();
  const display = createTelemetryDisplay({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
  });

  try {
    display.renderSidHexStripSkeleton();
    const container = harness.elementsById.get("sid-hex-cells");
    assert.equal(container.children.length, 4);
    assert.equal(harness.elementsById.get("sid-reg-0").title, "$D400: V1 Freq Lo");
    assert.equal(harness.elementsById.get("sid-reg-24").title, "$D418: Mode and volume");
    assert.equal(harness.elementsById.get("sid-reg-0").textContent, "00");

    const tel = makeSnapshot();
    tel.sidRegs[0] = 0x2b;
    display.renderTelemetry(tel);
    assert.equal(harness.elementsById.get("sid-reg-0").textContent, "2B");
    assert.ok(
      harness.elementsById.get("sid-group-v0").classList.contains("sidStrip-group-isActive"),
    );
    assert.ok(
      harness.elementsById.get("sid-group-flt").classList.contains("sidStrip-group-isActive"),
    );

    // Externally detach and replace SID cells without calling renderSidHexStripSkeleton or resetCaches
    const oldCell = harness.elementsById.get("sid-reg-0");
    container.innerHTML = "";
    assert.equal(oldCell.isConnected, false);
    const replacementCells = [];
    for (let i = 0; i < 25; i++) {
      const span = globalThis.document.createElement("span");
      span.id = `sid-reg-${i}`;
      span.textContent = "00";
      container.appendChild(span);
      replacementCells.push(span);
    }
    assert.equal(harness.elementsById.get("sid-reg-0").textContent, "00");

    display.renderTelemetry(tel);
    assert.equal(
      replacementCells[0].textContent,
      "2B",
      "Next frame must detect detached SID cells and repopulate newly mounted nodes",
    );
    assert.equal(replacementCells[1].textContent, "10");
  } finally {
    harness.restoreGlobals();
  }
});

test("per-field change guards avoid redundant DOM writes and resetCaches forces repaint", () => {
  const harness = createBrowserHarness();
  const session = makeCustomSession({
    drum: { available: true, symbol: null, fallbackAddr: 0x62, sourceFile: "custom.asm" },
  });
  const display = createTelemetryDisplay({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
    getSession: () => session,
  });

  try {
    display.renderSidHexStripSkeleton();

    let textWrites = 0;
    const trackedIds = [
      "tel-frame",
      "tel-pc",
      "tel-d418",
      "seq-pc",
      "v0-note",
      "v0-wf",
      "v0-pw",
      "v0-adsr",
      "v0-env",
      "filter-mode-tag",
      "flt-fc",
      "flt-res",
      "flt-rout",
      "flt-vol",
      "sid-reg-0",
      "morse-state-readout",
    ];
    for (const id of trackedIds) {
      const el = harness.elementsById.get(id);
      let val = el.textContent;
      Object.defineProperty(el, "textContent", {
        get: () => val,
        set: (v) => {
          textWrites++;
          val = v;
        },
        configurable: true,
      });
    }

    const morseStream = harness.elementsById.get("morse-stream");
    let morseWrites = 0;
    let morseHtml = "";
    Object.defineProperty(morseStream, "innerHTML", {
      get: () => morseHtml,
      set: (v) => {
        morseWrites++;
        morseHtml = v;
      },
      configurable: true,
    });

    const tel = makeSnapshot({ morseIndex: 0 });
    tel.ram[0x62] = 0x34;
    tel.ram[0x63] = 0x12;

    display.renderTelemetry(tel);
    assert.ok(textWrites > 0, "Initial frame must populate telemetry fields");
    assert.equal(morseWrites, 1);

    textWrites = 0;
    morseWrites = 0;
    display.renderTelemetry(tel);
    assert.equal(textWrites, 0, "Identical telemetry must perform zero text writes");
    assert.equal(morseWrites, 0, "Identical morseIndex must perform zero innerHTML writes");

    tel.cpuPc = 0x2500;
    display.renderTelemetry(tel);
    assert.equal(textWrites, 1);
    assert.equal(harness.elementsById.get("tel-pc").textContent, "$2500");

    textWrites = 0;
    tel.d418 = 7;
    display.renderTelemetry(tel);
    assert.equal(textWrites, 1);
    assert.equal(harness.elementsById.get("tel-d418").textContent, 7);

    textWrites = 0;
    tel.voices[0].freq = 0x1b00;
    display.renderTelemetry(tel);
    assert.equal(textWrites, 1);

    textWrites = 0;
    tel.filter.vol = 9;
    display.renderTelemetry(tel);
    assert.equal(textWrites, 1);
    assert.equal(harness.elementsById.get("flt-vol").textContent, 9);

    textWrites = 0;
    tel.ram[0x62] = 0x78;
    display.renderTelemetry(tel);
    assert.equal(textWrites, 1);
    assert.equal(harness.elementsById.get("seq-pc").textContent, "DRUM: $1278");

    morseWrites = 0;
    tel.morseIndex = 1;
    display.renderTelemetry(tel);
    assert.equal(morseWrites, 1);
    assert.equal(harness.elementsById.get("morse-state-readout").textContent, "CHAR 2/6: 'A'");
    assert.match(
      morseHtml,
      /<span class="morseBanner-char morseBanner-char-isDone">G<\/span><span class="morseBanner-char morseBanner-char-isCurrent">A<\/span>/,
    );

    morseWrites = 0;
    tel.morseIndex = 6;
    display.renderTelemetry(tel);
    assert.equal(morseWrites, 1);
    assert.equal(
      harness.elementsById.get("morse-state-readout").textContent,
      "TRANSMISSION COMPLETE (LEAD MELODY ACTIVE)",
    );

    textWrites = 0;
    morseWrites = 0;
    display.resetCaches();
    display.renderTelemetry(tel);
    assert.ok(textWrites > 0, "resetCaches must force telemetry fields to repaint");
    assert.equal(morseWrites, 1, "resetCaches must force Morse stream to repaint");
  } finally {
    harness.restoreGlobals();
  }
});

test("C64 Monitor blits when visible and skips canvas draws on non-monitor mobile tab", () => {
  const harness = createBrowserHarness();
  const display = createTelemetryDisplay({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
  });

  try {
    display.renderSidHexStripSkeleton();
    let putImageDataCount = 0;
    harness.elementsById.get("c64-monitor-canvas").getContext("2d").putImageData = () => {
      putImageDataCount++;
    };
    let scopeStrokes = 0;
    const v0Ctx = harness.elementsById.get("scope-v0").getContext("2d");
    v0Ctx.stroke = () => {
      scopeStrokes++;
    };

    const tel = makeSnapshot();
    const grid = harness.elementsById.get("workbench-grid");
    grid.dataset.mobileView = "monitor";
    display.renderTelemetry(tel);
    assert.equal(putImageDataCount, 1);
    assert.ok(scopeStrokes > 0);

    putImageDataCount = 0;
    scopeStrokes = 0;
    grid.dataset.mobileView = "tunes";
    display.renderTelemetry(tel);
    assert.equal(putImageDataCount, 0);
    assert.equal(scopeStrokes, 0);
  } finally {
    harness.restoreGlobals();
  }
});

test("HUD Row Guide renders session rows and respects checkbox visibility", () => {
  const harness = createBrowserHarness();
  const session = makeCustomSession();
  const display = createTelemetryDisplay({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
    getSession: () => session,
  });

  try {
    const chk = harness.elementsById.get("chk-hud-overlay");
    const overlay = harness.elementsById.get("hud-guide-overlay");
    chk.checked = true;
    display.renderHudGuideOverlay();

    assert.equal(overlay.classList.contains("hidden"), false);
    assert.equal(overlay.children.length, 2);
    assert.equal(overlay.children[0].textContent, "ROW 1: LEFT");
    assert.equal(overlay.children[0].classList.contains("hudGuide-tag--right"), false);
    assert.equal(overlay.children[1].textContent, "ROW 3: RIGHT");
    assert.equal(overlay.children[1].classList.contains("hudGuide-tag--right"), true);

    chk.checked = false;
    display.renderHudGuideOverlay();
    assert.equal(overlay.classList.contains("hidden"), true);
  } finally {
    harness.restoreGlobals();
  }
});

test("live scopes and repaintScopes share one voice colour palette and switch Winamp gradients", () => {
  const harness = createBrowserHarness();
  let winampActive = false;
  const display = createTelemetryDisplay({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
    isWinampTheme: () => winampActive,
  });

  try {
    assert.deepEqual(VOICE_SCOPE_COLORS, ["#38e2ff", "#ff56b1", "#ffaa00"]);
    const tel = makeSnapshot();
    const ctxs = [0, 1, 2].map((v) => harness.elementsById.get(`scope-v${v}`).getContext("2d"));

    display.renderTelemetry(tel);
    const liveColors = ctxs.map((ctx) => ctx.strokeStyle);
    assert.deepEqual(liveColors, VOICE_SCOPE_COLORS);
    assert.equal(ctxs[0].fillStyle, "#080b11");

    let gradientCount = 0;
    const origCreateGrad = ctxs[0].createLinearGradient.bind(ctxs[0]);
    ctxs[0].createLinearGradient = (...args) => {
      gradientCount++;
      return origCreateGrad(...args);
    };

    // Toggle Winamp while on non-monitor tab: repaintScopes must still draw
    harness.elementsById.get("workbench-grid").dataset.mobileView = "tunes";
    winampActive = true;
    display.repaintScopes(tel);
    assert.equal(ctxs[0].fillStyle, "#000000");
    assert.ok(Array.isArray(ctxs[0].strokeStyle.stops));
    assert.equal(ctxs[0].strokeStyle.stops[0][1], "#ff2200");
    assert.equal(ctxs[0].strokeStyle.stops.at(-1)[1], "#00ff00");
    const firstGradCount = gradientCount;

    // Repeated repaintScopes at same height must reuse cached gradients
    winampActive = false;
    display.repaintScopes(tel);
    assert.deepEqual(
      ctxs.map((ctx) => ctx.strokeStyle),
      liveColors,
    );
    assert.equal(ctxs[0].fillStyle, "#080b11");

    winampActive = true;
    display.repaintScopes(tel);
    assert.equal(gradientCount, firstGradCount);
  } finally {
    harness.restoreGlobals();
  }
});

test("renderTelemetry returns active source lines from player symbols", () => {
  const harness = createBrowserHarness();
  const player = createFakePlayer({ isPlaying: false });
  const session = player.getSession();
  const display = createTelemetryDisplay({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
    getPlayer: () => player,
    getSession: () => session,
    getCurrentSourceFile: () => session.sourceFile,
  });

  try {
    display.renderSidHexStripSkeleton();
    const lines = display.renderTelemetry(player.getTelemetry());
    assert.ok(Array.isArray(lines));
    assert.match(harness.elementsById.get("v0-pc").textContent, /^PC0: \$[0-9A-F]{4}$/);
  } finally {
    harness.restoreGlobals();
  }
});
