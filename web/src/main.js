import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/instrument-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles.css";

import { AGENTS, GRID } from "./agents.js";
import { createLifeStage } from "./scene.js";

const canvas = document.getElementById("scene");
const stageEl = document.getElementById("stage");
const generationEl = document.getElementById("generation");
const toggleBtn = document.getElementById("toggle");
const resetBtn = document.getElementById("reset");
const aiBtn = document.getElementById("ai");
const keyBtn = document.getElementById("key");
const speedInput = document.getElementById("speed");
const speedOut = document.getElementById("speed-out");
const legendEl = document.getElementById("legend");
const liveEl = document.getElementById("live");
const errorEl = document.getElementById("error");
const gridSizeEl = document.getElementById("grid-size");
const engineEl = document.getElementById("engine");
const keyDialog = document.getElementById("key-dialog");
const keyForm = document.getElementById("key-form");
const keyInput = document.getElementById("key-input");
const keyError = document.getElementById("key-error");
const keyCancel = document.getElementById("key-cancel");

const PROXY_URL = new URL("/api/chat", location.origin).href;
const DIRECT_URL = "https://api.deepseek.com/chat/completions";
const KEY_STORAGE = "life.deepseek.key";

window.__lifeAi = {
  available: false,
  enabled: false,
  mode: "none",
  hasKey: false,
  lastError: null,
  lastUsage: null,
  lastDecision: null,
};

gridSizeEl.textContent = `${GRID.cols} x ${GRID.rows}`;

const countEls = [];
for (const agent of AGENTS) {
  const row = document.createElement("div");
  row.className = "legend-row";
  row.style.setProperty("--agent", agent.color);
  const dot = document.createElement("span");
  dot.className = "legend-dot";
  const name = document.createElement("span");
  name.className = "legend-name";
  name.textContent = agent.name;
  const role = document.createElement("span");
  role.className = "legend-role";
  role.textContent = agent.role;
  const count = document.createElement("span");
  count.className = "legend-count";
  count.textContent = "0";
  row.append(dot, name, role, count);
  legendEl.append(row);
  countEls.push(count);
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

let stage;
try {
  stage = createLifeStage({ canvas, stageEl });
} catch (error) {
  showError(`WebGL is not available in this browser. ${error instanceof Error ? error.message : ""}`);
}

if (stage) {
  let running = true;
  let speed = Number(speedInput.value) || 8;
  let firstSnapshot = true;
  let aiWorker = null;
  let aiMode = "none";
  let aiEnabled = false;
  let aiKey = sessionStorage.getItem(KEY_STORAGE) || "";

  const worker = new Worker(new URL("./sim.worker.js", import.meta.url), { type: "module" });

  function aiConfig() {
    return {
      apiUrl: aiMode === "proxy" ? PROXY_URL : DIRECT_URL,
      apiKey: aiMode === "byok" ? aiKey : "",
    };
  }

  function sendAiConfig() {
    if (!aiWorker) return;
    aiWorker.postMessage({ type: "config", ...aiConfig() });
  }

  function setAiButton(label, title) {
    aiBtn.textContent = label;
    if (title) aiBtn.title = title;
  }

  function disableAi(reason) {
    aiEnabled = false;
    window.__lifeAi.enabled = false;
    window.__lifeAi.lastError = reason;
    setAiButton("AI: off", reason);
    worker.postMessage({ type: "setAi", enabled: false });
    liveEl.textContent = reason;
  }

  function disableAiByUser() {
    aiEnabled = false;
    window.__lifeAi.enabled = false;
    setAiButton(
      "AI: off",
      aiMode === "byok" && aiKey
        ? "Click to let DeepSeek Flash choose with your key."
        : "Click to let DeepSeek Flash choose.",
    );
    worker.postMessage({ type: "setAi", enabled: false });
    liveEl.textContent = "The rule-based minds are back.";
  }

  function enableAi() {
    if (aiMode === "none") return;
    if (aiMode === "byok" && !aiKey) {
      openKeyDialog();
      return;
    }
    aiEnabled = true;
    window.__lifeAi.enabled = true;
    setAiButton("AI: on", "DeepSeek Flash chooses the moves. 120 tokens per decision.");
    worker.postMessage({ type: "setAi", enabled: true });
    sendAiConfig();
    liveEl.textContent = "DeepSeek Flash is choosing the moves.";
  }

  function getAiWorker() {
    if (aiWorker) return aiWorker;
    aiWorker = new Worker(new URL("./ai.worker.js", import.meta.url), { type: "module" });
    aiWorker.onmessage = (event) => {
      const message = event.data;
      if (message.type === "decision") {
        window.__lifeAi.lastDecision = message.decision;
        worker.postMessage({ type: "decision", requestId: message.requestId, decision: message.decision });
        if (message.usage) {
          window.__lifeAi.lastUsage = message.usage;
          if (aiEnabled) {
            aiBtn.title = `DeepSeek Flash, 120 tokens per decision. Last reply used ${message.usage.completion_tokens ?? "?"} tokens.`;
          }
        }
      } else if (message.type === "busy") {
        worker.postMessage({ type: "aiFail", requestId: message.requestId });
      } else if (message.type === "failed") {
        worker.postMessage({ type: "aiFail", requestId: message.requestId });
        console.warn("DeepSeek decision failed:", message.error);
        disableAi("DeepSeek could not answer. Back to the rule-based minds.");
      }
    };
    aiWorker.onerror = (event) => {
      console.warn("AI worker failed:", event.message);
      disableAi("The AI worker failed. Back to the rule-based minds.");
    };
    aiWorker.postMessage({ type: "init", ...aiConfig() });
    return aiWorker;
  }

  function openKeyDialog() {
    keyError.hidden = true;
    keyInput.value = "";
    keyInput.placeholder = aiKey ? "A key is set. Paste a new one to replace it." : "sk-...";
    if (typeof keyDialog.showModal === "function") keyDialog.showModal();
    else keyDialog.setAttribute("open", "");
    setTimeout(() => keyInput.focus(), 0);
  }

  function startProxyMode() {
    aiMode = "proxy";
    window.__lifeAi.available = true;
    window.__lifeAi.mode = "proxy";
    keyBtn.hidden = true;
    aiBtn.disabled = false;
    enableAi();
  }

  function startByokMode() {
    aiMode = "byok";
    window.__lifeAi.available = true;
    window.__lifeAi.mode = "byok";
    window.__lifeAi.hasKey = Boolean(aiKey);
    keyBtn.hidden = false;
    keyBtn.title = aiKey
      ? "A DeepSeek key is set for this tab. Click to replace it."
      : "Set a DeepSeek key for this tab.";
    aiBtn.disabled = false;
    if (aiKey) {
      enableAi();
    } else {
      setAiButton("AI: key", "Add a DeepSeek key to let DeepSeek Flash choose the moves.");
    }
  }

  worker.onmessage = (event) => {
    const message = event.data;
    if (message.type === "snapshot") {
      const cells = new Uint8Array(message.cells);
      const reset = message.reset === true || firstSnapshot;
      stage.updateGrid(cells, reset);
      stage.updateAgents(message.agents, reset);
      generationEl.textContent = `GEN ${String(message.generation).padStart(4, "0")}`;
      AGENTS.forEach((agent, index) => {
        countEls[index].textContent = String(message.stats.counts[index] ?? 0);
      });
      window.__life = {
        generation: message.generation,
        stats: message.stats,
        agents: message.agents,
        engine: message.engine,
      };
      if (engineEl) engineEl.textContent = `rule-based / ${message.engine ?? "js"}`;
      firstSnapshot = false;
    } else if (message.type === "say") {
      const agent = AGENTS[message.agent];
      if (!agent) return;
      stage.say(message.agent, message.text);
      liveEl.textContent = `${agent.name} says: ${message.text}`;
      if (aiWorker) aiWorker.postMessage({ type: "heard", line: `${agent.name}: ${message.text}` });
    } else if (message.type === "ask") {
      getAiWorker().postMessage({
        type: "ask",
        requestId: message.requestId,
        agent: message.agent,
        event: message.event,
        state: message.state,
      });
    }
  };

  worker.onerror = (event) => {
    showError(`The simulation worker failed: ${event.message || "unknown error"}`);
  };

  toggleBtn.addEventListener("click", () => {
    running = !running;
    worker.postMessage({ type: "setRunning", running });
    toggleBtn.textContent = running ? "Pause" : "Play";
    liveEl.textContent = running ? "Simulation resumed." : "Simulation paused.";
  });

  resetBtn.addEventListener("click", () => {
    stage.clearSpeech();
    if (aiWorker) aiWorker.postMessage({ type: "resetMinds" });
    worker.postMessage({ type: "reset" });
    liveEl.textContent = "Grid reset.";
  });

  speedInput.addEventListener("input", () => {
    speed = Number(speedInput.value) || 8;
    speedOut.textContent = `${speed}/s`;
    worker.postMessage({ type: "setSpeed", speed });
  });

  aiBtn.addEventListener("click", () => {
    if (aiMode === "none") return;
    if (aiEnabled) {
      disableAiByUser();
      return;
    }
    if (aiMode === "byok" && !aiKey) {
      openKeyDialog();
      return;
    }
    enableAi();
  });

  keyBtn.addEventListener("click", openKeyDialog);

  keyCancel.addEventListener("click", () => keyDialog.close());

  keyForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = keyInput.value.trim();
    if (!value) {
      keyError.textContent = "Paste a DeepSeek key first.";
      keyError.hidden = false;
      return;
    }
    aiKey = value;
    sessionStorage.setItem(KEY_STORAGE, aiKey);
    window.__lifeAi.hasKey = true;
    keyInput.value = "";
    keyDialog.close();
    keyBtn.title = "A DeepSeek key is set for this tab. Click to replace it.";
    sendAiConfig();
    enableAi();
  });

  window.addEventListener("keydown", (event) => {
    if (event.code === "Space" && !event.target.closest("input, button, select, textarea")) {
      event.preventDefault();
      toggleBtn.click();
    }
  });

  worker.postMessage({
    type: "init",
    speed,
    wasmUrl: new URL("life-sim.wasm", document.baseURI).href,
  });

  fetch(new URL("/api/info", location.origin).href)
    .then((response) => (response.ok ? response.json() : { ai: false }))
    .then((info) => {
      if (info.ai === true) startProxyMode();
      else startByokMode();
    })
    .catch(() => startByokMode());
}
