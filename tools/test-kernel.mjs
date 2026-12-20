// Exercises the wasm kernel through the same wrapper the browser uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createKernel } from "../web/src/kernel-core.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wasmBytes = readFileSync(join(root, "web/public/kernel.wasm"));

function fresh() {
  return createKernel(wasmBytes);
}

test("the manifest has the four agents", () => {
  const k = fresh();
  const manifest = k.manifest();
  assert.equal(manifest.length, 4);
  assert.deepEqual(manifest.map((a) => a.name), ["Vera", "Milo", "Sana", "Orin"]);
  assert.deepEqual(manifest.map((a) => a.role), ["The Skeptic", "The Builder", "The Humanist", "The Chair"]);
  assert.equal(k.totalTurns(), -1);
});

test("a two-round meeting has nine turns in the expected order", () => {
  const k = fresh();
  k.init("Should AI agents be allowed to join meetings?", 2, 160);
  assert.equal(k.totalTurns(), 9);
  const seen = [];
  let turn;
  while ((turn = k.nextTurn()) !== null) {
    seen.push(turn.speaker);
    assert.equal(turn.prompt.messages.length, 2);
    assert.equal(turn.prompt.messages[0].role, "system");
    assert.equal(turn.prompt.messages[1].role, "user");
    assert.equal(turn.prompt.max_tokens, 160);
    assert.equal(turn.meta.max_tokens, 160);
    assert.equal(turn.meta.total, 9);
    assert.equal(turn.meta.turn, seen.length);
    assert.match(turn.prompt.messages[1].content, /at most 160 tokens for this reply/);
    k.addMessage(turn.speaker, `Reply ${seen.length} from ${turn.meta.name}.`);
  }
  assert.deepEqual(seen, [3, 0, 1, 2, 3, 1, 2, 0, 3]);
  assert.equal(k.nextTurn(), null);
  assert.equal(k.nextTurn(), null);
});

test("the next speaker sees what the previous one said", () => {
  const k = fresh();
  k.init("A test topic", 1, 120);
  const first = k.nextTurn();
  assert.equal(first.speaker, 3);
  k.addMessage(3, "Welcome. The question is a test.");
  const second = k.nextTurn();
  assert.equal(second.speaker, 0);
  assert.match(second.prompt.messages[1].content, /Orin: Welcome\. The question is a test\./);
  assert.match(second.prompt.messages[0].content, /You are Vera/);
  assert.equal(second.prompt.max_tokens, 120);
  assert.equal(second.meta.label, "Round 1 of 1");
});

test("quotes, newlines, and emoji survive the round trip", () => {
  const k = fresh();
  const topic = 'A "quoted" topic\nwith a new line and 😀';
  k.init(topic, 1, 160);
  const first = k.nextTurn();
  assert.equal(first.speaker, 3);
  const reply = 'He said "hello"\nand left 😀';
  k.addMessage(3, reply);
  const second = k.nextTurn();
  assert.equal(second.speaker, 0);
  assert.ok(second.prompt.messages[1].content.includes(`Orin: ${reply}`));
  assert.ok(second.prompt.messages[1].content.includes(`Topic: ${topic}`));
});

test("an unfilled turn blocks the next one", () => {
  const k = fresh();
  k.init("Topic", 1, 160);
  k.nextTurn();
  assert.throws(() => k.nextTurn(), /has no reply yet/);
});

test("wrong speaker and empty replies are refused", () => {
  const k = fresh();
  k.init("Topic", 1, 160);
  k.nextTurn();
  assert.throws(() => k.addMessage(0, "not your turn"), /speaker 3 is waiting/);
  assert.throws(() => k.addMessage(3, "   "), /the reply is empty/);
  k.addMessage(3, "fine");
  assert.equal(k.nextTurn().speaker, 0);
});

test("bad input is refused with a readable message", () => {
  const k = fresh();
  assert.throws(() => k.init("", 2, 160), /the topic is empty/);
  assert.throws(() => k.init("ok", 0, 160), /rounds must be between/);
  assert.throws(() => k.init("ok", 2, 10), /the token budget must be between/);
  assert.throws(() => k.nextTurn(), /the meeting has not started/);
});

test("the budget in meta and prompt follows init", () => {
  const k = fresh();
  k.init("Budget test", 3, 240);
  assert.equal(k.totalTurns(), 13);
  const turn = k.nextTurn();
  assert.equal(turn.meta.max_tokens, 240);
  assert.equal(turn.prompt.max_tokens, 240);
  assert.deepEqual(turn.prompt.thinking, { type: "disabled" });
  assert.match(turn.prompt.messages[1].content, /at most 240 tokens/);
});
