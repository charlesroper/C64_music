// ============================================================================
// Stats for Nerds overlay
// Toggled by the header button or ?audioDebug=1. Shows process timing, missed
// audio quanta, context state changes, and output latency on the phone.
// ============================================================================

import { TELEMETRY_HZ_DEFAULT } from "./player_engine.js";

const HELP_INTRO =
  "A window is about one second, and window values reset each second. Session peaks last until you reload the page, so check peak when a spike has passed.";

const AUDIO_DELAY_HELP_URL =
  "https://github.com/charlesroper/C64_music/blob/main/docs/audio-latency.md";

const HEALTH = {
  NORMAL: "normal",
  PRESSURE: "pressure",
  BAD: "bad",
};

const HEALTH_LABELS = [
  [HEALTH.NORMAL, "normal"],
  [HEALTH.PRESSURE, "under pressure"],
  [HEALTH.BAD, "bad"],
];

function classifyMs(microseconds, normalMaxMs, pressureMaxMs) {
  if (!Number.isFinite(microseconds)) return null;
  return classifyMilliseconds(microseconds / 1000, normalMaxMs, pressureMaxMs);
}

function classifyMilliseconds(milliseconds, normalMaxMs, pressureMaxMs) {
  if (!Number.isFinite(milliseconds)) return null;
  if (milliseconds < normalMaxMs) return HEALTH.NORMAL;
  if (milliseconds <= pressureMaxMs) return HEALTH.PRESSURE;
  return HEALTH.BAD;
}

function classifyCount(value, pressureMax) {
  if (!Number.isFinite(value)) return null;
  if (value <= 0) return HEALTH.NORMAL;
  if (value <= pressureMax) return HEALTH.PRESSURE;
  return HEALTH.BAD;
}

function classifyAnyPositiveAsBad(value) {
  if (!Number.isFinite(value)) return null;
  return value > 0 ? HEALTH.BAD : HEALTH.NORMAL;
}

function classifyLatency(seconds) {
  if (!Number.isFinite(seconds)) return null;
  const milliseconds = seconds * 1000;
  if (milliseconds >= 30) return HEALTH.NORMAL;
  if (milliseconds >= 15) return HEALTH.PRESSURE;
  return HEALTH.BAD;
}

function classifyContext(state) {
  if (state === "running") return HEALTH.NORMAL;
  if (state === "suspended") return HEALTH.PRESSURE;
  return HEALTH.BAD;
}

function classifyBackend(backend) {
  if (backend === "worklet") return HEALTH.NORMAL;
  if (backend === "in-thread") return HEALTH.PRESSURE;
  return HEALTH.BAD;
}

const GROUPS = [
  {
    id: "context",
    title: "Context",
    description: "What browser and audio setup is running.",
    items: [
      ["backend", "engine", "Audio engine in use: worklet (normal) or in-thread (fallback)."],
      ["ctx", "ctx", "Browser audio state. Running means sound can play."],
      ["rate", "rate", "Audio sample rate in Hz."],
      [
        "telemetry",
        "telemetry",
        "How often screen and scope updates arrive. The rate is fixed at 62.5Hz.",
      ],
    ],
    health: {
      backend: (diagnostics) => classifyBackend(diagnostics.backend),
      ctx: (diagnostics) => classifyContext(diagnostics.contextState),
    },
  },
  {
    id: "latency",
    title: "Latency",
    description:
      "Output delay and buffer hints. A larger buffer is safer but adds delay. In testing, Chromium playback and a 4096-frame Firefox buffer avoided crackles.",
    items: [
      [
        "mode",
        "mode",
        "Interactive responds sooner but can crackle on slower devices. Playback waits about 0.2 seconds and is the default. Firefox uses its own buffer setting.",
        { href: AUDIO_DELAY_HELP_URL, text: "Audio delay help" },
      ],
      ["base", "base", "Browser-reported base latency. Firefox usually reports 0ms."],
      [
        "out",
        "out",
        "Total delay before you hear sound, not the callback buffer. Chromium playback is about 192ms, Chromium interactive about 16ms, Firefox default about 11ms. Very low values can cause clicks. Firefox with a 4096-frame buffer is about 190ms and clean.",
      ],
    ],
    health: {
      out: (diagnostics) => classifyLatency(diagnostics.outputLatency),
    },
  },
  {
    id: "process",
    title: "Process",
    unit: "ms",
    description: "How long audio callbacks and main-thread frames take.",
    items: [
      ["p50", "p50", "Half of audio callbacks were faster."],
      ["p95", "p95", "95% of audio callbacks were faster, so this is a near-worst case."],
      ["p99", "p99", "99% of audio callbacks were faster. The worst 1%."],
      ["max", "max", "Slowest audio callback in the current window."],
      ["peak", "peak", "Slowest audio callback since page load."],
      ["budget", "budget", "Time available for one callback, about 2.67ms."],
      [
        "renderMax",
        "render max",
        "Audio rendering time in the current window. Includes telemetry copy.",
      ],
      [
        "renderPeak",
        "render peak",
        "Slowest audio rendering since page load. Includes telemetry copy.",
      ],
      ["packMax", "pack max", "Telemetry copy time in the current window."],
      ["packPeak", "pack peak", "Slowest telemetry copy since page load."],
      ["postMax", "post max", "Telemetry handoff time in the current window."],
      ["postPeak", "post peak", "Slowest telemetry handoff since page load."],
      ["gainMax", "gain max", "Volume ramp time in the current window."],
      ["gainPeak", "gain peak", "Slowest volume ramp since page load."],
      ["frameP50", "frame p50", "Half of rendered frames did less main-thread work."],
      ["frameP95", "frame p95", "95% of rendered frames did less main-thread work."],
      ["frameMax", "frame max", "Slowest rendered frame in the current frame window."],
      ["framePeak", "frame peak", "Slowest rendered frame since page load."],
      ["frameCalls", "frames", "Rendered frames in the current frame window. 60 means full."],
    ],
    health: {
      p50: (diagnostics) => classifyMs(diagnostics.p50Us, 0.5, 1.5),
      p95: (diagnostics) => classifyMs(diagnostics.p95Us, 1, 2.67),
      p99: (diagnostics) => classifyMs(diagnostics.p99Us, 1.5, 2.67),
      max: (diagnostics) => classifyMs(diagnostics.maxUs, 2.67, 5),
      peak: (diagnostics) => classifyMs(diagnostics.processPeakUs, 5, 10),
      packMax: (diagnostics) => classifyMs(diagnostics.packTelemetryMaxUs, 0.5, 2),
      packPeak: (diagnostics) => classifyMs(diagnostics.packTelemetryPeakUs, 1, 4),
      postMax: (diagnostics) => classifyMs(diagnostics.postMessageMaxUs, 0.5, 2),
      postPeak: (diagnostics) => classifyMs(diagnostics.postMessagePeakUs, 1, 4),
      gainMax: (diagnostics) => classifyMs(diagnostics.applyGainMaxUs, 0.25, 1),
      gainPeak: (diagnostics) => classifyMs(diagnostics.applyGainPeakUs, 0.25, 1),
      frameP50: (diagnostics) => classifyMilliseconds(diagnostics.frameP50Ms, 4, 8),
      frameP95: (diagnostics) => classifyMilliseconds(diagnostics.frameP95Ms, 8, 16),
      frameMax: (diagnostics) => classifyMilliseconds(diagnostics.frameMaxMs, 16, 33),
      framePeak: (diagnostics) => classifyMilliseconds(diagnostics.framePeakMs, 33, 50),
    },
  },
  {
    id: "deadlines",
    title: "Deadlines",
    description: "Audio work that missed its deadline.",
    items: [
      ["lateTotal", "late total", "Audio callbacks over budget since page load."],
      [
        "lateWindow",
        "late window",
        "Over-budget callbacks in the current window, out of the callback count.",
      ],
      ["latePeak", "late peak", "Worst window count since page load."],
      ["missedTotal", "missed total", "Audio blocks dropped entirely since page load."],
      ["missedWindow", "missed window", "Audio blocks dropped entirely in the current window."],
      ["missedPeak", "missed peak", "Worst dropped-block count in a window since page load."],
    ],
    health: {
      lateWindow: (diagnostics) => classifyCount(diagnostics.lateWindow, 2),
      latePeak: (diagnostics) => classifyCount(diagnostics.latePeakWindow, 5),
      missedWindow: (diagnostics) => classifyAnyPositiveAsBad(diagnostics.missedWindow),
      missedPeak: (diagnostics) => classifyAnyPositiveAsBad(diagnostics.missedPeakWindow),
    },
  },
  {
    id: "telemetry",
    title: "Telemetry",
    description: "Health of the screen and scope update stream.",
    items: [
      [
        "dropsTotal",
        "drops total",
        "Telemetry snapshots dropped since page load. Audio is unaffected.",
      ],
      ["dropsWindow", "drops window", "Telemetry snapshots dropped in the current window."],
      [
        "dropsPeak",
        "drops peak",
        "Worst dropped telemetry snapshot count in a window since page load.",
      ],
      ["volume", "volume", "Current output gain. 1.00 is full volume."],
      ["playing", "playing", "Whether playback is requested."],
    ],
    health: {
      dropsWindow: (diagnostics) => classifyCount(diagnostics.telemetryDropWindow, 3),
      dropsPeak: (diagnostics) => classifyCount(diagnostics.telemetryDropPeakWindow, 5),
    },
  },
  {
    id: "events",
    title: "Events",
    description: "Recent audio-context state changes.",
    items: [["events", "events"]],
  },
];

function formatMs(microseconds) {
  if (typeof microseconds !== "number" || !Number.isFinite(microseconds)) return "-";
  return (microseconds / 1000).toFixed(2);
}

function formatMilliseconds(milliseconds) {
  if (typeof milliseconds !== "number" || !Number.isFinite(milliseconds)) return "-";
  return milliseconds.toFixed(2);
}

function formatLatency(seconds) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return "-";
  return `${(seconds * 1000).toFixed(1)}ms`;
}

function formatCount(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return String(value);
}

function formatEvents(events) {
  if (!events || events.length === 0) return "none";
  return events
    .slice(-4)
    .map((event) => event.state)
    .join(" -> ");
}

function buildHealth(diagnostics) {
  const health = {};
  for (const group of GROUPS) {
    for (const [key, classify] of Object.entries(group.health || {})) {
      health[`${group.id}:${key}`] = classify(diagnostics);
    }
  }
  return health;
}

function buildValues(diagnostics) {
  const processCalls = diagnostics.processCalls;
  const lateWindow = diagnostics.lateWindow ?? 0;
  return {
    "context:backend": diagnostics.backend || "-",
    "context:ctx": diagnostics.contextState || "-",
    "context:rate": diagnostics.sampleRate || "-",
    "context:telemetry": `${diagnostics.telemetryHz ?? TELEMETRY_HZ_DEFAULT}Hz`,
    "latency:mode":
      diagnostics.latencyHint !== undefined && diagnostics.latencyHint !== null
        ? String(diagnostics.latencyHint)
        : "-",
    "latency:base": formatLatency(diagnostics.baseLatency),
    "latency:out": formatLatency(diagnostics.outputLatency),
    "process:p50": formatMs(diagnostics.p50Us),
    "process:p95": formatMs(diagnostics.p95Us),
    "process:p99": formatMs(diagnostics.p99Us),
    "process:max": formatMs(diagnostics.maxUs),
    "process:peak": formatMs(diagnostics.processPeakUs),
    "process:budget": formatMs(diagnostics.budgetUs),
    "process:renderMax": formatMs(diagnostics.renderAudioMaxUs),
    "process:renderPeak": formatMs(diagnostics.renderAudioPeakUs),
    "process:packMax": formatMs(diagnostics.packTelemetryMaxUs),
    "process:packPeak": formatMs(diagnostics.packTelemetryPeakUs),
    "process:postMax": formatMs(diagnostics.postMessageMaxUs),
    "process:postPeak": formatMs(diagnostics.postMessagePeakUs),
    "process:gainMax": formatMs(diagnostics.applyGainMaxUs),
    "process:gainPeak": formatMs(diagnostics.applyGainPeakUs),
    "process:frameP50": formatMilliseconds(diagnostics.frameP50Ms),
    "process:frameP95": formatMilliseconds(diagnostics.frameP95Ms),
    "process:frameMax": formatMilliseconds(diagnostics.frameMaxMs),
    "process:framePeak": formatMilliseconds(diagnostics.framePeakMs),
    "process:frameCalls": formatCount(diagnostics.frameCalls),
    "deadlines:lateTotal": formatCount(diagnostics.lateQuanta),
    "deadlines:lateWindow":
      processCalls === undefined
        ? formatCount(lateWindow)
        : `${formatCount(lateWindow)}/${formatCount(processCalls)}`,
    "deadlines:latePeak": formatCount(diagnostics.latePeakWindow),
    "deadlines:missedTotal": formatCount(diagnostics.missedQuanta),
    "deadlines:missedWindow": formatCount(diagnostics.missedWindow),
    "deadlines:missedPeak": formatCount(diagnostics.missedPeakWindow),
    "telemetry:dropsTotal": formatCount(diagnostics.telemetryDrops),
    "telemetry:dropsWindow": formatCount(diagnostics.telemetryDropWindow),
    "telemetry:dropsPeak": formatCount(diagnostics.telemetryDropPeakWindow),
    "telemetry:volume":
      typeof diagnostics.gain === "number" && Number.isFinite(diagnostics.gain)
        ? diagnostics.gain.toFixed(2)
        : "-",
    "telemetry:playing": diagnostics.playing ? "yes" : "no",
    "events:events": formatEvents(diagnostics.contextEvents),
  };
}

function createDiagnosticsLayout(doc) {
  const element = doc.createElement("section");
  element.id = "audio-diagnostics";
  element.classList.add("statsPanel");

  const header = doc.createElement("div");
  header.classList.add("statsPanel-header");

  const title = doc.createElement("h2");
  title.classList.add("statsPanel-title", "c64Caps");
  title.textContent = "Stats for nerds";
  header.appendChild(title);

  const actions = doc.createElement("div");
  actions.classList.add("statsPanel-actions");

  const helpButton = doc.createElement("button");
  helpButton.classList.add("statsPanel-helpToggle", "iconButton");
  helpButton.type = "button";
  helpButton.innerHTML =
    '<svg class="icon statsPanel-helpIcon" aria-hidden="true" focusable="false"><use href="#icon-help"></use></svg>';
  helpButton.setAttribute("aria-label", "Explain stats");
  helpButton.setAttribute("aria-expanded", "false");
  actions.appendChild(helpButton);

  const closeButton = doc.createElement("button");
  closeButton.classList.add("statsPanel-helpToggle", "iconButton");
  closeButton.type = "button";
  closeButton.innerHTML =
    '<svg class="icon statsPanel-helpIcon" aria-hidden="true" focusable="false"><use href="#icon-close"></use></svg>';
  closeButton.setAttribute("aria-label", "Close stats for nerds");
  actions.appendChild(closeButton);

  header.appendChild(actions);

  element.appendChild(header);

  const body = doc.createElement("div");
  body.classList.add("statsPanel-body");
  element.appendChild(body);

  const intro = doc.createElement("p");
  intro.classList.add("statsPanel-helpIntro");
  intro.textContent = HELP_INTRO;
  body.appendChild(intro);

  const legend = doc.createElement("div");
  legend.classList.add("statsPanel-healthLegend");
  for (const [health, label] of HEALTH_LABELS) {
    const item = doc.createElement("span");
    item.classList.add(
      "statsPanel-healthLegendItem",
      "statsPanel-health",
      `statsPanel-health--${health}`,
    );
    item.dataset.health = health;
    item.textContent = label;
    legend.appendChild(item);
  }
  body.appendChild(legend);

  const valueNodes = new Map();
  for (const group of GROUPS) {
    const groupEl = doc.createElement("div");
    groupEl.classList.add("statsPanel-group", `statsPanel-group--${group.id}`);

    const groupTitle = doc.createElement("div");
    groupTitle.classList.add("statsPanel-groupTitle");
    const groupTitleText = doc.createElement("span");
    groupTitleText.classList.add("c64Caps");
    groupTitleText.textContent = group.title;
    groupTitle.appendChild(groupTitleText);
    if (group.unit) {
      const unit = doc.createElement("span");
      unit.textContent = ` (${group.unit})`;
      groupTitle.appendChild(unit);
    }
    groupEl.appendChild(groupTitle);

    const groupDescription = doc.createElement("p");
    groupDescription.classList.add("statsPanel-groupDescription");
    groupDescription.textContent = group.description;
    groupEl.appendChild(groupDescription);

    for (const [key, label, help, link] of group.items) {
      const item = doc.createElement("span");
      item.classList.add("statsPanel-item");
      if (group.id === "events") item.classList.add("statsPanel-item--events");

      const labelEl = doc.createElement("span");
      labelEl.classList.add("statsPanel-label");
      labelEl.textContent = label;

      const valueEl = doc.createElement("span");
      valueEl.classList.add("statsPanel-value");
      if (group.id === "events") valueEl.classList.add("statsPanel-value--events");
      valueEl.dataset.metric = `${group.id}:${key}`;
      valueEl.textContent = "-";

      item.appendChild(labelEl);
      item.appendChild(valueEl);
      if (help) {
        const helpEl = doc.createElement("span");
        helpEl.classList.add("statsPanel-help");
        helpEl.textContent = link ? `${help} ` : help;
        if (link) {
          const linkEl = doc.createElement("a");
          linkEl.classList.add("statsPanel-helpLink");
          linkEl.setAttribute("href", link.href);
          linkEl.setAttribute("target", "_blank");
          linkEl.setAttribute("rel", "noopener noreferrer");
          linkEl.textContent = link.text;
          helpEl.appendChild(linkEl);
        }
        item.appendChild(helpEl);
      }
      groupEl.appendChild(item);
      valueNodes.set(`${group.id}:${key}`, valueEl);
    }

    body.appendChild(groupEl);
  }

  return { element, header, body, valueNodes, helpButton, closeButton };
}

export function createAudioDiagnosticsOverlay({
  document: doc,
  player,
  window: win,
  getFrameDiagnostics = null,
  onClose = null,
}) {
  if (!doc || !player) return null;
  const params = new URLSearchParams(win?.location?.search || "");
  let visible = params.get("audioDebug") === "1";
  let helpOpen = false;

  const { element, header, body, valueNodes, helpButton, closeButton } =
    createDiagnosticsLayout(doc);
  element.classList.toggle("hidden", !visible);
  doc.body.appendChild(element);

  function setHelp(open) {
    const next = Boolean(open);
    if (helpOpen === next) return;
    helpOpen = next;
    element.classList.toggle("statsPanel-isHelp", helpOpen);
    header.classList.toggle("statsPanel-header-isHelp", helpOpen);
    body.classList.toggle("statsPanel-body-isHelp", helpOpen);
    helpButton.classList.toggle("statsPanel-helpToggle-isExpanded", helpOpen);
    if (helpOpen) element.scrollTop = 0;
    helpButton.setAttribute("aria-label", helpOpen ? "Close stats explanation" : "Explain stats");
    helpButton.setAttribute("aria-expanded", String(helpOpen));
  }

  helpButton.addEventListener("click", () => setHelp(!helpOpen));
  closeButton.addEventListener("click", () => hide());

  let timer = null;

  function syncHealthState(node, nextHealth) {
    if (nextHealth) {
      if (node.dataset.health === nextHealth) return;
      node.dataset.health = nextHealth;
      node.classList.remove(
        "statsPanel-health--normal",
        "statsPanel-health--pressure",
        "statsPanel-health--bad",
      );
      node.classList.add("statsPanel-health", `statsPanel-health--${nextHealth}`);
      return;
    }
    if (node.dataset.health === undefined) return;
    delete node.dataset.health;
    node.classList.remove(
      "statsPanel-health",
      "statsPanel-health--normal",
      "statsPanel-health--pressure",
      "statsPanel-health--bad",
    );
  }

  function refresh() {
    const diagnostics = player.getAudioDiagnostics() || {};
    const frameDiagnostics = getFrameDiagnostics?.() || {};
    const combined = { ...diagnostics, ...frameDiagnostics };
    const values = buildValues(combined);
    const health = buildHealth(combined);
    for (const [key, node] of valueNodes) {
      const next = values[key] ?? "-";
      if (node.textContent !== next) node.textContent = next;
      syncHealthState(node, health[key]);
    }
  }

  function stopTimer() {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
  }

  function startTimer() {
    if (timer !== null) return;
    refresh();
    timer = setInterval(refresh, 500);
  }

  function show() {
    visible = true;
    element.classList.remove("hidden");
    startTimer();
    return true;
  }

  function hide() {
    setHelp(false);
    visible = false;
    element.classList.add("hidden");
    stopTimer();
    onClose?.();
    return false;
  }

  function toggle() {
    return visible ? hide() : show();
  }

  // Populate the values immediately so a visible overlay never shows placeholders.
  refresh();
  if (visible) startTimer();

  return {
    element,
    show,
    hide,
    toggle,
    isVisible: () => visible,
    stop() {
      stopTimer();
      if (typeof element.remove === "function") element.remove();
    },
  };
}
