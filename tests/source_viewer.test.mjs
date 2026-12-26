import assert from "node:assert/strict";
import test from "node:test";
import { createSourceViewer, formatAsmLineHtml } from "../src/source_viewer.js";
import { createBrowserHarness, createFakePlayer } from "./helpers/browser_harness.mjs";

test("formatAsmLineHtml highlights labels, directives, comments, and escapes quotes", () => {
  const html = formatAsmLineHtml('MSG   DFM "HI <YOU>" ; & "note"');
  assert.equal(
    html,
    '<span class="sourceViewer-label">MSG</span>   <span class="sourceViewer-directive">DFM</span> &quot;HI &lt;YOU&gt;&quot; <span class="sourceViewer-comment">; &amp; &quot;note&quot;</span>',
  );
});

test("createSourceViewer reuses cached DOM row nodes when switching files back and forth", () => {
  const harness = createBrowserHarness();
  const player = createFakePlayer();
  const viewer = createSourceViewer({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
    getPlayer: () => player,
    getSession: () => player.getSession(),
    getActiveGameId: () => player.getSession().game.id,
  });

  try {
    const viewerEl = harness.elementsById.get("source-viewer");
    const fileNameEl = harness.elementsById.get("source-file-name");

    viewer.renderSource("wizball.asm");
    assert.equal(fileNameEl.textContent, "wizball.asm");
    assert.equal(viewer.getCurrentSourceFile(), "wizball.asm");
    const wizFirstRow = viewerEl.children[0];
    assert.ok(wizFirstRow, "wizball.asm should render source rows");
    const wizRowCount = viewerEl.children.length;

    viewer.renderSource("greenberet.asm");
    assert.equal(fileNameEl.textContent, "greenberet.asm");
    assert.equal(viewer.getCurrentSourceFile(), "greenberet.asm");
    assert.notEqual(viewerEl.children[0], wizFirstRow);

    viewer.renderSource("wizball.asm");
    assert.equal(fileNameEl.textContent, "wizball.asm");
    assert.equal(viewerEl.children.length, wizRowCount);
    assert.equal(
      viewerEl.children[0],
      wizFirstRow,
      "switching back must reuse the cached DOM row node",
    );
  } finally {
    viewer.destroy();
    harness.restoreGlobals();
  }
});

test("smooth scrolling is adaptive, isolated per instance, and cancels on input or destroy", () => {
  const prevPerf = globalThis.performance;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  let nowMs = 1000;
  let scheduledCallbacks = [];
  let nextRafId = 1;

  globalThis.performance = { now: () => nowMs };
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    scheduledCallbacks.push({ id, cb });
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    scheduledCallbacks = scheduledCallbacks.filter((item) => item.id !== id);
  };

  function advanceTime(deltaMs) {
    nowMs += deltaMs;
    const current = scheduledCallbacks.slice();
    scheduledCallbacks = [];
    for (const item of current) {
      item.cb(nowMs);
    }
  }

  function makeViewerEl() {
    const listeners = new Map();
    return {
      scrollTop: 100,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type) {
        for (const fn of listeners.get(type) || []) fn();
      },
    };
  }

  const elA = makeViewerEl();
  const elB = makeViewerEl();
  const viewerA = createSourceViewer({ getEl: (id) => (id === "source-viewer" ? elA : null) });
  const viewerB = createSourceViewer({ getEl: (id) => (id === "source-viewer" ? elB : null) });

  try {
    // 1. Instant mode sets scrollTop immediately without scheduling RAF
    viewerA.smoothScrollSourceViewer(elA, 250, { instant: true });
    assert.equal(elA.scrollTop, 250);
    assert.equal(scheduledCallbacks.length, 0);

    // 2. Short note step (54px): 90ms easeOutCubic
    elA.scrollTop = 100;
    viewerA.smoothScrollSourceViewer(elA, 154);
    assert.equal(scheduledCallbacks.length, 1);
    advanceTime(45);
    assert.ok(elA.scrollTop >= 145 && elA.scrollTop <= 150, `got ${elA.scrollTop}`);
    advanceTime(45);
    assert.equal(elA.scrollTop, 154);
    assert.equal(scheduledCallbacks.length, 0);

    // 3. Long forward jump (> 500px): pre-positions within 40px and eases in 70ms
    elA.scrollTop = 100;
    viewerA.smoothScrollSourceViewer(elA, 1300);
    assert.equal(elA.scrollTop, 1260);
    advanceTime(35);
    assert.ok(elA.scrollTop > 1260 && elA.scrollTop < 1300, `got ${elA.scrollTop}`);
    advanceTime(35);
    assert.equal(elA.scrollTop, 1300);
    assert.equal(scheduledCallbacks.length, 0);

    // 4. Long backward jump (> 500px)
    elA.scrollTop = 1400;
    viewerA.smoothScrollSourceViewer(elA, 200);
    assert.equal(elA.scrollTop, 240);
    advanceTime(70);
    assert.equal(elA.scrollTop, 200);
    assert.equal(scheduledCallbacks.length, 0);

    // 5. Instance isolation: starting/cancelling B does not cancel A
    elA.scrollTop = 100;
    elB.scrollTop = 100;
    viewerA.smoothScrollSourceViewer(elA, 300);
    viewerB.smoothScrollSourceViewer(elB, 400);
    assert.equal(scheduledCallbacks.length, 2);

    viewerB.cancelSmoothScroll();
    assert.equal(scheduledCallbacks.length, 1, "cancelling B must leave A running");
    advanceTime(130);
    assert.equal(elA.scrollTop, 300, "A must still complete to target");
    assert.equal(elB.scrollTop, 100, "B must stay cancelled");

    // 6. Cancellation on pointerdown, touchstart, wheel, and destroy
    for (const eventName of ["pointerdown", "touchstart", "wheel"]) {
      elA.scrollTop = 100;
      viewerA.smoothScrollSourceViewer(elA, 300);
      assert.equal(scheduledCallbacks.length, 1);
      elA.dispatch(eventName);
      assert.equal(scheduledCallbacks.length, 0, `${eventName} must cancel smooth scroll`);
    }

    elA.scrollTop = 100;
    viewerA.smoothScrollSourceViewer(elA, 300);
    assert.equal(scheduledCallbacks.length, 1);
    viewerA.destroy();
    assert.equal(scheduledCallbacks.length, 0, "destroy must cancel smooth scroll");
  } finally {
    viewerA.destroy();
    viewerB.destroy();
    globalThis.performance = prevPerf;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  }
});

test("voice legend chips manage four states, follow checkbox sync, and live line highlights", () => {
  const harness = createBrowserHarness();
  const player = createFakePlayer();
  const viewer = createSourceViewer({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
    getPlayer: () => player,
    getSession: () => player.getSession(),
    getActiveGameId: () => player.getSession().game.id,
  });

  try {
    viewer.renderSource("wizball.asm");
    viewer.syncLegendChips();

    const chips = globalThis.document.querySelectorAll(".voiceLegend-chip");
    const v0Chip = chips.find((c) => c.dataset.voice === "0");
    const v1Chip = chips.find((c) => c.dataset.voice === "1");
    const seqChip = chips.find((c) => c.dataset.voice === "seq");
    const chkFollow = harness.elementsById.get("chk-follow-pc");

    assert.ok(v0Chip.classList.contains("voiceLegend-chip-isSelected"));
    assert.ok(seqChip.classList.contains("voiceLegend-chip-isDisabled"));
    assert.equal(seqChip.disabled, true);
    assert.equal(chkFollow.checked, false);

    // Highlight voice 1 and voice 2 lines
    viewer.updateLiveSourceHighlights([
      { lineNo: 10, cls: "sourceViewer-line-isVoice0" },
      { lineNo: 20, cls: "sourceViewer-line-isVoice1" },
    ]);
    assert.ok(harness.elementsById.get("asm-L10").classList.contains("sourceViewer-line-isVoice0"));
    assert.equal(
      harness.elementsById.get("asm-L10").classList.contains("sourceViewer-line-isFollowed"),
      false,
    );

    // Clicking an unselected chip selects it and enables following
    v1Chip.click();
    assert.equal(viewer.getFollowVoice(), 1);
    assert.equal(chkFollow.checked, true);
    assert.ok(v1Chip.classList.contains("voiceLegend-chip-isFollowed"));
    assert.equal(v1Chip.getAttribute("aria-pressed"), "true");
    assert.ok(
      harness.elementsById.get("asm-L20").classList.contains("sourceViewer-line-isFollowed"),
    );

    // Clicking the selected chip toggles following off while keeping selection
    v1Chip.click();
    assert.equal(chkFollow.checked, false);
    assert.ok(v1Chip.classList.contains("voiceLegend-chip-isSelected"));
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isFollowed"), false);
    assert.equal(v1Chip.getAttribute("aria-pressed"), "false");

    // Disabled chip click is ignored
    seqChip.click();
    assert.equal(viewer.getFollowVoice(), 1);
  } finally {
    viewer.destroy();
    harness.restoreGlobals();
  }
});

test("symbol jump and text search navigate and highlight matching source lines", () => {
  const harness = createBrowserHarness();
  const player = createFakePlayer();
  const viewer = createSourceViewer({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
    getPlayer: () => player,
    getSession: () => player.getSession(),
    getActiveGameId: () => player.getSession().game.id,
  });

  try {
    viewer.renderSource("wizball.asm");
    const asm = player.getAssembled("wizball.asm");
    const symName = Object.keys(asm.symbols).find(
      (k) => !/^N\d\d$/.test(k) && asm.sourceIndex.lineForSymbol(k) > 0,
    );
    const expectedLine = asm.sourceIndex.lineForSymbol(symName);
    assert.ok(expectedLine > 0);

    const symSelect = harness.elementsById.get("select-symbol-jump");
    symSelect.value = symName;
    symSelect.dispatchEvent("change");
    assert.ok(harness.scrolledElements.some((id) => id === `asm-L${expectedLine}`));

    const searchInput = harness.elementsById.get("input-source-search");
    const matches = asm.sourceIndex.findLines("TITLE");
    assert.ok(matches.length > 0);
    searchInput.value = "TITLE";
    searchInput.dispatchEvent("input");
    for (const ln of matches) {
      assert.ok(
        harness.elementsById
          .get(`asm-L${ln}`)
          .classList.contains("sourceViewer-line-isSearchMatch"),
        `line ${ln} should be highlighted as a search match`,
      );
    }

    // Clearing or changing search removes previous highlights
    searchInput.value = "ZZZ_NO_SUCH_SYMBOL_999";
    searchInput.dispatchEvent("input");
    assert.equal(
      globalThis.document.querySelectorAll(".sourceViewer-line-isSearchMatch").length,
      0,
    );
  } finally {
    viewer.destroy();
    harness.restoreGlobals();
  }
});

test("inline editor reports assembly errors, recovers, invalidates row cache, and restarts track", () => {
  const harness = createBrowserHarness();
  const player = createFakePlayer();
  const restarts = [];
  const viewer = createSourceViewer({
    document: globalThis.document,
    getEl: (id) => harness.elementsById.get(id),
    getPlayer: () => player,
    getSession: () => player.getSession(),
    getActiveGameId: () => player.getSession().game.id,
    onTrackRestart: () => restarts.push(player.getSession().id),
  });

  try {
    viewer.renderSource("wizball.asm");
    const viewerEl = harness.elementsById.get("source-viewer");
    const editorEl = harness.elementsById.get("source-editor");
    const btnToggle = harness.elementsById.get("btn-toggle-edit");
    const btnReassemble = harness.elementsById.get("btn-reassemble");
    const badgeEl = harness.elementsById.get("asm-compile-badge");
    const stateEl = harness.elementsById.get("asm-compile-state");
    const detailEl = harness.elementsById.get("asm-compile-detail");
    const recoveryEl = harness.elementsById.get("asm-compile-recovery");

    const originalFirstRow = viewerEl.children[0];
    const originalSource = editorEl.value;

    // Open editor
    btnToggle.click();
    assert.ok(viewerEl.classList.contains("hidden"));
    assert.equal(editorEl.classList.contains("hidden"), false);
    assert.equal(btnReassemble.classList.contains("hidden"), false);
    assert.equal(btnToggle.textContent, "View source");

    // Failed reassembly keeps editor open and shows recovery text
    const origUpdate = player.updateSource;
    player.updateSource = () => {
      throw new Error("Bad directive");
    };
    editorEl.value = "INVALID SOURCE";
    editorEl.dispatchEvent("input");
    btnReassemble.click();
    assert.ok(badgeEl.classList.contains("panel-badge-isError"));
    assert.equal(stateEl.textContent, "Assembly failed:");
    assert.equal(detailEl.textContent, " Bad directive");
    assert.equal(recoveryEl.textContent, "Fix the source, then select Assemble and run.");
    assert.equal(recoveryEl.classList.contains("hidden"), false);
    assert.equal(editorEl.classList.contains("hidden"), false);
    assert.equal(restarts.length, 0);

    // Dirty editor text is not overwritten by renderSource
    viewer.renderSource("wizball.asm");
    assert.equal(editorEl.value, "INVALID SOURCE");

    // Successful reassembly clears error, closes editor, invalidates cache, and restarts track
    player.updateSource = origUpdate;
    editorEl.value = `; Edited header\n${originalSource}`;
    btnReassemble.click();
    assert.equal(badgeEl.classList.contains("panel-badge-isError"), false);
    assert.equal(stateEl.textContent, "Assembled and playing");
    assert.equal(detailEl.textContent, "");
    assert.equal(recoveryEl.textContent, "");
    assert.equal(viewerEl.classList.contains("hidden"), false);
    assert.ok(editorEl.classList.contains("hidden"));
    assert.equal(btnToggle.textContent, "Edit source");
    assert.equal(restarts.length, 1);
    assert.notEqual(
      viewerEl.children[0],
      originalFirstRow,
      "row cache must be invalidated after successful reassembly",
    );
    assert.ok(viewerEl.children[0].innerHTML.includes("Edited header"));
  } finally {
    viewer.destroy();
    harness.restoreGlobals();
  }
});
