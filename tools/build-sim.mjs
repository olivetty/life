#!/usr/bin/env node
// Build the WebAssembly Game of Life step and copy it next to the web app.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cargo = process.env.CARGO ||
  (existsSync(join(homedir(), ".cargo/bin/cargo")) ? join(homedir(), ".cargo/bin/cargo") : "cargo");

const build = spawnSync(cargo, [
  "build", "--release", "--target", "wasm32-unknown-unknown",
  "--manifest-path", join(root, "sim-wasm/Cargo.toml"),
], { stdio: "inherit", env: process.env });
if (build.status !== 0) process.exit(build.status ?? 1);

const from = join(root, "sim-wasm/target/wasm32-unknown-unknown/release/life_sim.wasm");
const to = join(root, "web/public/life-sim.wasm");
mkdirSync(dirname(to), { recursive: true });
copyFileSync(from, to);
console.log(`life-sim.wasm: ${statSync(to).size} bytes`);
