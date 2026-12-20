// Exercises the built life-sim.wasm through a tiny host, so the artifact the
// browser loads is the thing under test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bytes = readFileSync(join(root, "web/public/life-sim.wasm"));

function fresh() {
  const module = new WebAssembly.Module(bytes);
  return new WebAssembly.Instance(module, {}).exports;
}

function run(cells, cols, rows, agents = new Array(8).fill(0)) {
  const e = fresh();
  const size = cols * rows;
  const cellsPtr = e.alloc(size);
  const nextPtr = e.alloc(size);
  const agentsPtr = e.alloc(8 * 4);
  new Uint8Array(e.memory.buffer, cellsPtr, size).set(cells);
  new Uint8Array(e.memory.buffer, nextPtr, size).fill(0);
  new Float32Array(e.memory.buffer, agentsPtr, 8).set(agents);
  e.life_step(cellsPtr, nextPtr, cols, rows, agentsPtr);
  return Array.from(new Uint8Array(e.memory.buffer, nextPtr, size));
}

function runSteps(cells, cols, rows, steps) {
  let current = cells;
  for (let i = 0; i < steps; i++) current = run(current, cols, rows);
  return current;
}

test("a glider moves one square diagonally every four generations", () => {
  const cols = 8;
  const rows = 8;
  const cells = new Array(cols * rows).fill(0);
  // The classic glider in the top-left corner, owner 3.
  for (const [x, y] of [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]]) cells[y * cols + x] = 3;
  const next = runSteps(cells, cols, rows, 4);
  const expected = [[2, 1], [3, 2], [1, 3], [2, 3], [3, 3]];
  for (const [x, y] of expected) assert.equal(next[y * cols + x], 3, `glider at (${x}, ${y})`);
  assert.equal(next[0 * cols + 1], 0);
});

test("a blinker flips and keeps its owner", () => {
  const cols = 5;
  const rows = 5;
  const cells = new Array(cols * rows).fill(0);
  for (const x of [1, 2, 3]) cells[2 * cols + x] = 2;
  const next = run(cells, cols, rows);
  for (const y of [1, 2, 3]) assert.equal(next[y * cols + 2], 2);
  assert.equal(next[2 * cols + 1], 0);
  assert.equal(next[2 * cols + 3], 0);
});

test("a block is a still life", () => {
  const cols = 6;
  const rows = 6;
  const cells = new Array(cols * rows).fill(0);
  for (const [x, y] of [[2, 2], [3, 2], [2, 3], [3, 3]]) cells[y * cols + x] = 4;
  const next = run(cells, cols, rows);
  for (const [x, y] of [[2, 2], [3, 2], [2, 3], [3, 3]]) assert.equal(next[y * cols + x], 4);
});

test("a birth takes the majority owner, and a tie goes to the nearest agent", () => {
  const cols = 5;
  const rows = 5;
  const cells = new Array(cols * rows).fill(0);
  cells[1 * cols + 1] = 1; // owner 0
  cells[2 * cols + 1] = 1; // owner 0
  cells[1 * cols + 2] = 2; // owner 1
  let next = run(cells, cols, rows);
  assert.equal(next[2 * cols + 2], 1, "majority owner 0");

  cells[1 * cols + 1] = 1; // owner 0
  cells[2 * cols + 1] = 2; // owner 1
  cells[1 * cols + 2] = 3; // owner 2
  // Agent 1 is right next to the birth cell; the others are far away.
  next = run(cells, cols, rows, [0, 2, 4, 4, 0, 3, 4, 4]);
  assert.equal(next[2 * cols + 2], 2, "nearest agent owns the tie");
});
