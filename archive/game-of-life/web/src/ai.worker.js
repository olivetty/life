// The mind layer. One DeepSeek Flash call at a time, off the main thread.
// Each call has a hard reply budget and must return one short JSON object.
import { AGENTS, GRID } from "./agents.js";
import { cleanCopy } from "./copy.js";

const MODEL = "deepseek-flash";
const MAX_TOKENS = 120;
const ACTIONS = new Set(["glider", "block", "beehive", "scatter", "wait"]);

let apiUrl = "/api/chat";
let apiKey = "";
let busy = false;
let recent = [];

const SYSTEM = `You are the voices and hands of four minds on a 64x64 Conway Game of Life board. Each mind has a color and a temperament.

- Rook, The Expander (red): wants more territory, pushes gliders outward, speaks with appetite.
- Atlas, The Strategist (blue): builds walls and stable shapes, thinks two moves ahead, speaks with patience.
- Moss, The Warden (green): protects stable life, keeps the pattern alive, speaks with care.
- Jinx, The Trickster (yellow): scatters cells and stirs chaos, speaks with mischief.

On each turn you are given one mind and the current state. Choose one action and say one short line as that mind. The Game of Life keeps evolving while you speak, so be decisive.

Actions (x and y are grid coordinates from 0 to 63, the center of the action):
- "glider": plant a glider near x,y, to travel and invade.
- "block": plant a stable 2x2 block near x,y.
- "beehive": plant a stable beehive near x,y.
- "scatter": drop several live cells near x,y.
- "wait": do nothing.

Reply with ONLY one JSON object, no prose and no markdown:
{"action":"glider","x":20,"y":20,"say":"Atlas, that border is mine."}

A short Event line is given with each turn. Use it if it is useful, but never read it aloud as a list.
Rules: the say line is at most 12 words, in English, and addresses another mind when it fits. Never use em dashes or en dashes. Prefer a move near your own cells or toward a rival. Do not explain. Do not mention being an AI. Your entire reply must fit in 120 tokens.`;

function promptFor(message) {
  const me = AGENTS[message.agent];
  const state = message.state || {};
  const counts = state.counts || [0, 0, 0, 0];
  const positions = (state.agents || [])
    .map((a) => `${AGENTS[a.id].name} at (${a.x.toFixed(1)}, ${a.y.toFixed(1)}) with ${a.pop} cells`)
    .join("; ");
  const lines = recent.length > 0 ? recent.join("\n") : "(none yet)";
  return `It is ${me.name} (${me.role})'s turn.
Generation ${state.generation ?? 0}. Counts: ${AGENTS.map((a, i) => `${a.name} ${counts[i] ?? 0}`).join(", ")}.
Positions: ${positions}.
Event: ${message.event || "No major event. The board is quiet."}
Recent lines:
${lines}

Choose your action and your line. Reply with only the JSON object.`;
}

function parseDecision(raw) {
  let text = String(raw || "").trim();
  text = text.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("the model did not return a JSON object");
  const obj = JSON.parse(text.slice(start, end + 1));
  const action = String(obj.action || "").toLowerCase();
  if (!ACTIONS.has(action)) throw new Error(`unknown action: ${action}`);
  const say = cleanCopy(typeof obj.say === "string" ? obj.say : "").trim().slice(0, 160);
  if (action === "wait") return { action, x: 0, y: 0, say };
  const x = Number(obj.x);
  const y = Number(obj.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("the action has no coordinates");
  return {
    action,
    x: Math.max(0, Math.min(GRID.cols - 1, Math.round(x))),
    y: Math.max(0, Math.min(GRID.rows - 1, Math.round(y))),
    say,
  };
}

async function decide(message) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const response = await fetch(apiUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: promptFor(message) },
      ],
      temperature: 0.85,
      max_tokens: MAX_TOKENS,
      thinking: { type: "disabled" },
      stream: false,
    }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`DeepSeek HTTP ${response.status}: ${text.slice(0, 180)}`);
  const data = JSON.parse(text);
  const content = data.choices?.[0]?.message?.content ?? "";
  return { decision: parseDecision(content), usage: data.usage || null };
}

self.onmessage = async (event) => {
  const message = event.data;
  if (message.type === "init" || message.type === "config") {
    if (message.apiUrl) apiUrl = message.apiUrl;
    if (typeof message.apiKey === "string") apiKey = message.apiKey;
    return;
  }
  if (message.type === "heard") {
    recent.push(message.line);
    if (recent.length > 5) recent.shift();
    return;
  }
  if (message.type === "resetMinds") {
    recent = [];
    return;
  }
  if (message.type === "ask") {
    if (busy) {
      self.postMessage({ type: "busy", requestId: message.requestId });
      return;
    }
    busy = true;
    try {
      const { decision, usage } = await decide(message);
      self.postMessage({ type: "decision", requestId: message.requestId, decision, usage });
    } catch (error) {
      self.postMessage({
        type: "failed",
        requestId: message.requestId,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      busy = false;
    }
  }
};
