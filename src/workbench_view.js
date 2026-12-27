// ============================================================================
// Galway 2664 // Ocean 6502-SID Workbench View Module
// Presentation, Telemetry Visualization, Source Rendering & UI Wiring
// ============================================================================

import { createHelpPopover } from "./help_popover.js";
import { renderMarkdownToHtml } from "./markdown.js";
import { AUDIO_MODE_DEFAULT, getSessionSourceFile, resolveLatencyHint } from "./player_engine.js";
import { createSourceViewer } from "./source_viewer.js";
import { createTelemetryDisplay } from "./telemetry_display.js";
import { GAME_FILES } from "./tracks_catalog.js";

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

  let isWinampThemeActive = readStoredWinampTheme(win);
  const telemetryDisplay = createTelemetryDisplay({
    document: doc,
    getEl,
    getPlayer: () => state.player,
    getSession: () => state.currentSession,
    getCurrentSourceFile: () => sourceViewer.getCurrentSourceFile(),
    isNtsc: () => state.videoNtsc,
    isWinampTheme: () => isWinampThemeActive,
  });

  if (typeof window !== "undefined") {
    window.__workbenchState = state;
  }
  if (typeof globalThis !== "undefined") {
    globalThis.__workbenchState = state;
  }

  let lastRenderedFrame = -1;
  let lastRenderedSessionId = null;
  let lastWasPlaying = false;

  function resetTelemetryCaches() {
    telemetryDisplay.resetCaches();
    lastRenderedFrame = -1;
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
    const activeLines = telemetryDisplay.renderTelemetry(tel);
    if (activeLines) {
      sourceViewer.updateLiveSourceHighlights(activeLines);
    }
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
        telemetryDisplay.renderMorseStream(0);
      } else {
        morseBanner.classList.add("hidden");
      }
    }

    const nowPlaying = getEl("now-playing-pill");
    if (nowPlaying) {
      nowPlaying.textContent = `${game.title}: ${track.name}`;
    }

    telemetryDisplay.renderHudGuideOverlay();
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
      const syncWinampTheme = (shouldRepaintScopes = false) => {
        doc.body?.classList?.toggle("winampTheme", isWinampThemeActive);
        btnWinampTheme.setAttribute("aria-pressed", String(isWinampThemeActive));
        if (winampThemeLabel) {
          winampThemeLabel.textContent = isWinampThemeActive
            ? "Galway 2664 edition"
            : "Llama's ass edition";
        }
        if (shouldRepaintScopes) telemetryDisplay.repaintScopes(state.player?.getTelemetry?.());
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
  telemetryDisplay.renderSidHexStripSkeleton();
  telemetryDisplay.renderHudGuideOverlay();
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
    renderSidHexStripSkeleton: telemetryDisplay.renderSidHexStripSkeleton,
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
