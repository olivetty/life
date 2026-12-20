#!/usr/bin/env node
// Record a meeting with DeepSeek Flash, using the same wasm kernel the browser
// uses. The result is the static transcript that the page replays when no key
// is present.
import { parseArgs } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createKernel } from "../web/src/kernel-core.js";
import { cleanCopy } from "../web/src/copy.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://api.deepseek.com/chat/completions";
const DEFAULT_TOPIC = "Ar trebui ca agenții AI să poată lua loc la masă?";

const { values } = parseArgs({
  options: {
    topic: { type: "string" },
    rounds: { type: "string" },
    "max-tokens": { type: "string" },
    out: { type: "string" },
    model: { type: "string" },
    "dry-run": { type: "boolean" },
    help: { type: "boolean" },
  },
});

if (values.help) {
  console.log(`Record a meeting with DeepSeek Flash through the wasm kernel.

Usage:
  DEEPSEEK_API_KEY=... node tools/record.mjs [options]

Options:
  --topic "..."       The question on the table (default: ${DEFAULT_TOPIC})
  --rounds N          Rounds, 1 to 4 (default: 3)
  --max-tokens N      Budget for each reply (default: 160)
  --model NAME        DeepSeek model (default: deepseek-flash)
  --out PATH          Where to write the transcript (default: web/src/data/demo-transcript.json)
  --dry-run           Do not call the API, do not write unless --out is given
  --help              This text

Internal reasoning is switched off by the kernel, so the whole budget is
available to the visible reply.`);
  process.exit(0);
}

const topic = values.topic ?? DEFAULT_TOPIC;
const rounds = Number(values.rounds ?? 3);
const maxTokens = Number(values["max-tokens"] ?? 160);
const model = values.model ?? "deepseek-flash";
const dryRun = values["dry-run"] === true;
const out = values.out ? resolve(root, values.out) : dryRun ? null : join(root, "web/src/data/demo-transcript-ro.json");
const key = (process.env.DEEPSEEK_API_KEY ?? "").trim();
if (!dryRun && key.length === 0) {
  console.error("DEEPSEEK_API_KEY is not set. Export it, or pass --dry-run.");
  process.exit(1);
}

const wasmPath = join(root, "web/public/kernel.wasm");
const kernel = createKernel(readFileSync(wasmPath));
const manifest = kernel.manifest();
kernel.init(topic, rounds, maxTokens);
const total = kernel.totalTurns();
const turns = [];
const usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
let index = 0;

try {
  while (true) {
    const turn = kernel.nextTurn();
    if (turn === null) break;
    index += 1;
    const { speaker, prompt, meta } = turn;
    process.stderr.write(`[${index}/${total}] ${meta.name} (${meta.label}) ... `);
    let text;
    let turnUsage = null;
    let finishReason = null;
    if (dryRun) {
      text = `(dry run) ${meta.name} would reply here.`;
    } else {
      const started = Date.now();
      const response = await fetch(API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({ ...prompt, model, stream: false }),
      });
      if (!response.ok) {
        const raw = await response.text();
        throw new Error(`DeepSeek returned HTTP ${response.status}: ${raw.slice(0, 500)}`);
      }
      const data = await response.json();
      const choice = data.choices?.[0];
      text = choice?.message?.content ?? "";
      finishReason = choice?.finish_reason ?? null;
      if (data.usage) {
        turnUsage = {
          prompt_tokens: data.usage.prompt_tokens ?? 0,
          completion_tokens: data.usage.completion_tokens ?? 0,
          total_tokens: data.usage.total_tokens ?? 0,
        };
        for (const field of Object.keys(usage)) usage[field] += turnUsage[field];
      }
      process.stderr.write(`${((Date.now() - started) / 1000).toFixed(2)}s`);
      if (finishReason === "length") process.stderr.write(", cut at the budget");
      process.stderr.write("\n");
    }
    text = cleanCopy(text).trim();
    if (text.length === 0) throw new Error(`${meta.name} returned an empty reply`);
    kernel.addMessage(speaker, text);
    turns.push({
      speaker,
      name: meta.name,
      role: meta.role,
      kind: meta.kind,
      label: meta.label,
      round: meta.round,
      text,
      maxTokens,
      finishReason,
      usage: turnUsage,
    });
    console.log(`\n${meta.name} (${meta.role}):\n${text}`);
  }
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const transcript = {
  topic,
  rounds,
  maxTokens,
  model,
  createdAt: new Date().toISOString(),
  agents: manifest,
  turns,
  usage,
};
if (out !== null) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(transcript, null, 2) + "\n");
  console.error(`\nwrote ${out}: ${turns.length} turns, ${usage.total_tokens} tokens`);
} else {
  console.error(`\n${turns.length} turns, dry run, nothing written`);
}
