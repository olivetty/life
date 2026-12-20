// The living grid: Conway's rule, four colors, and four simple minds.
// Runs off the main thread so Three.js can keep rendering at 60 FPS.
import { AGENTS, GRID } from "./agents.js";

const COLS = GRID.cols;
const ROWS = GRID.rows;
const SIZE = COLS * ROWS;

let cells = new Uint8Array(SIZE);
let next = new Uint8Array(SIZE);
let rngState = 1;
let generation = 0;
let running = true;
let speed = 8;
let timer = 0;
let actionEvery = 16;
let ticksSinceAction = 0;
let actionTurn = 0;
let aiEnabled = false;
let pendingAsk = null;
let nextRequestId = 1;

let agents = [];

// The Game of Life step lives in wasm when it is available. The JS step below
// stays as a fallback so the page still runs if the file cannot be fetched.
let wasm = null;
let wasmMemory = null;
let wasmReady = false;
let wasmPromise = null;
let cellsPtr = 0;
let nextPtr = 0;
let agentPtr = 0;

const GLIDER = [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]];
const BLOCK = [[0, 0], [1, 0], [0, 1], [1, 1]];
const BEEHIVE = [[1, 0], [2, 0], [0, 1], [3, 1], [1, 2], [2, 2]];

const LINES = [
  [
    "More room.",
    "The edge is moving.",
    "The middle is mine.",
    "{name}, that border is mine.",
    "A little more space.",
  ],
  [
    "A wall before a war.",
    "Patience, {name}.",
    "Hold the corner.",
    "Let them come.",
    "Build first. Talk later.",
  ],
  [
    "Keep it alive.",
    "Thin the noise.",
    "Steady.",
    "{name}, not there.",
    "Hold the pattern.",
  ],
  [
    "Let's see what breaks.",
    "Surprise.",
    "{name}, catch this.",
    "Oops.",
    "Who wants chaos?",
  ],
];

function rand() {
  rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function homeOf(id) {
  const a = AGENTS[id];
  return { x: a.home.x * (COLS - 1), y: a.home.y * (ROWS - 1) };
}

function updateTiming() {
  // When DeepSeek is choosing, give it more than two seconds per turn.
  actionEvery = Math.max(2, Math.round(speed * (aiEnabled ? 3 : 2)));
}

function ownerAt(x, y) {
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return 0;
  return cells[y * COLS + x];
}

async function ensureWasm(url) {
  if (wasmReady) return true;
  if (!url) return false;
  if (wasmPromise) return wasmPromise;
  wasmPromise = (async () => {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      const exports = instance.exports;
      cellsPtr = exports.alloc(SIZE);
      nextPtr = exports.alloc(SIZE);
      agentPtr = exports.alloc(32);
      wasm = exports;
      wasmMemory = exports.memory;
      cells = new Uint8Array(wasmMemory.buffer, cellsPtr, SIZE);
      next = new Uint8Array(wasmMemory.buffer, nextPtr, SIZE);
      wasmReady = true;
      return true;
    } catch (error) {
      console.warn("life-sim wasm unavailable, falling back to the JS step", error);
      wasm = null;
      wasmMemory = null;
      wasmReady = false;
      return false;
    }
  })();
  return wasmPromise;
}

function init(newSeed) {
  rngState = newSeed | 0 || 1;
  cells.fill(0);
  next.fill(0);

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (rand() < 0.27) {
        const owner = (y >= ROWS / 2 ? 2 : 0) + (x >= COLS / 2 ? 1 : 0);
        cells[y * COLS + x] = owner + 1;
      }
    }
  }

  generation = 0;
  ticksSinceAction = 0;
  actionTurn = 0;
  agents = AGENTS.map((a) => {
    const h = homeOf(a.id);
    return { id: a.id, x: h.x, y: h.y, tx: h.x, ty: h.y, pop: 0, lastPop: 0 };
  });
  updateAgentTargets();
  for (const a of agents) a.lastPop = a.pop;
  postSnapshot(true);
}

function updateAgentTargets() {
  const sumX = [0, 0, 0, 0];
  const sumY = [0, 0, 0, 0];
  const count = [0, 0, 0, 0];

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const cell = cells[y * COLS + x];
      if (cell) {
        const o = cell - 1;
        sumX[o] += x;
        sumY[o] += y;
        count[o]++;
      }
    }
  }

  for (const a of agents) {
    a.pop = count[a.id];
    const h = homeOf(a.id);
    if (a.pop > 0) {
      a.tx = sumX[a.id] / a.pop;
      a.ty = sumY[a.id] / a.pop;
    } else {
      a.tx = h.x;
      a.ty = h.y;
    }
    const dx = a.tx - a.x;
    const dy = a.ty - a.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.01) {
      const step = Math.min(d, 0.14);
      a.x += (dx / d) * step;
      a.y += (dy / d) * step;
    }
  }
}

function stepCellsJs() {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      let n = 0;
      let c0 = 0;
      let c1 = 0;
      let c2 = 0;
      let c3 = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const v = ownerAt(x + dx, y + dy);
          if (!v) continue;
          n++;
          if (v === 1) c0++;
          else if (v === 2) c1++;
          else if (v === 3) c2++;
          else c3++;
        }
      }
      const self = cells[y * COLS + x];
      let out = 0;
      if (self) {
        if (n === 2 || n === 3) out = self;
      } else if (n === 3) {
        let best = 0;
        let owner = 0;
        let ties = 0;
        const counts = [c0, c1, c2, c3];
        for (let i = 0; i < 4; i++) {
          if (counts[i] > best) {
            best = counts[i];
            owner = i;
            ties = 1;
          } else if (counts[i] === best) {
            ties++;
          }
        }
        if (ties > 1) {
          let nearest = 0;
          let bestD = Infinity;
          for (const a of agents) {
            const d = (a.x - x) * (a.x - x) + (a.y - y) * (a.y - y);
            if (d < bestD) {
              bestD = d;
              nearest = a.id;
            }
          }
          owner = nearest;
        }
        out = owner + 1;
      }
      next[y * COLS + x] = out;
    }
  }
  const swap = cells;
  cells = next;
  next = swap;
}

function stepCells() {
  if (wasmReady) {
    const agentFlat = new Float32Array(wasmMemory.buffer, agentPtr, 8);
    for (let i = 0; i < agents.length; i++) {
      agentFlat[i] = agents[i].x;
      agentFlat[i + 4] = agents[i].y;
    }
    wasm.life_step(cellsPtr, nextPtr, COLS, ROWS, agentPtr);
    const cp = cellsPtr;
    cellsPtr = nextPtr;
    nextPtr = cp;
    const c = cells;
    cells = next;
    next = c;
  } else {
    stepCellsJs();
  }
}

function step() {
  stepCells();
  generation++;
  updateAgentTargets();
}

function rotate(pattern, rot) {
  let pts = pattern.map(([x, y]) => [x, y]);
  for (let r = 0; r < rot; r++) pts = pts.map(([x, y]) => [-y, x]);
  const minX = Math.min(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  return pts.map(([x, y]) => [x - minX, y - minY]);
}

function tryPlace(basePattern, cx, cy, owner, radius, tries = 28, emptyOnly = false) {
  for (let t = 0; t < tries; t++) {
    const pat = rotate(basePattern, Math.floor(rand() * 4));
    if (rand() < 0.5) for (const p of pat) p[0] = -p[0];
    const minX = Math.min(...pat.map((p) => p[0]));
    const maxX = Math.max(...pat.map((p) => p[0]));
    const minY = Math.min(...pat.map((p) => p[1]));
    const maxY = Math.max(...pat.map((p) => p[1]));
    const x0 = Math.round(cx - (minX + maxX) / 2 + (rand() * 2 - 1) * radius);
    const y0 = Math.round(cy - (minY + maxY) / 2 + (rand() * 2 - 1) * radius);
    let fits = true;
    for (const [px, py] of pat) {
      const x = x0 + px;
      const y = y0 + py;
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) {
        fits = false;
        break;
      }
      if (emptyOnly && cells[y * COLS + x] !== 0) {
        fits = false;
        break;
      }
    }
    if (!fits) continue;
    for (const [px, py] of pat) cells[(y0 + py) * COLS + (x0 + px)] = owner + 1;
    return true;
  }
  return false;
}

function scatter(cx, cy, owner, radius, count) {
  for (let i = 0; i < count; i++) {
    const x = Math.round(cx + (rand() * 2 - 1) * radius);
    const y = Math.round(cy + (rand() * 2 - 1) * radius);
    if (x >= 0 && y >= 0 && x < COLS && y < ROWS) cells[y * COLS + x] = owner + 1;
  }
}

function nearestOther(agent) {
  let best = null;
  let bestD = Infinity;
  for (const other of agents) {
    if (other.id === agent.id) continue;
    const d = Math.hypot(other.x - agent.x, other.y - agent.y);
    if (d < bestD) {
      bestD = d;
      best = other;
    }
  }
  return best && bestD < 20 ? best : null;
}

function say(agent, text) {
  self.postMessage({ type: "say", agent: agent.id, text });
}

function speak(agent) {
  const other = nearestOther(agent);
  const pool = LINES[agent.id];
  for (let i = 0; i < 8; i++) {
    let line = pool[Math.floor(rand() * pool.length)];
    if (line.includes("{name}")) {
      if (!other) continue;
      line = line.replace("{name}", AGENTS[other.id].name);
    }
    say(agent, line);
    return;
  }
  say(agent, pool[0].replace("{name}", AGENTS[(agent.id + 1) % 4].name));
}

function act(agent) {
  const id = agent.id;
  const h = homeOf(id);

  if (agent.pop === 0) {
    tryPlace(BLOCK, h.x, h.y, id, 4, 40);
    say(agent, "I'm still here.");
    return;
  }

  // All agents act around their own live territory.
  const cx = agent.tx;
  const cy = agent.ty;

  if (id === 0) {
    // Rook pushes a glider toward the middle.
    const tx = cx + (COLS / 2 - cx) * 0.35;
    const ty = cy + (ROWS / 2 - cy) * 0.35;
    if (!tryPlace(GLIDER, tx, ty, id, 4)) scatter(cx, cy, id, 4, 3);
    speak(agent);
  } else if (id === 1) {
    // Atlas builds a wall on the way to the current leader.
    let leader = agents[1];
    for (const a of agents) if (a.pop > leader.pop) leader = a;
    const tx = leader.id === 1 ? cx : cx + (leader.x - cx) * 0.4;
    const ty = leader.id === 1 ? cy : cy + (leader.y - cy) * 0.4;
    if (!tryPlace(BEEHIVE, tx, ty, id, 3, 32, true)) {
      if (!tryPlace(BLOCK, cx, cy, id, 3, 32, true)) scatter(cx, cy, id, 4, 2);
    }
    speak(agent);
  } else if (id === 2) {
    // Moss reinforces with a stable shape near its centre.
    if (!tryPlace(BEEHIVE, cx, cy, id, 3, 32, true)) {
      if (!tryPlace(BLOCK, cx, cy, id, 3, 32, true)) scatter(cx, cy, id, 3, 2);
    }
    speak(agent);
  } else {
    // Jinx scatters cells and sometimes drops a glider.
    if (rand() < 0.35) tryPlace(GLIDER, agent.x, agent.y, id, 6);
    else scatter(agent.x, agent.y, id, 6, 7);
    speak(agent);
  }
}

function computeStats() {
  const counts = [0, 0, 0, 0];
  let live = 0;
  for (let i = 0; i < SIZE; i++) {
    const c = cells[i];
    if (c) {
      live++;
      counts[c - 1]++;
    }
  }
  return { counts, live };
}

function postSnapshot(reset = false) {
  const stats = computeStats();
  const payload = {
    type: "snapshot",
    generation,
    reset,
    engine: wasmReady ? "wasm" : "js",
    cells: cells.slice().buffer,
    agents: agents.map((a) => ({ id: a.id, x: a.x, y: a.y, pop: a.pop })),
    stats,
  };
  self.postMessage(payload, [payload.cells]);
}

function describeEvent(agent) {
  const others = agents.filter((a) => a.id !== agent.id);
  let nearest = null;
  for (const a of others) {
    const d = Math.hypot(a.x - agent.x, a.y - agent.y);
    if (!nearest || d < nearest.d) nearest = { a, d };
  }
  const lines = [];
  const previous = Number.isFinite(agent.lastPop) ? agent.lastPop : agent.pop;
  const delta = agent.pop - previous;
  if (agent.pop === 0) lines.push("You have no cells left. Seed a new pattern near your home.");
  else if (delta > 12) lines.push(`You gained ${delta} cells since your last turn.`);
  else if (delta < -12) lines.push(`You lost ${-delta} cells since your last turn.`);
  const most = Math.max(...agents.map((a) => a.pop));
  const least = Math.min(...agents.map((a) => a.pop));
  if (agent.pop === most && agents.filter((a) => a.pop === most).length === 1) {
    lines.push(`You lead the board with ${agent.pop} cells.`);
  } else if (agent.pop === least && agents.filter((a) => a.pop === least).length === 1) {
    lines.push(`You trail the board with ${agent.pop} cells.`);
  }
  if (nearest && nearest.d < 14) lines.push(`You are close to ${AGENTS[nearest.a.id].name}.`);
  const gone = others.find((a) => a.pop === 0);
  if (gone) lines.push(`${AGENTS[gone.id].name} has no cells left.`);
  return lines.length > 0 ? lines.join(" ") : "No major event. The board is quiet.";
}

function askAi(agent) {
  if (pendingAsk) return;
  const requestId = nextRequestId++;
  const event = describeEvent(agent);
  agent.lastPop = agent.pop;
  const timer = setTimeout(() => {
    if (pendingAsk && pendingAsk.requestId === requestId) {
      pendingAsk = null;
      act(agent);
    }
  }, 6500);
  pendingAsk = { requestId, agentId: agent.id, timer };
  self.postMessage({
    type: "ask",
    requestId,
    agent: agent.id,
    event,
    state: {
      generation,
      counts: computeStats().counts,
      agents: agents.map((a) => ({ id: a.id, x: a.x, y: a.y, pop: a.pop })),
    },
  });
}

function applyDecision(agentId, decision) {
  const agent = agents[agentId];
  if (!agent) return;
  const d = decision || {};
  const x = Number.isFinite(d.x) ? Math.round(d.x) : Math.round(agent.tx);
  const y = Number.isFinite(d.y) ? Math.round(d.y) : Math.round(agent.ty);
  if (d.action === "glider") {
    if (!tryPlace(GLIDER, x, y, agentId, 2)) scatter(x, y, agentId, 4, 3);
  } else if (d.action === "block") {
    if (!tryPlace(BLOCK, x, y, agentId, 2, 28, true)) scatter(x, y, agentId, 3, 2);
  } else if (d.action === "beehive") {
    if (!tryPlace(BEEHIVE, x, y, agentId, 2, 28, true)) {
      if (!tryPlace(BLOCK, x, y, agentId, 2, 28, true)) scatter(x, y, agentId, 3, 2);
    }
  } else if (d.action === "scatter") {
    scatter(x, y, agentId, 5, 7);
  } else if (d.action !== "wait") {
    act(agent);
    return;
  }
  if (typeof d.say === "string" && d.say.trim().length > 0) say(agent, d.say.trim());
  else speak(agent);
}

function tick() {
  step();
  ticksSinceAction++;
  if (ticksSinceAction >= actionEvery) {
    ticksSinceAction = 0;
    const agent = agents[actionTurn % agents.length];
    actionTurn++;
    if (aiEnabled) askAi(agent);
    else act(agent);
  }
  postSnapshot();
}

function schedule() {
  clearInterval(timer);
  if (!running) return;
  timer = setInterval(tick, 1000 / speed);
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (msg.type === "init") {
    speed = Math.max(1, Math.min(20, Number(msg.speed) || 8));
    updateTiming();
    running = true;
    await ensureWasm(msg.wasmUrl);
    updateTiming();
    init(msg.seed ?? Math.floor(rand() * 0xffffffff));
    schedule();
  } else if (msg.type === "setAi") {
    aiEnabled = !!msg.enabled;
    if (!aiEnabled && pendingAsk) {
      clearTimeout(pendingAsk.timer);
      const agent = agents[pendingAsk.agentId];
      pendingAsk = null;
      if (agent) act(agent);
    }
    updateTiming();
  } else if (msg.type === "decision") {
    if (!pendingAsk || pendingAsk.requestId !== msg.requestId) return;
    const pending = pendingAsk;
    clearTimeout(pending.timer);
    pendingAsk = null;
    applyDecision(pending.agentId, msg.decision);
  } else if (msg.type === "aiFail") {
    if (!pendingAsk || pendingAsk.requestId !== msg.requestId) return;
    clearTimeout(pendingAsk.timer);
    const agent = agents[pendingAsk.agentId];
    pendingAsk = null;
    if (agent) act(agent);
  } else if (msg.type === "setRunning") {
    running = !!msg.running;
    schedule();
  } else if (msg.type === "setSpeed") {
    speed = Math.max(1, Math.min(20, Number(msg.speed) || 8));
    updateTiming();
    schedule();
  } else if (msg.type === "reset") {
    if (pendingAsk) {
      clearTimeout(pendingAsk.timer);
      pendingAsk = null;
    }
    init(Math.floor(Math.random() * 0xffffffff));
    schedule();
  }
};
