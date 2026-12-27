// ============================================================================
// Galway 2664 // Private Source Viewer Module
// Syntax Formatting, DOM Row Caching, Instance-Scoped Smooth Scrolling & Editing
// ============================================================================

import { escapeHtml } from "./markdown.js";
import { getSessionSourceFile } from "./player_engine.js";

const nowMs = () =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

export function formatAsmLineHtml(rawLine) {
  const semi = rawLine.indexOf(";");
  const codePart = semi >= 0 ? rawLine.slice(0, semi) : rawLine;
  const commentPart = semi >= 0 ? rawLine.slice(semi) : "";

  let formattedCode = escapeHtml(codePart);
  if (codePart.length > 0 && !/\s/.test(codePart[0])) {
    formattedCode = formattedCode.replace(/^(\S+)/, '<span class="sourceViewer-label">$1</span>');
  }
  formattedCode = formattedCode.replace(
    /\b(ORG|EQU|DFB|DFW|DFL|DFH|DFS|DFM|ENT|INC)\b/g,
    '<span class="sourceViewer-directive">$1</span>',
  );

  const formattedComment = commentPart
    ? `<span class="sourceViewer-comment">${escapeHtml(commentPart)}</span>`
    : "";

  return formattedCode + formattedComment;
}

function voiceLineClass(voice) {
  return voice === "seq" ? "sourceViewer-line-isVoiceSeq" : `sourceViewer-line-isVoice${voice}`;
}

function isLegendVoiceEnabled(session, voice) {
  if (voice === "seq") return Boolean(session?.drum?.available);
  if (!session) return true;
  const pcSyms = session.pcSymbols || session.game?.architecture?.pcSymbols;
  if (!Array.isArray(pcSyms)) return true;
  return Boolean(pcSyms[voice]);
}

export function createSourceViewer({
  document: doc = typeof document !== "undefined" ? document : null,
  getEl = (id) => doc?.getElementById(id),
  getPlayer = () => null,
  getSession = () => null,
  getActiveGameId = () => "wizball.asm",
  onTrackRestart = () => {},
} = {}) {
  let currentSourceFile = "wizball.asm";
  let followPc = false;
  let followVoice = 0;
  let lastFollowedLine = 0;
  let lastFollowedVoiceCls = null;
  let isEditingSource = false;
  let isEditorDirty = false;
  let prevHighlightedLines = [];
  let hasAssemblyError = false;
  const sourceRowCache = new Map();
  const attachedListeners = [];

  function addListener(target, type, fn, opts) {
    if (!target || typeof target.addEventListener !== "function") return;
    target.addEventListener(type, fn, opts);
    attachedListeners.push({ target, type, fn, opts });
  }

  let scrollRafId = null;
  let scrollUsesTimeout = false;

  function cancelSmoothScroll() {
    if (scrollRafId !== null) {
      if (scrollUsesTimeout) {
        clearTimeout(scrollRafId);
      } else if (typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(scrollRafId);
      }
      scrollRafId = null;
      scrollUsesTimeout = false;
    }
  }

  function smoothScrollSourceViewer(viewer, targetTop, { instant = false } = {}) {
    cancelSmoothScroll();

    if (instant) {
      viewer.scrollTop = targetTop;
      return;
    }

    const startTop = viewer.scrollTop || 0;
    const distance = targetTop - startTop;
    const absDist = Math.abs(distance);
    if (absDist < 2) return;

    // Adaptive duration:
    // - Small note steps (<= 120px, 1 to 6 lines): 90ms easeOutCubic (keeps pace with 16th notes).
    // - Medium routine leaps (121px to 500px): 130ms.
    // - Long jumps (> 500px, cross-routine or loop returns):
    //   Pre-position within 40px of target and ease the final 40px in 70ms so the viewer
    //   never lags or spends half a second scrolling past hundreds of lines.
    let start = startTop;
    let dist = distance;
    let duration = 90;

    if (absDist > 500) {
      start = targetTop - Math.sign(distance) * 40;
      dist = targetTop - start;
      duration = 70;
      viewer.scrollTop = start;
    } else if (absDist > 120) {
      duration = 130;
    }

    const startTime = nowMs();
    const useRaf = typeof requestAnimationFrame === "function";
    const schedule = useRaf
      ? (cb) => requestAnimationFrame(cb)
      : (cb) => setTimeout(() => cb(nowMs()), 16);

    function step(now) {
      const currentNow = typeof now === "number" && now > 0 ? now : nowMs();
      const elapsed = currentNow - startTime;
      const progress = Math.min(1, Math.max(0, elapsed / duration));
      const ease = 1 - (1 - progress) ** 3;
      viewer.scrollTop = Math.round(start + dist * ease);

      if (progress < 1) {
        scrollUsesTimeout = !useRaf;
        scrollRafId = schedule(step);
      } else {
        scrollRafId = null;
        scrollUsesTimeout = false;
      }
    }

    scrollUsesTimeout = !useRaf;
    scrollRafId = schedule(step);
  }

  function scrollToSourceLine(lineNo, { revealMobilePanel = false, instant = false } = {}) {
    if (revealMobilePanel) {
      const grid = getEl("workbench-grid");
      const currentView = grid?.dataset ? grid.dataset.mobileView : "all";
      if (currentView && currentView !== "all" && currentView !== "asm") {
        if (grid) grid.dataset.mobileView = "asm";
        doc?.querySelectorAll?.("[data-mobile-tab]")?.forEach((btn) => {
          btn.classList.toggle("button-isActive", btn.dataset.mobileTab === "asm");
        });
      }
    }
    const el = getEl(`asm-L${lineNo}`);
    const viewer = getEl("source-viewer");
    if (el && viewer && viewer.clientHeight > 0) {
      let top = typeof el.offsetTop === "number" ? el.offsetTop : 0;
      let curr = el.offsetParent;
      while (curr && curr !== viewer && curr !== doc?.body && curr != null) {
        top += curr.offsetTop;
        curr = curr.offsetParent;
      }
      const targetTop = Math.max(
        0,
        Math.round(top - viewer.clientHeight / 2 + (el.clientHeight || 18) / 2),
      );
      smoothScrollSourceViewer(viewer, targetTop, { instant });
    } else if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "center", behavior: instant ? "auto" : "smooth" });
    }
  }

  function renderSource(gameId) {
    const player = getPlayer();
    if (!player) return;
    const asm = player.getAssembled(gameId);
    if (!asm) return;

    currentSourceFile = gameId;

    const titleEl = getEl("source-file-name");
    if (titleEl) {
      titleEl.textContent = gameId;
    }
    const statsEl = getEl("source-stats");
    if (statsEl) {
      statsEl.textContent = `${asm.rawLines.length} lines | ${Object.keys(asm.symbols).length} symbols`;
    }

    const symSelect = getEl("select-symbol-jump");
    if (symSelect) {
      symSelect.innerHTML = `<option value="">Jump to symbol or label (${Object.keys(asm.symbols).length})...</option>`;
      const sortedSyms = Object.entries(asm.symbols)
        .filter(([k]) => !/^N\d\d$/.test(k))
        .sort((a, b) => a[0].localeCompare(b[0]));

      for (const [name, val] of sortedSyms) {
        const opt = doc.createElement("option");
        opt.value = name;
        opt.textContent = `${name} ($${(val & 0xffff).toString(16).toUpperCase().padStart(4, "0")})`;
        symSelect.appendChild(opt);
      }
    }

    const viewer = getEl("source-viewer");
    if (viewer) {
      let rows = sourceRowCache.get(gameId);
      if (!rows) {
        rows = [];
        for (let i = 0; i < asm.rawLines.length; i++) {
          const lineNo = i + 1;
          const addr = asm.lineAddresses[lineNo];
          const addrHex =
            addr !== undefined && addr >= 0
              ? `$${addr.toString(16).toUpperCase().padStart(4, "0")}`
              : "";

          const row = doc.createElement("div");
          row.className = "sourceViewer-line";
          row.id = `asm-L${lineNo}`;
          row.innerHTML = `<span class="sourceViewer-lineNum">${lineNo}</span><span class="sourceViewer-lineAddr">${addrHex}</span><span class="sourceViewer-lineCode">${formatAsmLineHtml(asm.rawLines[i])}</span>`;
          rows.push(row);
        }
        sourceRowCache.set(gameId, rows);
      }
      viewer.innerHTML = "";
      for (const r of rows) {
        viewer.appendChild(r);
      }
    }

    const editor = getEl("source-editor");
    if (editor && !isEditingSource && !isEditorDirty) {
      editor.value = player.getRawSource(gameId);
    }
    prevHighlightedLines = [];
  }

  function syncLegendChips() {
    const activeSession = getSession();
    const session = activeSession || getPlayer()?.getSession();
    const chips = doc?.querySelectorAll
      ? Array.from(doc.querySelectorAll(".voiceLegend-chip"))
      : [];
    if (chips.length === 0) return;

    if (!isLegendVoiceEnabled(session, followVoice)) {
      const fallback = [0, 1, 2, "seq"].find((v) => isLegendVoiceEnabled(session, v)) ?? 0;
      followVoice = fallback;
      lastFollowedLine = 0;
      lastFollowedVoiceCls = null;
      if (activeSession) {
        const targetFile = getSessionSourceFile(activeSession, fallback);
        if (currentSourceFile !== targetFile) {
          renderSource(targetFile);
        }
      }
    }

    for (const chip of chips) {
      const voiceAttr = chip.dataset.voice;
      const voice = voiceAttr === "seq" ? "seq" : parseInt(voiceAttr, 10);
      const enabled = isLegendVoiceEnabled(session, voice);
      const selected = enabled && followVoice === voice;
      const following = selected && followPc;

      chip.classList.toggle("voiceLegend-chip-isDisabled", !enabled);
      chip.classList.toggle("voiceLegend-chip-isSelected", selected);
      chip.classList.toggle("voiceLegend-chip-isFollowed", following);
      const dot = chip.querySelector?.(".voiceLegend-dot");
      if (dot?.classList) {
        dot.classList.toggle("voiceLegend-dot-isDisabled", !enabled);
        dot.classList.toggle("voiceLegend-dot-isFollowed", following);
      }
      chip.disabled = !enabled;
      if (chip.setAttribute) {
        chip.setAttribute("aria-pressed", following ? "true" : "false");
      }

      chip.title =
        voice === "seq"
          ? enabled
            ? `Follow drum sequencer (${session?.drum?.symbol || "seqPC"})`
            : "No drum sequencer in this song"
          : enabled
            ? `Follow voice ${voice + 1} (PC${voice})`
            : `Voice ${voice + 1} source pointer unavailable in this song`;
    }

    const chkFollow = getEl("chk-follow-pc");
    if (chkFollow) {
      chkFollow.checked = followPc;
    }
  }

  function updateLiveSourceHighlights(activeLines) {
    const followedCls = followPc && activeLines.length > 0 ? voiceLineClass(followVoice) : null;

    const linesUnchanged =
      prevHighlightedLines.length === activeLines.length &&
      lastFollowedVoiceCls === followedCls &&
      prevHighlightedLines.every((p, idx) => {
        const c = activeLines[idx];
        return c && p.lineNo === c.lineNo && p.cls === c.cls;
      });

    if (!linesUnchanged) {
      for (const prev of prevHighlightedLines) {
        const el = getEl(`asm-L${prev.lineNo}`);
        if (el) {
          el.classList.remove(prev.cls);
          el.classList.remove("sourceViewer-line-isFollowed");
        }
      }
      for (const curr of activeLines) {
        const el = getEl(`asm-L${curr.lineNo}`);
        if (el) {
          el.classList.add(curr.cls);
          if (followedCls && curr.cls === followedCls) {
            el.classList.add("sourceViewer-line-isFollowed");
          }
        }
      }
      prevHighlightedLines = activeLines;
      lastFollowedVoiceCls = followedCls;
    }

    if (followPc && activeLines.length > 0 && getPlayer()?.getState().isPlaying) {
      const targetCls = voiceLineClass(followVoice);
      const targetLine = activeLines.find((al) => al.cls === targetCls);
      if (targetLine && targetLine.lineNo !== lastFollowedLine) {
        lastFollowedLine = targetLine.lineNo;
        scrollToSourceLine(targetLine.lineNo);
      }
    }
  }

  function applyFollowChange(nextVoice, nextFollow) {
    followVoice = nextVoice;
    followPc = Boolean(nextFollow);
    lastFollowedLine = 0;

    let fileChanged = false;
    const activeSession = getSession();
    if (activeSession) {
      const targetFile = getSessionSourceFile(activeSession, nextVoice);
      if (currentSourceFile !== targetFile) {
        renderSource(targetFile);
        fileChanged = true;
      }
    }

    syncLegendChips();

    if (fileChanged) {
      prevHighlightedLines = [];
      lastFollowedVoiceCls = null;
      return;
    }

    if (prevHighlightedLines.length > 0) {
      updateLiveSourceHighlights(prevHighlightedLines);
    }

    if (followPc && getPlayer()?.getState().isPlaying && prevHighlightedLines.length > 0) {
      const targetCls = voiceLineClass(nextVoice);
      const targetLine = prevHighlightedLines.find((al) => al.cls === targetCls);
      if (targetLine) {
        lastFollowedLine = targetLine.lineNo;
        scrollToSourceLine(targetLine.lineNo);
      }
    }
  }

  function setupHandlers() {
    ["v0-pc", "v1-pc", "v2-pc", "seq-pc"].forEach((id) => {
      const pcEl = getEl(id);
      if (pcEl) {
        addListener(pcEl, "click", (e) => {
          const activeSession = getSession();
          if (activeSession) {
            const voice = id === "seq-pc" ? "seq" : parseInt(id.slice(1, 2), 10);
            const targetFile = getSessionSourceFile(activeSession, voice);
            if (currentSourceFile !== targetFile) {
              renderSource(targetFile);
            }
          }
          const ln = parseInt(e.currentTarget.dataset.line || "0", 10);
          if (ln > 0) scrollToSourceLine(ln, { revealMobilePanel: true });
        });
      }
    });

    const chips = doc?.querySelectorAll ? doc.querySelectorAll(".voiceLegend-chip") : [];
    chips.forEach((chip) => {
      addListener(chip, "click", (e) => {
        if (e?.preventDefault) e.preventDefault();
        if (e?.stopPropagation) e.stopPropagation();
        const voiceAttr = chip.dataset.voice;
        const voice = voiceAttr === "seq" ? "seq" : parseInt(voiceAttr, 10);
        const session = getSession() || getPlayer()?.getSession();
        if (
          chip.disabled ||
          chip.classList.contains("voiceLegend-chip-isDisabled") ||
          !isLegendVoiceEnabled(session, voice)
        ) {
          return;
        }
        const nextFollow = followVoice === voice ? !followPc : true;
        applyFollowChange(voice, nextFollow);
      });
    });

    const chkFollow = getEl("chk-follow-pc");
    if (chkFollow) {
      followPc = Boolean(chkFollow.checked);
      addListener(chkFollow, "change", (e) => {
        applyFollowChange(followVoice, Boolean(e.target.checked));
      });
    }

    const symSelect = getEl("select-symbol-jump");
    if (symSelect) {
      addListener(symSelect, "change", (e) => {
        const symName = e.target.value;
        const player = getPlayer();
        if (!symName || !player) return;
        const currentFile = currentSourceFile || getActiveGameId();
        const asm = player.getAssembled(currentFile);
        if (!asm?.sourceIndex) return;
        const lineNo = asm.sourceIndex.lineForSymbol(symName);
        if (lineNo > 0) scrollToSourceLine(lineNo);
      });
    }

    const searchInput = getEl("input-source-search");
    if (searchInput) {
      addListener(searchInput, "input", (e) => {
        const q = e.target.value;
        const player = getPlayer();
        if (!player) return;
        const currentFile = currentSourceFile || getActiveGameId();
        const asm = player.getAssembled(currentFile);
        if (!asm?.sourceIndex) return;
        const searchMatches = doc?.querySelectorAll
          ? doc.querySelectorAll(".sourceViewer-line-isSearchMatch")
          : [];
        searchMatches.forEach((el) => {
          el.classList.remove("sourceViewer-line-isSearchMatch");
        });
        const matchedLines = asm.sourceIndex.findLines(q);
        for (const lineNo of matchedLines) {
          const el = getEl(`asm-L${lineNo}`);
          if (el) el.classList.add("sourceViewer-line-isSearchMatch");
        }
        if (matchedLines.length > 0) {
          scrollToSourceLine(matchedLines[0]);
        }
      });
    }

    const btnToggleEdit = getEl("btn-toggle-edit");
    const btnReassemble = getEl("btn-reassemble");
    const viewerEl = getEl("source-viewer");
    const editorEl = getEl("source-editor");
    const recoveryEl = getEl("asm-compile-recovery");

    const setEditorOpen = (isOpen) => {
      isEditingSource = isOpen;
      viewerEl.classList.toggle("hidden", isOpen);
      editorEl.classList.toggle("hidden", !isOpen);
      btnReassemble.classList.toggle("hidden", !isOpen);
      if (recoveryEl) {
        recoveryEl.classList.toggle("hidden", !isOpen || !hasAssemblyError);
      }
      btnToggleEdit.textContent = isOpen ? "View source" : "Edit source";
      btnToggleEdit.title = isOpen
        ? "Show the read-only source"
        : "Edit .asm source and re-assemble in browser";
    };

    if (viewerEl) {
      addListener(viewerEl, "pointerdown", cancelSmoothScroll, { passive: true });
      addListener(viewerEl, "touchstart", cancelSmoothScroll, { passive: true });
      addListener(viewerEl, "wheel", cancelSmoothScroll, { passive: true });
    }

    if (editorEl) {
      addListener(editorEl, "input", () => {
        isEditorDirty = true;
      });
    }

    if (btnToggleEdit && viewerEl && editorEl && btnReassemble) {
      addListener(btnToggleEdit, "click", () => {
        setEditorOpen(!isEditingSource);
      });
    }

    if (btnReassemble && viewerEl && editorEl && btnToggleEdit) {
      addListener(btnReassemble, "click", () => {
        const player = getPlayer();
        if (!player) return;
        const fileToUpdate = currentSourceFile || getActiveGameId();
        const editedText = editorEl.value;
        const badgeEl = getEl("asm-compile-badge");
        const stateEl = getEl("asm-compile-state");
        const detailEl = getEl("asm-compile-detail");
        try {
          player.updateSource(fileToUpdate, editedText);
          sourceRowCache.delete(fileToUpdate);
        } catch (err) {
          hasAssemblyError = true;
          if (badgeEl) badgeEl.classList.add("panel-badge-isError");
          if (stateEl) stateEl.textContent = "Assembly failed:";
          if (detailEl) detailEl.textContent = ` ${err.message || String(err)}`;
          if (recoveryEl) {
            recoveryEl.textContent = "Fix the source, then select Assemble and run.";
            recoveryEl.classList.remove("hidden");
          }
          return;
        }

        hasAssemblyError = false;
        isEditorDirty = false;
        if (badgeEl) badgeEl.classList.remove("panel-badge-isError");
        if (stateEl) stateEl.textContent = "Assembled and playing";
        if (detailEl) detailEl.textContent = "";
        if (recoveryEl) {
          recoveryEl.textContent = "";
        }

        setEditorOpen(false);
        renderSource(fileToUpdate);
        onTrackRestart();
      });
    }
  }

  setupHandlers();

  function destroy() {
    cancelSmoothScroll();
    for (const { target, type, fn, opts } of attachedListeners) {
      if (target && typeof target.removeEventListener === "function") {
        target.removeEventListener(type, fn, opts);
      }
    }
    attachedListeners.length = 0;
  }

  return {
    renderSource,
    updateLiveSourceHighlights,
    syncLegendChips,
    scrollToSourceLine,
    smoothScrollSourceViewer,
    cancelSmoothScroll,
    getCurrentSourceFile: () => currentSourceFile,
    getFollowVoice: () => followVoice,
    destroy,
  };
}
