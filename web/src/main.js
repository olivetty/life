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
import demo from "./data/demo-transcript.json";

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
const liveEngineEl = $("live-engine");
const liveProgressEl = $("live-progress");
const liveStartBtn = $("live-start");
const liveTwistEl = $("live-twist");
const liveRandomBtn = $("live-random");
const keyBtn = $("key-btn");
const keyClearBtn = $("key-clear");
const liveStatusEl = $("live-status");
const transcriptEl = $("transcript");
const transcriptCountEl = $("transcript-count");
const voiceToggleEl = $("voice-toggle");
const srStatusEl = $("sr-status");
const keyDialogEl = $("key-dialog");
const keyFormEl = $("key-form");
const keyInputEl = $("key-input");
const keyErrorEl = $("key-error");
const keyCancelEl = $("key-cancel");

const PROXY_URL = new URL("/api/chat", location.origin).href;
const DIRECT_URL = "https://api.deepseek.com/chat/completions";
const LEGACY_KEY_STORAGE = "life.deepseek.key";
const MAX_TOKENS = 160;
const KERNEL_CACHE_BUST = "2026-12-21-en";
const LOCAL_MODEL_ID = "gemma3-1b-it-q4f16_1-MLC";
const LOCAL_MODEL_LABEL = "Gemma 3 1B";
const LOCAL_TOPIC_DEFAULT = "What would make a city better?";
const LOCAL_TOPIC_PLACEHOLDER = "What should the four minds discuss?";
const hasWebGPU = typeof navigator !== "undefined" && Boolean(navigator.gpu);
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const speechSupported =
  typeof window !== "undefined" &&
  "speechSynthesis" in window &&
  typeof SpeechSynthesisUtterance !== "undefined";

let ttsEnabled = false;
let ttsPreferenceSet = false;
let ttsVoices = [];
let activeSpeech = null;
let currentUtterance = null;
let speechResolve = null;
let userHasInteracted = false;

// The local Gemma model does better with short, direct instructions in English.
// The wasm kernel still owns the schedule and the roles; the local prompt only
// uses simpler wording. DeepSeek gets the longer kernel prompt.
const LOCAL_SYSTEM = [
  "You are Vera, the skeptic. Ask for evidence and name the missing assumption. Reply in English, short and natural, no markdown.",
  "You are Milo, the builder. Propose concrete mechanisms and costs. Reply in English, short and natural, no markdown.",
  "You are Sana, the humanist. Ask who wins, who pays and what is lost. Reply in English, short and natural, no markdown.",
  "You are Orin, the moderator. Keep the discussion on the topic and end with a conclusion. Do not take sides. Reply in English, short and natural, no labels, no markdown.",
];

const LOCAL_DIRECTIVES = {
  opening:
    "Open the meeting in two short sentences: state the question and ask each person for their first opinion. Do not answer the question yourself.",
  first_take: "State your position in one sentence and give one concrete reason.",
  debate: "Respond to someone else's strongest point and add one new idea. Do not repeat yourself.",
  interjection: "Name the real disagreement in one or two sentences. Do not take sides.",
  closing_case: "Give one concrete proposal and its main risk, in two sentences.",
  closing:
    "Close with exactly three short lines: Strongest point: ..., Sharpest disagreement: ..., Open question: ...",
};

function refreshVoices() {
  if (!speechSupported) return;
  ttsVoices = speechSynthesis.getVoices();
  updateVoiceButton();
}

function updateVoiceButton() {
  if (!voiceToggleEl) return;
  if (!speechSupported) {
    voiceToggleEl.hidden = true;
    return;
  }
  voiceToggleEl.hidden = false;
  voiceToggleEl.textContent = ttsEnabled ? "Voice: on" : "Voice: off";
  voiceToggleEl.setAttribute("aria-pressed", String(ttsEnabled));
  const englishVoices = ttsVoices.filter((voice) => voice.lang.toLowerCase().startsWith("en"));
  voiceToggleEl.title = englishVoices.length
    ? "Voice via speechSynthesis. English voices are used first; each character gets a different voice or tone."
    : "Voice via speechSynthesis. No English voice is installed; the app uses the voices that are available.";
}

function chooseSpeechVoice(personaId) {
  if (!ttsVoices.length) return null;
  const english = ttsVoices.filter((voice) => voice.lang.toLowerCase().startsWith("en"));
  const rest = ttsVoices.filter((voice) => !voice.lang.toLowerCase().startsWith("en"));
  const pool = [...english, ...rest];
  return pool[personaId % pool.length] ?? pool[0] ?? null;
}

function finishSpeech(utterance) {
  if (currentUtterance !== utterance) return;
  currentUtterance = null;
  const resolve = speechResolve;
  speechResolve = null;
  if (resolve) resolve();
}

function cancelSpeech() {
  if (!speechSupported) return;
  const resolve = speechResolve;
  speechResolve = null;
  currentUtterance = null;
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  if (resolve) resolve();
}

// Voices per persona and language. The browser's voice list decides what is
// available; pitch and rate keep the four speakers distinct even when the
// system only offers a few voices.
function speakText(text, personaId) {
  activeSpeech = { text, speaker: personaId };
  if (!speechSupported || !ttsEnabled || !text || text === "…") return null;
  if (!userHasInteracted || !ttsVoices.length) return null;
  cancelSpeech();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  const voice = chooseSpeechVoice(personaId);
  if (voice) utterance.voice = voice;
  utterance.pitch = [1.05, 0.82, 1.12, 0.9][personaId % 4];
  utterance.rate = [1.0, 0.94, 1.06, 0.9][personaId % 4];
  utterance.volume = 0.95;
  currentUtterance = utterance;
  const promise = new Promise((resolve) => {
    speechResolve = resolve;
  });
  utterance.onend = () => finishSpeech(utterance);
  utterance.onerror = () => finishSpeech(utterance);
  speechSynthesis.speak(utterance);
  return promise;
}

function unlockSpeech(event) {
  if (userHasInteracted) return;
  if (event?.target instanceof Element && event.target.closest("#voice-toggle")) return;
  userHasInteracted = true;
  if (ttsEnabled && activeSpeech) speakText(activeSpeech.text, activeSpeech.speaker);
}

const RANDOM_TOPICS = [
  "Should AI agents be allowed to sit at the table?",
  "What would make a city better?",
  "Should companies publish everyone's salary?",
  "Is speed or safety more important in public transport?",
  "Who should pay for public parks?",
  "Should schools ban phones?",
  "Is freedom more important than safety?",
  "What is the most overrated modern habit?",
];

const EVENT_TEMPLATES = [
  "A journalist walks in and asks for a one-sentence statement.",
  "The available budget has been cut by 30%.",
  "A message from the mayor arrives: decide within 60 seconds.",
  "A rumor about a conflict of interest is circulating in the room.",
  "{name} must change position or explain why not.",
  "{name} receives a suspicious offer and has to respond.",
  "An angry citizen demands the floor.",
  "A new study contradicts the numbers just discussed.",
  "Public pressure rises: everyone must name one compromise.",
  "An emergency vote is announced.",
];

const allTurns = demo.turns;
let kernel = null;
let apiMode = "byok";
let apiKey = "";
// Old versions kept the key in sessionStorage. Remove it instead of reading it.
try {
  sessionStorage.removeItem(LEGACY_KEY_STORAGE);
} catch {
  // sessionStorage can be unavailable in some privacy modes.
}

let stage = {
  showBubble() {},
  clearBubbles() {},
  setRoles() {},
};
try {
  stage = createStage({ canvas, stageEl, manifest: demo.agents });
} catch (error) {
  stageErrorEl.textContent = `The 3D scene could not start. ${error instanceof Error ? error.message : ""}`;
  stageErrorEl.hidden = false;
}

// ---------------------------------------------------------------------------
// Transcript rendering

function plural(n) {
  return `${n} ${n === 1 ? "reply" : "replies"}`;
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
  return completionTokens != null ? `${completionTokens} / ${max}` : `${max} tokens`;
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

function showRecordedTurn(index, speak = true) {
  const turn = allTurns[index];
  const text = cleanCopy(turn.text);
  stage.showBubble(turn.speaker, text);
  if (speak) speakText(text, turn.speaker);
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
  toggleBtn.textContent = recordedFinished ? "Replay" : recordedPlaying ? "Pause" : "Resume";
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
    ? "Playing the recording."
    : "Press Resume to start.";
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
  showRecordedTurn(last, recordedIndex !== last);
  recordedStatusEl.textContent = "The meeting has ended.";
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
    recordedStatusEl.textContent = "Paused.";
    updateRecordedButtons();
  } else {
    recordedPlaying = true;
    recordedStartedAt = performance.now();
    recordedTimer = setTimeout(() => {
      if (recordedPlaying) advanceRecorded();
    }, recordedRemaining);
    recordedStatusEl.textContent = "Playing the recording.";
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
let localEngine = null;
let localWorker = null;
let liveLoading = false;
let liveHistory = [];
let liveEventDeck = [];
let liveEventRound = -1;
let liveEventText = null;

function updateLiveStatus() {
  keyClearBtn.hidden = !apiKey;
  if (liveRunning || liveLoading) return;
  if (liveEngineEl.value === "local") {
    keyBtn.hidden = true;
    if (!hasWebGPU) {
      liveStatusEl.textContent = "WebGPU is not available in this browser. Choose DeepSeek Flash or the recording.";
    } else if (localEngine) {
      liveStatusEl.textContent = `Local ${LOCAL_MODEL_LABEL} is loaded and ready.`;
    } else {
      liveStatusEl.textContent = `Local ${LOCAL_MODEL_LABEL} (WebGPU). The model downloads on first run.`;
    }
    return;
  }
  if (apiMode === "proxy") {
    keyBtn.hidden = true;
    liveStatusEl.textContent = "DeepSeek Flash is connected through the local server.";
    return;
  }
  keyBtn.hidden = false;
  if (apiKey) {
    liveStatusEl.textContent = "The DeepSeek key is in this tab. DeepSeek Flash can answer.";
  } else {
    liveStatusEl.textContent = "Add a DeepSeek key for the live discussion.";
  }
}

function openKeyDialog(callback) {
  keyDialogCallback = typeof callback === "function" ? callback : null;
  keyErrorEl.hidden = true;
  keyInputEl.value = "";
  keyInputEl.placeholder = apiKey ? "A key is set. Paste another to replace it." : "sk-...";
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
    else pending.reject(new Error(message.error || "DeepSeek did not answer."));
  };
  worker.onerror = (event) => {
    const pending = pendingChat;
    pendingChat = null;
    if (pending) pending.reject(new Error(event.message || "The AI worker failed."));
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

function drawEvent() {
  if (!liveEventDeck.length) {
    liveEventDeck = [...EVENT_TEMPLATES];
    for (let i = liveEventDeck.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [liveEventDeck[i], liveEventDeck[j]] = [liveEventDeck[j], liveEventDeck[i]];
    }
  }
  const fallback = "An unexpected interruption changes the room.";
  const template = liveEventDeck.pop() ?? fallback;
  const name = demo.agents[Math.floor(Math.random() * demo.agents.length)]?.name ?? "A participant";
  return template.replaceAll("{name}", name);
}

function addEventCard(text) {
  const article = document.createElement("article");
  article.className = "turn event";
  article.setAttribute("role", "note");
  const label = document.createElement("div");
  label.className = "event-label";
  label.textContent = "Surprise event";
  const body = document.createElement("p");
  body.className = "event-text";
  body.textContent = text;
  article.append(label, body);
  transcriptEl.append(article);
  scrollToBottom();
}

function withEventPrompt(prompt, event) {
  if (!event) return prompt;
  const messages = prompt.messages.map((message) => ({ ...message }));
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role !== "user") continue;
    messages[i].content += `\n\nSurprise event: ${event}\nReact to this event in your reply.`;
    break;
  }
  return { ...prompt, messages };
}

function buildLocalPrompt(turn, topic, event = null) {
  const meta = turn.meta;
  const recent =
    liveHistory.length > 0
      ? liveHistory
          .slice(-8)
          .map((line) => `${line.name}: ${line.text}`)
          .join("\n")
      : "(nobody has spoken yet)";
  const system = LOCAL_SYSTEM[turn.speaker] ?? LOCAL_SYSTEM[0];
  const directive = LOCAL_DIRECTIVES[meta.kind] ?? "Reply to the topic.";
  const eventLine = event ? `\n\nSurprise event: ${event}\nReact to this event in your reply.` : "";
  return {
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: `Topic: ${topic}\n\nConversation so far:\n${recent}\n\nIt is ${meta.name}'s turn. ${directive}${eventLine}\nReply in English, in at most 2 short sentences. Do not show your reasoning. Do not use markdown.`,
      },
    ],
    temperature: turn.speaker === 3 ? 0.45 : 0.5,
    max_tokens: MAX_TOKENS,
  };
}

async function ensureLocalEngine() {
  if (localEngine) return localEngine;
  if (!hasWebGPU) throw new Error("WebGPU is not available in this browser.");
  liveProgressEl.hidden = false;
  liveProgressEl.value = 0;
  liveStatusEl.textContent = `Loading ${LOCAL_MODEL_LABEL} locally...`;
  const { CreateWebWorkerMLCEngine } = await import("@mlc-ai/web-llm");
  const worker = new Worker(new URL("./webllm.worker.js", import.meta.url), { type: "module" });
  localWorker = worker;
  try {
    const engine = await CreateWebWorkerMLCEngine(worker, LOCAL_MODEL_ID, {
      initProgressCallback: (progress) => {
        if (typeof progress.progress === "number") {
          liveProgressEl.value = Math.max(0, Math.min(1, progress.progress));
        }
        if (progress.text) {
          liveStatusEl.textContent = `Local model: ${progress.text}`;
        }
      },
    });
    localEngine = engine;
    liveProgressEl.value = 1;
    return engine;
  } catch (error) {
    worker.terminate();
    if (localWorker === worker) localWorker = null;
    liveProgressEl.hidden = true;
    throw error;
  }
}

async function askLocal(body) {
  const engine = await ensureLocalEngine();
  const request = {
    messages: body.messages,
    temperature: body.temperature,
    max_tokens: body.max_tokens,
    stream: false,
  };
  // The thinking toggle is documented for Qwen3 and MiniCPM5. Gemma does not
  // consume it, so leave it out there.
  if (LOCAL_MODEL_ID.startsWith("Qwen3") || LOCAL_MODEL_ID.startsWith("MiniCPM5")) {
    request.extra_body = { enable_thinking: false };
  }
  const completion = await engine.chat.completions.create(request);
  let content = completion.choices?.[0]?.message?.content ?? "";
  content = content.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, "");
  return { text: content, usage: completion.usage ?? null };
}

function setLiveLoading(loading) {
  liveLoading = loading;
  liveProgressEl.hidden = !loading;
  liveStartBtn.disabled = loading;
  liveStartBtn.textContent = loading ? "Loading the model..." : "Start discussion";
  liveTopicEl.disabled = loading;
  liveRoundsEl.disabled = loading;
  liveEngineEl.disabled = loading;
  liveTwistEl.disabled = loading;
  liveRandomBtn.disabled = loading;
  keyBtn.disabled = loading;
  keyClearBtn.disabled = loading;
  modeRecordedBtn.disabled = loading;
  modeLiveBtn.disabled = loading;
}

function setLiveControlsRunning(running) {
  liveStartBtn.textContent = running ? "Stop discussion" : "Start discussion";
  liveTopicEl.disabled = running;
  liveRoundsEl.disabled = running;
  liveEngineEl.disabled = running;
  liveTwistEl.disabled = running;
  liveRandomBtn.disabled = running;
  keyBtn.disabled = running;
  keyClearBtn.disabled = running;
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
    text.textContent = "The discussion stopped before a reply.";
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
  if (pending) pending.reject(new Error("The discussion was stopped."));
  cancelSpeech();
  activeSpeech = null;
  if (localEngine && typeof localEngine.interruptGenerate === "function") {
    try {
      localEngine.interruptGenerate();
    } catch {
      // nothing to interrupt
    }
  }
  clearDialogueWorker();
  markLiveInterrupted();
  currentLiveItem = null;
  setLiveControlsRunning(false);
  liveStatusEl.textContent = "The discussion was stopped.";
}

async function startLive() {
  if (liveRunning) {
    stopLive();
    return;
  }
  if (!kernel) {
    liveStatusEl.textContent = "The WASM kernel could not be loaded. The live discussion is unavailable.";
    return;
  }
  const topic = liveTopicEl.value.trim();
  if (!topic) {
    liveStatusEl.textContent = "Type a question first.";
    liveTopicEl.focus();
    return;
  }
  const engineKind = liveEngineEl.value;
  const useLocal = engineKind === "local";
  const engineLabel = useLocal ? `${LOCAL_MODEL_LABEL} local` : "DeepSeek";

  if (useLocal) {
    if (!hasWebGPU) {
      liveStatusEl.textContent = "WebGPU is not available in this browser. Choose DeepSeek Flash.";
      return;
    }
    if (!localEngine) {
      setLiveLoading(true);
      try {
        await ensureLocalEngine();
      } catch (error) {
        setLiveLoading(false);
        liveProgressEl.hidden = true;
        liveStatusEl.textContent = `Could not load local ${LOCAL_MODEL_LABEL}: ${error instanceof Error ? error.message : String(error)}`;
        return;
      }
      setLiveLoading(false);
      liveProgressEl.hidden = true;
    }
  } else if (apiMode === "byok" && !apiKey) {
    openKeyDialog(() => startLive());
    return;
  }

  try {
    kernel.init(topic, Number(liveRoundsEl.value) || 3, MAX_TOKENS);
  } catch (error) {
    liveStatusEl.textContent = error instanceof Error ? error.message : String(error);
    return;
  }

  // Speaking is part of the live show. The user can still switch it off, and
  // that explicit choice is remembered for later runs in this tab.
  if (speechSupported && !ttsPreferenceSet && !ttsEnabled) {
    ttsEnabled = true;
    updateVoiceButton();
  }

  stopRecorded();
  clearRecordedTimer();
  recordedPlaying = false;
  stage.clearBubbles();
  cancelSpeech();
  activeSpeech = null;
  transcriptEl.replaceChildren();
  liveItems = [];
  liveHistory = [];
  liveEventDeck = [];
  liveEventRound = -1;
  liveEventText = null;
  transcriptCountEl.textContent = plural(0);
  stageTopicTextEl.textContent = topic;

  liveRunId += 1;
  const runId = liveRunId;
  liveRunning = true;
  setLiveControlsRunning(true);
  clearDialogueWorker();
  if (!useLocal) createDialogueWorker();
  liveStatusEl.textContent = useLocal ? `Loading ${LOCAL_MODEL_LABEL} locally...` : "DeepSeek Flash is getting ready...";

  try {
    while (liveRunning && runId === liveRunId) {
      const turn = kernel.nextTurn();
      if (turn === null) break;
      const meta = turn.meta;
      let roundEvent = null;
      if (liveTwistEl.checked) {
        if (liveEventRound !== meta.round) {
          liveEventRound = meta.round;
          liveEventText = drawEvent();
          addEventCard(liveEventText);
        }
        roundEvent = liveEventText;
      }
      const item = addLiveTurn(meta);
      currentLiveItem = item;
      stage.showBubble(turn.speaker, "…");
      srStatusEl.textContent = `${meta.name} is thinking.`;
      liveStatusEl.textContent = `${meta.name} is thinking...`;

      let reply;
      try {
        const requestBody = useLocal
          ? buildLocalPrompt(turn, topic, roundEvent)
          : withEventPrompt(turn.prompt, roundEvent);
        reply = useLocal ? await askLocal(requestBody) : await askDialogue(requestBody, meta.turn);
      } catch (error) {
        if (runId !== liveRunId) return;
        throw error;
      }
      if (!liveRunning || runId !== liveRunId) return;

      const text = cleanCopy(reply.text).trim();
      if (!text) throw new Error(`${engineLabel} returned no text.`);
      kernel.addMessage(turn.speaker, text);
      liveHistory.push({ name: meta.name, text });
      stage.showBubble(turn.speaker, text);
      const speechPromise = speakText(text, turn.speaker);
      finishLiveTurn(item, text, reply.usage, meta);
      currentLiveItem = null;
      srStatusEl.textContent = `${meta.name}: ${text}`;
      liveStatusEl.textContent = `${meta.name} spoke.`;

      const wait = Math.min(7600, Math.max(2800, 1800 + text.length * 9));
      const keepGoing = await liveSleep(wait, runId);
      if (!keepGoing) return;
      if (speechPromise) {
        await Promise.race([speechPromise, liveSleep(16000, runId)]);
        if (!liveRunning || runId !== liveRunId) return;
      }
    }
    if (runId === liveRunId) finishLiveRun("The meeting has ended.");
  } catch (error) {
    if (runId !== liveRunId) return;
    liveRunning = false;
    markLiveInterrupted();
    finishLiveRun(`${engineLabel} could not answer: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---------------------------------------------------------------------------
// Mode switching

function applyEngineUi() {
  liveTopicEl.placeholder = LOCAL_TOPIC_PLACEHOLDER;
  if (!liveTopicEl.value.trim()) {
    liveTopicEl.value = LOCAL_TOPIC_DEFAULT;
  }
  if (mode === "live" && !liveRunning) {
    stageTopicTextEl.textContent = liveTopicEl.value.trim() || LOCAL_TOPIC_PLACEHOLDER;
  }
  updateVoiceButton();
}

function setMode(nextMode) {
  if (nextMode === mode) return;
  if (liveRunning) stopLive();
  stopRecorded();
  clearRecordedTimer();
  recordedPlaying = false;
  cancelSpeech();
  activeSpeech = null;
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
    updateLiveStatus();
  } else {
    stageTopicTextEl.textContent = demo.topic;
    buildRecordedTranscript();
    startRecorded(!prefersReducedMotion);
  }
  applyEngineUi();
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
  if (liveLoading) return;
  if (liveRunning) stopLive();
  else startLive();
});
liveEngineEl.addEventListener("change", () => {
  applyEngineUi();
  updateLiveStatus();
  updateVoiceButton();
});
liveRandomBtn.addEventListener("click", () => {
  if (liveRunning || liveLoading) return;
  const list = RANDOM_TOPICS;
  const current = liveTopicEl.value.trim();
  let next = current;
  for (let i = 0; i < 5 && next === current; i += 1) {
    next = list[Math.floor(Math.random() * list.length)];
  }
  liveTopicEl.value = next;
  liveTopicEl.dispatchEvent(new Event("input", { bubbles: true }));
});
keyBtn.addEventListener("click", () => openKeyDialog(null));
keyClearBtn.addEventListener("click", () => {
  apiKey = "";
  keyInputEl.value = "";
  updateLiveStatus();
});
voiceToggleEl.addEventListener("click", () => {
  if (!speechSupported) return;
  userHasInteracted = true;
  ttsEnabled = !ttsEnabled;
  ttsPreferenceSet = true;
  if (!ttsEnabled) cancelSpeech();
  else if (activeSpeech) speakText(activeSpeech.text, activeSpeech.speaker);
  updateVoiceButton();
});
liveTopicEl.addEventListener("input", () => {
  if (mode === "live" && !liveRunning) {
    stageTopicTextEl.textContent =
      liveTopicEl.value.trim() ||
      LOCAL_TOPIC_PLACEHOLDER;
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
    keyErrorEl.textContent = "Paste a DeepSeek key first.";
    keyErrorEl.hidden = false;
    return;
  }
  apiKey = value;
  keyInputEl.value = "";
  const callback = keyDialogCallback;
  keyDialogCallback = null;
  keyDialogEl.close();
  updateLiveStatus();
  if (callback) callback();
});

window.addEventListener("pointerdown", unlockSpeech, { capture: true });
window.addEventListener("keydown", unlockSpeech, { capture: true });
window.addEventListener("keydown", (event) => {
  if (event.code === "Space" && mode === "recorded") {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest("input, button, select, textarea, a")) return;
    event.preventDefault();
    toggleRecorded();
  }
});

// Pick the local engine when WebGPU exists; otherwise fall back to DeepSeek.
if (hasWebGPU) {
  liveEngineEl.value = "local";
} else {
  const localOption = liveEngineEl.querySelector('option[value="local"]');
  if (localOption) {
    localOption.disabled = true;
    localOption.textContent = `Local ${LOCAL_MODEL_LABEL} (no WebGPU)`;
  }
  liveEngineEl.value = "deepseek";
}

// Start with the recorded conversation.
applyEngineUi();
updateLiveStatus();
if (speechSupported) {
  speechSynthesis.addEventListener("voiceschanged", refreshVoices);
  refreshVoices();
} else {
  updateVoiceButton();
}
buildRecordedTranscript();
stageTopicTextEl.textContent = demo.topic;
startRecorded(!prefersReducedMotion);

// The wasm kernel is needed only for live meetings.
(async () => {
  try {
    const kernelUrl = new URL("kernel.wasm", document.baseURI);
    kernelUrl.searchParams.set("v", KERNEL_CACHE_BUST);
    const response = await fetch(kernelUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    kernel = createKernel(await response.arrayBuffer());
  } catch (error) {
    console.warn("The WASM kernel could not be loaded:", error);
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
