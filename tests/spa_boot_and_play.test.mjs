import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { computeNextVersion } from "../scripts/bump_version.mjs";
import { bootWorkbench } from "../src/app.js";
import { createAudioDiagnosticsOverlay } from "../src/audio_diagnostics.js";
import { BOOT_LOADER_MS, BOOT_READY_MS } from "../src/boot_sequence.js";
import { assembleOceanSource } from "../src/ocean_assembler.js";
import { createWorkbenchPlayer } from "../src/player_engine.js";
import {
  packTelemetry,
  TELEMETRY_BORDER_BYTES,
  TELEMETRY_BUFFER_BYTES,
  TELEMETRY_RAM_BYTES,
  TELEMETRY_SCOPE_SAMPLES,
  TELEMETRY_SID_BYTES,
} from "../src/telemetry_buffer.js";
import {
  createDomRegistry,
  createWorkbenchView,
  WINAMP_THEME_STORAGE_KEY,
} from "../src/workbench_view.js";

const ROOT = path.resolve(import.meta.dirname, "..");

import { createBrowserHarness, createFakePlayer } from "./helpers/browser_harness.mjs";
import { loadLinkedStylesheets } from "./helpers/stylesheets.mjs";

function pullAudioFrames(player, blocks = 20, blockSize = 2048) {
  const left = new Float32Array(blockSize);
  const right = new Float32Array(blockSize);
  let peakL = 0;
  let peakR = 0;
  let sumSq = 0;
  let nanCount = 0;

  for (let block = 0; block < blocks; block++) {
    left.fill(0);
    right.fill(0);
    player.pullAudioBlock(left, right);
    for (let i = 0; i < blockSize; i++) {
      if (Number.isNaN(left[i]) || Number.isNaN(right[i])) nanCount++;
      const amplitudeL = Math.abs(left[i]);
      const amplitudeR = Math.abs(right[i]);
      if (amplitudeL > peakL) peakL = amplitudeL;
      if (amplitudeR > peakR) peakR = amplitudeR;
      sumSq += amplitudeL * amplitudeL;
    }
  }

  return { peakL, peakR, rms: Math.sqrt(sumSq / (blocks * blockSize)), nanCount };
}

test("unified browser harness enforces strict element IDs and shares environment between UI tests", () => {
  const harness = createBrowserHarness({
    hardwareSampleRate: 48000,
    viewport: { width: 375, height: 812 },
  });
  try {
    // 1. Existing element lookup succeeds
    const playBtn = globalThis.document.getElementById("btn-play");
    assert.ok(playBtn, "Expected #btn-play in document");
    assert.equal(playBtn.tagName, "BUTTON");

    // 2. Missing element ID throws with the id name (preventing silent test fakes)
    assert.throws(
      () => globalThis.document.getElementById("missing-element-xyz"),
      /Element with id "missing-element-xyz" not found in document/,
      "Looking up an unindexed element ID must throw with the id name",
    );

    // 3. Dynamic element registration on id assignment or DOM append
    const dynamicDiv = globalThis.document.createElement("div");
    dynamicDiv.id = "dynamic-created-row";
    assert.equal(
      globalThis.document.getElementById("dynamic-created-row"),
      dynamicDiv,
      "Dynamically assigned id must be registered in the harness",
    );

    // 3b. Assigning className keeps classList and querySelector synchronized
    dynamicDiv.className = "alpha beta";
    assert.equal(dynamicDiv.classList.contains("alpha"), true);
    assert.equal(dynamicDiv.classList.contains("beta"), true);
    assert.equal(globalThis.document.querySelector(".beta"), dynamicDiv);
    dynamicDiv.classList.remove("alpha");
    assert.equal(dynamicDiv.className, "beta");

    // 4. Query selectors match classes, attributes and compounds
    const chips = globalThis.document.querySelectorAll(".voiceLegend-chip");
    assert.ok(chips.length >= 4, "Expected legend chips");
    const v1Chip = globalThis.document.querySelector('.voiceLegend-chip[data-voice="1"]');
    assert.ok(v1Chip, "Expected Voice 2 legend chip");
    assert.ok(v1Chip.querySelector(".voiceLegend-dot"), "Expected scoped element querySelector");
    assert.equal(v1Chip.querySelectorAll(".voiceLegend-dot").length, 1);
  } finally {
    harness.restoreGlobals();
  }
});

test("booting index.html + app.js and clicking PLAY generates non-silent stereo audio on mobile/WebKit AudioContext", async () => {
  const harness = createBrowserHarness({
    hardwareSampleRate: 44100,
    rejectSampleRateOption: true,
  });

  try {
    const { player } = await bootWorkbench({ skipBoot: true });
    harness.stepAnimationFrame();

    // Simulate user tapping PLAY on mobile Safari (44.1 kHz hardware, sampleRate option rejected)
    harness.elementsById.get("btn-play").click();

    assert.ok(harness.elementsById.get("btn-play").classList.contains("button-isPlaying"));
    assert.equal(harness.audioState.audioSession.type, "playback");
    assert.equal(harness.elementsById.get("play-label").textContent, "Pause");
    assert.equal(player.getState().audioBackend, "in-thread");

    const stats = pullAudioFrames(player, 24);
    assert.equal(stats.nanCount, 0);
    assert.ok(stats.peakL > 0.1, `Expected left channel peak > 0.1, got ${stats.peakL}`);
    assert.ok(stats.peakR > 0.1, `Expected right channel peak > 0.1, got ${stats.peakR}`);
    assert.ok(stats.rms > 0.02, `Expected RMS > 0.02, got ${stats.rms}`);
  } finally {
    harness.restoreGlobals();
  }
});

test("Workbench View takes Audio Mode from the player and leaves storage to it", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  try {
    const modes = [];
    const stub = (latencyHint) => ({
      ...createFakePlayer(),
      getState: () => ({ latencyHint, isPlaying: false }),
      setLatencyMode(mode) {
        modes.push(mode);
        return Promise.resolve(mode);
      },
    });
    const toggle = harness.elementsById.get("chk-latency-interactive");
    const label = harness.elementsById.get("latency-mode-value");

    const view = createWorkbenchView({
      document: globalThis.document,
      elements: harness.elementsById,
      player: stub("interactive"),
    });
    assert.equal(toggle.checked, true, "The toggle must reflect the player's Audio Mode");
    assert.equal(label.textContent, "INTERACTIVE");

    view.setPlayer(stub("playback"));
    assert.equal(toggle.checked, false, "Attaching a player must re-sync the toggle");
    assert.equal(label.textContent, "PLAYBACK");

    toggle.checked = true;
    toggle.dispatchEvent("change");
    assert.deepEqual(modes, ["interactive"]);
    assert.equal(label.textContent, "INTERACTIVE");
    assert.equal(
      harness.localStorage.getItem("galway2664.audioMode.v1"),
      null,
      "Persistence belongs to the Player Engine, not the view",
    );
    view.destroy();
  } finally {
    harness.restoreGlobals();
  }
});

test("Winamp Edition toggle switches the theme class, label, and oscilloscope palette", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  try {
    const fakeScope = new Float32Array(4 * 512);
    const fakePlayer = createFakePlayer({
      telemetry: {
        frameCount: 1,
        sidRegs: new Uint8Array(25),
        voices: [
          { freq: 0, pw: 0, ctrl: 0, env: 0 },
          { freq: 0, pw: 0, ctrl: 0, env: 0 },
          { freq: 0, pw: 0, ctrl: 0, env: 0 },
        ],
        filter: { fc: 0, res: 0, rout: 0, mode: 0, vol: 15 },
        scanlineBorder: new Uint8Array(312),
        ram: new Uint8Array(65536),
        scopeData: fakeScope,
      },
    });
    const view = createWorkbenchView({
      document: globalThis.document,
      elements: harness.elementsById,
      player: fakePlayer,
    });
    const button = harness.elementsById.get("btn-winamp-theme");
    const label = harness.elementsById.get("winamp-theme-label");
    const menuTrigger = harness.elementsById.get("btn-topbar-menu");
    const menuPanel = harness.elementsById.get("topbar-menu-panel");
    const grid = harness.elementsById.get("workbench-grid");
    const bodyClassList = globalThis.document.body.classList;
    const scopeCtx = harness.elementsById.get("scope-v0").getContext("2d");

    let gradientCount = 0;
    const origCreateGrad = scopeCtx.createLinearGradient.bind(scopeCtx);
    scopeCtx.createLinearGradient = (...args) => {
      gradientCount++;
      return origCreateGrad(...args);
    };

    // Simulate mobile Tunes tab hidden from monitor while paused
    grid.dataset.mobileView = "tunes";

    assert.equal(menuTrigger.getAttribute("aria-expanded"), "false");
    assert.equal(menuPanel.hidden, true);
    menuTrigger.click();
    assert.equal(menuTrigger.getAttribute("aria-expanded"), "true");
    assert.equal(menuPanel.hidden, false);

    assert.equal(label.textContent, "Llama's ass edition");
    assert.equal(button.getAttribute("aria-pressed"), "false");
    assert.equal(bodyClassList.contains("winampTheme"), false);

    button.click();
    assert.equal(menuTrigger.getAttribute("aria-expanded"), "false");
    assert.equal(menuPanel.hidden, true);
    assert.equal(
      globalThis.document.activeElement,
      menuTrigger,
      "Non-modal menu toggle must return keyboard focus to the menu button",
    );
    assert.equal(label.textContent, "Galway 2664 edition");
    assert.equal(button.getAttribute("aria-pressed"), "true");
    assert.equal(bodyClassList.contains("winampTheme"), true);
    assert.equal(
      scopeCtx.fillStyle,
      "#000000",
      "Scopes must repaint even when toggled on a non-monitor mobile tab",
    );
    assert.ok(
      scopeCtx.strokeStyle && Array.isArray(scopeCtx.strokeStyle.stops),
      "Winamp Edition must repaint oscilloscope traces with a spectrum gradient",
    );
    assert.equal(scopeCtx.strokeStyle.stops[0][1], "#ff2200");
    assert.equal(scopeCtx.strokeStyle.stops[scopeCtx.strokeStyle.stops.length - 1][1], "#00ff00");
    const afterFirstPaint = gradientCount;

    // Subsequent Winamp frames at the same canvas height must reuse cached gradients
    button.click();
    button.click();
    assert.equal(
      gradientCount,
      afterFirstPaint,
      "Winamp oscilloscope gradients must be cached per canvas height",
    );

    button.click();
    assert.equal(label.textContent, "Llama's ass edition");
    assert.equal(button.getAttribute("aria-pressed"), "false");
    assert.equal(bodyClassList.contains("winampTheme"), false);
    assert.equal(scopeCtx.fillStyle, "#080b11");

    button.click();
    view.destroy();
    assert.equal(label.textContent, "Llama's ass edition");
    assert.equal(button.getAttribute("aria-pressed"), "false");
    assert.equal(bodyClassList.contains("winampTheme"), false);
  } finally {
    harness.restoreGlobals();
  }
});

test("Winamp Edition persists in localStorage across mounts and clears when switched off", () => {
  const harness = createBrowserHarness({
    hardwareSampleRate: 44100,
    localStorage: { [WINAMP_THEME_STORAGE_KEY]: "1" },
  });
  try {
    const button = harness.elementsById.get("btn-winamp-theme");
    const label = harness.elementsById.get("winamp-theme-label");
    const bodyClassList = globalThis.document.body.classList;

    const view = createWorkbenchView({
      document: globalThis.document,
      elements: harness.elementsById,
      player: createFakePlayer(),
    });
    assert.equal(
      bodyClassList.contains("winampTheme"),
      true,
      "A stored Winamp Edition choice must restore on mount",
    );
    assert.equal(button.getAttribute("aria-pressed"), "true");
    assert.equal(label.textContent, "Galway 2664 edition");

    button.click();
    assert.equal(bodyClassList.contains("winampTheme"), false);
    assert.equal(button.getAttribute("aria-pressed"), "false");
    assert.equal(label.textContent, "Llama's ass edition");
    assert.equal(harness.localStorage.getItem(WINAMP_THEME_STORAGE_KEY), null);

    button.click();
    assert.equal(bodyClassList.contains("winampTheme"), true);
    assert.equal(harness.localStorage.getItem(WINAMP_THEME_STORAGE_KEY), "1");
    view.destroy();
    assert.equal(bodyClassList.contains("winampTheme"), false);
    assert.equal(harness.localStorage.getItem(WINAMP_THEME_STORAGE_KEY), "1");

    const restored = createWorkbenchView({
      document: globalThis.document,
      elements: harness.elementsById,
      player: createFakePlayer(),
    });
    assert.equal(bodyClassList.contains("winampTheme"), true);
    assert.equal(button.getAttribute("aria-pressed"), "true");
    assert.equal(label.textContent, "Galway 2664 edition");
    restored.destroy();
  } finally {
    harness.restoreGlobals();
  }
});

test("SID and audio mode switches apply options", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  try {
    const player = createFakePlayer();
    const view = createWorkbenchView({
      document: globalThis.document,
      elements: harness.elementsById,
      player,
    });
    view.selectGameAndTrack("wizball.asm", "wiz-title", false);

    assert.equal(
      harness.elementsById.get("select-sid-model"),
      undefined,
      "SID chip must no longer use a dropdown",
    );
    assert.equal(
      harness.elementsById.get("chk-video-ntsc"),
      undefined,
      "The PAL/NTSC switch must be removed from the interface",
    );

    const sidToggle = harness.elementsById.get("chk-sid-8580");
    sidToggle.checked = true;
    sidToggle.dispatchEvent("change");
    assert.equal(player.getState().sidModel8580, true);
    assert.equal(harness.elementsById.get("sid-model-value").textContent, "8580");

    const latencyToggle = harness.elementsById.get("chk-latency-interactive");
    assert.equal(latencyToggle.checked, false, "Playback must be the default");
    assert.equal(harness.elementsById.get("latency-mode-value").textContent, "PLAYBACK");

    latencyToggle.checked = true;
    latencyToggle.dispatchEvent("change");
    assert.equal(player.getState().latencyHint, "interactive");
    assert.equal(harness.elementsById.get("latency-mode-value").textContent, "INTERACTIVE");
    assert.equal(harness.localStorage.getItem("galway2664.audioMode.v1"), "interactive");

    latencyToggle.checked = false;
    latencyToggle.dispatchEvent("change");
    assert.equal(player.getState().latencyHint, "playback");
    assert.equal(harness.elementsById.get("latency-mode-value").textContent, "PLAYBACK");
    assert.equal(
      harness.localStorage.getItem("galway2664.audioMode.v1"),
      "playback",
      "Changing Audio Mode must store the choice",
    );
  } finally {
    harness.restoreGlobals();
  }
});

test("SID help popover uses the shared module and drum boost still works", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const sidStart = html.indexOf('id="hw-group-sid"');
  const latencyStart = html.indexOf('id="hw-group-latency"');
  const group = html.slice(sidStart, latencyStart);

  const summary = group
    .match(/<span[^>]*id="sid-model-hint"[^>]*>([\s\S]*?)<\/span\s*>/)[1]
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  assert.equal(summary, "Most Galway tracks were written for the 6581.");

  const triggerTag = group.match(/<button\b[^>]*id="sid-model-help-trigger"[^>]*>/)[0];
  assert.match(triggerTag, /aria-label="About SID chip"/);
  assert.match(triggerTag, /aria-haspopup="dialog"/);
  assert.match(triggerTag, /aria-controls="sid-model-help-panel"/);

  const panel = group
    .match(/id="sid-model-help-panel"[\s\S]*?<\/div\s*>/)[0]
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  assert.match(panel, /original 1982 chip/);
  assert.match(panel, /1987 revision/);
  assert.match(panel, /6581 filter is warmer/);
  assert.match(panel, /sound the same on both/);

  try {
    const player = createFakePlayer();
    const view = createWorkbenchView({
      document: globalThis.document,
      elements: harness.elementsById,
      player,
    });

    const sidTrigger = harness.elementsById.get("sid-model-help-trigger");
    const sidPanel = harness.elementsById.get("sid-model-help-panel");
    const audioTrigger = harness.elementsById.get("latency-mode-help-trigger");
    const audioPanel = harness.elementsById.get("latency-mode-help-panel");

    sidTrigger.click();
    assert.equal(sidTrigger.getAttribute("aria-expanded"), "true");
    assert.ok(sidTrigger.classList.contains("helpPopover-trigger-isExpanded"));
    assert.ok(sidPanel.classList.contains("helpPopover-panel-isOpen"));
    assert.equal(sidPanel.hidden, false);
    assert.equal(globalThis.document.activeElement, sidPanel);

    const sidClose = harness.elementsById.get("sid-model-help-close");
    sidClose.click();
    assert.equal(sidTrigger.getAttribute("aria-expanded"), "false");
    assert.ok(!sidTrigger.classList.contains("helpPopover-trigger-isExpanded"));
    assert.ok(!sidPanel.classList.contains("helpPopover-panel-isOpen"));
    assert.equal(sidPanel.hidden, true);
    assert.equal(globalThis.document.activeElement, sidTrigger);

    sidTrigger.click();
    audioTrigger.click();
    assert.equal(sidTrigger.getAttribute("aria-expanded"), "false");
    assert.ok(!sidTrigger.classList.contains("helpPopover-trigger-isExpanded"));
    assert.equal(sidPanel.hidden, true, "Opening Audio Mode must close SID help");
    assert.equal(audioTrigger.getAttribute("aria-expanded"), "true");
    assert.ok(audioTrigger.classList.contains("helpPopover-trigger-isExpanded"));
    assert.equal(audioPanel.hidden, false);

    audioTrigger.click();
    assert.equal(audioPanel.hidden, true);

    const sidToggle = harness.elementsById.get("chk-sid-8580");
    sidToggle.checked = true;
    sidToggle.dispatchEvent("change");
    assert.equal(player.getState().sidModel8580, true);
    assert.equal(harness.elementsById.get("sid-model-value").textContent, "8580");

    const slider = harness.elementsById.get("slider-digi-boost");
    assert.equal(slider.value, "1.3", "Drum boost must keep its default range value");
    slider.value = "2.0";
    slider.dispatchEvent("input");
    assert.equal(player.getState().digiBoost, 2, "Drum boost must still reach the player");

    view.destroy();
  } finally {
    harness.restoreGlobals();
  }
});

test("Audio Mode help markup explains the sound delay and links the Firefox setting", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const css = loadLinkedStylesheets().cssText;
  const groupStart = html.indexOf('id="hw-group-latency"');
  const groupEnd = html.indexOf('id="hw-group-digi"');
  assert.ok(groupStart > -1 && groupEnd > groupStart, "Audio Mode group must precede drum boost");
  const group = html.slice(groupStart, groupEnd);

  const summaryMatch = group.match(/<span[^>]*id="latency-mode-hint"[^>]*>([\s\S]*?)<\/span\s*>/);
  assert.ok(summaryMatch, "Audio Mode summary must exist");
  const summary = summaryMatch[1]
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  assert.equal(summary, "Playback is the default for clean audio.");
  assert.doesNotMatch(summary, /0\.2|Interactive|Firefox/);

  const triggerTag = group.match(/<button\b[^>]*id="latency-mode-help-trigger"[^>]*>/)[0];
  assert.match(triggerTag, /aria-label="About audio mode"/);
  assert.match(triggerTag, /aria-haspopup="dialog"/);
  assert.match(triggerTag, /aria-expanded="false"/);
  assert.match(triggerTag, /aria-controls="latency-mode-help-panel"/);
  assert.match(triggerTag, /popovertarget="latency-mode-help-panel"/);
  assert.match(group, /id="latency-mode-help-trigger"[\s\S]*?<use href="#icon-help">/);

  const closeTag = group.match(/<button\b[^>]*id="latency-mode-help-close"[^>]*>/)[0];
  assert.match(closeTag, /aria-label="Close audio mode help"/);
  assert.match(group, /id="latency-mode-help-close"[\s\S]*?<use href="#icon-close">/);

  assert.match(html, /<symbol id="icon-help"/);
  assert.match(html, /<symbol id="icon-close"/);
  assert.match(html, /id="btn-close-modal"[\s\S]*?<use href="#icon-close">/);
  assert.match(html, /id="btn-close-narrative-modal"[\s\S]*?<use href="#icon-close">/);

  const panelTag = group.match(/<div\b[^>]*id="latency-mode-help-panel"[^>]*>/)[0];
  assert.match(panelTag, /\bpopover\b/);
  assert.match(panelTag, /role="dialog"/);
  assert.match(panelTag, /aria-labelledby="latency-mode-help-title"/);
  assert.match(panelTag, /tabindex="-1"/);

  const panelMatch = group.match(/id="latency-mode-help-panel"[\s\S]*?<\/div\s*>/);
  const panel = panelMatch[0]
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  assert.match(panel, /Audio plays from a buffer/);
  assert.match(panel, /Playback waits about 0\.2 seconds/);
  assert.match(panel, /all live readouts lead the sound/);
  assert.match(panel, /monitor, oscilloscopes, register readouts and source follow/);
  assert.match(panel, /Interactive responds sooner but is more likely to crackle/);
  assert.match(panel, /Firefox ignores Audio Mode/);
  assert.match(panel, /Use the Firefox buffer setting instead/);
  assert.doesNotMatch(panel, /Audio delay help/);

  const toggleLabel = group.match(/<label class="hardwareControls-toggle">[\s\S]*?<\/label>/)[0];
  assert.doesNotMatch(toggleLabel, /Firefox buffer setting/);

  const linkMatch = panelMatch[0].match(/<a\b[^>]*class="helpPopover-link"[^>]*>[\s\S]*?<\/a\s*>/);
  assert.ok(linkMatch, "Firefox buffer setting must be a real anchor inside the panel");
  const link = linkMatch[0];
  assert.match(
    link,
    /href="https:\/\/github\.com\/charlesroper\/C64_music\/blob\/main\/docs\/audio-latency\.md#firefox"/,
  );
  assert.match(link, /target="_blank"/);
  assert.match(link, /rel="noopener noreferrer"/);
  assert.match(link, />\s*Firefox buffer setting\s*<\/a\s*>/);

  assert.match(css, /\.helpPopover-trigger::after\s*\{[^}]*inset:\s*-12px/);
  assert.match(css, /\.helpPopover-trigger-isExpanded\b/);
  assert.doesNotMatch(css, /\.helpPopover-trigger\[aria-expanded="true"\]/);
  assert.match(css, /\.iconButton\s*\{[^}]*display:\s*inline-grid/);
  assert.match(css, /\.helpPopover-panel\s*\{[^}]*position:\s*fixed/);
});

test("Workbench View uses action labels, sentence case and accessible names", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const fragment = (pattern, message) => {
    const match = html.match(pattern);
    assert.ok(match, message);
    return match[0];
  };
  const buttonTag = (id) =>
    fragment(new RegExp(`<button\\b[^>]*id="${id}"[^>]*>`), `#${id} button must exist`);
  const buttonHtml = (id) =>
    fragment(
      new RegExp(`<button\\b[^>]*id="${id}"[^>]*>[\\s\\S]*?</button>`),
      `#${id} button must exist`,
    );
  const dataButton = (name, value) =>
    fragment(
      new RegExp(`<button\\b[^>]*data-${name}="${value}"[^>]*>`),
      `button[data-${name}="${value}"] must exist`,
    );
  const plainText = (tag) =>
    tag
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const editButton = buttonHtml("btn-toggle-edit");
  assert.match(editButton, />\s*Edit source\s*</);
  assert.match(editButton, /title="Edit \.asm source and re-assemble in browser"/);
  const sourceTab = fragment(
    /<button\b[^>]*data-mobile-tab="asm"[^>]*>[\s\S]*?<\/button>/,
    "Source mobile tab must exist",
  );
  assert.match(sourceTab, />\s*Source\s*</);
  const docsButton = buttonHtml("btn-directives-modal");
  assert.match(docsButton, />\s*Ocean assembler docs\s*</);
  assert.match(docsButton, /title="Ocean assembler docs"/);

  const keypadLabel = fragment(
    /<span\b[^>]*id="c64-keypad-label"[^>]*>[\s\S]*?<\/span\s*>/,
    "Keypad label must exist",
  );
  assert.equal(plainText(keypadLabel), "Inject C64 key");
  const keypadGroup = fragment(
    /<div\b[^>]*id="c64-keypad-buttons"[^>]*>/,
    "Keypad group must exist",
  );
  assert.match(keypadGroup, /role="group"/);
  assert.match(keypadGroup, /aria-labelledby="c64-keypad-label"/);

  assert.ok(
    html.includes("3. Live C64 monitor ($0400 screen, $D020 border)"),
    "Panel 3 must name the screen and border registers",
  );

  const ffwd = buttonHtml("btn-ffwd");
  assert.match(ffwd, /title="Fast-forward 4x"/);
  assert.match(ffwd, /aria-label="Fast-forward 4x"/);
  assert.match(plainText(ffwd), /4x$/);

  for (const label of ["HUD row guide", "CRT scanlines", "Follow voice"]) {
    assert.ok(
      html.includes(`<span>${label}</span>`),
      `Visible label "${label}" must use sentence case`,
    );
  }
  for (const label of ["Mobile studio panels", "About audio mode", "Close audio mode help"]) {
    assert.ok(
      html.includes(`aria-label="${label}"`),
      `Accessible name "${label}" must use sentence case`,
    );
  }
  for (const label of [
    "HUD Row Guide",
    "CRT Scanlines",
    "Follow Voice",
    "Mobile Studio Panels",
    "About Audio Mode",
    "Close Audio Mode help",
  ]) {
    assert.ok(!html.includes(label), `index.html must not use retired UI label "${label}"`);
  }

  const previous = buttonTag("btn-prev");
  assert.match(previous, /title="Previous track \(press \[\)"/);
  assert.match(previous, /aria-label="Previous track"/);
  assert.match(previous, /aria-keyshortcuts="\["/);
  const next = buttonTag("btn-next");
  assert.match(next, /title="Next track \(press \]\)"/);
  assert.match(next, /aria-label="Next track"/);
  assert.match(next, /aria-keyshortcuts="\]"/);
  assert.match(buttonTag("btn-play"), /title="Play or pause \(press space\)"/);
  assert.match(buttonTag("btn-play"), /aria-keyshortcuts="Space"/);

  for (let voice = 0; voice < 3; voice += 1) {
    const number = voice + 1;
    const mute = dataButton("mute", voice);
    assert.match(mute, new RegExp(`title="Mute voice ${number} \\(press ${number}\\)"`));
    assert.match(mute, new RegExp(`aria-label="Mute voice ${number}"`));
    assert.match(mute, /aria-pressed="false"/);
    assert.match(mute, new RegExp(`aria-keyshortcuts="${number}"`));
    const solo = dataButton("solo", voice);
    assert.match(solo, new RegExp(`aria-label="Solo voice ${number}"`));
    assert.match(solo, /aria-pressed="false"/);
  }
  const digiMute = dataButton("mute", 3);
  assert.match(digiMute, /title="Mute digi drums \(press 4\)"/);
  assert.match(digiMute, /aria-label="Mute digi drums"/);
  assert.match(digiMute, /aria-pressed="false"/);
  assert.match(digiMute, /aria-keyshortcuts="4"/);

  const searchTag = fragment(
    /<input\b[^>]*id="input-source-search"[^>]*>/,
    "Source search input must exist",
  );
  assert.match(searchTag, /aria-label="Search source"/);
  const symbolSelect = fragment(
    /<select\b[^>]*id="select-symbol-jump"[\s\S]*?<\/select>/,
    "Symbol select must exist",
  );
  assert.match(symbolSelect, /aria-label="Jump to symbol or label"/);
  assert.match(symbolSelect, /<option value="">Jump to symbol or label\.\.\.<\/option>/);

  for (const id of ["btn-prev", "btn-play", "btn-restart", "btn-next", "btn-ffwd"]) {
    assert.match(
      buttonHtml(id),
      /<span[^>]*aria-hidden="true"/,
      `#${id} must hide its decorative glyph`,
    );
  }

  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });
  try {
    view.selectGameAndTrack("wizball.asm", "wiz-title", false);
    const activeGame = globalThis.document.querySelector(".sourceFiles-item-isActive");
    const activeTrack = globalThis.document.querySelector(".tunesPanel-item-isActive");
    assert.ok(activeGame, "Active game row must carry sourceFiles-item-isActive");
    assert.ok(activeTrack, "Active track row must carry tunesPanel-item-isActive");
    const led = harness.elementsById.get("status-led");
    const logo = globalThis.document.querySelector(".topBar-logo");
    const wizballFace = globalThis.document.querySelector(".topBar-ledEye");
    assert.ok(led.classList.contains("topBar-led-isReady"));
    logo.click();
    assert.ok(
      !wizballFace.classList.contains("topBar-ledEye-isRolling"),
      "Wizball must not roll while grey/ready",
    );
    view.setPlaying(true);
    assert.ok(led.classList.contains("topBar-led-isPlaying"));
    assert.ok(!led.classList.contains("topBar-led-isReady"));
    logo.click();
    assert.ok(
      wizballFace.classList.contains("topBar-ledEye-isRolling"),
      "Wizball face must roll when logo sparkles during playback",
    );
    view.setPlaying(false);
    assert.ok(led.classList.contains("topBar-led-isReady"));
    assert.ok(!led.classList.contains("topBar-led-isPlaying"));
    assert.ok(
      !wizballFace.classList.contains("topBar-ledEye-isRolling"),
      "Pausing playback must clear Wizball roll immediately",
    );

    for (const selector of [".tunesPanel-badge", ".sourceFiles-itemBadge", ".nowPlayingPill"]) {
      for (const element of globalThis.document.querySelectorAll(selector)) {
        assert.ok(
          !element.classList.contains("c64Caps"),
          `${selector} carries its own case and must not gain c64Caps`,
        );
      }
    }

    const keypadButtons = globalThis.document.querySelectorAll(
      "#c64-keypad-buttons .c64KeyInjector-button",
    );
    assert.ok(
      keypadButtons.length > 0,
      "C64 Key Injector must render .c64KeyInjector-button items",
    );
    assert.ok(
      keypadButtons[0].classList.contains("button"),
      "C64 Key Injector buttons must carry shared .button class",
    );

    const hudTags = globalThis.document.querySelectorAll("#hud-guide-overlay .hudGuide-tag");
    assert.ok(hudTags.length > 0, "HUD Row Guide must render .hudGuide-tag elements");
    assert.ok(
      globalThis.document.querySelectorAll("#hud-guide-overlay .hudGuide-tag--right").length > 0,
      "HUD Row Guide must apply .hudGuide-tag--right modifier for right-aligned tags",
    );

    const muteBtn = globalThis.document.querySelector('[data-mute="0"]');
    const voiceCard = muteBtn.closest(".voiceCard");
    assert.ok(voiceCard, "Mute button must sit inside .voiceCard");
    assert.equal(muteBtn.getAttribute("aria-pressed"), "false");
    muteBtn.click();
    assert.equal(muteBtn.classList.contains("voiceCard-button-isMuted"), true);
    assert.equal(muteBtn.getAttribute("aria-pressed"), "true");
    assert.equal(voiceCard.classList.contains("voiceCard-isMuted"), true);
    muteBtn.click();
    assert.equal(muteBtn.classList.contains("voiceCard-button-isMuted"), false);
    assert.equal(muteBtn.getAttribute("aria-pressed"), "false");
    assert.equal(voiceCard.classList.contains("voiceCard-isMuted"), false);

    const soloBtn = globalThis.document.querySelector('[data-solo="0"]');
    assert.equal(soloBtn.getAttribute("aria-pressed"), "false");
    soloBtn.click();
    assert.equal(soloBtn.classList.contains("voiceCard-button-isSolo"), true);
    assert.equal(soloBtn.getAttribute("aria-pressed"), "true");
    soloBtn.click();
    assert.equal(soloBtn.classList.contains("voiceCard-button-isSolo"), false);
    assert.equal(soloBtn.getAttribute("aria-pressed"), "false");
    const toggle = harness.elementsById.get("btn-toggle-edit");
    assert.equal(toggle.textContent, "Edit source");
    toggle.click();
    assert.equal(toggle.textContent, "View source");
    assert.equal(toggle.title, "Show the read-only source");
    toggle.click();
    assert.equal(toggle.textContent, "Edit source");
    assert.equal(toggle.title, "Edit .asm source and re-assemble in browser");
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("chrome labels use sentence case in source and uppercase through CSS", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const css = loadLinkedStylesheets().cssText;
  const fragment = (pattern, message) => {
    const match = html.match(pattern);
    assert.ok(match, message);
    return match[0];
  };
  const idTag = (id) =>
    fragment(new RegExp(`<[a-z]+\\b[^>]*id="${id}"[^>]*>`), `#${id} must exist`);
  const buttonHtml = (id) =>
    fragment(new RegExp(`<button\\b[^>]*id="${id}"[^>]*>[\\s\\S]*?</button>`), `#${id} must exist`);
  const dataTag = (name, value) =>
    fragment(
      new RegExp(`<[a-z]+\\b[^>]*data-${name}="${value}"[^>]*>`),
      `[data-${name}="${value}"] must exist`,
    );

  assert.match(
    fragment(/<span class="topBar-accent c64Caps">[\s\S]*?<\/span>/, "Brand accent must exist"),
    /\/\/ Ocean 6502-SID workbench/,
  );
  assert.match(
    fragment(/<span[^>]*id="play-label"[^>]*>[\s\S]*?<\/span>/, "Play label must exist"),
    />\s*Play\s*</,
  );
  assert.match(idTag("play-label"), /class="[^"]*c64Caps/);
  assert.match(
    fragment(/<span[^>]*id="sid-model-label"[^>]*>[\s\S]*?<\/span>/, "SID label must exist"),
    />\s*SID chip\s*</,
  );
  assert.match(idTag("sid-model-label"), /class="[^"]*c64Caps/);
  assert.match(
    fragment(
      /<span[^>]*id="latency-mode-label"[^>]*>[\s\S]*?<\/span>/,
      "Audio mode label must exist",
    ),
    />\s*Audio mode\s*</,
  );
  assert.match(idTag("latency-mode-label"), /class="[^"]*c64Caps/);
  assert.match(
    fragment(
      /<h3[^>]*id="sid-model-help-title"[^>]*>[\s\S]*?<\/h3>/,
      "SID chip help title must exist",
    ),
    />\s*SID chip\s*</,
  );
  assert.match(
    fragment(
      /<h3[^>]*id="latency-mode-help-title"[^>]*>[\s\S]*?<\/h3>/,
      "Audio mode help title must exist",
    ),
    />\s*Audio mode\s*</,
  );
  assert.ok(
    html.includes('<span class="c64Caps">Drum boost ($D418)</span>'),
    "The drum boost label must wrap only its static text",
  );
  assert.match(buttonHtml("btn-restart"), /<span class="c64Caps">Restart<\/span>/);
  assert.match(
    fragment(/<button\b[^>]*id="btn-directives-modal"[\s\S]*?<\/button>/, "Docs button must exist"),
    />\s*Ocean assembler docs\s*</,
  );
  assert.match(idTag("btn-directives-modal"), /class="[^"]*c64Caps/);
  assert.match(idTag("asm-compile-state"), /class="[^"]*c64Caps/);
  assert.match(
    idTag("asm-compile-badge"),
    /aria-live="polite"/,
    "The compile status badge must announce updates politely",
  );
  assert.match(
    idTag("asm-compile-badge"),
    /aria-atomic="true"/,
    "The compile status badge must announce status and detail together",
  );
  assert.doesNotMatch(
    idTag("asm-compile-badge"),
    /c64Caps/,
    "The badge container holds the dynamic detail and must not gain c64Caps",
  );
  assert.match(
    fragment(
      /<span[^>]*id="asm-compile-state"[^>]*>[\s\S]*?<\/span\s*>/,
      "The compile badge state must exist",
    ),
    />\s*Assembled OK\s*</,
  );
  assert.match(buttonHtml("btn-reassemble"), />\s*Assemble and run\s*</);
  assert.match(idTag("btn-reassemble"), /class="[^"]*c64Caps/);
  assert.match(
    fragment(/<button\b[^>]*id="btn-stats-nerds"[\s\S]*?<\/button>/, "Stats button must exist"),
    />\s*Stats for nerds\s*</,
  );
  assert.match(idTag("btn-stats-nerds"), /class="[^"]*c64Caps/);
  assert.match(buttonHtml("btn-narrative-modal"), />\s*The story\s*</);
  assert.match(idTag("btn-narrative-modal"), /class="[^"]*c64Caps/);
  const sourcePrefix = fragment(
    /<span class="c64Caps">5\. Ocean source:<\/span\s*>/,
    "The source title must wrap only its static prefix",
  );
  assert.match(sourcePrefix, /5\. Ocean source:/);

  for (const [tab, text] of [
    ["all", "All panels"],
    ["monitor", "Monitor"],
    ["tunes", "Tunes"],
    ["asm", "Source"],
  ]) {
    assert.match(dataTag("mobile-tab", tab), /class="[^"]*c64Caps/);
    assert.match(
      fragment(
        new RegExp(`<button\\b[^>]*data-mobile-tab="${tab}"[^>]*>[\\s\\S]*?</button>`),
        `Mobile tab ${tab} must exist`,
      ),
      new RegExp(`>\\s*${text}\\s*<`),
    );
  }
  for (const [filter, text] of [
    ["all", "All"],
    ["music", "Music"],
    ["sfx", "SFX / drums"],
  ]) {
    assert.match(dataTag("filter", filter), /class="[^"]*c64Caps/);
    assert.match(
      fragment(
        new RegExp(`<button\\b[^>]*data-filter="${filter}"[^>]*>[\\s\\S]*?</button>`),
        `Filter ${filter} must exist`,
      ),
      new RegExp(`>\\s*${text}\\s*<`),
    );
  }
  for (const name of [
    "Voice 1 ($D400)",
    "Voice 2 ($D407)",
    "Voice 3 ($D40E)",
    "Filter and $D418 DAC",
  ]) {
    assert.ok(
      html.includes(`<span class="voiceCard-name c64Caps">${name}</span>`),
      `Voice name "${name}" must wrap only its static text`,
    );
  }
  for (const label of ["Frame:", "CPU PC:", "$D418 writes/frm:"]) {
    assert.ok(
      html.includes(`<span class="telemetrySummary-label c64Caps">${label}</span>`),
      `Telemetry label "${label}" must wrap only its static text`,
    );
  }
  assert.ok(
    html.includes('<span class="sidStrip-label c64Caps">SID registers ($D400-$D418):</span>'),
    "The SID strip label must wrap only its static text",
  );
  assert.match(
    fragment(
      /<span class="morseBanner-badge c64Caps"[\s\S]*?<\/span\s*>/,
      "Morse badge must exist",
    ),
    /Secret Morse transmitter active/,
  );
  for (const id of ["btn-close-modal", "btn-close-narrative-modal"]) {
    const closeButton = buttonHtml(id);
    assert.match(closeButton, /class="[^"]*c64Caps/);
    assert.match(closeButton, /\bClose\b/);
  }

  const capsRule = css.match(/\.c64Caps\s*\{[^}]*\}/)?.[0];
  assert.ok(capsRule, "Linked stylesheets must define .c64Caps");
  assert.match(capsRule, /text-transform:\s*uppercase/);

  for (const id of [
    "asm-compile-detail",
    "digi-boost-val",
    "source-file-name",
    "latency-mode-value",
    "sid-model-value",
    "now-playing-pill",
    "morse-state-readout",
  ]) {
    assert.doesNotMatch(
      idTag(id),
      /c64Caps/,
      `#${id} carries dynamic content and must keep its case`,
    );
  }
});

test("Audio Mode help popover opens, closes and restores focus", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    const trigger = harness.elementsById.get("latency-mode-help-trigger");
    const panel = harness.elementsById.get("latency-mode-help-panel");
    assert.equal(trigger.tagName, "BUTTON");
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(panel.hidden, true, "The fallback must start closed");
    assert.equal(typeof panel.showPopover, "undefined", "The harness must exercise the fallback");

    trigger.click();
    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    assert.ok(trigger.classList.contains("helpPopover-trigger-isExpanded"));
    assert.equal(panel.hidden, false);
    assert.ok(panel.classList.contains("helpPopover-panel-isOpen"));
    assert.equal(globalThis.document.activeElement, panel);

    const closeButton = harness.elementsById.get("latency-mode-help-close");
    closeButton.click();
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.ok(!trigger.classList.contains("helpPopover-trigger-isExpanded"));
    assert.ok(!panel.classList.contains("helpPopover-panel-isOpen"));
    assert.equal(panel.hidden, true);
    assert.equal(globalThis.document.activeElement, trigger);

    trigger.click();
    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    trigger.click();
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(panel.hidden, true);
    assert.equal(globalThis.document.activeElement, trigger);

    trigger.click();
    globalThis.document.dispatchEvent("keydown", { key: "Escape" });
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(panel.hidden, true);
    assert.equal(globalThis.document.activeElement, trigger);

    trigger.click();
    globalThis.document.dispatchEvent("pointerdown", {
      target: harness.elementsById.get("btn-play"),
    });
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(panel.hidden, true);

    const sidToggle = harness.elementsById.get("chk-sid-8580");
    sidToggle.checked = true;
    sidToggle.dispatchEvent("change");
    assert.equal(player.getState().sidModel8580, true);
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("help panels position near the trigger and clear inline position on phones", () => {
  const harness = createBrowserHarness({
    hardwareSampleRate: 44100,
    viewport: { width: 1280, height: 900 },
  });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    const trigger = harness.elementsById.get("latency-mode-help-trigger");
    const panel = harness.elementsById.get("latency-mode-help-panel");
    trigger.width = 40;
    trigger.height = 20;
    panel.width = 380;
    panel.height = 200;

    trigger.click();
    assert.equal(panel.style.left, "8px", "The panel must clamp to the viewport edge");
    assert.equal(panel.style.top, "28px", "The panel must sit below the trigger");
    assert.equal(panel.style.transform, "none");

    globalThis.window.innerWidth = 390;
    globalThis.window.dispatchEvent("resize");
    assert.equal(panel.style.left, "", "Phone layout must use the CSS bottom sheet");
    assert.equal(panel.style.top, "");
    assert.equal(panel.style.transform, "");

    const menuTrigger = harness.elementsById.get("btn-topbar-menu");
    const menuPanel = harness.elementsById.get("topbar-menu-panel");
    menuTrigger.getBoundingClientRect = () => ({
      left: 346,
      right: 380,
      top: 6,
      bottom: 40,
      width: 34,
      height: 34,
    });
    menuPanel.width = 248;
    menuPanel.height = 190;
    menuTrigger.click();
    assert.equal(menuPanel.style.left, "132px", "Mobile menu must anchor below trigger right edge");
    assert.equal(menuPanel.style.top, "46px", "Mobile menu must sit directly below the trigger");
    assert.equal(menuPanel.style.bottom, "auto", "Mobile menu must not drop to a bottom sheet");
    assert.equal(menuPanel.style.transform, "none");

    view.destroy();
  } finally {
    harness.restoreGlobals();
  }
});

test("Stats defaults to 62.5Hz when diagnostics omit the rate", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const overlay = createAudioDiagnosticsOverlay({
    document: globalThis.document,
    player: { getAudioDiagnostics: () => ({}) },
    window: globalThis.window,
  });
  try {
    const value = globalThis.document.querySelector('[data-metric="context:telemetry"]');
    assert.ok(value, "Stats must have a telemetry rate value");
    assert.equal(value.textContent, "62.5Hz");
  } finally {
    overlay.stop();
    harness.restoreGlobals();
  }
});

test("Stats shows the interactive audio mode", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const overlay = createAudioDiagnosticsOverlay({
    document: globalThis.document,
    player: { getAudioDiagnostics: () => ({ latencyHint: "interactive" }) },
    window: globalThis.window,
  });
  try {
    const value = globalThis.document.querySelector('[data-metric="latency:mode"]');
    assert.equal(value.textContent, "interactive");
  } finally {
    overlay.stop();
    harness.restoreGlobals();
  }
});

test("Stats latency help links to the audio delay guide", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const overlay = createAudioDiagnosticsOverlay({
    document: globalThis.document,
    player: { getAudioDiagnostics: () => ({ latencyHint: "playback" }) },
    window: globalThis.window,
  });
  try {
    const value = globalThis.document.querySelector('[data-metric="latency:mode"]');
    const help = value.closest(".statsPanel-item").children[2];
    const link = globalThis.document.querySelector(".statsPanel-help a");

    assert.ok(link, "The latency mode help must include a link");
    assert.equal(link.tagName, "A", "The help link must be an anchor");
    assert.equal(link.parentElement, help, "The link must belong to the latency mode help");
    assert.equal(link.textContent, "Audio delay help");
    assert.equal(
      link.getAttribute("href"),
      "https://github.com/charlesroper/C64_music/blob/main/docs/audio-latency.md",
    );
    assert.equal(link.getAttribute("tabindex"), null, "The link must stay keyboard reachable");
  } finally {
    overlay.stop();
    harness.restoreGlobals();
  }
});

test("Stats latency help describes the audio trade-off and default", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const overlay = createAudioDiagnosticsOverlay({
    document: globalThis.document,
    player: { getAudioDiagnostics: () => ({ latencyHint: "playback" }) },
    window: globalThis.window,
  });
  try {
    const value = globalThis.document.querySelector('[data-metric="latency:mode"]');
    const helpText = value.closest(".statsPanel-item").children[2].textContent;

    assert.match(helpText, /Interactive responds sooner/);
    assert.match(helpText, /crackle/);
    assert.match(helpText, /0\.2 seconds/);
    assert.match(helpText, /default/);
    assert.match(helpText, /Firefox uses its own buffer setting/);
    assert.doesNotMatch(helpText, /Firefox uses its own setting/);
    assert.doesNotMatch(helpText, /Interactive is the default/);

    const latencyDescription = globalThis.document.querySelector(
      ".statsPanel-group--latency .statsPanel-groupDescription",
    ).textContent;
    assert.equal(
      latencyDescription,
      "Output delay and buffer hints. A larger buffer is safer but adds delay. In testing, Chromium playback and a 4096-frame Firefox buffer avoided crackles.",
    );

    const outHelp = globalThis.document
      .querySelector('[data-metric="latency:out"]')
      .closest(".statsPanel-item").children[2].textContent;
    assert.match(outHelp, /Very low values can cause clicks\./);
    assert.doesNotMatch(outHelp, /Low values can pop/);

    const intro = globalThis.document.querySelector(".statsPanel-helpIntro").textContent;
    assert.equal(
      intro,
      "A window is about one second, and window values reset each second. Session peaks last until you reload the page, so check peak when a spike has passed.",
    );
    assert.doesNotMatch(intro, /Audio delay help/i);
  } finally {
    overlay.stop();
    harness.restoreGlobals();
  }
});

test("Stats help defines the engine, deadlines and percentiles in plain language", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const overlay = createAudioDiagnosticsOverlay({
    document: globalThis.document,
    player: { getAudioDiagnostics: () => ({}) },
    window: globalThis.window,
  });

  try {
    const item = (metric) =>
      globalThis.document.querySelector(`[data-metric="${metric}"]`).closest(".statsPanel-item");
    const helpText = (metric) => item(metric).children[2].textContent;

    assert.equal(item("context:backend").children[0].textContent, "engine");
    assert.equal(
      helpText("context:backend"),
      "Audio engine in use: worklet (normal) or in-thread (fallback).",
    );
    assert.equal(helpText("process:p50"), "Half of audio callbacks were faster.");
    assert.equal(
      helpText("process:p95"),
      "95% of audio callbacks were faster, so this is a near-worst case.",
    );
    assert.equal(
      helpText("deadlines:missedTotal"),
      "Audio blocks dropped entirely since page load.",
    );
    assert.equal(
      helpText("deadlines:missedWindow"),
      "Audio blocks dropped entirely in the current window.",
    );
    assert.equal(
      helpText("deadlines:missedPeak"),
      "Worst dropped-block count in a window since page load.",
    );

    assert.equal(
      globalThis.document.querySelector(".statsPanel-group--events .statsPanel-groupDescription")
        .textContent,
      "Recent audio-context state changes.",
    );
    assert.equal(
      globalThis.document.querySelectorAll(".statsPanel-group--events .statsPanel-help").length,
      0,
      "The Events item help must not repeat the group description",
    );
  } finally {
    overlay.stop();
    harness.restoreGlobals();
  }
});

test("Stats groups metrics and keeps each label with its value", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const overlay = createAudioDiagnosticsOverlay({
    document: globalThis.document,
    player: {
      getAudioDiagnostics: () => ({
        backend: "worklet",
        contextState: "running",
        sampleRate: 48000,
        telemetryHz: 62.5,
        latencyHint: "playback",
        baseLatency: 0.0027,
        outputLatency: 0.01,
        processCalls: 375,
        p50Us: 30,
        p95Us: 1020,
        p99Us: 1020,
        maxUs: 1000,
        processPeakUs: 16000,
        budgetUs: 2666.67,
        renderAudioMaxUs: 900,
        renderAudioPeakUs: 14000,
        packTelemetryMaxUs: 100,
        packTelemetryPeakUs: 2000,
        postMessageMaxUs: 20,
        postMessagePeakUs: 300,
        applyGainMaxUs: 5,
        applyGainPeakUs: 50,
        lateQuanta: 64,
        lateWindow: 2,
        latePeakWindow: 6,
        missedQuanta: 1,
        missedWindow: 1,
        missedPeakWindow: 3,
        telemetryDrops: 10,
        telemetryDropWindow: 2,
        telemetryDropPeakWindow: 4,
        gain: 1,
        playing: true,
        contextEvents: [{ state: "running" }],
      }),
    },
    window: globalThis.window,
    getFrameDiagnostics: () => ({
      frameCalls: 60,
      frameP50Ms: 1.25,
      frameP95Ms: 4.5,
      frameMaxMs: 8,
      framePeakMs: 16,
    }),
  });

  try {
    const groups = globalThis.document.querySelectorAll(".statsPanel-group");
    assert.equal(groups.length, 6, "Stats must render six metric groups");
    for (const id of ["context", "latency", "process", "deadlines", "telemetry", "events"]) {
      assert.ok(
        globalThis.document.querySelector(`.statsPanel-group--${id}`),
        `Stats must render the ${id} group`,
      );
    }
    assert.equal(
      globalThis.document.querySelector(".statsPanel-title").textContent,
      "Stats for nerds",
      "The Stats title must use sentence case in source",
    );
    assert.ok(
      globalThis.document.querySelector(".statsPanel-title").classList.contains("c64Caps"),
      "The Stats title must gain uppercase through CSS",
    );
    assert.deepEqual(
      Array.from(globalThis.document.querySelectorAll(".statsPanel-groupTitle")).map(
        (el) => el.children[0]?.textContent,
      ),
      ["Context", "Latency", "Process", "Deadlines", "Telemetry", "Events"],
      "Every Stats group title must use sentence case in source",
    );
    const processTitle = globalThis.document.querySelector(
      ".statsPanel-group--process .statsPanel-groupTitle",
    );
    assert.equal(processTitle.children[1].textContent, " (ms)");
    assert.ok(!processTitle.children[1].classList.contains("c64Caps"));
    assert.ok(
      processTitle.children[0].classList.contains("c64Caps"),
      "Only the Process word must gain uppercase through CSS",
    );
    assert.equal(
      globalThis.document.querySelectorAll(".statsPanel-groupDescription").length,
      6,
      "Every group must have a help description",
    );
    for (const description of globalThis.document.querySelectorAll(
      ".statsPanel-groupDescription",
    )) {
      assert.ok(description.textContent.length > 0, "Every group description must have text");
    }
    assert.match(
      globalThis.document.querySelector(".statsPanel-helpIntro").textContent,
      /window is about one second/i,
    );

    const value = (metric) =>
      globalThis.document.querySelector(`[data-metric="${metric}"]`)?.textContent;
    assert.equal(value("context:telemetry"), "62.5Hz");
    assert.equal(value("process:peak"), "16.00");
    assert.equal(value("process:renderPeak"), "14.00");
    assert.equal(value("process:packPeak"), "2.00");
    assert.equal(value("process:postPeak"), "0.30");
    assert.equal(value("process:gainPeak"), "0.05");
    assert.equal(value("process:framePeak"), "16.00");
    assert.equal(value("process:frameCalls"), "60");
    assert.equal(value("deadlines:latePeak"), "6");
    assert.equal(value("deadlines:missedPeak"), "3");
    assert.equal(value("telemetry:dropsPeak"), "4");
    assert.equal(value("telemetry:volume"), "1.00");

    for (const item of globalThis.document.querySelectorAll(".statsPanel-item")) {
      assert.equal(item.children[0].className, "statsPanel-label");
      assert.ok(item.children[1].classList.contains("statsPanel-value"));
      if (item.parentElement.classList.contains("statsPanel-group--events")) {
        assert.equal(
          item.children.length,
          2,
          "The Events item must use the group description instead of duplicate help",
        );
        continue;
      }
      assert.equal(item.children.length, 3, "Each metric must have label, value and help");
      assert.equal(item.children[2].className, "statsPanel-help");
      assert.ok(item.children[2].textContent.length > 0, "Every metric needs a help description");
    }
    assert.equal(
      globalThis.document.querySelectorAll(".statsPanel-help").length,
      37,
      "All metrics except Events must have help text",
    );
  } finally {
    overlay.stop();
    harness.restoreGlobals();
  }
});

test("Stats colour-codes values by health", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const overlay = createAudioDiagnosticsOverlay({
    document: globalThis.document,
    player: {
      getAudioDiagnostics: () => ({
        backend: "worklet",
        contextState: "running",
        outputLatency: 0.0128,
        processCalls: 375,
        p50Us: 30,
        p95Us: 1020,
        p99Us: 1600,
        maxUs: 3000,
        processPeakUs: 37000,
        packTelemetryMaxUs: 100,
        packTelemetryPeakUs: 2000,
        postMessageMaxUs: 20,
        postMessagePeakUs: 37000,
        applyGainMaxUs: 5,
        applyGainPeakUs: 50,
        lateWindow: 2,
        latePeakWindow: 11,
        missedWindow: 0,
        missedPeakWindow: 0,
        telemetryDropWindow: 0,
        telemetryDropPeakWindow: 13,
      }),
    },
    window: globalThis.window,
    getFrameDiagnostics: () => ({
      frameP50Ms: 4,
      frameP95Ms: 17,
      frameMaxMs: 59,
      framePeakMs: 92,
    }),
  });

  try {
    const health = (metric) =>
      globalThis.document.querySelector(`[data-metric="${metric}"]`)?.dataset.health;
    const healthClass = (metric, state) =>
      globalThis.document
        .querySelector(`[data-metric="${metric}"]`)
        ?.classList.contains(`statsPanel-health--${state}`);

    assert.equal(health("context:backend"), "normal");
    assert.equal(healthClass("context:backend", "normal"), true);
    assert.equal(health("context:ctx"), "normal");
    assert.equal(health("latency:out"), "bad", "12.8ms output buffer is bad");
    assert.equal(healthClass("latency:out", "bad"), true);
    assert.equal(health("process:p50"), "normal");
    assert.equal(health("process:p95"), "pressure", "1.02ms is under pressure");
    assert.equal(healthClass("process:p95", "pressure"), true);
    assert.equal(health("process:p99"), "pressure", "1.60ms is under pressure");
    assert.equal(health("process:max"), "pressure", "3ms is under pressure");
    assert.equal(health("process:peak"), "bad", "37ms peak is bad");
    assert.equal(health("process:packPeak"), "pressure");
    assert.equal(health("process:postPeak"), "bad");
    assert.equal(health("process:gainPeak"), "normal");
    assert.equal(health("process:frameP50"), "pressure");
    assert.equal(health("process:frameP95"), "bad");
    assert.equal(health("process:frameMax"), "bad");
    assert.equal(health("process:framePeak"), "bad");
    assert.equal(health("deadlines:lateWindow"), "pressure");
    assert.equal(health("deadlines:latePeak"), "bad");
    assert.equal(health("deadlines:missedWindow"), "normal");
    assert.equal(health("telemetry:dropsWindow"), "normal");
    assert.equal(health("telemetry:dropsPeak"), "bad");
    assert.equal(health("process:budget"), undefined, "Unlisted values stay neutral");
    assert.equal(health("process:renderPeak"), undefined, "Unlisted values stay neutral");
  } finally {
    overlay.stop();
    harness.restoreGlobals();
  }
});

test("Stats help mode includes a health legend", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const overlay = createAudioDiagnosticsOverlay({
    document: globalThis.document,
    player: { getAudioDiagnostics: () => ({}) },
    window: globalThis.window,
  });

  try {
    const legend = globalThis.document.querySelector(".statsPanel-healthLegend");
    assert.ok(legend, "Stats must include a health legend");
    const items = globalThis.document.querySelectorAll(".statsPanel-healthLegendItem");
    assert.equal(items.length, 3, "Legend must list three health states");
    assert.deepEqual(
      items.map((item) => item.textContent),
      ["normal", "under pressure", "bad"],
    );
    assert.deepEqual(
      items.map((item) => item.dataset.health),
      ["normal", "pressure", "bad"],
    );
    assert.deepEqual(
      items.map((item) =>
        ["normal", "pressure", "bad"].find((s) =>
          item.classList.contains(`statsPanel-health--${s}`),
        ),
      ),
      ["normal", "pressure", "bad"],
    );
  } finally {
    overlay.stop();
    harness.restoreGlobals();
  }
});

test("Stats help mode expands descriptions and closes back to compact", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const overlay = createAudioDiagnosticsOverlay({
    document: globalThis.document,
    player: { getAudioDiagnostics: () => ({}) },
    window: globalThis.window,
  });

  try {
    const button = globalThis.document.querySelector(".statsPanel-helpToggle");
    assert.ok(button, "Stats must have a help toggle");
    assert.match(button.innerHTML, /#icon-help/);
    assert.equal(button.getAttribute("aria-label"), "Explain stats");
    assert.equal(button.getAttribute("aria-expanded"), "false");
    assert.equal(button.classList.contains("statsPanel-helpToggle-isExpanded"), false);
    assert.ok(!overlay.element.classList.contains("statsPanel-isHelp"));
    const countCloseIcons = () =>
      [...overlay.element.querySelectorAll(".statsPanel-helpToggle")].filter((btn) =>
        /#icon-close/.test(btn.innerHTML),
      ).length;
    assert.equal(countCloseIcons(), 1, "Compact Stats panel must render one close icon");

    button.click();
    assert.ok(overlay.element.classList.contains("statsPanel-isHelp"));
    assert.equal(button.classList.contains("statsPanel-helpToggle-isExpanded"), true);
    assert.equal(button.getAttribute("aria-label"), "Close stats explanation");
    assert.equal(button.getAttribute("aria-expanded"), "true");
    assert.match(button.innerHTML, /#icon-help/);
    assert.equal(countCloseIcons(), 1, "Expanded Stats help must render only one close icon");

    overlay.element.scrollTop = 480;
    button.click();
    assert.ok(!overlay.element.classList.contains("statsPanel-isHelp"));
    assert.equal(button.classList.contains("statsPanel-helpToggle-isExpanded"), false);
    assert.equal(button.getAttribute("aria-expanded"), "false");

    button.click();
    assert.equal(overlay.element.scrollTop, 0, "Reopening help must return to the introduction");
    assert.ok(overlay.element.classList.contains("statsPanel-isHelp"));

    overlay.hide();
    assert.ok(!overlay.element.classList.contains("statsPanel-isHelp"));
    assert.equal(button.classList.contains("statsPanel-helpToggle-isExpanded"), false);
    assert.equal(button.getAttribute("aria-expanded"), "false");
    assert.ok(overlay.element.classList.contains("hidden"));

    overlay.show();
    assert.ok(!overlay.element.classList.contains("statsPanel-isHelp"));
    button.click();
    assert.ok(overlay.element.classList.contains("statsPanel-isHelp"));
    button.click();
    assert.ok(!overlay.element.classList.contains("statsPanel-isHelp"));
    assert.match(button.innerHTML, /#icon-help/);
  } finally {
    overlay.stop();
    harness.restoreGlobals();
  }
});

test("boot sequence hides the workbench and hands off to a playing Wizball", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  try {
    const booted = await bootWorkbench();
    assert.equal(globalThis.document.body.dataset.bootState, "booting");
    assert.ok(
      !harness.elementsById.get("boot-sequence").classList.contains("hidden"),
      "Boot overlay must be visible",
    );
    assert.ok(!booted.boot.getState().completed, "Boot must still be running");
    assert.doesNotMatch(
      harness.elementsById.get("now-playing-pill").textContent,
      /Wizball/,
      "Track must not be selected before the boot completes",
    );

    booted.boot.skip();
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(globalThis.document.body.dataset.bootState, undefined);
    assert.ok(
      harness.elementsById.get("boot-sequence").classList.contains("hidden"),
      "Boot overlay must hide after handoff",
    );
    assert.match(
      harness.elementsById.get("now-playing-pill").textContent,
      /Wizball/,
      "Wizball must be selected at handoff",
    );
    assert.equal(booted.player.getState().isPlaying, true);
  } finally {
    harness.restoreGlobals();
  }
});

test("Stats for Nerds button toggles the audio diagnostics overlay", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  let diagnostics = null;
  try {
    const booted = await bootWorkbench({ skipBoot: true });
    diagnostics = booted.diagnostics;
    const btnStats = harness.elementsById.get("btn-stats-nerds");

    assert.ok(diagnostics, "Audio diagnostics overlay must exist");
    assert.ok(
      diagnostics.element.classList.contains("hidden"),
      "Overlay must start hidden without ?audioDebug=1",
    );
    assert.ok(!btnStats.classList.contains("button-isToggled"), "Stats button must start inactive");

    btnStats.click();
    assert.ok(!diagnostics.element.classList.contains("hidden"));
    assert.ok(btnStats.classList.contains("button-isToggled"));

    btnStats.click();
    assert.ok(diagnostics.element.classList.contains("hidden"));
    assert.ok(!btnStats.classList.contains("button-isToggled"));
  } finally {
    diagnostics?.stop();
    harness.restoreGlobals();
  }
});

test("audio mode boots playback by default and reaches the AudioContext", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  try {
    globalThis.window.location = { search: "" };
    const booted = await bootWorkbench({ skipBoot: true });
    booted.player.prepareAudio();

    assert.equal(booted.player.getState().latencyHint, "playback");
    assert.equal(booted.player.getAudioDiagnostics().latencyHint, "playback");
    assert.equal(harness.audioState.ctx.latencyHint, "playback");
    assert.equal(harness.elementsById.get("latency-mode-value").textContent, "PLAYBACK");
    assert.equal(harness.elementsById.get("chk-latency-interactive").checked, false);
  } finally {
    harness.restoreGlobals();
  }
});

test("stored interactive audio mode boots without a URL override", async () => {
  const harness = createBrowserHarness({
    hardwareSampleRate: 48000,
    localStorage: { "galway2664.audioMode.v1": "interactive" },
  });
  try {
    globalThis.window.location = { search: "" };
    const booted = await bootWorkbench({ skipBoot: true });
    booted.player.prepareAudio();

    assert.equal(booted.player.getState().latencyHint, "interactive");
    assert.equal(harness.audioState.ctx.latencyHint, "interactive");
    assert.equal(harness.elementsById.get("latency-mode-value").textContent, "INTERACTIVE");
    assert.equal(harness.elementsById.get("chk-latency-interactive").checked, true);
  } finally {
    harness.restoreGlobals();
  }
});

test("stored playback audio mode boots without a URL override", async () => {
  const harness = createBrowserHarness({
    hardwareSampleRate: 48000,
    localStorage: { "galway2664.audioMode.v1": "playback" },
  });
  try {
    globalThis.window.location = { search: "" };
    const booted = await bootWorkbench({ skipBoot: true });
    booted.player.prepareAudio();

    assert.equal(booted.player.getState().latencyHint, "playback");
    assert.equal(harness.audioState.ctx.latencyHint, "playback");
    assert.equal(harness.elementsById.get("latency-mode-value").textContent, "PLAYBACK");
    assert.equal(harness.elementsById.get("chk-latency-interactive").checked, false);
  } finally {
    harness.restoreGlobals();
  }
});

test("?latency=interactive overrides stored playback without saving", async () => {
  const harness = createBrowserHarness({
    hardwareSampleRate: 48000,
    localStorage: { "galway2664.audioMode.v1": "playback" },
  });
  try {
    globalThis.window.location = { search: "?latency=interactive" };
    const booted = await bootWorkbench({ skipBoot: true });
    booted.player.prepareAudio();

    assert.equal(booted.player.getState().latencyHint, "interactive");
    assert.equal(harness.audioState.ctx.latencyHint, "interactive");
    assert.equal(harness.elementsById.get("chk-latency-interactive").checked, true);
    assert.equal(
      harness.localStorage.getItem("galway2664.audioMode.v1"),
      "playback",
      "A URL override must not overwrite the stored choice",
    );
  } finally {
    harness.restoreGlobals();
  }
});

test("?latency=playback overrides stored interactive for one load", async () => {
  const harness = createBrowserHarness({
    hardwareSampleRate: 48000,
    localStorage: { "galway2664.audioMode.v1": "interactive" },
  });
  try {
    globalThis.window.location = { search: "?latency=playback" };
    const booted = await bootWorkbench({ skipBoot: true });

    assert.equal(booted.player.getState().latencyHint, "playback");
    assert.equal(harness.localStorage.getItem("galway2664.audioMode.v1"), "interactive");
  } finally {
    harness.restoreGlobals();
  }
});

test("?render=minimal is ignored and the workbench renders", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  try {
    globalThis.window.location = { search: "?render=minimal" };
    const booted = await bootWorkbench({ skipBoot: true });

    assert.ok(!globalThis.document.body.classList.contains("render-minimal"));
    assert.equal("state" in booted.view, false);
    assert.equal(globalThis.window.__workbenchPlayer, booted.player);
    assert.equal(globalThis.window.__workbenchState, undefined);
    assert.equal(globalThis.__workbenchState, undefined);
    assert.equal(globalThis.document.body.dataset.workbenchReady, "true");
    assert.equal(
      globalThis.document.getElementById("status-led").classList.contains("topBar-led-isReady"),
      true,
    );

    for (const timestamp of [2000, 2016, 2033, 2050, 2066, 2083, 2100]) {
      harness.stepAnimationFrame(timestamp);
    }
    assert.ok(
      booted.view.getFrameDiagnostics().frameCalls > 0,
      "The boot handoff must resume the normal render loop",
    );
  } finally {
    harness.restoreGlobals();
  }
});

test("telemetry debug flags and gating are removed", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  try {
    globalThis.window.location = { search: "?telemetry=off&telemetry=30" };
    const booted = await bootWorkbench({ skipBoot: true });

    assert.equal(booted.player.getState().telemetryHz, 62.5);
    assert.equal(booted.player.getAudioDiagnostics().telemetryHz, 62.5);
    assert.equal(harness.elementsById.has("hw-group-telemetry"), false);
    assert.equal(harness.elementsById.has("chk-telemetry-high"), false);
    assert.equal(typeof booted.player.setTelemetryEnabled, "undefined");
    assert.equal(typeof booted.player.setTelemetryHz, "undefined");
    assert.equal("telemetryEnabled" in booted.player.getState(), false);
    assert.equal("telemetryLockedOff" in booted.player.getState(), false);
  } finally {
    harness.restoreGlobals();
  }
});

test("tapping PLAY on mobile while WASM/.asm assets are still downloading unlocks AudioContext inside the tap gesture and starts audio when ready", async () => {
  const harness = createBrowserHarness({
    hardwareSampleRate: 48000,
    rejectSampleRateOption: false,
  });

  try {
    // Delay fetch by 80ms to simulate mobile network latency
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      await new Promise((r) => setTimeout(r, 80));
      return origFetch(url);
    };

    const bootPromise = bootWorkbench({ skipBoot: true });
    // Wait 10ms so setupUIHandlers() has run, but fetches have NOT completed yet
    await new Promise((r) => setTimeout(r, 10));

    // User taps PLAY while assets are still loading
    harness.elementsById.get("btn-play").click();

    // AudioContext MUST be created & resumed synchronously during the user tap gesture (iOS requirement)
    assert.ok(
      harness.audioState.ctx,
      "AudioContext must be created synchronously during early tap",
    );
    assert.equal(
      harness.audioState.ctx.state,
      "running",
      "AudioContext must resume during gesture",
    );

    // Wait for fetches + WASM assembly to complete
    const { player } = await bootPromise;
    const deadline = Date.now() + 5000;
    while (
      harness.elementsById.get("play-label").textContent === "Loading..." &&
      Date.now() < deadline
    ) {
      await new Promise((r) => setTimeout(r, 20));
    }

    assert.equal(harness.elementsById.get("play-label").textContent, "Pause");
    const stats = pullAudioFrames(player, 16);
    assert.ok(stats.peakL > 0.1, `Expected audio after delayed load, got peak=${stats.peakL}`);
  } finally {
    harness.restoreGlobals();
  }
});

function createBootClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  const add = (fn, ms, interval) => {
    const id = ++seq;
    timers.set(id, { fn, ms, at: now + ms, interval });
    return id;
  };
  const cancel = (id) => timers.delete(id);
  return {
    schedule: (fn, ms) => add(fn, ms, false),
    cancel,
    setIntervalFn: (fn, ms) => add(fn, ms, true),
    clearIntervalFn: cancel,
    advance(ms) {
      const end = now + ms;
      while (true) {
        let next = null;
        for (const [id, timer] of timers) {
          if (timer.at <= end && (!next || timer.at < next.timer.at)) {
            next = { id, timer };
          }
        }
        if (!next) break;
        now = next.timer.at;
        if (next.timer.interval) next.timer.at += next.timer.ms;
        else timers.delete(next.id);
        next.timer.fn();
      }
      now = end;
    },
  };
}

test("gate tap after prewarm starts tape sound once and prepares player audio via Audio Lifecycle", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  const clock = createBootClock();
  try {
    const tape = { starts: 0, stops: 0 };
    const booted = await bootWorkbench({
      schedule: clock.schedule,
      cancel: clock.cancel,
      setIntervalFn: clock.setIntervalFn,
      clearIntervalFn: clock.clearIntervalFn,
      tapeSound: {
        start() {
          tape.starts++;
        },
        stop() {
          tape.stops++;
        },
      },
    });
    assert.equal(booted.boot.startTapeSound, undefined);

    const live = harness.elementsById.get("boot-live");
    clock.advance(1600);
    assert.equal(live.textContent, "Press play on tape to start Wizball");
    assert.equal(tape.starts, 0, "Tape sound must wait for the gate");

    globalThis.document.dispatchEvent("pointerdown");
    assert.equal(tape.starts, 1, "Gate tap must start tape sound exactly once");
    assert.ok(booted.player.getAudioContext(), "Audio Lifecycle must prepare player audio");
    assert.equal(booted.player.getAudioContext().state, "running");
  } finally {
    harness.restoreGlobals();
  }
});

test("gate tap before the player loads unlocks audio and the player adopts it", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  const clock = createBootClock();
  try {
    const origFetch = globalThis.fetch;
    let releaseFetch;
    const fetchGate = new Promise((resolve) => {
      releaseFetch = resolve;
    });
    globalThis.fetch = async (url) => {
      await fetchGate;
      return origFetch(url);
    };

    const bootPromise = bootWorkbench({
      schedule: clock.schedule,
      cancel: clock.cancel,
      setIntervalFn: clock.setIntervalFn,
      clearIntervalFn: clock.clearIntervalFn,
    });
    const live = harness.elementsById.get("boot-live");
    clock.advance(1600);
    assert.equal(live.textContent, "Press play on tape to start Wizball");

    // The player and its audio listeners do not exist yet. The gate tap is the
    // only audio gesture, so it must unlock the context itself.
    globalThis.document.dispatchEvent("pointerdown");
    assert.ok(harness.audioState.ctx, "The gate tap must unlock audio inside the gesture");
    assert.equal(harness.audioState.ctx.state, "running");

    releaseFetch();
    const { player } = await bootPromise;
    const tapeDeadline = Date.now() + 2000;
    while (harness.audioState.bufferSources < 1 && Date.now() < tapeDeadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(
      harness.audioState.bufferSources,
      1,
      "Tape sound must play the loading recording at the gate without the player",
    );
    const ctx = harness.audioState.ctx;
    const readyDeadline = Date.now() + 5000;
    while (!player.getAudioContext() && Date.now() < readyDeadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(player.getAudioContext(), ctx, "Player must adopt the gate-unlocked context");
    assert.equal(player.getAudioContext().state, "running");
  } finally {
    harness.restoreGlobals();
  }
});

test("touch gate tap unlocks audio on pointerup when pointerdown has no user activation", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  const clock = createBootClock();
  try {
    let userActivationActive = false;
    let constructedContexts = 0;
    const OrigCtx = globalThis.window.AudioContext;
    globalThis.window.AudioContext = class TouchGatedAudioContext extends OrigCtx {
      constructor(opts) {
        super(opts);
        constructedContexts++;
        if (userActivationActive) this.state = "running";
      }
      resume() {
        if (userActivationActive) this.state = "running";
        return Promise.resolve();
      }
    };

    await bootWorkbench({
      schedule: clock.schedule,
      cancel: clock.cancel,
      setIntervalFn: clock.setIntervalFn,
      clearIntervalFn: clock.clearIntervalFn,
    });
    const live = harness.elementsById.get("boot-live");
    clock.advance(1600);
    assert.equal(live.textContent, "Press play on tape to start Wizball");

    userActivationActive = false;
    globalThis.document.dispatchEvent("pointerdown", { pointerType: "touch" });
    globalThis.document.dispatchEvent("touchstart");
    await Promise.resolve();

    userActivationActive = true;
    globalThis.document.dispatchEvent("pointerup", { pointerType: "touch" });
    globalThis.document.dispatchEvent("touchend");
    globalThis.document.dispatchEvent("click", { pointerType: "touch" });
    await Promise.resolve();

    assert.equal(
      constructedContexts,
      1,
      "Touch tap must not construct a second AudioContext on pointerup",
    );
    assert.equal(
      harness.audioState.ctx?.state,
      "running",
      "Pointerup must resume the AudioContext for tape sound",
    );
    const tapeDeadline = Date.now() + 1000;
    while (harness.audioState.bufferSources < 1 && Date.now() < tapeDeadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(harness.audioState.bufferSources, 1, "Tape sound buffer source must be running");
  } finally {
    harness.restoreGlobals();
  }
});

test("skipping or destroying boot before unlock leaves tape sound silent on later gesture unlock", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  const clock = createBootClock();
  try {
    let userActivationActive = false;
    const OrigCtx = globalThis.window.AudioContext;
    globalThis.window.AudioContext = class TouchGatedAudioContext extends OrigCtx {
      constructor(opts) {
        super(opts);
        if (userActivationActive) this.state = "running";
      }
      resume() {
        if (userActivationActive) this.state = "running";
        return Promise.resolve();
      }
    };

    const { boot } = await bootWorkbench({
      schedule: clock.schedule,
      cancel: clock.cancel,
      setIntervalFn: clock.setIntervalFn,
      clearIntervalFn: clock.clearIntervalFn,
    });
    await new Promise((r) => setTimeout(r, 20));
    clock.advance(1600);
    assert.equal(
      harness.elementsById.get("boot-live").textContent,
      "Press play on tape to start Wizball",
    );

    // Touch pointerdown enters loading and arms tape sound while context is suspended.
    userActivationActive = false;
    globalThis.document.dispatchEvent("pointerdown", { pointerType: "touch" });
    assert.equal(harness.audioState.ctx?.state, "suspended");
    assert.equal(harness.audioState.bufferSources, 0);

    // Skip/destroy boot before pointerup unlocks audio.
    boot.skip();
    boot.destroy();

    // Later user gesture unlocks audio; tape sound must remain silent.
    userActivationActive = true;
    globalThis.document.dispatchEvent("pointerup", { pointerType: "touch" });
    globalThis.document.dispatchEvent("click", { pointerType: "touch" });
    await new Promise((r) => setTimeout(r, 40));

    assert.equal(harness.audioState.ctx?.state, "running");
    assert.equal(
      harness.audioState.bufferSources,
      0,
      "Skipping or destroying boot before unlock must prevent delayed tape noise",
    );
  } finally {
    harness.restoreGlobals();
  }
});

test("bootWorkbench reducedMotion reveals immediately, supports pendingPlayOnBoot, and returns lifecycle and handoff", async () => {
  // 1. Immediate reveal paused on reducedMotion: true
  const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
  try {
    const booted = await bootWorkbench({ reducedMotion: true });
    assert.ok(booted.audioLifecycle, "bootWorkbench must return audioLifecycle");
    assert.ok(booted.handoff, "bootWorkbench must return handoff");
    assert.equal(globalThis.document.body.dataset.bootState, undefined);
    assert.ok(harness.elementsById.get("boot-sequence").classList.contains("hidden"));
    assert.match(harness.elementsById.get("now-playing-pill").textContent, /Wizball/);
    assert.equal(booted.player.getState().isPlaying, false);

    booted.handoff.destroy();
    booted.audioLifecycle.destroy();
    booted.view.destroy();
  } finally {
    harness.restoreGlobals();
  }

  // 2. reducedMotion with delayed fetch and early PLAY tap starts playing on ready
  const delayedHarness = createBrowserHarness({ hardwareSampleRate: 48000 });
  try {
    const origFetch = globalThis.fetch;
    let releaseFetch = null;
    const fetchGate = new Promise((resolve) => {
      releaseFetch = resolve;
    });
    globalThis.fetch = async (url) => {
      await fetchGate;
      return origFetch(url);
    };

    const bootPromise = bootWorkbench({ reducedMotion: true });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(globalThis.document.body.dataset.bootState, undefined);
    assert.ok(delayedHarness.elementsById.get("boot-sequence").classList.contains("hidden"));

    delayedHarness.elementsById.get("btn-play").click();
    assert.equal(delayedHarness.elementsById.get("play-label").textContent, "Loading...");
    assert.equal(delayedHarness.audioState.ctx?.state, "running");

    releaseFetch();
    const booted = await bootPromise;
    assert.equal(booted.view.isPendingPlayOnBoot(), true);
    assert.equal(booted.player.getState().isPlaying, true);
    assert.equal(delayedHarness.elementsById.get("play-label").textContent, "Pause");

    booted.handoff.destroy();
    booted.audioLifecycle.destroy();
    booted.view.destroy();
  } finally {
    delayedHarness.restoreGlobals();
  }
});

test("bootWorkbench waits for AudioWorklet telemetry frameCount > 0 and renders scopes before fading", async () => {
  const installWorkletEnvironment = () => {
    const harness = createBrowserHarness({ hardwareSampleRate: 48000 });
    const clock = createBootClock();
    const prevWorkletNode = globalThis.AudioWorkletNode;
    const nodes = [];

    class FakeAudioWorkletNode {
      constructor(context, name, options) {
        this.context = context;
        this.name = name;
        this.options = options;
        this.port = {
          messages: [],
          onmessage: null,
          postMessage: (message) => this.port.messages.push(message),
        };
        nodes.push(this);
      }
      connect() {}
      disconnect() {}
    }

    globalThis.AudioWorkletNode = FakeAudioWorkletNode;
    const OrigCtx = globalThis.window.AudioContext;
    globalThis.window.AudioContext = class WorkletAudioContext extends OrigCtx {
      constructor(opts) {
        super(opts);
        this.audioWorklet = {
          addModule: async () => {},
        };
      }
    };

    return {
      harness,
      clock,
      nodes,
      restore() {
        globalThis.AudioWorkletNode = prevWorkletNode;
        harness.restoreGlobals();
      },
    };
  };

  // 1. Waits for worklet telemetry frameCount > 0 and renders scopes before fading.
  const env1 = installWorkletEnvironment();
  try {
    const booted = await bootWorkbench({
      schedule: env1.clock.schedule,
      cancel: env1.clock.cancel,
      setIntervalFn: env1.clock.setIntervalFn,
      clearIntervalFn: env1.clock.clearIntervalFn,
      tapeSound: { preload() {}, start() {}, stop() {} },
    });
    const overlay = env1.harness.elementsById.get("boot-sequence");

    env1.clock.advance(1600);
    globalThis.document.dispatchEvent("pointerdown");
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env1.nodes.length, 1, "Worklet node must construct after gate unlock");

    env1.nodes[0].port.onmessage({ data: { type: "ready", sampleRate: 48000 } });
    assert.equal(booted.player.getState().audioBackend, "worklet");

    env1.clock.advance(BOOT_LOADER_MS + 300 + BOOT_READY_MS);
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(booted.boot.getState().completed, true);
    assert.equal(booted.player.getState().isPlaying, true);
    assert.equal(
      globalThis.document.body.dataset.bootState,
      "booting",
      "Overlay must hold until first worklet Telemetry Snapshot arrives",
    );
    assert.ok(!overlay.classList.contains("bootSequence-isFading"));

    await new Promise((r) => setTimeout(r, 35));
    assert.equal(
      globalThis.document.body.dataset.bootState,
      "booting",
      "Boot state must remain while worklet frameCount is still 0",
    );

    const buffer = packTelemetry(
      {
        frameCount: 12,
        cpuPc: 0x1234,
        d418: 0,
        morseIndex: -1,
        sidRegs: new Uint8Array(TELEMETRY_SID_BYTES),
        scopeData: new Float32Array(TELEMETRY_SCOPE_SAMPLES),
        scanlineBorder: new Uint8Array(TELEMETRY_BORDER_BYTES),
        ram: new Uint8Array(TELEMETRY_RAM_BYTES),
        voices: [
          { freq: 0, pw: 0, ctrl: 0, env: 0 },
          { freq: 0, pw: 0, ctrl: 0, env: 0 },
          { freq: 0, pw: 0, ctrl: 0, env: 0 },
        ],
        filter: { fc: 0, res: 0, rout: 0, mode: 0, vol: 0 },
      },
      new ArrayBuffer(TELEMETRY_BUFFER_BYTES),
    );
    env1.nodes[0].port.onmessage({ data: { type: "telemetry", buffer } });

    const deadline = Date.now() + 500;
    while (globalThis.document.body.dataset.bootState === "booting" && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }

    assert.equal(globalThis.document.body.dataset.bootState, undefined);
    assert.ok(overlay.classList.contains("bootSequence-isFading"));
    assert.equal(
      String(env1.harness.elementsById.get("tel-frame").textContent),
      "12",
      "First worklet telemetry frame must render before fade starts",
    );

    booted.boot.destroy();
    booted.handoff.destroy();
    booted.audioLifecycle.destroy();
    booted.view.destroy();
  } finally {
    env1.restore();
  }

  // 2. Destroying boot while waiting for worklet telemetry cancels the wait timer cleanly.
  const env2 = installWorkletEnvironment();
  try {
    const booted = await bootWorkbench({
      schedule: env2.clock.schedule,
      cancel: env2.clock.cancel,
      setIntervalFn: env2.clock.setIntervalFn,
      clearIntervalFn: env2.clock.clearIntervalFn,
      tapeSound: { preload() {}, start() {}, stop() {} },
    });
    const overlay = env2.harness.elementsById.get("boot-sequence");
    env2.clock.advance(1600);
    globalThis.document.dispatchEvent("pointerdown");
    await new Promise((r) => setTimeout(r, 10));
    env2.nodes[0].port.onmessage({ data: { type: "ready", sampleRate: 48000 } });

    env2.clock.advance(BOOT_LOADER_MS + 300 + BOOT_READY_MS);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(globalThis.document.body.dataset.bootState, "booting");

    let clearedTimers = 0;
    const origClearTimeout = globalThis.clearTimeout;
    globalThis.clearTimeout = (id) => {
      clearedTimers++;
      return origClearTimeout(id);
    };
    booted.boot.destroy();
    assert.equal(
      clearedTimers,
      1,
      "boot.destroy() must cancel waitBeforeFade poll timer immediately",
    );
    assert.ok(overlay.classList.contains("hidden"));
    assert.ok(!overlay.classList.contains("bootSequence-isFading"));

    booted.handoff.destroy();
    booted.audioLifecycle.destroy();
    booted.view.destroy();
  } finally {
    env2.restore();
  }
});

test("CalVer version number appears inline after the intro sentence", async () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

  // Brand title keeps logo + accent; subtitle ends inline with #app-version
  const titleMatch = html.match(/<div class="topBar-title">([\s\S]*?)<\/div>/);
  const subtitleMatch = html.match(/<div class="topBar-subtitle">([\s\S]*?)<\/div>/);
  assert.ok(titleMatch, "index.html must contain topBar-title");
  assert.ok(subtitleMatch, "index.html must contain topBar-subtitle");

  assert.match(
    titleMatch[1],
    /<span[^>]*class="topBar-logo"[^>]*role="(?:img|button)"[^>]*aria-label="Galway 2664"[\s\S]*?<span class="srOnly">Galway 2664<\/span>[\s\S]*?<\/span>[\s\S]*?<span class="topBar-accent c64Caps">\/\/ Ocean 6502-SID workbench<\/span>/,
    "App title must keep Galway 2664 logo and workbench accent",
  );
  assert.match(
    subtitleMatch[1],
    /with a live assembler\.\s*<span class="topBar-version" id="app-version">v([0-9]{4}\.[0-9]{2}\.[0-9]{2}(?:\.[0-9]+)?)<\/span>/,
    "Version must sit inline immediately after the intro sentence",
  );

  const calver = subtitleMatch[1].match(/id="app-version">v([^<]+)<\/span>/)[1];
  assert.equal(pkg.version, calver, "package.json version must match CalVer in index.html");

  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
  const { APP_VERSION } = await import("../src/version.js");
  assert.equal(APP_VERSION, calver, "src/version.js APP_VERSION must match CalVer in index.html");
  assert.equal(lock.version, calver, "package-lock.json version must match CalVer in index.html");
  assert.equal(
    lock.packages[""].version,
    calver,
    "package-lock.json root package version must match CalVer in index.html",
  );

  // Title tag also includes Galway 2664 and the version
  assert.match(html, new RegExp(`<title>Galway 2664[^<]*v${calver}[^<]*<\\/title>`));

  // scripts/bump_version.mjs calculation logic
  const mockDate = new Date("2026-10-30T12:00:00Z");
  assert.equal(computeNextVersion("2026.10.29", mockDate), "2026.10.30");
  assert.equal(computeNextVersion("2026.10.30", mockDate), "2026.10.30.1");
  assert.equal(computeNextVersion("2026.10.30.1", mockDate), "2026.10.30.2");
  assert.equal(computeNextVersion("2026.10.30.2", mockDate), "2026.10.30.3");
  assert.equal(computeNextVersion("2026.10.30.3", mockDate), "2026.10.30.4");
  assert.equal(computeNextVersion("2026.10.30.4", mockDate), "2026.10.30.5");

  // Verify Galway 2664 C64 logo generator defaults to pure white and uses authentic character ROM
  const {
    getGalway2664LogoSvg,
    generateC64TextSvg,
    C64_RAINBOW_PALETTE,
    C64_SPARKLE_PALETTE,
    VIC_PALETTE,
  } = await import("../src/c64_charset.js");
  const svg = getGalway2664LogoSvg();
  assert.ok(
    svg.includes('aria-label="Galway 2664"'),
    "Logo SVG must contain accessible aria-label",
  );
  assert.ok(svg.includes("<title>Galway 2664</title>"), "Logo SVG must contain accessible title");
  assert.ok(svg.includes('shape-rendering="crispEdges"'), "Logo SVG must specify crispEdges");
  assert.ok(
    svg.includes(`fill="${VIC_PALETTE[1]}"`),
    "Logo SVG must default to authentic VIC White (#FFFFFF)",
  );

  // Rainbow palette is preserved for custom color runs
  const rainbowSvg = generateC64TextSvg("GALWAY 64", { colors: C64_RAINBOW_PALETTE });
  assert.ok(
    rainbowSvg.includes(`fill="${VIC_PALETTE[10]}"`),
    "Custom rainbow logo must support Light Red",
  );
  assert.equal(C64_RAINBOW_PALETTE.length, 8, "C64 rainbow palette must have 8 authentic colors");

  // Verify sparkle reflection palette and CSS rules
  assert.ok(C64_SPARKLE_PALETTE.includes(VIC_PALETTE[3]), "Sparkle palette must include Cyan");
  assert.ok(C64_SPARKLE_PALETTE.includes(VIC_PALETTE[7]), "Sparkle palette must include Yellow");
  assert.ok(C64_SPARKLE_PALETTE.includes(VIC_PALETTE[1]), "Sparkle palette must include White");

  const css = loadLinkedStylesheets().cssText;
  assert.ok(
    css.includes("@keyframes topBar-sparkleSweep"),
    "CSS must contain topBar-sparkleSweep keyframes",
  );
  assert.ok(
    css.includes(".topBar-logo-isSparkling"),
    "CSS must contain topBar-logo-isSparkling state class selector",
  );
});

test("brand header, document title and package description agree on the 1985-87 range", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const subtitle =
    "Cycle-accurate MOS 6510 and 6581/8580 SID emulator for Ocean's 1985-87 C64 soundtracks, with a live assembler.";
  const renderedSubtitle = html
    .match(/<div class="topBar-subtitle">([\s\S]*?)<\/div>/)?.[1]
    .replace(/<span[^>]*id="app-version"[^>]*>[\s\S]*?<\/span>/, "")
    .replace(/\s+/g, " ")
    .trim();

  assert.equal(renderedSubtitle, subtitle, "Brand subtitle must describe the 1985-87 catalogue");
  assert.equal(pkg.description, `Galway 2664: ${subtitle}`);
  assert.ok(
    html.match(/<title>([^<]+)<\/title>/)?.[1]?.includes("(1985-87)"),
    "Document title must use the 1985-87 range",
  );
  assert.doesNotMatch(html, /1985-1987/, "index.html must use the 1985-87 range style");
});

test("source editor surfaces assembly errors, preserves edits on syntax failure, and protects dirty edits on track change", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });
  view.selectGameAndTrack("wizball.asm", "wiz-title", false);

  try {
    const btnToggle = harness.elementsById.get("btn-toggle-edit");
    const btnReassemble = harness.elementsById.get("btn-reassemble");
    const editorEl = harness.elementsById.get("source-editor");
    const badge = harness.elementsById.get("asm-compile-badge");
    const badgeState = harness.elementsById.get("asm-compile-state");
    const badgeDetail = harness.elementsById.get("asm-compile-detail");
    const recoveryEl = harness.elementsById.get("asm-compile-recovery");

    assert.equal(badgeState.textContent, "Assembled OK");
    assert.equal(badgeDetail.textContent, "");
    assert.equal(badge.getAttribute("aria-live"), "polite");
    assert.equal(badge.getAttribute("aria-atomic"), "true");
    assert.ok(recoveryEl.classList.contains("hidden"), "Recovery copy must start hidden");

    // Open editor
    btnToggle.click();
    const originalSource = editorEl.value;
    assert.ok(originalSource.length > 0, "Editor should have original source");

    // 1. Submit broken source
    editorEl.value = "SYNTAX_ERROR_UNKNOWN_OPCODE ???";
    btnReassemble.click();

    // Badge should show failure, recovery line visible, editor open, text preserved
    assert.equal(badgeState.textContent, "Assembly failed:");
    assert.match(badgeDetail.textContent, /Unknown instruction or directive/);
    assert.ok(badge.classList.contains("panel-badge-isError"), "Badge should mark error state");
    assert.equal(recoveryEl.textContent, "Fix the source, then select Assemble and run.");
    assert.ok(!recoveryEl.classList.contains("hidden"), "Recovery copy must show on failure");
    assert.equal(editorEl.value, "SYNTAX_ERROR_UNKNOWN_OPCODE ???");
    assert.ok(!editorEl.classList.contains("hidden"), "Editor should stay open on error");
    assert.ok(
      !btnReassemble.classList.contains("hidden"),
      "Assemble and run button should stay visible on error",
    );

    // Toggling editor closed hides recovery line; reopening restores it while error remains
    btnToggle.click();
    assert.ok(editorEl.classList.contains("hidden"), "View source should close editor");
    assert.ok(recoveryEl.classList.contains("hidden"), "Closing editor hides recovery line");
    btnToggle.click();
    assert.ok(!editorEl.classList.contains("hidden"), "Edit source should reopen editor");
    assert.ok(
      !recoveryEl.classList.contains("hidden"),
      "Reopening editor restores recovery line while failure remains",
    );

    // 2. Submit valid edit
    const validEdit = `; Valid hot reload test\n${originalSource}`;
    editorEl.value = validEdit;
    btnReassemble.click();

    assert.equal(badgeState.textContent, "Assembled and playing");
    assert.equal(badgeDetail.textContent, "");
    assert.ok(
      !badge.classList.contains("panel-badge-isError"),
      "Badge error state must clear on success",
    );
    assert.equal(recoveryEl.textContent, "");
    assert.ok(recoveryEl.classList.contains("hidden"), "Recovery copy must hide on success");
    assert.ok(editorEl.classList.contains("hidden"), "Editor should close on success");
    assert.ok(btnReassemble.classList.contains("hidden"), "Assemble button should hide on success");

    // 3. Type edit, switch track, verify no silent data loss
    btnToggle.click();
    editorEl.value = "; My unsaved modification";
    editorEl.dispatchEvent("input");

    // Switch track via track list
    const trackList = harness.elementsById.get("track-list");
    const secondTrack = trackList.children[1];
    if (secondTrack) {
      secondTrack.click();
    }
    assert.equal(
      editorEl.value,
      "; My unsaved modification",
      "Unsaved editor edits must not be wiped on track switch",
    );
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("global keyboard shortcuts ignore Space and letter keys while modal is open, and preserve native button activation", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });
  view.selectGameAndTrack("wizball.asm", "wiz-title", false);

  try {
    const playLabel = harness.elementsById.get("play-label");
    assert.equal(playLabel.textContent, "Play");

    // 1. Open narrative modal
    const btnNarrative = harness.elementsById.get("btn-narrative-modal");
    const narrativeModal = harness.elementsById.get("narrative-modal");
    btnNarrative.click();
    assert.ok(!narrativeModal.classList.contains("hidden"), "Modal must be open");

    // Press Space while modal is open
    let spacePrevented = false;
    globalThis.window.dispatchEvent("keydown", {
      code: "Space",
      key: " ",
      preventDefault: () => {
        spacePrevented = true;
      },
    });

    // Playback must NOT start
    assert.equal(
      playLabel.textContent,
      "Play",
      "Space while modal is open must not toggle playback",
    );
    assert.equal(spacePrevented, false, "Space while modal is open must not preventDefault");

    // Press a letter key while modal is open
    globalThis.window.dispatchEvent("keydown", {
      code: "KeyW",
      key: "w",
      preventDefault: () => {},
    });
    assert.equal(
      playLabel.textContent,
      "Play",
      "Letter key while modal is open must not start playback",
    );

    // Close modal
    const btnClose = harness.elementsById.get("btn-close-narrative-modal");
    btnClose.click();
    assert.ok(narrativeModal.classList.contains("hidden"), "Modal must be closed");

    // 2. Focused button receives Space without global shortcut stealing it
    const btnPlay = harness.elementsById.get("btn-play");
    globalThis.document.activeElement = btnPlay;
    let btnSpacePrevented = false;
    globalThis.window.dispatchEvent("keydown", {
      code: "Space",
      key: " ",
      preventDefault: () => {
        btnSpacePrevented = true;
      },
    });
    assert.equal(
      btnSpacePrevented,
      false,
      "Space on focused button must not be prevented by global shortcut",
    );
    assert.equal(playLabel.textContent, "Play");

    // 3. Focus on body (no active element): global shortcut ignores Ctrl/Meta/Alt combos
    globalThis.document.activeElement = null;
    for (const modifier of ["ctrlKey", "metaKey", "altKey"]) {
      globalThis.window.dispatchEvent("keydown", {
        code: "KeyC",
        key: "c",
        [modifier]: true,
        preventDefault: () => {},
      });
      assert.equal(
        playLabel.textContent,
        "Play",
        `Letter key with ${modifier} must not start playback`,
      );
      globalThis.window.dispatchEvent("keydown", {
        code: "Digit1",
        key: "1",
        [modifier]: true,
        preventDefault: () => {},
      });
      assert.equal(
        player.getState().muteMask,
        0,
        `Digit key with ${modifier} must not toggle voice mute`,
      );
    }

    // 4. Focus on body (no active element): unmodified global shortcut works
    globalThis.document.activeElement = null;
    globalThis.window.dispatchEvent("keydown", {
      code: "Space",
      key: " ",
      preventDefault: () => {},
    });
    assert.equal(playLabel.textContent, "Pause", "Space on page body toggles playback");
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("DRM chip is track-aware, drum PC reads through seqPC symbol, and unchecking follow stays off across track switches", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });
  view.selectGameAndTrack("wizball.asm", "wiz-title", false);

  try {
    const drmChip = globalThis.document.querySelector('.voiceLegend-chip[data-voice="seq"]');
    assert.ok(drmChip, "DRM chip should exist");

    // On boot (wizball.asm): hasDrums is false, DRM chip disabled
    assert.ok(
      drmChip.classList.contains("voiceLegend-chip-isDisabled"),
      "Wizball should disable DRM chip",
    );

    // 1. Select gameover.asm
    const gameList = harness.elementsById.get("game-list");
    const gameOverItem = gameList.children.find((c) => c.innerHTML?.includes("gameover.asm"));
    assert.ok(gameOverItem, "gameover item in game-list");
    gameOverItem.click();

    // First track is go-title-full: withDrums is true, DRM chip must be ENABLED
    assert.ok(
      !drmChip.classList.contains("voiceLegend-chip-isDisabled"),
      "go-title-full should enable DRM chip",
    );

    // Switch to a gameover SFX track without drums (e.g. go-sfx-laser)
    const trackList = harness.elementsById.get("track-list");
    const sfxTrack = trackList.children.find((c) => c.innerHTML?.includes("Player Laser"));
    assert.ok(sfxTrack, "SFX Player Laser track in track-list");
    sfxTrack.click();

    // DRM chip must be DISABLED for SFX track
    assert.ok(
      drmChip.classList.contains("voiceLegend-chip-isDisabled"),
      "Game Over SFX track must disable DRM chip",
    );

    // Switch back to go-title-full
    const fullTrack = trackList.children.find((c) => c.innerHTML?.includes("Title Screen (Full"));
    assert.ok(fullTrack, "Title Screen (Full) in track-list");
    fullTrack.click();
    assert.ok(
      !drmChip.classList.contains("voiceLegend-chip-isDisabled"),
      "go-title-full re-enables DRM chip",
    );

    // 2. Uncheck follow, switch songs, follow stays off
    const chkFollow = harness.elementsById.get("chk-follow-pc");
    chkFollow.checked = false;
    chkFollow.dispatchEvent("change");

    // Switch song
    sfxTrack.click();
    assert.equal(
      chkFollow.checked,
      false,
      "Follow checkbox must stay unchecked after track switch",
    );

    // 3. Drum PC readout reads through seqPC symbol
    fullTrack.click();
    view.renderTelemetry(player.getTelemetry());
    const telSeq = harness.elementsById.get("seq-pc");
    assert.ok(telSeq.textContent.startsWith("DRUM: $"), "Drum PC readout should format address");
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("Source Viewer voice chips support 4 states, toggle follow on re-tap, sync Follow voice checkbox, and preserve follow on disabled fallback", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    view.selectGameAndTrack("wizball.asm", "wiz-title", false);
    view.renderTelemetry(player.getTelemetry());

    const v0Chip = globalThis.document.querySelector('.voiceLegend-chip[data-voice="0"]');
    const v1Chip = globalThis.document.querySelector('.voiceLegend-chip[data-voice="1"]');
    const v2Chip = globalThis.document.querySelector('.voiceLegend-chip[data-voice="2"]');
    const drmChip = globalThis.document.querySelector('.voiceLegend-chip[data-voice="seq"]');
    const chkFollow = harness.elementsById.get("chk-follow-pc");

    // 1. Boot state: V1 enabled+selected (follow off), V2/V3 enabled+unselected, DRM disabled
    assert.equal(chkFollow.checked, false);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isDisabled"), false);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isFollowed"), false);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isSelected"), false);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isFollowed"), false);
    assert.equal(v2Chip.classList.contains("voiceLegend-chip-isSelected"), false);
    assert.equal(drmChip.classList.contains("voiceLegend-chip-isDisabled"), true);
    assert.equal(drmChip.disabled, true);

    // Clicking disabled DRM chip does nothing
    drmChip.click();
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(chkFollow.checked, false);

    // 2. Clicking unselected enabled chip V2 selects it and turns follow ON
    v1Chip.click();
    assert.equal(chkFollow.checked, true);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isSelected"), false);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isFollowed"), false);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isFollowed"), true);

    view.renderTelemetry(player.getTelemetry());
    const v1LineNo = Number(harness.elementsById.get("v1-pc").dataset.line || "0");
    assert.ok(v1LineNo > 0);
    assert.equal(
      harness.elementsById
        .get(`asm-L${v1LineNo}`)
        .classList.contains("sourceViewer-line-isFollowed"),
      true,
    );

    // 3. Tapping already-selected following chip V2 turns follow OFF while keeping V2 selected
    v1Chip.click();
    assert.equal(chkFollow.checked, false);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isFollowed"), false);
    assert.equal(
      harness.elementsById
        .get(`asm-L${v1LineNo}`)
        .classList.contains("sourceViewer-line-isFollowed"),
      false,
    );

    // 4. Tapping selected non-following chip V2 turns follow back ON
    v1Chip.click();
    assert.equal(chkFollow.checked, true);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isFollowed"), true);
    assert.equal(
      harness.elementsById
        .get(`asm-L${v1LineNo}`)
        .classList.contains("sourceViewer-line-isFollowed"),
      true,
    );

    // 5. Follow voice checkbox syncs bidirectionally with selected chip
    chkFollow.checked = false;
    chkFollow.dispatchEvent("change");
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isFollowed"), false);
    assert.equal(
      harness.elementsById
        .get(`asm-L${v1LineNo}`)
        .classList.contains("sourceViewer-line-isFollowed"),
      false,
    );

    chkFollow.checked = true;
    chkFollow.dispatchEvent("change");
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isFollowed"), true);

    // 6. Track Load where selected DRM becomes disabled falls back to V1 preserving follow state
    view.selectGameAndTrack("arkadrum.asm", "ark-title", false);
    assert.equal(drmChip.classList.contains("voiceLegend-chip-isDisabled"), false);
    drmChip.click();
    assert.equal(drmChip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(drmChip.classList.contains("voiceLegend-chip-isFollowed"), true);
    assert.equal(chkFollow.checked, true);

    // Switch to Wizball (no drums) while follow is ON -> falls back to V1 with follow ON
    view.selectGameAndTrack("wizball.asm", "wiz-title", false);
    assert.equal(drmChip.classList.contains("voiceLegend-chip-isDisabled"), true);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isFollowed"), true);
    assert.equal(chkFollow.checked, true);

    // Switch to arkadrum, select DRM then toggle follow OFF, then switch to Wizball -> V1 selected with follow OFF
    view.selectGameAndTrack("arkadrum.asm", "ark-title", false);
    drmChip.click();
    drmChip.click();
    assert.equal(drmChip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(drmChip.classList.contains("voiceLegend-chip-isFollowed"), false);
    assert.equal(chkFollow.checked, false);

    view.selectGameAndTrack("wizball.asm", "wiz-title", false);
    assert.equal(drmChip.classList.contains("voiceLegend-chip-isDisabled"), true);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isSelected"), true);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isFollowed"), false);
    assert.equal(chkFollow.checked, false);

    // 7. Missing PC symbol disables that voice chip
    const customSession = {
      ...player.getSession(),
      pcSymbols: ["PC0", "", "PC2"],
    };
    view.renderSession(customSession);
    assert.equal(v1Chip.classList.contains("voiceLegend-chip-isDisabled"), true);
    assert.equal(v1Chip.disabled, true);
    assert.equal(v0Chip.classList.contains("voiceLegend-chip-isDisabled"), false);
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("source viewer address gutter hides sentinel values and shows $0000 for address zero", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });
  view.selectGameAndTrack("wizball.asm", "wiz-title", false);

  try {
    // Wizball on boot has blank lines and comments
    const viewer = harness.elementsById.get("source-viewer");
    assert.ok(viewer.children.length > 0, "Source viewer should have rows");

    // Check that no row in wizball contains '$00-1'
    const badRows = viewer.children.filter((r) => r.innerHTML?.includes("$00-1"));
    assert.equal(badRows.length, 0, `Expected 0 rows with $00-1, found ${badRows.length}`);

    // Now hot-reload a snippet containing ORG, EQU, comment, blank, address 0, and code row
    const btnToggle = harness.elementsById.get("btn-toggle-edit");
    const btnReassemble = harness.elementsById.get("btn-reassemble");
    const editorEl = harness.elementsById.get("source-editor");

    const testSource = [
      "; Comment line",
      "",
      "SOME_VAL EQU 42",
      " ORG $0000",
      " NOP",
      " ORG $1000",
      " LDA #1",
    ].join("\n");

    btnToggle.click();
    editorEl.value = testSource;
    btnReassemble.click();

    const row1 = viewer.children[0];
    const row2 = viewer.children[1];
    const row3 = viewer.children[2];
    const row4 = viewer.children[3];
    const row5 = viewer.children[4];
    const row6 = viewer.children[5];
    const row7 = viewer.children[6];

    assert.match(row1.innerHTML, /<span class="sourceViewer-lineAddr"><\/span>/);
    assert.match(row2.innerHTML, /<span class="sourceViewer-lineAddr"><\/span>/);
    assert.match(row3.innerHTML, /<span class="sourceViewer-lineAddr"><\/span>/);
    assert.match(row4.innerHTML, /<span class="sourceViewer-lineAddr"><\/span>/);
    assert.match(row5.innerHTML, /<span class="sourceViewer-lineAddr">\$0000<\/span>/);
    assert.match(row6.innerHTML, /<span class="sourceViewer-lineAddr"><\/span>/);
    assert.match(row7.innerHTML, /<span class="sourceViewer-lineAddr">\$1000<\/span>/);
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("symbol jump and source search use the on-screen file instead of activeGameId", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });
  view.selectGameAndTrack("wizball.asm", "wiz-title", false);

  try {
    // 1. Select arkadrum.asm. With default followVoice = 0, on-screen file is arkanoid.asm
    const gameList = harness.elementsById.get("game-list");
    const arkadrumItem = gameList.children.find((c) => c.innerHTML?.includes("arkadrum.asm"));
    assert.ok(arkadrumItem, "arkadrum item in game-list");
    arkadrumItem.click();

    // Verify the viewer has arkanoid lines (arkanoid has ~1787 lines, arkadrum has ~328)
    const viewer = harness.elementsById.get("source-viewer");
    assert.ok(viewer.children.length > 1000, "Viewer should display arkanoid.asm (>1000 lines)");

    // 2. Search for 'TITLE0', which only exists in arkanoid.asm
    const searchInput = harness.elementsById.get("input-source-search");
    searchInput.value = "TITLE0";
    searchInput.dispatchEvent("input");

    const matches = viewer.children.filter((r) =>
      r.classList?.contains("sourceViewer-line-isSearchMatch"),
    );
    assert.ok(matches.length > 0, "Searching TITLE0 must find matches in arkanoid.asm on screen");

    // 3. Switch to drum follow (seq), so on-screen file becomes arkadrum.asm
    const drmChip = globalThis.document.querySelector('.voiceLegend-chip[data-voice="seq"]');
    assert.ok(drmChip, "DRM chip exists");
    drmChip.click();
    assert.ok(viewer.children.length < 500, "Viewer should display arkadrum.asm (<500 lines)");

    // Search for 'TOMhiTABLE', which only exists in arkadrum.asm
    searchInput.value = "TOMhiTABLE";
    searchInput.dispatchEvent("input");

    const drmMatches = viewer.children.filter((r) =>
      r.classList?.contains("sourceViewer-line-isSearchMatch"),
    );
    assert.ok(
      drmMatches.length > 0,
      "Searching TOMhiTABLE must find matches in arkadrum.asm on screen",
    );
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("assembler hardens against empty operands, converges deterministically, and guards loader execution", async () => {
  // 1. Missing operand on instruction without implied mode throws naming line and opcode
  assert.throws(() => {
    assembleOceanSource("        ORG $1000\n        STA\n");
  }, /Missing operand for instruction 'STA' at line 2/);

  assert.throws(() => {
    assembleOceanSource("        ORG $1000\n        ADC\n");
  }, /Missing operand for instruction 'ADC' at line 2/);

  // 1b. Invalid addressing mode throws instead of silently assembling BRK ($00)
  for (const [src, op] of [
    ["        ORG $1000\n        STA #$01\n", "STA"],
    ["        ORG $1000\n        CLC $1000\n", "CLC"],
    ["        ORG $1000\n        LDX $10,X\n", "LDX"],
    ["        ORG $1000\n        JMP ($10,X)\n", "JMP"],
  ]) {
    assert.throws(
      () => {
        assembleOceanSource(src);
      },
      new RegExp(`Invalid addressing mode for instruction '${op}' at line 2`),
    );
  }

  // 2. Deliberately unstable source throws when addresses fail to stabilise
  const unstableSrc = `
        ORG $1000
        LDA OSCILLATE
L1
OSCILLATE EQU (1 - (L1 AND 1)) * $04B0 + $0050
`;
  assert.throws(() => {
    assembleOceanSource(unstableSrc);
  }, /Assembly failed to converge/);

  // 3. All six sources assemble byte-identical across passes and on warm re-assembly
  const gameFiles = [
    "wizball.asm",
    "arkanoid.asm",
    "arkadrum.asm",
    "gameover.asm",
    "greenberet.asm",
    "rambload.asm",
  ];
  for (const file of gameFiles) {
    const src = fs.readFileSync(path.join(ROOT, file), "latin1");
    const a1 = assembleOceanSource(src);
    const a2 = assembleOceanSource(src);
    assert.deepEqual(a1.mem, a2.mem, `${file} memory mismatch across warm passes`);
    assert.deepEqual(a1.symbols, a2.symbols, `${file} symbols mismatch across warm passes`);
    assert.equal(a1.entryPoint, a2.entryPoint, `${file} entryPoint mismatch`);
  }

  // 4. Player engine guards tracks without key and guards PMC/FMC independently
  const wasmBuf = fs.readFileSync(path.join(ROOT, "wasm/c64_engine.wasm"));
  const { instance } = await WebAssembly.instantiate(wasmBuf, {});
  const rawSources = {};
  for (const name of gameFiles) {
    rawSources[name] = fs.readFileSync(path.join(ROOT, name), "latin1");
  }
  const player = createWorkbenchPlayer({
    wasm: instance.exports,
    rawSources,
    createAudioContext: () => ({
      sampleRate: 44100,
      state: "running",
      destination: {},
      resume: async () => {},
      createBuffer: (_c, l, s) => ({
        length: l,
        sampleRate: s,
        getChannelData: () => new Float32Array(l),
      }),
      createBufferSource: () => ({
        buffer: null,
        connect: () => {},
        start: () => {},
        stop: () => {},
      }),
    }),
  });

  // Selecting tracks where key is missing must not throw
  assert.doesNotThrow(() => {
    player.selectTrack("greenberet.asm", "custom-no-key");
  });
  assert.doesNotThrow(() => {
    player.selectTrack("arkanoid.asm", "custom-no-key");
  });
  assert.doesNotThrow(() => {
    player.selectTrack("gameover.asm", "custom-no-key");
  });
});

test("switching away from a game and back reuses cached source viewer rows", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });
  view.selectGameAndTrack("wizball.asm", "wiz-title", false);

  try {
    const viewerEl = harness.elementsById.get("source-viewer");
    const wizFirstRow = viewerEl.children[0];
    assert.ok(wizFirstRow, "wizball.asm must render source viewer rows");

    const gameList = harness.elementsById.get("game-list");
    const gbItem = gameList.children.find((c) => c.innerHTML?.includes("greenberet.asm"));
    assert.ok(gbItem, "greenberet item in game-list");
    gbItem.click();
    assert.notEqual(viewerEl.children[0], wizFirstRow);

    const wizItem = gameList.children.find((c) => c.innerHTML?.includes("wizball.asm"));
    assert.ok(wizItem, "wizball item in game-list");
    wizItem.click();
    assert.equal(
      viewerEl.children[0],
      wizFirstRow,
      "Switching back must reuse the cached source viewer row node",
    );
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("source index provides address lookup, symbol jump, and text search", () => {
  const sampleSrc = `
; Line 1 comment
        ORG $1000
MYLABEL EQU $2000
START   LDA #$00
        STA $D400
LOOP    JMP LOOP
`;
  const assembled = assembleOceanSource(sampleSrc);
  const idx = assembled.sourceIndex;
  assert.ok(idx, "sourceIndex must be exposed on assembled output");

  // 1. Symbol line resolution
  assert.equal(idx.lineForSymbol("MYLABEL"), 4);
  assert.equal(idx.lineForSymbol("START"), 5);
  assert.equal(idx.lineForSymbol("LOOP"), 7);
  assert.equal(idx.lineForSymbol("NONEXISTENT"), 0);

  // 2. Address resolution (with delta tolerance)
  assert.equal(idx.lineForAddress(0x1000), 5);
  assert.equal(idx.lineForAddress(0x1002), 6);
  assert.equal(idx.lineForAddress(0x1005), 7);
  assert.equal(idx.lineForAddress(0x1006), 7);
  assert.equal(idx.lineForAddress(0x0400), 0);

  // 3. Substring findLines
  assert.deepEqual(idx.findLines("loop"), [7]);
  assert.deepEqual(idx.findLines("org"), [3]);
  assert.deepEqual(idx.findLines("nonexistent_pattern"), []);
  assert.deepEqual(idx.findLines(""), []);
});

test("workbench view mounts behind focused interface and importing modules causes no side effects", async () => {
  // 1. Verify importing workbench_view and app does not boot the app or mutate globals
  const prevWorkbenchState = globalThis.__workbenchState;
  globalThis.__workbenchState = undefined;

  const viewModule = await import("../src/workbench_view.js");
  const appModule = await import("../src/app.js");

  assert.equal(typeof viewModule.createWorkbenchView, "function");
  assert.equal(typeof appModule.bootWorkbench, "function");
  assert.equal(typeof appModule.initWorkbench, "function");
  assert.equal(
    globalThis.__workbenchState,
    undefined,
    "Importing modules must not instantiate state",
  );

  // Restore prior state if any
  globalThis.__workbenchState = prevWorkbenchState;

  // 2. Mount view with fake player and element map
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = viewModule.createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player: null,
  });

  try {
    // 3. View surface exposes only the 12 operational methods
    assert.deepEqual(Object.keys(view).sort(), [
      "destroy",
      "getFrameDiagnostics",
      "isPendingPlayOnBoot",
      "renderSession",
      "renderSource",
      "renderTelemetry",
      "selectGameAndTrack",
      "setAssets",
      "setDiagnostics",
      "setPlayer",
      "setPlaying",
      "setRenderingPaused",
    ]);
    assert.equal(globalThis.__workbenchState, undefined);
    assert.equal(globalThis.window.__workbenchState, undefined);
    assert.equal(globalThis.document.body.dataset.workbenchReady, undefined);

    // 4. Attaching player marks readiness on #status-led and body dataset
    view.setPlayer(player);
    const statusLed = globalThis.document.getElementById("status-led");
    assert.equal(statusLed.classList.contains("topBar-led-isReady"), true);
    assert.equal(globalThis.document.body.dataset.workbenchReady, "true");

    // Detaching player clears readiness cleanly
    view.setPlayer(null);
    assert.equal(statusLed.classList.contains("topBar-led-isReady"), false);
    assert.equal(globalThis.document.body.dataset.workbenchReady, undefined);
    view.setPlayer(player);

    // 5. Driving playback updates UI through DOM seams
    const playBtn = globalThis.document.getElementById("btn-play");
    const playLabel = globalThis.document.getElementById("play-label");
    assert.ok(playBtn, "Expected btn-play in document");

    view.setPlaying(true);
    assert.equal(player.getState().isPlaying, true);
    assert.equal(playLabel.textContent, "Pause");

    view.setPlaying(false);
    assert.equal(player.getState().isPlaying, false);
    assert.equal(playLabel.textContent, "Play");
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("workbench view reads hardware and session state from player instead of mirroring it", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    // External player state updates govern mute/solo toggles and track stepping
    player.setHardwareOptions({ muteMask: 0b001, soloVoice: 1 });
    const muteV1 = globalThis.document.querySelector('[data-mute="0"]');
    muteV1.click();
    assert.equal(
      player.getState().muteMask,
      0b000,
      "Mute toggle must XOR against player.getState().muteMask",
    );

    const soloV2 = globalThis.document.querySelector('[data-solo="1"]');
    soloV2.click();
    assert.equal(
      player.getState().soloVoice,
      -1,
      "Solo toggle must compare against player.getState().soloVoice",
    );

    player.selectTrack("arkanoid.asm", "ark-title", { autoPlay: false });
    const btnNext = globalThis.document.getElementById("btn-next");
    btnNext.click();
    assert.equal(player.getState().activeGameId, "arkanoid.asm");
    assert.notEqual(
      player.getState().activeTrackId,
      "ark-title",
      "Next track button must step relative to player active track",
    );
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("Workbench View ignores onFirstInteraction while harness dispatches document capture listeners before target clicks", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const order = [];
  let legacyCallbackCalls = 0;

  const onCapture = (event) => {
    order.push([
      "capture",
      event.type,
      event.target.id,
      event.currentTarget === globalThis.document,
    ]);
    globalThis.document.removeEventListener("click", onCapture, true);
  };
  const onBubble = () => {
    order.push(["bubble"]);
  };

  globalThis.document.addEventListener("click", onCapture, true);
  globalThis.document.addEventListener("click", onBubble, false);

  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player: null,
    onFirstInteraction: () => {
      legacyCallbackCalls++;
    },
  });

  try {
    const playBtn = globalThis.document.getElementById("btn-play");
    playBtn.addEventListener("click", () => {
      order.push(["target"]);
    });

    playBtn.click();
    assert.equal(
      legacyCallbackCalls,
      0,
      "createWorkbenchView must ignore legacy onFirstInteraction callback",
    );
    assert.equal(view.isPendingPlayOnBoot(), true);
    assert.equal(globalThis.document.getElementById("play-label").textContent, "Loading...");
    assert.deepEqual(
      order,
      [["capture", "click", "btn-play", true], ["target"]],
      "Capture-phase document listener must run before element target listener",
    );

    playBtn.click();
    assert.equal(order.length, 3, "Removed capture listener must not fire on second click");
  } finally {
    globalThis.document.removeEventListener("click", onCapture, true);
    globalThis.document.removeEventListener("click", onBubble, false);
    view.destroy();
    harness.restoreGlobals();
  }
});

test("telemetry change guards eliminate redundant DOM writes and morse re-renders on identical frames", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    let morseInnerHtmlWrites = 0;
    const morseContainer = harness.elementsById.get("morse-stream");
    let morseHtml = morseContainer.innerHTML;
    Object.defineProperty(morseContainer, "innerHTML", {
      get: () => morseHtml,
      set: (val) => {
        morseInnerHtmlWrites++;
        morseHtml = val;
      },
      configurable: true,
    });

    view.selectGameAndTrack("rambload.asm", "rambo-loader", false);
    assert.equal(
      morseInnerHtmlWrites,
      1,
      "Initial session selection must render morse stream once",
    );

    // List of element IDs that display dynamic telemetry and register values
    const watchedIds = [
      "tel-frame",
      "tel-pc",
      "tel-d418",
      "seq-pc",
      "filter-mode-tag",
      "flt-fc",
      "flt-res",
      "flt-rout",
      "flt-vol",
      ...Array.from({ length: 25 }, (_, i) => `sid-reg-${i}`),
      ...[0, 1, 2].flatMap((v) => [
        `v${v}-note`,
        `v${v}-wf`,
        `v${v}-pw`,
        `v${v}-adsr`,
        `v${v}-env`,
        `v${v}-pc`,
      ]),
    ];

    let textWrites = 0;
    for (const id of watchedIds) {
      const el = harness.elementsById.get(id);
      if (!el) continue;
      let textVal = el.textContent;
      Object.defineProperty(el, "textContent", {
        get: () => textVal,
        set: (val) => {
          textWrites++;
          textVal = val;
        },
        configurable: true,
      });
    }

    const tel = {
      frameCount: 100,
      cpuPc: 0x1000,
      d418: 0,
      sidRegs: new Uint8Array(25).fill(0x10),
      voices: [
        { freq: 0x1168, pw: 0x800, ctrl: 0x11, env: 0x80 },
        { freq: 0x08b4, pw: 0x400, ctrl: 0x21, env: 0x40 },
        { freq: 0x045a, pw: 0x200, ctrl: 0x41, env: 0x20 },
      ],
      filter: { fc: 0x400, res: 8, rout: 7, mode: 0x10, vol: 15 },
      scanlineBorder: new Uint8Array(312),
      ram: new Uint8Array(65536),
      morseIndex: 0,
    };

    // Frame 1: Initial telemetry render writes values to DOM
    morseInnerHtmlWrites = 0;
    view.renderTelemetry(tel);
    assert.ok(textWrites > 0, "Initial frame must populate DOM elements");
    assert.equal(morseInnerHtmlWrites, 0, "Identical morseIndex 0 must not rebuild morse stream");

    // Frame 2: Exactly identical telemetry must perform ZERO textContent writes and ZERO morse rebuilds
    textWrites = 0;
    morseInnerHtmlWrites = 0;
    view.renderTelemetry(tel);
    assert.equal(
      textWrites,
      0,
      "Two consecutive frames with identical telemetry must produce zero text writes",
    );
    assert.equal(
      morseInnerHtmlWrites,
      0,
      "Identical morseIndex must not rebuild morse stream innerHTML",
    );

    // Frame 3: Updating cpuPc writes only that element
    tel.cpuPc = 0x2500;
    textWrites = 0;
    view.renderTelemetry(tel);
    assert.equal(textWrites, 1, "Changing cpuPc must write only the updated element");
    assert.equal(harness.elementsById.get("tel-pc").textContent, "$2500");

    // Frame 4: Updating voice 0 frequency updates note text
    tel.voices[0].freq = 0x1b00;
    textWrites = 0;
    view.renderTelemetry(tel);
    assert.equal(textWrites, 1, "Changing voice 0 frequency must update note display");

    // Frame 5: Incrementing morseIndex (MWK) rebuilds morse stream exactly once
    morseInnerHtmlWrites = 0;
    tel.morseIndex = 1;
    view.renderTelemetry(tel);
    assert.equal(morseInnerHtmlWrites, 1, "Advancing morseIndex must rebuild morse stream");
    assert.match(
      morseHtml,
      /<span class="morseBanner-char morseBanner-char-isDone">[^<]<\/span><span class="morseBanner-char morseBanner-char-isCurrent">/,
      "Morse stream must mark completed and current characters with MaintainableCSS state classes",
    );

    // Frame 6: Keeping the new morseIndex does not rebuild
    morseInnerHtmlWrites = 0;
    view.renderTelemetry(tel);
    assert.equal(
      morseInnerHtmlWrites,
      0,
      "Identical morseIndex on subsequent frame must not rebuild morse stream",
    );
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("Workbench View reports main-thread frame work p50, p95, max and peak", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    player.play();
    for (let i = 0; i < 60; i++) {
      player.getTelemetry().frameCount++;
      harness.stepAnimationFrame();
    }

    const frame = view.getFrameDiagnostics();
    assert.equal(frame.frameCalls, 60);
    assert.ok(frame.framePeakMs >= frame.frameMaxMs);
    assert.ok(frame.frameMaxMs >= frame.frameP95Ms);
    assert.ok(frame.frameP95Ms >= frame.frameP50Ms);
    assert.ok(frame.frameP50Ms >= 0);
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("Workbench View pauses and resumes rendering for boot presentation", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    let draws = 0;
    const ctx = harness.elementsById.get("c64-monitor-canvas").getContext("2d");
    ctx.putImageData = () => {
      draws++;
    };

    player.play();
    view.setRenderingPaused(true);
    for (let i = 0; i < 3; i++) {
      player.getTelemetry().frameCount++;
      harness.stepAnimationFrame();
    }
    assert.equal(draws, 0, "A paused view must not draw the C64 monitor");

    view.setRenderingPaused(false);
    player.getTelemetry().frameCount++;
    harness.stepAnimationFrame();
    assert.ok(draws > 0, "An unpaused view must draw the C64 monitor");
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("music-only controls are absent and the workbench always renders", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    for (const id of [
      "chk-low-power",
      "low-power-value",
      "music-only-bar",
      "select-mini-track",
      "btn-mini-play",
      "btn-mini-restart",
      "btn-mini-stats",
      "btn-mini-full-ui",
    ]) {
      assert.equal(harness.elementsById.has(id), false, `#${id} must be removed`);
    }
    assert.equal(typeof view.setStatsVisible, "undefined");

    player.play();
    for (const timestamp of [1000, 1016, 1033, 1050, 1066, 1083, 1100]) {
      harness.stepAnimationFrame(timestamp);
    }
    assert.ok(view.getFrameDiagnostics().frameCalls > 0, "the render loop must keep running");
    assert.ok(!globalThis.document.body.classList.contains("music-only"));
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("idle render loop skips canvas repaints and DOM writes when paused or hidden, resuming on visibility", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer();
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    // Spy on C64 screen canvas putImageData
    let putImageDataCount = 0;
    const c64Canvas = harness.elementsById.get("c64-monitor-canvas");
    const mockCtx = c64Canvas.getContext("2d");
    mockCtx.putImageData = () => {
      putImageDataCount++;
    };

    // Spy on voice and filter scope fillRect and stroke
    let scopeDrawCount = 0;
    for (const scopeId of ["scope-v0", "scope-v1", "scope-v2", "scope-master"]) {
      const scopeEl = harness.elementsById.get(scopeId);
      const ctx = scopeEl.getContext("2d");
      const origFillRect = ctx.fillRect;
      const origStroke = ctx.stroke;
      ctx.fillRect = (...args) => {
        scopeDrawCount++;
        return origFillRect(...args);
      };
      ctx.stroke = (...args) => {
        scopeDrawCount++;
        return origStroke(...args);
      };
    }

    // Spy on telemetry text writes
    let telWrites = 0;
    const telFrame = harness.elementsById.get("tel-frame");
    let telFrameText = telFrame.textContent;
    Object.defineProperty(telFrame, "textContent", {
      get: () => telFrameText,
      set: (v) => {
        telWrites++;
        telFrameText = v;
      },
      configurable: true,
    });

    // 1. Paused player: start paused, advance one frame to flush initial state, then test idle path
    view.setPlaying(false);
    harness.stepAnimationFrame();

    putImageDataCount = 0;
    scopeDrawCount = 0;
    telWrites = 0;

    // Advance 5 animation frames while paused
    for (let i = 0; i < 5; i++) {
      harness.stepAnimationFrame();
    }
    assert.equal(
      putImageDataCount,
      0,
      "Paused player must perform zero canvas monitor draws across frames",
    );
    assert.equal(
      scopeDrawCount,
      0,
      "Paused player must perform zero oscilloscope draws across frames",
    );
    assert.equal(
      telWrites,
      0,
      "Paused player must perform zero telemetry text writes across frames",
    );

    // 2. Resume play: playback restarts rendering immediately
    view.setPlaying(true);
    player.getTelemetry().frameCount++;
    harness.stepAnimationFrame();
    assert.ok(putImageDataCount > 0, "Resuming playback must draw C64 monitor canvas");
    assert.ok(scopeDrawCount > 0, "Resuming playback must draw oscilloscopes");

    // 3. Document hidden: background tab skips canvas and DOM work while rescheduling
    globalThis.document.hidden = true;
    putImageDataCount = 0;
    scopeDrawCount = 0;
    telWrites = 0;

    for (let i = 0; i < 5; i++) {
      player.getTelemetry().frameCount++;
      harness.stepAnimationFrame();
    }
    assert.equal(putImageDataCount, 0, "Hidden document must perform zero canvas monitor draws");
    assert.equal(scopeDrawCount, 0, "Hidden document must perform zero oscilloscope draws");
    assert.equal(telWrites, 0, "Hidden document must perform zero telemetry text writes");

    // 4. Restore visibility: visibilitychange restores drawing
    globalThis.document.hidden = false;
    globalThis.document.dispatchEvent("visibilitychange");
    putImageDataCount = 0;
    scopeDrawCount = 0;
    player.getTelemetry().frameCount++;
    harness.stepAnimationFrame();
    assert.ok(putImageDataCount > 0, "Restoring visibility must resume C64 monitor canvas draws");
    assert.ok(scopeDrawCount > 0, "Restoring visibility must resume oscilloscope draws");
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("paused Track Load repaints immediately on Idle Render Path via session.id", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer({ isPlaying: false });
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    let putImageDataCount = 0;
    const c64Canvas = harness.elementsById.get("c64-monitor-canvas");
    c64Canvas.getContext("2d").putImageData = () => {
      putImageDataCount++;
    };

    let scopeStrokeCount = 0;
    const scopeEl = harness.elementsById.get("scope-v0");
    const origStroke = scopeEl.getContext("2d").stroke;
    scopeEl.getContext("2d").stroke = (...args) => {
      scopeStrokeCount++;
      return origStroke(...args);
    };

    // Flush initial paused frame, then verify idle path skips redundant draws
    harness.stepAnimationFrame();
    putImageDataCount = 0;
    scopeStrokeCount = 0;
    harness.stepAnimationFrame();
    assert.equal(putImageDataCount, 0);
    assert.equal(scopeStrokeCount, 0);

    // Paused Track Load with unchanged frameCount must trigger an immediate repaint
    const nextSession = player.selectTrack("arkadrum.asm", "arkd-title", { autoPlay: false });
    assert.equal(nextSession.id, "arkadrum.asm:arkd-title");
    assert.ok(player.getAssembled("arkanoid.asm"), "createFakePlayer must pre-assemble sourceFile");

    harness.stepAnimationFrame();
    assert.ok(putImageDataCount > 0, "Paused Track Load must repaint C64 monitor canvas");
    assert.ok(scopeStrokeCount > 0, "Paused Track Load must repaint oscilloscope");

    // Subsequent paused frame returns to the Idle Render Path
    putImageDataCount = 0;
    scopeStrokeCount = 0;
    harness.stepAnimationFrame();
    assert.equal(putImageDataCount, 0, "Second frame after paused Track Load must be idle");
    assert.equal(scopeStrokeCount, 0, "Second frame after paused Track Load must be idle");
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("HUD Row Guide, Morse Transmission, and drum fallback render purely from Track Session", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer({ isPlaying: false });
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    const customGame = {
      id: "wizball.asm",
      title: "Custom Routine",
      year: "1988",
      date: "1 January 1988",
      developer: "Ocean",
      composer: "Martin Galway",
      badge: "Custom",
      summary: "Custom test routine.",
      architecture: {
        org: "$1000",
        zeroPage: "$0062",
        refreshRates: "50Hz",
        pcSymbols: ["PC0", "PC1", "PC2", "dPC"],
      },
      tracks: [
        {
          id: "custom-track",
          name: "Custom Track",
          category: "music",
          hz: 50,
          durationHint: "Loops",
          description: "Custom test track.",
        },
      ],
    };
    const customSession = {
      id: "wizball.asm:custom-track",
      game: customGame,
      track: customGame.tracks[0],
      sourceFile: "wizball.asm",
      hudRows: [
        { row: 2, text: "ROW 2: CUSTOM SESSION GUIDE" },
        { row: 2, text: "CUSTOM RIGHT", right: true },
      ],
      drum: {
        available: true,
        symbol: "customDrumPC",
        fallbackAddr: 0x62,
        sourceFile: "wizball.asm",
      },
      pcSymbols: ["PC0", "PC1", "PC2"],
      morse: {
        available: true,
        secret: "GALWAY",
      },
    };

    view.renderSession(customSession);

    const hudTags = globalThis.document.querySelectorAll("#hud-guide-overlay .hudGuide-tag");
    assert.deepEqual(
      hudTags.map((el) => el.textContent),
      ["ROW 2: CUSTOM SESSION GUIDE", "CUSTOM RIGHT"],
    );
    assert.equal(hudTags[1].classList.contains("hudGuide-tag--right"), true);

    const morseBanner = harness.elementsById.get("morse-banner");
    const morseReadout = harness.elementsById.get("morse-state-readout");
    const morseStream = harness.elementsById.get("morse-stream");
    assert.equal(morseBanner.classList.contains("hidden"), false);
    assert.equal(morseReadout.textContent, "CHAR 1/6: 'G'");
    assert.match(morseStream.innerHTML, />G<\/span>.*>Y<\/span>/);

    const tel = player.getTelemetry();
    tel.ram[0x62] = 0x34;
    tel.ram[0x63] = 0x12;
    tel.morseIndex = 2;
    view.renderTelemetry(tel);

    assert.equal(morseReadout.textContent, "CHAR 3/6: 'L'");
    assert.equal(harness.elementsById.get("seq-pc").textContent, "DRUM: $1234");
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("paused player.selectTrack syncs session and HUD Row Guide without view.renderSession while preserving explicit custom sessions", () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const player = createFakePlayer({ isPlaying: false });
  const view = createWorkbenchView({
    document: globalThis.document,
    elements: harness.elementsById,
    player,
  });

  try {
    harness.stepAnimationFrame();
    const initialHud = globalThis.document
      .querySelectorAll("#hud-guide-overlay .hudGuide-tag")
      .map((el) => el.textContent);
    assert.ok(initialHud.some((text) => text.includes("ZERO0")));

    // Paused player.selectTrack without calling view.renderSession
    const nextSession = player.selectTrack("greenberet.asm", "gb-title", { autoPlay: false });
    assert.equal(nextSession.game.id, "greenberet.asm");

    harness.stepAnimationFrame();
    const updatedHud = globalThis.document
      .querySelectorAll("#hud-guide-overlay .hudGuide-tag")
      .map((el) => el.textContent);
    assert.ok(
      updatedHud.some((text) => text.includes("A0..SZ Zero Page")),
      `Expected Green Beret HUD Row Guide after paused selectTrack, got ${JSON.stringify(updatedHud)}`,
    );

    // Explicit view.renderSession(customSession) must not be clobbered by unchanged player session
    const customSession = {
      ...nextSession,
      id: "custom.asm:override",
      hudRows: [{ row: 4, text: "ROW 4: EXPLICIT OVERRIDE" }],
    };
    view.renderSession(customSession);
    harness.stepAnimationFrame();
    const overrideHud = globalThis.document
      .querySelectorAll("#hud-guide-overlay .hudGuide-tag")
      .map((el) => el.textContent);
    assert.deepEqual(overrideHud, ["ROW 4: EXPLICIT OVERRIDE"]);
  } finally {
    view.destroy();
    harness.restoreGlobals();
  }
});

test("createDomRegistry re-queries doc when a cached element is detached", () => {
  const first = { id: "asm-L1", isConnected: true };
  const second = { id: "asm-L1", isConnected: true };
  let active = first;
  const doc = {
    getElementById(id) {
      return id === "asm-L1" ? active : null;
    },
  };
  const registry = createDomRegistry(doc);

  assert.equal(registry.get("asm-L1"), first);
  first.isConnected = false;
  active = second;
  assert.equal(registry.get("asm-L1"), second);
});

test("bootWorkbench dismisses the boot screen and reports load failure on bad asset response", async () => {
  const harness = createBrowserHarness({ hardwareSampleRate: 44100 });
  const bootOverlay = globalThis.document.getElementById("boot-sequence");
  const bootFrame = globalThis.document.getElementById("boot-frame");
  const bootCanvas = globalThis.document.getElementById("boot-canvas");
  assert.ok(bootOverlay && bootFrame && bootCanvas);

  const failingFetch = async (url) => ({
    ok: false,
    status: 404,
    arrayBuffer: async () => new ArrayBuffer(0),
    text: async () => "",
    url,
  });

  try {
    await assert.rejects(
      () =>
        bootWorkbench({
          document: globalThis.document,
          window: globalThis.window,
          elements: harness.elementsById,
          fetch: failingFetch,
        }),
      /Failed to load .*404/,
    );
    assert.ok(bootOverlay.classList.contains("hidden"), "Boot overlay must be dismissed on error");
    assert.equal(globalThis.document.body.dataset.bootState, undefined);
    const stateEl = harness.elementsById.get("asm-compile-state");
    assert.match(stateEl.textContent, /Load failed/i);
  } finally {
    harness.restoreGlobals();
  }
});
