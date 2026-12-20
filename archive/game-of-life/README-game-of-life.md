# life

**Four minds play a Game of Life on a living 3D board.**

[Live demo](https://olivetty.github.io/life/) · [Architecture](#how-it-works) · [Run it](#run-it) · [Tests](#tests)

![life banner](docs/banner.svg)

Conway's Game of Life, but the board has four owners and four voices. Rook, Atlas, Moss, and Jinx plant gliders, build walls, scatter cells, and talk about it. The board is 64 x 64 and rendered with Three.js. The step runs in Rust/WebAssembly inside a Web Worker. When a DeepSeek key is available, a second worker asks DeepSeek Flash for one short JSON decision at a time. When it is not, the same four minds use their rules.

This is a showcase, not a product. The lines are generated, the strategy is shallow, and the fun is in watching four small tempers fight over a grid.

## The four minds

| Mind | Temperament | What it tries | Color |
| --- | --- | --- | --- |
| Rook | The Expander | push gliders toward the middle and take room | `#ff6b5e` |
| Atlas | The Strategist | build blocks and beehives on the way to the leader | `#6aa8ff` |
| Moss | The Warden | reinforce stable life near its own centre | `#7be08a` |
| Jinx | The Trickster | scatter cells and drop the odd glider | `#ffd24a` |

Every live cell has an owner. A cell that survives keeps its owner. A birth takes the majority owner among its three live neighbours; a tie goes to the nearest mind. Under the colors this is the ordinary Game of Life.

## How it works

```text
main thread                         sim worker                     AI worker
Three.js, HUD, input  <--snapshot--  WASM step, 4 minds,  --ask-->  DeepSeek Flash
60 FPS                              owners, events        <--JSON--  one call at once
                                                                   120 output tokens
```

- **Main thread**: only Three.js, input, and the HUD. It consumes small snapshots (4096 cell bytes plus four agent positions) and never steps the grid or waits for a model.
- **Sim worker**: owns the grid and the four positions, calls `life-sim.wasm` for every generation, moves the agents, and writes the event text. It runs at 2 to 16 generations per second. The JS step beside the wasm call is a fallback if the module cannot be fetched.
- **AI worker**: runs at most one DeepSeek request at a time. Each ask carries the generation, counts, positions, recent lines, and one short event like "you trail the board" or "you lost 14 cells since your last turn". The reply must be one JSON object. Timeouts, errors, and a busy worker all fall back to the rule move.

The AI loop is a one-slot queue: the sim asks one mind at a time. If DeepSeek is slow, the rule move runs and the next turn asks again. Nothing on the main thread waits for it.

### WebAssembly

`sim-wasm/` is a small Rust crate with one exported step function. The worker allocates two 4096-byte grids and one 32-byte buffer for the four agent positions in the module's linear memory, then calls `life_step`. The wasm owns the per-cell loop, including the owner vote and the nearest-agent tie break. It is about 18 KB.

WASM is not running the model. The model is a network call. This split is the point: the deterministic, portable part is in the worker and the wasm; the slow, creative part is behind an asynchronous queue.

### The AI layer

- **Model**: `deepseek-flash`.
- **Budget**: `max_tokens: 120` per decision, with `thinking: {"type":"disabled"}`. The 120 tokens are the visible reply; prompt tokens are billed by the API separately. The button tooltip and `window.__lifeAi.lastUsage` show the last reply's actual usage.
- **Output**: one JSON object, validated in `web/src/ai.worker.js`:

  ```json
  {"action":"glider","x":20,"y":20,"say":"Atlas, that border is mine."}
  ```

  Allowed actions are `glider`, `block`, `beehive`, `scatter`, and `wait`. `say` is limited to 160 characters and cleaned of em dashes and en dashes.
- **One model, four voices**: the system prompt carries the four temperaments and tells the current mind what to do. The worker keeps a short shared history of recent lines and the current board state. Separate per-agent memory is on the roadmap.
- **Events**: the sim computes a short event string for the current mind (`describeEvent` in `web/src/sim.worker.js`). It is context, not a script.
- **Fallback**: any failure in parsing, timing, or transport sends the mind back to its rule.

### Keys

- **Local dev with a key**: start Vite with `DEEPSEEK_API_KEY` set. A tiny Vite middleware holds the key and forwards `/api/chat` to DeepSeek. The browser never sees the key.
- **Static build and GitHub Pages**: there is no server. The page asks the visitor for a DeepSeek key, stores it in `sessionStorage` for that tab, and sends it directly to `api.deepseek.com` (the API allows browser CORS for this origin pattern). The key is never committed and is not written to localStorage. The dialog explains this before the key is used.
- **No key**: the four rule-based minds still run.

Do not put a key you cannot rotate into any web page. The key dialog is a convenience for a demo, not a security boundary.

## Run it

Prerequisites: Node 24, pnpm, and a Rust toolchain with the `wasm32-unknown-unknown` target. `rust-toolchain.toml` pins stable and the target.

```bash
pnpm install
pnpm build:sim            # builds web/public/life-sim.wasm
DEEPSEEK_API_KEY=sk-... pnpm dev
```

Open `http://127.0.0.1:5173`. With the environment key, the controls show `AI: on` and DeepSeek Flash picks moves. Leave the key out and the page still works: click `AI: key` and paste one into the dialog, or stay on rules.

Production build:

```bash
pnpm build                # sim wasm + Vite bundle into dist/
pnpm preview
```

## Tests

```bash
pnpm test                                  # builds life-sim.wasm, tests the artifact in Node
cargo test --manifest-path sim-wasm/Cargo.toml   # tests the Rust step natively
```

The tests cover the glider after four generations, the blinker, the block, majority ownership on birth, and the nearest-agent tie break. The Node tests exercise the exact wasm file the browser loads.

## Project layout

```text
sim-wasm/            Rust Game of Life step, built to wasm32
web/
  src/
    agents.js        the four minds, colors, homes, grid size
    sim.worker.js    grid, rules, movement, events, wasm call
    ai.worker.js     one DeepSeek Flash request at a time
    scene.js         Three.js board, instanced cells, agent bodies, CSS2D labels
    main.js          workers, HUD, controls, key dialog, snapshots
    styles.css       HUD, bubbles, dialog
  public/life-sim.wasm   built artifact, ignored by git
tools/
  build-sim.mjs      cargo build + copy the wasm
  test-sim.mjs       Node tests against the wasm
vite.config.js       dev server, local /api/info and /api/chat
.github/workflows/pages.yml
```

### Earlier prototype

The `wasm/` crate, `web/src/kernel-core.js`, `web/src/data/demo-transcript.json`, `tools/build-wasm.mjs`, `tools/record.mjs`, and `tools/test-kernel.mjs` are from an earlier roundtable prototype: four persona prompts around a table, recorded with DeepSeek. They are kept for history and are not loaded by this page. The `wasm` scripts in `package.json` still build that prototype.

## Roadmap

- Per-agent memory arrays and a real event queue (births, deaths, collisions, glider sightings).
- Optional WebLLM/WebGPU provider so a visitor can run a small local model without a key.
- Click a cell to plant, clear, or throw an event at the table.
- Shareable seeds and a recorded run.
- A better agent that actually studies the board instead of aiming at a centroid.

## Credits

- [Three.js](https://threejs.org/) for the stage.
- [DeepSeek](https://www.deepseek.com/) for the Flash API.
- Instrument Serif, Instrument Sans, and IBM Plex Mono via [Fontsource](https://fontsource.org/).
- John Conway for the rules.

## License

MIT. See [LICENSE](LICENSE).
