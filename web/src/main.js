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
const KERNEL_CACHE_BUST = "2026-12-21-casual";
const LOCAL_MODEL_ID = "gemma3-1b-it-q4f16_1-MLC";
const LOCAL_MODEL_LABEL = "Gemma 3 1B";
const LOCAL_TOPIC_DEFAULT = "What would make a city better?";
const LOCAL_TOPIC_PLACEHOLDER = "What should the four minds discuss?";
const hasWebGPU = typeof navigator !== "undefined" && Boolean(navigator.gpu);
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const speechSupported = typeof Worker !== "undefined" && typeof Audio !== "undefined";
const CHOTU_MODEL_ID = "chotu_tts_v0_3";
const CHOTU_VOICE_IDS = ["af_heart", "bm_lewis", "bf_emma", "am_fenrir"];

let ttsEnabled = false;
let ttsPreferenceSet = false;
let activeSpeech = null;
let userHasInteracted = false;

let chotuWorker = null;
let chotuLoadPromise = null;
let chotuLoadResolve = null;
let chotuLoadReject = null;
let chotuReady = false;
let chotuLoadError = null;
let chotuError = null;
let chotuProgress = "";
let chotuRequestToken = 0;
let chotuPending = null;
let chotuAudio = null;
let chotuAudioUrl = null;
let chotuTimings = [];
let chotuCurrentWord = -1;
let chotuWordRaf = 0;
let speechDisplay = null;

// The local Gemma model does better with short, direct instructions in English.
// The wasm kernel still owns the schedule and the roles; the local prompt only
// uses simpler wording. DeepSeek gets the longer kernel prompt.
const LOCAL_SYSTEM = [
  "You are Vera, the skeptic. Ask simple questions like why and who says so. Talk like a normal person: short, simple, casual English. Use everyday words, no fancy words. Reply in English, short and natural, no labels, no markdown.",
  "You are Milo, the builder. Ask how it would work and what it would cost. Talk like a normal person: short, simple, casual English. Use everyday words, no fancy words. Reply in English, short and natural, no labels, no markdown.",
  "You are Sana, the humanist. Ask who gets helped and who gets hurt. Talk like a normal person: short, simple, casual English. Use everyday words, no fancy words. Reply in English, short and natural, no labels, no markdown.",
  "You are Orin, the host. Do not give your own opinion. Ask people what they think. Reply in English, short, simple, casual, no labels, no markdown.",
];

const LOCAL_DIRECTIVES = {
  opening: "Say the question in one simple sentence. Then ask someone what they think. Do not answer it yourself.",
  first_take: "Say what you think in one or two simple sentences. Give one simple reason.",
  debate: "React to what the person before you said. Add one simple thought.",
  interjection: "In one or two simple sentences, say where people disagree, then ask someone what they think.",
  closing_case: "Give one simple idea and one worry, in one or two sentences.",
  closing: "Wrap up in two or three simple sentences. Mention a name or two.",
};

function updateVoiceButton() {
  if (!voiceToggleEl) return;
  if (!speechSupported) {
    voiceToggleEl.hidden = true;
    return;
  }
  voiceToggleEl.hidden = false;
  const loading = ttsEnabled && !chotuReady && !chotuLoadError;
  let label = ttsEnabled ? "Voice: on" : "Voice: off";
  if (ttsEnabled && (chotuLoadError || chotuError)) label = "Voice: error";
  else if (loading) label = "Voice: loading";
  voiceToggleEl.textContent = label;
  voiceToggleEl.setAttribute("aria-pressed", String(ttsEnabled));
  voiceToggleEl.setAttribute("aria-busy", String(loading));
  const details = ["Chotu TTS v0.3, local in the browser."];
  if (chotuLoadError || chotuError) details.push(`Error: ${chotuLoadError || chotuError}`);
  else if (loading) details.push(chotuProgress || "Loading the voice model...");
  else if (chotuReady) details.push("Four different voices are used for the four seats.");
  else details.push("Turn it on to load the voice model.");
  voiceToggleEl.title = details.join(" ");
}

function ensureChotu() {
  if (chotuReady && chotuWorker) return Promise.resolve();
  if (chotuLoadPromise) return chotuLoadPromise;
  if (!speechSupported) return Promise.reject(new Error("Chotu TTS is not available in this browser."));
  chotuLoadError = null;
  chotuProgress = "Starting the voice engine...";
  if (chotuWorker) {
    try {
      chotuWorker.terminate();
    } catch {
      // nothing to clean up
    }
    chotuWorker = null;
  }
  const worker = new Worker(new URL("chotu-worker.js", document.baseURI), { type: "module" });
  chotuWorker = worker;
  worker.onmessage = handleChotuMessage;
  worker.onerror = (event) => {
    const error = new Error(event.message || "The Chotu TTS worker failed.");
    chotuLoadError = error.message;
    chotuReady = false;
    chotuWorker = null;
    if (chotuLoadReject) {
      const reject = chotuLoadReject;
      chotuLoadReject = null;
      chotuLoadResolve = null;
      chotuLoadPromise = null;
      reject(error);
    }
    settleChotuPending(error);
    updateVoiceButton();
  };
  chotuLoadPromise = new Promise((resolve, reject) => {
    chotuLoadResolve = resolve;
    chotuLoadReject = reject;
  });
  worker.postMessage({ type: "load", modelId: CHOTU_MODEL_ID });
  updateVoiceButton();
  return chotuLoadPromise;
}

function handleChotuMessage(event) {
  const message = event.data;
  if (!message || typeof message !== "object") return;
  const status = message.status;
  if (status === "ready") {
    chotuReady = true;
    chotuLoadError = null;
    chotuError = null;
    chotuProgress = "";
    if (chotuLoadResolve) {
      const resolve = chotuLoadResolve;
      chotuLoadResolve = null;
      chotuLoadReject = null;
      chotuLoadPromise = null;
      resolve();
    }
    updateVoiceButton();
    return;
  }
  if (status === "loading" || status === "download_progress") {
    chotuProgress = typeof message.text === "string" ? message.text : "";
    if (chotuLoadPromise) updateVoiceButton();
    return;
  }
  if (status === "error") {
    const error = new Error(message.error || "Chotu TTS failed.");
    chotuError = error.message;
    if (!chotuReady && chotuLoadReject) {
      chotuLoadError = error.message;
      const reject = chotuLoadReject;
      chotuLoadReject = null;
      chotuLoadResolve = null;
      chotuLoadPromise = null;
      reject(error);
    }
    settleChotuPending(error);
    updateVoiceButton();
    return;
  }
  if (status === "generating_start") {
    if (chotuPending) chotuPending.genId = message.genId;
    return;
  }
  if (status === "complete") {
    const pending = chotuPending;
    if (!pending || (pending.genId != null && message.genId != null && pending.genId !== message.genId)) {
      if (message.audio) URL.revokeObjectURL(message.audio);
      return;
    }
    startChotuAudio(pending, message);
  }
}

function stopChotuAudio() {
  if (chotuWordRaf) {
    cancelAnimationFrame(chotuWordRaf);
    chotuWordRaf = 0;
  }
  if (chotuAudio) {
    chotuAudio.pause();
    chotuAudio.src = "";
    chotuAudio = null;
  }
  if (chotuAudioUrl) {
    URL.revokeObjectURL(chotuAudioUrl);
    chotuAudioUrl = null;
  }
  chotuTimings = [];
  chotuCurrentWord = -1;
  clearSpeechHighlight();
}

function settleChotuPending(error = null) {
  const pending = chotuPending;
  chotuPending = null;
  stopChotuAudio();
  if (error) {
    chotuError = error.message || String(error);
    updateVoiceButton();
  }
  if (pending?.resolve) pending.resolve();
}

function cancelSpeech() {
  chotuRequestToken += 1;
  if (chotuWorker && chotuPending) {
    try {
      chotuWorker.postMessage({ type: "stop" });
    } catch {
      // the worker may already be gone
    }
  }
  const pending = chotuPending;
  chotuPending = null;
  stopChotuAudio();
  if (pending?.resolve) pending.resolve();
}

function buildSpeechSegments(text, timings) {
  if (!Array.isArray(timings) || timings.length === 0) return [{ text, wordIndex: -1 }];
  const segments = [];
  let cursor = 0;
  timings.forEach((timing, index) => {
    if (!timing || typeof timing !== "object") return;
    const start = Math.max(cursor, Math.min(text.length, Math.max(0, Number(timing.charStart) || 0)));
    const end = Math.max(start, Math.min(text.length, Number(timing.charEnd) || start));
    if (start > cursor) segments.push({ text: text.slice(cursor, start), wordIndex: -1 });
    if (end > start) segments.push({ text: text.slice(start, end), wordIndex: index });
    cursor = Math.max(cursor, end);
  });
  if (cursor < text.length) segments.push({ text: text.slice(cursor), wordIndex: -1 });
  return segments.filter((segment) => segment.text.length > 0);
}

function wordIndexAt(time) {
  let current = -1;
  for (let i = 0; i < chotuTimings.length; i += 1) {
    if (time >= chotuTimings[i].start) current = i;
    else break;
  }
  return current;
}

function highlightSpeechWord(index) {
  if (chotuCurrentWord === index) return;
  chotuCurrentWord = index;
  if (!speechDisplay) return;
  stage.highlightBubbleWord(speechDisplay.speaker, index);
  if (speechDisplay.transcriptSpans) {
    for (const [wordIndex, span] of speechDisplay.transcriptSpans) {
      span.classList.toggle("current", wordIndex === index);
    }
  }
}

function clearSpeechHighlight() {
  if (!speechDisplay) return;
  stage.highlightBubbleWord(speechDisplay.speaker, -1);
  if (speechDisplay.transcriptSpans) {
    for (const span of speechDisplay.transcriptSpans.values()) span.classList.remove("current");
  }
}

function applySpeechDisplay(speaker, text, timings) {
  if (!speechDisplay || speechDisplay.speaker !== speaker || speechDisplay.text !== text) return;
  const segments = buildSpeechSegments(text, timings);
  speechDisplay.segments = segments;
  stage.setBubbleSegments(speaker, segments);
  const item = speechDisplay.transcriptItem;
  if (!item) return;
  const container = item.querySelector(".turn-text");
  if (!container) return;
  container.replaceChildren();
  const spans = new Map();
  for (const segment of segments) {
    if (segment.wordIndex >= 0) {
      const span = document.createElement("span");
      span.className = "speech-word";
      span.dataset.wordIndex = String(segment.wordIndex);
      span.textContent = segment.text;
      spans.set(segment.wordIndex, span);
      container.append(span);
    } else {
      container.append(document.createTextNode(segment.text));
    }
  }
  speechDisplay.transcriptSpans = spans;
}

function startChotuAudio(pending, message) {
  stopChotuAudio();
  chotuTimings = Array.isArray(message.wordTimings) ? message.wordTimings : [];
  chotuCurrentWord = -1;
  applySpeechDisplay(pending.speaker, pending.text, chotuTimings);
  const audio = new Audio(message.audio);
  chotuAudio = audio;
  chotuAudioUrl = message.audio;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    stopChotuAudio();
    if (chotuPending === pending) chotuPending = null;
    pending.resolve();
  };
  audio.addEventListener("ended", finish, { once: true });
  audio.addEventListener(
    "error",
    () => {
      chotuError = "Audio playback failed.";
      updateVoiceButton();
      finish();
    },
    { once: true },
  );
  audio.play().catch((error) => {
    chotuError = error instanceof Error ? error.message : "Audio playback was blocked.";
    updateVoiceButton();
    finish();
  });
  const tick = () => {
    if (chotuAudio !== audio) return;
    if (!audio.paused) highlightSpeechWord(wordIndexAt(audio.currentTime));
    chotuWordRaf = requestAnimationFrame(tick);
  };
  chotuWordRaf = requestAnimationFrame(tick);
  highlightSpeechWord(wordIndexAt(0));
}

function speakText(text, personaId, options = {}) {
  activeSpeech = { text, speaker: personaId };
  const previous = speechDisplay;
  cancelSpeech();
  speechDisplay = {
    speaker: personaId,
    transcriptItem:
      options.transcriptItem ??
      (previous?.speaker === personaId && previous.text === text ? previous.transcriptItem : null),
    text,
    segments: null,
    transcriptSpans: null,
  };
  if (!speechSupported || !ttsEnabled || !text || text === "…") return null;
  if (!userHasInteracted) return null;
  chotuError = null;
  const token = chotuRequestToken;
  const promise = new Promise((resolve) => {
    chotuPending = { token, resolve, speaker: personaId, text, genId: null };
  });
  ensureChotu()
    .then(() => {
      if (chotuPending?.token !== token || !ttsEnabled) return;
      chotuWorker.postMessage({
        type: "generate",
        modelId: CHOTU_MODEL_ID,
        text,
        voice: CHOTU_VOICE_IDS[personaId % CHOTU_VOICE_IDS.length] ?? CHOTU_VOICE_IDS[0],
        speed: 1,
        numDecLoops: 4,
      });
    })
    .catch((error) => {
      if (chotuPending?.token === token) settleChotuPending(error);
    });
  updateVoiceButton();
  return promise;
}

function unlockSpeech(event) {
  if (userHasInteracted) return;
  if (event?.target instanceof Element && event.target.closest("#voice-toggle")) return;
  userHasInteracted = true;
  if (!ttsEnabled || !activeSpeech) return;
  if (mode === "recorded") {
    if (recordedPlaying) {
      recordedTurnToken += 1;
      clearRecordedTimer();
      cancelSpeech();
      startRecordedTurnPlayback(recordedTurnToken);
    }
    return;
  }
  speakText(activeSpeech.text, activeSpeech.speaker);
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function looksLikeDirectAddress(remainder) {
  const start = remainder.trim().toLowerCase();
  if (!start) return false;
  // "Sana, how do we pay for this?" is a real direct address. "Sana, she is
  // explaining why..." is the local model writing another actor's line.
  return !/^(he|she|they|it|the|this|that|there|one|someone|everyone|another|new|surprise|unexpected|milo|vera|sana|orin)\b/.test(start);
}

function normalizeProse(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(the|a|an)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function removeEventEcho(text, eventText) {
  if (!eventText) return text;
  const target = normalizeProse(eventText);
  if (!target) return text;
  const sentences = text.split(/(?<=[.!?])\s+/);
  return sentences
    .filter((sentence) => {
      const norm = normalizeProse(sentence);
      if (!norm) return true;
      if (norm.includes(target)) return false;
      return !(norm.length > 12 && target.includes(norm));
    })
    .join(" ")
    .trim();
}

function lowerFirstWord(text) {
  return text.replace(/^(The|A|An|It|This|That|There|We|You|They|He|She|These|Those)\b/, (word) => word.toLowerCase());
}

function dropRepeatedSentences(text, history) {
  const known = new Set();
  for (const line of history) {
    for (const sentence of String(line.text).split(/(?<=[.!?])\s+/)) {
      const norm = normalizeProse(sentence);
      if (norm) known.add(norm);
    }
  }
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => {
      const norm = normalizeProse(sentence);
      return !norm || !known.has(norm);
    })
    .join(" ")
    .trim();
}

function dropHostOpinions(text) {
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !/\b(I think|I believe|I feel|I'd|I would|In my opinion|I'm|I am)\b/i.test(sentence))
    .join(" ")
    .trim();
}

function cleanSpeakerReply(raw, speakerId, eventText = null) {
  let text = cleanCopy(raw).trim();
  if (!text) return "";
  const ownName = demo.agents.find((agent) => agent.id === speakerId)?.name ?? "";
  const allNames = demo.agents.map((agent) => agent.name).filter(Boolean);
  const otherNames = allNames.filter((name) => name !== ownName);
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);
  const kept = [];
  let started = false;
  for (let line of lines) {
    if (/^(surprise event|new development|unexpected development)\b/i.test(line)) continue;
    if (/surprise event/i.test(line)) continue;
    if (/^(reply in|write only|you are |do not |react to|stay in character|output only)/i.test(line)) continue;

    // A leading "Name:" is a speaker label, not an address. Strip labels and
    // keep the words after them. A label on a later line means another actor
    // has started, so stop the reply there.
    let hadLabel = false;
    let match = line.match(/^([A-Za-z][A-Za-z' -]{1,30}):\s*(.*)$/);
    while (match && allNames.some((name) => name.toLowerCase() === match[1].trim().toLowerCase())) {
      hadLabel = true;
      line = match[2].trim();
      match = line.match(/^([A-Za-z][A-Za-z' -]{1,30}):\s*(.*)$/);
    }
    if (!line) continue;
    if (started && hadLabel) break;
    const addressed = otherNames.find((name) =>
      new RegExp(`^${escapeRegExp(name)}\\s*,\\s*(.+)$`, "i").test(line),
    );
    if (addressed) {
      const remainder = line.replace(new RegExp(`^${escapeRegExp(addressed)}\\s*,\\s*`, "i"), "");
      if (!looksLikeDirectAddress(remainder)) break;
    }
    kept.push(line);
    started = true;
  }
  let result = kept.join(" ").replace(/\s{2,}/g, " ").trim();
  result = removeEventEcho(result, eventText);
  // Remove another speaker's label that appears after a sentence boundary.
  for (const name of allNames) {
    const match = result.match(new RegExp(`(?:^|[.!?]\\s+)(${escapeRegExp(name)}\\s*:\\s*)`, "i"));
    if (match && match.index != null) {
      const labelStart = match.index + (match[0].length - match[1].length);
      result = result.slice(0, labelStart).trim();
    }
  }
  return result;
}

function addressTarget(meta) {
  const isHost = meta.kind === "opening" || meta.kind === "interjection";
  return isHost
    ? (meta.next || meta.prev || null)
    : (meta.prev || meta.next || null);
}

function ensureAddressed(text, speakerId, meta) {
  if (!text || meta.kind === "closing") return text;
  const target = addressTarget(meta);
  if (!target) return text;
  const isHost = meta.kind === "opening" || meta.kind === "interjection";
  const targetPattern = new RegExp(`\\b${escapeRegExp(target)}\\b`, "i");
  if (isHost) {
    const hasQuestion = /\?/.test(text);
    if (!targetPattern.test(text)) {
      return `${text} ${target}, what do you think?`.trim();
    }
    if (!hasQuestion) return `${text} ${target}, what do you think?`.trim();
    return text;
  }
  const otherName = demo.agents.some((agent) =>
    agent.id !== speakerId && new RegExp(`\\b${escapeRegExp(agent.name)}\\b`, "i").test(text),
  );
  return otherName ? text : `${target}, ${lowerFirstWord(text)}`.trim();
}

function hostOpeningLine(topic, meta) {
  const target = addressTarget(meta) || "Vera";
  const question = String(topic || "").trim().replace(/\s+/g, " ");
  const isQuestion = /\?$/.test(question);
  const clean = question.replace(/[.!?]+$/, "");
  const lead = isQuestion ? `Let's talk: ${clean}?` : `Let's talk about this: ${clean}.`;
  return `${lead} ${target}, what do you think?`;
}

function fallbackSpeakerLine(speakerId, meta, topic) {
  const target = addressTarget(meta) || "everyone";
  if (speakerId === 3) {
    if (meta.kind === "opening") return hostOpeningLine(topic, meta);
    if (meta.kind === "interjection") return `${target}, what do you think?`;
    if (meta.kind === "closing") return "That's all for now. Thanks, everyone.";
    return `${target}, what do you think?`;
  }
  return `${target}, I'm not sure. What do you think?`;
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
  setBubbleSegments() {},
  highlightBubbleWord() {},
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
let recordedTurnToken = 0;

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
  toggleBtn.textContent = recordedFinished ? "Replay" : recordedPlaying ? "Pause" : "Resume";
  nextBtn.disabled = recordedFinished;
}

function clearRecordedTimer() {
  clearTimeout(recordedTimer);
  recordedTimer = 0;
}

// The recorded replay follows the spoken audio when voice is on. If voice is
// off or unavailable, it falls back to a reading timer. The text of the active
// turn stays visible until the audio (or timer) reaches the end.
function startRecordedTurnPlayback(token) {
  if (token !== recordedTurnToken || !recordedPlaying) return;
  clearRecordedTimer();
  const turn = allTurns[recordedIndex];
  if (!turn) return;
  const speech = ttsEnabled && speechSupported
    ? speakText(cleanCopy(turn.text), turn.speaker, { transcriptItem: recordedItems[recordedIndex] })
    : null;
  if (speech) {
    speech.then(() => {
      if (token !== recordedTurnToken || !recordedPlaying) return;
      window.setTimeout(() => {
        if (token === recordedTurnToken && recordedPlaying) advanceRecorded();
      }, 300);
    });
    return;
  }
  recordedTimer = setTimeout(() => {
    if (recordedPlaying && token === recordedTurnToken) advanceRecorded();
  }, recordedDuration(turn));
}

function enterRecordedTurn(index, autoplay) {
  clearRecordedTimer();
  recordedTurnToken += 1;
  cancelSpeech();
  recordedIndex = index;
  recordedFinished = false;
  recordedPlaying = autoplay;
  showRecordedTurn(index);
  recordedStatusEl.textContent = autoplay
    ? "Playing the recording."
    : "Press Resume to start.";
  updateRecordedButtons();
  if (autoplay) startRecordedTurnPlayback(recordedTurnToken);
}

function advanceRecorded() {
  clearRecordedTimer();
  if (recordedIndex + 1 < allTurns.length) enterRecordedTurn(recordedIndex + 1, true);
  else finishRecorded();
}

function finishRecorded() {
  clearRecordedTimer();
  recordedTurnToken += 1;
  cancelSpeech();
  recordedPlaying = false;
  recordedFinished = true;
  const last = allTurns.length - 1;
  showRecordedTurn(last);
  recordedStatusEl.textContent = "The chat has ended.";
  updateRecordedButtons();
}

function startRecorded(autoplay = true) {
  clearRecordedTimer();
  cancelSpeech();
  recordedTurnToken += 1;
  recordedIndex = -1;
  recordedFinished = false;
  recordedPlaying = false;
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
    recordedPlaying = false;
    recordedTurnToken += 1;
    clearRecordedTimer();
    cancelSpeech();
    recordedStatusEl.textContent = "Paused.";
    updateRecordedButtons();
  } else {
    recordedPlaying = true;
    recordedTurnToken += 1;
    recordedStatusEl.textContent = "Playing the recording.";
    updateRecordedButtons();
    startRecordedTurnPlayback(recordedTurnToken);
  }
}

function nextRecorded() {
  if (recordedFinished) return;
  clearRecordedTimer();
  const wasPlaying = recordedPlaying;
  recordedTurnToken += 1;
  cancelSpeech();
  if (recordedIndex + 1 < allTurns.length) enterRecordedTurn(recordedIndex + 1, wasPlaying);
  else finishRecorded();
}

function stopRecorded() {
  clearRecordedTimer();
  recordedPlaying = false;
  recordedTurnToken += 1;
  cancelSpeech();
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
    messages[i].content += `\n\nNew development (react to it, do not repeat it): ${event}`;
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
  const system = `${LOCAL_SYSTEM[turn.speaker] ?? LOCAL_SYSTEM[0]} Write only ${meta.name}'s own words. Do not write lines for other characters, do not use name labels, and do not quote the surprise event.`;
  const directive = LOCAL_DIRECTIVES[meta.kind] ?? "Reply in one simple sentence.";
  const eventLine = event ? `\n\nSurprise event: ${event}\nReact to this event in your reply.` : "";
  return {
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: `Topic: ${topic}\n\nConversation so far:\n${recent}\n\nIt is ${meta.name}'s turn. ${directive}${eventLine}\nWrite only ${meta.name}'s own words, in the first person. Do not write other speakers, name labels, or narration. Talk like a normal person: short, simple, casual English. Use everyday words, no fancy words. Do not repeat what someone else just said; say something new. Reply in English, in at most 2 short sentences. Do not show your reasoning. Do not use markdown.`,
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
  speechDisplay = null;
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
    chotuError = null;
    ensureChotu().catch(() => {});
    updateVoiceButton();
  }

  stopRecorded();
  clearRecordedTimer();
  recordedPlaying = false;
  stage.clearBubbles();
  cancelSpeech();
  activeSpeech = null;
  speechDisplay = null;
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
      activeSpeech = null;
      speechDisplay = null;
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

      let reply = { text: "", usage: null };
      if (!(useLocal && meta.kind === "opening")) {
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
      }

      let text = cleanSpeakerReply(reply.text, turn.speaker, roundEvent);
      if (useLocal && meta.kind === "opening") {
        text = hostOpeningLine(topic, meta);
      } else {
        if (useLocal && text) text = dropRepeatedSentences(text, liveHistory);
        if (useLocal && turn.speaker === 3 && meta.kind === "interjection") {
          text = dropHostOpinions(text);
        }
        if (!text) {
          if (!useLocal) throw new Error(`${engineLabel} returned no text.`);
          text = fallbackSpeakerLine(turn.speaker, meta, topic);
        }
      }
      text = ensureAddressed(text, turn.speaker, meta);
      kernel.addMessage(turn.speaker, text);
      liveHistory.push({ name: meta.name, text });
      stage.showBubble(turn.speaker, text);
      const speechPromise = speakText(text, turn.speaker, { transcriptItem: item });
      finishLiveTurn(item, text, reply.usage, meta);
      currentLiveItem = null;
      srStatusEl.textContent = `${meta.name}: ${text}`;
      liveStatusEl.textContent = `${meta.name} spoke.`;

      const wait = Math.min(7600, Math.max(2800, 1800 + text.length * 9));
      const keepGoing = await liveSleep(wait, runId);
      if (!keepGoing) return;
      if (speechPromise) {
        // Let the character finish the line before the next turn starts.
        await Promise.race([speechPromise, liveSleep(120000, runId)]);
        if (!liveRunning || runId !== liveRunId) return;
      }
    }
    if (runId === liveRunId) finishLiveRun("The chat has ended.");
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
  speechDisplay = null;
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
  chotuError = null;
  if (mode === "recorded") {
    if (recordedPlaying) {
      recordedTurnToken += 1;
      clearRecordedTimer();
      cancelSpeech();
      startRecordedTurnPlayback(recordedTurnToken);
    } else if (!ttsEnabled) {
      cancelSpeech();
    }
  } else if (!ttsEnabled) {
    cancelSpeech();
  } else if (activeSpeech) {
    speakText(activeSpeech.text, activeSpeech.speaker);
  }
  if (ttsEnabled) ensureChotu().catch(() => {});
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
updateVoiceButton();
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
