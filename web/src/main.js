import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/instrument-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles.css";

import { PERSONAS } from "./personas.js";
import { createStage } from "./scene.js";
import { createKernel } from "./kernel-core.js";
import { cleanCopy } from "./copy.js";
import demo from "./data/demo-transcript-ro.json";

const $ = (id) => document.getElementById(id);

const stageEl = $("stage");
const canvas = $("scene");
const stageTopicTextEl = $("stage-topic-text");
const stageErrorEl = $("stage-error");
const modeRecordedBtn = $("mode-recorded");
const modeLiveBtn = $("mode-live");
const recordedControlsEl = $("recorded-controls");
const liveControlsEl = $("live-controls");
const toggleBtn = $("toggle");
const nextBtn = $("next");
const restartBtn = $("restart");
const recordedStatusEl = $("recorded-status");
const liveTopicEl = $("live-topic");
const liveRoundsEl = $("live-rounds");
const liveStartBtn = $("live-start");
const keyBtn = $("key-btn");
const liveStatusEl = $("live-status");
const transcriptEl = $("transcript");
const transcriptCountEl = $("transcript-count");
const srStatusEl = $("sr-status");
const keyDialogEl = $("key-dialog");
const keyFormEl = $("key-form");
const keyInputEl = $("key-input");
const keyErrorEl = $("key-error");
const keyCancelEl = $("key-cancel");

const PROXY_URL = new URL("/api/chat", location.origin).href;
const DIRECT_URL = "https://api.deepseek.com/chat/completions";
const KEY_STORAGE = "life.deepseek.key";
const MAX_TOKENS = 160;
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const allTurns = demo.turns;
let kernel = null;
let apiMode = "byok";
let apiKey = "";
try {
  apiKey = sessionStorage.getItem(KEY_STORAGE) || "";
} catch {
  apiKey = "";
}

let stage = {
  showBubble() {},
  clearBubbles() {},
};
try {
  stage = createStage({ canvas, stageEl, manifest: demo.agents });
} catch (error) {
  stageErrorEl.textContent = `Scena 3D nu a putut porni. ${error instanceof Error ? error.message : ""}`;
  stageErrorEl.hidden = false;
}

// ---------------------------------------------------------------------------
// Transcript rendering

function plural(n) {
  return `${n} ${n === 1 ? "replică" : "replici"}`;
}

function makeTurnElement({ id, name, role, label, text, tokens, classes = [] }) {
  const article = document.createElement("article");
  article.className = ["turn", ...classes].join(" ");
  article.style.setProperty("--agent", PERSONAS[id]?.color ?? "#d6b06a");

  const head = document.createElement("div");
  head.className = "turn-head";
  const nameEl = document.createElement("span");
  nameEl.className = "turn-name";
  nameEl.textContent = name;
  const roleEl = document.createElement("span");
  roleEl.className = "turn-role";
  roleEl.textContent = role;
  const labelEl = document.createElement("span");
  labelEl.className = "turn-label";
  labelEl.textContent = label;
  const tokensEl = document.createElement("span");
  tokensEl.className = "turn-tokens";
  tokensEl.textContent = tokens;
  head.append(nameEl, roleEl, labelEl, tokensEl);

  const p = document.createElement("p");
  p.className = "turn-text";
  p.textContent = text;
  article.append(head, p);
  return article;
}

function tokensLabel(completionTokens, maxTokens) {
  const max = maxTokens ?? MAX_TOKENS;
  return completionTokens != null ? `${completionTokens} / ${max}` : `${max} tokeni`;
}

function scrollToItem(item) {
  const top = item.offsetTop;
  const bottom = top + item.offsetHeight;
  const viewTop = transcriptEl.scrollTop;
  const viewBottom = viewTop + transcriptEl.clientHeight;
  if (top < viewTop || bottom > viewBottom) {
    transcriptEl.scrollTo({
      top: Math.max(0, top - 10),
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  }
}

function scrollToBottom() {
  transcriptEl.scrollTo({
    top: transcriptEl.scrollHeight,
    behavior: prefersReducedMotion ? "auto" : "smooth",
  });
}

// ---------------------------------------------------------------------------
// Recorded playback

let recordedItems = [];
let recordedIndex = -1;
let recordedPlaying = false;
let recordedFinished = false;
let recordedTimer = 0;
let recordedStartedAt = 0;
let recordedRemaining = 0;

function buildRecordedTranscript() {
  transcriptEl.replaceChildren();
  recordedItems = allTurns.map((turn, index) => {
    const el = makeTurnElement({
      id: turn.speaker,
      name: turn.name,
      role: turn.role,
      label: turn.label,
      text: cleanCopy(turn.text),
      tokens: tokensLabel(turn.usage?.completion_tokens, turn.maxTokens),
      classes: ["upcoming"],
    });
    transcriptEl.append(el);
    return el;
  });
  transcriptCountEl.textContent = plural(allTurns.length);
}

function markRecordedIndex(index) {
  recordedItems.forEach((el, i) => {
    el.classList.toggle("active", i === index);
    el.classList.toggle("upcoming", i > index);
  });
}

function showRecordedTurn(index) {
  const turn = allTurns[index];
  const text = cleanCopy(turn.text);
  stage.showBubble(turn.speaker, text);
  markRecordedIndex(index);
  stageTopicTextEl.textContent = demo.topic;
  srStatusEl.textContent = `${turn.name}: ${text}`;
  const item = recordedItems[index];
  if (item) scrollToItem(item);
}

function recordedDuration(turn) {
  return Math.min(8500, Math.max(3200, 2000 + cleanCopy(turn.text).length * 9));
}

function updateRecordedButtons() {
  toggleBtn.textContent = recordedFinished ? "Reia" : recordedPlaying ? "Pauză" : "Continuă";
  nextBtn.disabled = recordedFinished;
}

function clearRecordedTimer() {
  clearTimeout(recordedTimer);
  recordedTimer = 0;
}

function enterRecordedTurn(index, autoplay) {
  clearRecordedTimer();
  recordedIndex = index;
  const turn = allTurns[index];
  showRecordedTurn(index);
  const duration = recordedDuration(turn);
  recordedRemaining = duration;
  recordedStartedAt = performance.now();
  recordedPlaying = autoplay;
  if (autoplay) {
    recordedTimer = setTimeout(() => {
      if (recordedPlaying) advanceRecorded();
    }, duration);
  }
  recordedStatusEl.textContent = autoplay
    ? "Se redă înregistrarea."
    : "Apasă Continuă pentru a porni.";
  updateRecordedButtons();
}

function advanceRecorded() {
  clearRecordedTimer();
  if (recordedIndex + 1 < allTurns.length) enterRecordedTurn(recordedIndex + 1, true);
  else finishRecorded();
}

function finishRecorded() {
  clearRecordedTimer();
  recordedPlaying = false;
  recordedFinished = true;
  recordedRemaining = 0;
  const last = allTurns.length - 1;
  showRecordedTurn(last);
  recordedStatusEl.textContent = "Ședința s-a încheiat.";
  updateRecordedButtons();
}

function startRecorded(autoplay = true) {
  clearRecordedTimer();
  recordedIndex = -1;
  recordedFinished = false;
  recordedPlaying = false;
  recordedRemaining = 0;
  buildRecordedTranscript();
  enterRecordedTurn(0, autoplay);
}

function toggleRecorded() {
  if (recordedFinished) {
    startRecorded(true);
    return;
  }
  if (recordedIndex < 0) {
    startRecorded(true);
    return;
  }
  if (recordedPlaying) {
    clearRecordedTimer();
    const elapsed = performance.now() - recordedStartedAt;
    recordedRemaining = Math.max(0, recordedRemaining - elapsed);
    recordedPlaying = false;
    recordedStatusEl.textContent = "Pauză.";
    updateRecordedButtons();
  } else {
    recordedPlaying = true;
    recordedStartedAt = performance.now();
    recordedTimer = setTimeout(() => {
      if (recordedPlaying) advanceRecorded();
    }, recordedRemaining);
    recordedStatusEl.textContent = "Se redă înregistrarea.";
    updateRecordedButtons();
  }
}

function nextRecorded() {
  if (recordedFinished) return;
  clearRecordedTimer();
  const wasPlaying = recordedPlaying;
  if (recordedIndex + 1 < allTurns.length) enterRecordedTurn(recordedIndex + 1, wasPlaying);
  else finishRecorded();
}

function stopRecorded() {
  clearRecordedTimer();
  recordedPlaying = false;
}

// ---------------------------------------------------------------------------
// Live conversation

let mode = "recorded";
let liveRunning = false;
let liveRunId = 0;
let liveItems = [];
let currentLiveItem = null;
let dialogueWorker = null;
let pendingChat = null;
let keyDialogCallback = null;

function updateLiveStatus() {
  if (liveRunning) return;
  if (apiMode === "proxy") {
    keyBtn.hidden = true;
    liveStatusEl.textContent = "DeepSeek Flash este conectat prin serverul local.";
    return;
  }
  keyBtn.hidden = false;
  if (apiKey) {
    liveStatusEl.textContent = "Cheia DeepSeek este în acest tab. DeepSeek Flash poate răspunde.";
  } else {
    liveStatusEl.textContent = "Adaugă o cheie DeepSeek pentru discuția live.";
  }
}

function openKeyDialog(callback) {
  keyDialogCallback = typeof callback === "function" ? callback : null;
  keyErrorEl.hidden = true;
  keyInputEl.value = "";
  keyInputEl.placeholder = apiKey ? "Cheia este setată. Lipește alta pentru a o schimba." : "sk-...";
  if (typeof keyDialogEl.showModal === "function") keyDialogEl.showModal();
  else keyDialogEl.setAttribute("open", "");
  setTimeout(() => keyInputEl.focus(), 0);
}

function clearDialogueWorker() {
  if (dialogueWorker) {
    dialogueWorker.terminate();
    dialogueWorker = null;
  }
}

function createDialogueWorker() {
  clearDialogueWorker();
  const worker = new Worker(new URL("./dialogue.worker.js", import.meta.url), { type: "module" });
  worker.onmessage = (event) => {
    const message = event.data;
    const pending = pendingChat;
    if (!pending || pending.requestId !== message.requestId) return;
    pendingChat = null;
    if (message.type === "reply") pending.resolve(message);
    else pending.reject(new Error(message.error || "DeepSeek nu a răspuns."));
  };
  worker.onerror = (event) => {
    const pending = pendingChat;
    pendingChat = null;
    if (pending) pending.reject(new Error(event.message || "Workerul AI a eșuat."));
  };
  worker.postMessage({
    type: "init",
    apiUrl: apiMode === "proxy" ? PROXY_URL : DIRECT_URL,
    apiKey: apiMode === "byok" ? apiKey : "",
  });
  dialogueWorker = worker;
}

function askDialogue(body, requestId) {
  return new Promise((resolve, reject) => {
    pendingChat = { requestId, resolve, reject };
    dialogueWorker.postMessage({ type: "chat", requestId, body });
  });
}

function setLiveControlsRunning(running) {
  liveStartBtn.textContent = running ? "Oprește discuția" : "Începe discuția";
  liveTopicEl.disabled = running;
  liveRoundsEl.disabled = running;
  keyBtn.disabled = running;
  modeRecordedBtn.disabled = running;
  modeLiveBtn.disabled = running;
}

function addLiveTurn(meta) {
  for (const item of liveItems) item.classList.remove("active");
  const item = makeTurnElement({
    id: meta.speaker,
    name: meta.name,
    role: meta.role,
    label: meta.label,
    text: "…",
    tokens: `… / ${meta.max_tokens ?? MAX_TOKENS}`,
    classes: ["active", "pending"],
  });
  liveItems.push(item);
  transcriptEl.append(item);
  transcriptCountEl.textContent = plural(liveItems.length);
  scrollToBottom();
  return item;
}

function finishLiveTurn(item, text, usage, meta) {
  item.classList.remove("pending");
  item.querySelector(".turn-text").textContent = text;
  item.querySelector(".turn-tokens").textContent = tokensLabel(usage?.completion_tokens, meta.max_tokens);
  scrollToBottom();
}

function markLiveInterrupted() {
  for (const item of liveItems) {
    if (!item.classList.contains("pending")) continue;
    item.classList.remove("pending");
    const text = item.querySelector(".turn-text");
    text.textContent = "Discuția a fost oprită înainte de răspuns.";
    text.classList.add("interrupted");
  }
}

function liveSleep(ms, runId) {
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      if (!liveRunning || runId !== liveRunId) {
        resolve(false);
        return;
      }
      if (performance.now() - start >= ms) {
        resolve(true);
        return;
      }
      setTimeout(tick, 100);
    };
    tick();
  });
}

function finishLiveRun(message) {
  liveRunning = false;
  clearDialogueWorker();
  pendingChat = null;
  currentLiveItem = null;
  setLiveControlsRunning(false);
  liveStatusEl.textContent = message;
}

function stopLive() {
  if (!liveRunning && !dialogueWorker) return;
  liveRunId += 1;
  liveRunning = false;
  const pending = pendingChat;
  pendingChat = null;
  if (pending) pending.reject(new Error("Discuția a fost oprită."));
  clearDialogueWorker();
  markLiveInterrupted();
  currentLiveItem = null;
  setLiveControlsRunning(false);
  liveStatusEl.textContent = "Discuția a fost oprită.";
}

async function startLive() {
  if (liveRunning) {
    stopLive();
    return;
  }
  if (!kernel) {
    liveStatusEl.textContent = "Kernelul WASM nu a putut fi încărcat. Discuția live nu este disponibilă.";
    return;
  }
  const topic = liveTopicEl.value.trim();
  if (!topic) {
    liveStatusEl.textContent = "Scrie o întrebare mai întâi.";
    liveTopicEl.focus();
    return;
  }
  if (apiMode === "byok" && !apiKey) {
    openKeyDialog(() => startLive());
    return;
  }

  try {
    kernel.init(topic, Number(liveRoundsEl.value) || 3, MAX_TOKENS);
  } catch (error) {
    liveStatusEl.textContent = error instanceof Error ? error.message : String(error);
    return;
  }

  stopRecorded();
  clearRecordedTimer();
  recordedPlaying = false;
  stage.clearBubbles();
  transcriptEl.replaceChildren();
  liveItems = [];
  transcriptCountEl.textContent = plural(0);
  stageTopicTextEl.textContent = topic;

  liveRunId += 1;
  const runId = liveRunId;
  liveRunning = true;
  setLiveControlsRunning(true);
  createDialogueWorker();
  liveStatusEl.textContent = "DeepSeek Flash se pregătește...";

  try {
    while (liveRunning && runId === liveRunId) {
      const turn = kernel.nextTurn();
      if (turn === null) break;
      const meta = turn.meta;
      const item = addLiveTurn(meta);
      currentLiveItem = item;
      stage.showBubble(turn.speaker, "…");
      srStatusEl.textContent = `${meta.name} se gândește.`;
      liveStatusEl.textContent = `${meta.name} se gândește...`;

      let reply;
      try {
        reply = await askDialogue(turn.prompt, meta.turn);
      } catch (error) {
        if (runId !== liveRunId) return;
        throw error;
      }
      if (!liveRunning || runId !== liveRunId) return;

      const text = cleanCopy(reply.text).trim();
      if (!text) throw new Error("DeepSeek a răspuns fără text.");
      kernel.addMessage(turn.speaker, text);
      stage.showBubble(turn.speaker, text);
      finishLiveTurn(item, text, reply.usage, meta);
      currentLiveItem = null;
      srStatusEl.textContent = `${meta.name}: ${text}`;
      liveStatusEl.textContent = `${meta.name} a vorbit.`;

      const wait = Math.min(7600, Math.max(2800, 1800 + text.length * 9));
      const keepGoing = await liveSleep(wait, runId);
      if (!keepGoing) return;
    }
    if (runId === liveRunId) finishLiveRun("Ședința s-a încheiat.");
  } catch (error) {
    if (runId !== liveRunId) return;
    liveRunning = false;
    markLiveInterrupted();
    finishLiveRun(`DeepSeek nu a putut răspunde: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---------------------------------------------------------------------------
// Mode switching

function setMode(nextMode) {
  if (nextMode === mode) return;
  if (liveRunning) stopLive();
  stopRecorded();
  clearRecordedTimer();
  recordedPlaying = false;
  mode = nextMode;

  const live = mode === "live";
  modeRecordedBtn.classList.toggle("is-active", !live);
  modeLiveBtn.classList.toggle("is-active", live);
  modeRecordedBtn.setAttribute("aria-selected", String(!live));
  modeLiveBtn.setAttribute("aria-selected", String(live));
  recordedControlsEl.hidden = live;
  liveControlsEl.hidden = !live;

  if (live) {
    transcriptEl.replaceChildren();
    liveItems = [];
    transcriptCountEl.textContent = plural(0);
    stage.clearBubbles();
    stageTopicTextEl.textContent = liveTopicEl.value.trim() || "Alege un subiect pentru masă.";
    updateLiveStatus();
  } else {
    stageTopicTextEl.textContent = demo.topic;
    buildRecordedTranscript();
    startRecorded(!prefersReducedMotion);
  }
}

// ---------------------------------------------------------------------------
// Wiring

toggleBtn.addEventListener("click", toggleRecorded);
nextBtn.addEventListener("click", nextRecorded);
restartBtn.addEventListener("click", () => {
  stopRecorded();
  clearRecordedTimer();
  recordedPlaying = false;
  startRecorded(true);
});
modeRecordedBtn.addEventListener("click", () => setMode("recorded"));
modeLiveBtn.addEventListener("click", () => setMode("live"));
liveStartBtn.addEventListener("click", () => {
  if (liveRunning) stopLive();
  else startLive();
});
keyBtn.addEventListener("click", () => openKeyDialog(null));
liveTopicEl.addEventListener("input", () => {
  if (mode === "live" && !liveRunning) {
    stageTopicTextEl.textContent = liveTopicEl.value.trim() || "Alege un subiect pentru masă.";
  }
});
liveTopicEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !liveRunning) {
    event.preventDefault();
    startLive();
  }
});

keyCancelEl.addEventListener("click", () => keyDialogEl.close());
keyDialogEl.addEventListener("close", () => {
  keyDialogCallback = null;
});
keyFormEl.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = keyInputEl.value.trim();
  if (!value) {
    keyErrorEl.textContent = "Lipește o cheie DeepSeek mai întâi.";
    keyErrorEl.hidden = false;
    return;
  }
  apiKey = value;
  try {
    sessionStorage.setItem(KEY_STORAGE, apiKey);
  } catch {
    // sessionStorage can be unavailable in some privacy modes.
  }
  keyInputEl.value = "";
  const callback = keyDialogCallback;
  keyDialogCallback = null;
  keyDialogEl.close();
  updateLiveStatus();
  if (callback) callback();
});

window.addEventListener("keydown", (event) => {
  if (event.code === "Space" && mode === "recorded") {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest("input, button, select, textarea, a")) return;
    event.preventDefault();
    toggleRecorded();
  }
});

// Start with the recorded conversation.
updateLiveStatus();
buildRecordedTranscript();
stageTopicTextEl.textContent = demo.topic;
startRecorded(!prefersReducedMotion);

// The wasm kernel is needed only for live meetings.
(async () => {
  try {
    const response = await fetch(new URL("kernel.wasm", document.baseURI).href);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    kernel = createKernel(await response.arrayBuffer());
  } catch (error) {
    console.warn("Kernelul WASM nu a putut fi încărcat:", error);
    kernel = null;
  }
  updateLiveStatus();
})();

// Detect a local server that already holds a DeepSeek key.
fetch(new URL("/api/info", location.origin).href)
  .then((response) => (response.ok ? response.json() : { ai: false }))
  .then((info) => {
    apiMode = info.ai === true ? "proxy" : "byok";
    updateLiveStatus();
  })
  .catch(() => {
    apiMode = "byok";
    updateLiveStatus();
  });
