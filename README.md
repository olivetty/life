# life

**Four minds at one table. One question. A real chat.**

[Live demo](https://olivetty.github.io/life/) · [How it works](#how-it-works) · [Run it](#run-it) · [Tests](#tests)

![life: four minds at one table](docs/banner.svg)

Four simple people sit at a round table and talk about a question in English. Each one has a different temperament. The host opens the chat, asks people by name, and sums up at the end. You see them in a clean 3D room with speech bubbles above their heads and the full transcript in a panel beside the table.

You can watch a recorded chat without a key, or start a live one on your own topic. Live has two engines: DeepSeek Flash through its API, or Gemma 3 1B running locally in the browser on WebGPU. Every character speaks with a different Chotu TTS voice, with word-level highlighting, and random surprise events can change the course of each round. The turn order, roles, and budget are held by a meeting kernel written in Rust and compiled to WebAssembly.

## The four minds

| Name | Role | What they do |
| --- | --- | --- |
| Vera | The Skeptic | asks why, who says so, and what the proof is |
| Milo | The Builder | asks how it works, what it costs, and what can be tried |
| Sana | The Humanist | asks who gets helped, who pays, and who gets hurt |
| Orin | The Chair | keeps it friendly, asks people by name, and sums up |

They talk like normal people at a table, not like a panel: short, casual sentences, everyday words, and contractions. The host asks the next person by name, and each speaker addresses someone by name in their reply. The prompts live in the kernel for DeepSeek and in `web/src/main.js` for the local model.

The recorded chat is about **"Should AI agents be allowed to join meetings?"** It has three rounds and 13 replies. You can start another one on your own topic from the **Live** tab.

## How it works

```text
main thread                         wasm kernel
Three.js, bubbles, controls   <--prompt--  roles, order, budget, 160 tokens
transcript, voices, engine    --reply-->   prompts, meeting state
        |
        +-- dialogue.worker.js  -> DeepSeek Flash (English, API or BYOK)
        +-- webllm.worker.js    -> Gemma 3 1B (English, WebGPU, local)
        +-- chotu-worker.js     -> local Chotu TTS, per-character voices
```

- **The WASM kernel** (`wasm/`) holds the four roles, the meeting schedule, transcript, and token budget, and builds the messages for the model. It does not call the model. A `next_turn` call returns the speaker, the JSON request, and metadata; `add_message` records the reply.
- **The 3D scene** (`web/src/scene.js`) is built from Three.js primitives: a round table, chairs, a warm room, and four simple people with heads, hair, eyes, and arms resting on the table. Names and speech bubbles are DOM nodes pinned to points in the scene with `CSS2DRenderer`.
- **The main thread** (`web/src/main.js`) plays the recording, runs the live meeting, chooses the engine, fills the transcript, drives Chotu TTS and its word-level highlight, draws surprise events, and handles the key dialog. It also keeps each bubble to one speaker: the local model sometimes tries to write another actor's line or echo the event, so the client strips those labels and echoes before the text reaches the bubble or the voice. For the local engine it builds a shorter English prompt.
- **The DeepSeek worker** (`web/src/dialogue.worker.js`) sends one request at a time. In local development it goes through the Vite proxy, which holds the key. On a static host it talks directly to `api.deepseek.com` with the key entered in the page.
- **The local worker** (`web/src/webllm.worker.js`) runs WebLLM off the main thread. One Gemma 3 1B model is loaded once and plays the four roles in turn, with separate prompts and history.
- **Speech** uses Chotu TTS v0.3 in a Web Worker. The model is a 0.97 MB ONNX network; the worker downloads it from Hugging Face and runs it on CPU with onnxruntime-web. Each character has a different voice, and the worker returns word timings that light up the current word in the speech bubble and the transcript.

### The budget and the prompts

The kernel asks for `max_tokens: 160` for each reply and sends `thinking: {"type":"disabled"}`. The budget is for visible text, not for internal reasoning. Each prompt contains the topic, the people at the table, the conversation so far, the instruction for the current part of the meeting, and the token limit.

The cap is a ceiling, not a target. Local Gemma produced replies of 20-40 tokens when a short answer was enough. A shorter answer like "Yes." is allowed. In a research run, the cap could be a variable, with a smaller budget for votes and a larger one for arguments.

The recorded conversation in `web/src/data/demo-transcript.json` was produced by the same kernel and DeepSeek Flash. It plays without a key and without the network.

### Voice

The characters speak through **Chotu TTS v0.3**, a tiny open-source TTS model by KingNish. It runs locally in a Web Worker using onnxruntime-web and WASM, not through a remote TTS API. The model and its eight English voices are Apache-2.0; the worker bundle and the onnxruntime-web license are kept in `web/public/chotu/`.

- The first use downloads the 0.97 MB model from Hugging Face, the vocabulary, the voice vectors, and the onnxruntime-web runtime. Later runs use the browser cache.
- Four of the eight voices are assigned to the four seats: Vera, Milo, Sana, and Orin. The voice change is audible and consistent for the whole meeting.
- After generation, the worker sends the full audio and a list of word timings. While the audio plays, the current word is highlighted in the speech bubble and in the active transcript line. The highlight follows the audio clock, not a timer.
- In Live, the voice starts automatically once the user clicks **Start discussion**. In Recorded, it is off by default; click **Voice** in the transcript header to turn it on. If you pause a line and resume, the line is spoken again from its start.
- With voice on, the recorded replay waits for the audio to finish before moving to the next speaker. The text stays on screen for the whole line. With voice off, the old reading timer is used.
- On this machine, the whole worker pipeline was verified from the local dev server. The first live line produced a voice with word highlighting before the next speaker was allowed to start.
- If the browser cannot start a worker or playback, the voice button reports an error. A real user gesture is required before the browser will emit audio; the Start/Voice click provides it.

### Surprise events

The **Surprise events** checkbox is on by default in Live. At the start of each round the meeting draws a different event: a budget cut, a journalist in the room, an emergency vote, a suspicious offer for one participant. The event appears as a card in the transcript and is added to the prompt of every speaker in that round. It is not repeated within the same meeting. The **Surprise topic** button picks a new topic.

Events are chosen with `Math.random`, so two meetings on the same topic do not look the same. For research you would add a seed; for a demo, surprise is the point.

### The key

- **Local development**: start Vite with `DEEPSEEK_API_KEY` in the environment. A small middleware in `vite.config.js` holds the key and forwards `/api/chat`. The browser never sees it.
- **GitHub Pages**: there is no server. The page asks for the DeepSeek key in a dialog and keeps it only in the current tab's memory. It does not write `sessionStorage` or `localStorage`; it is lost on reload. The **Delete key** button removes it from memory at once. The key is sent only to `api.deepseek.com`.
- **No key**: the recorded chat and the local Gemma model still work. DeepSeek asks for a key.

The key is not in the repo. Do not put a key in a public page that you cannot rotate. When the page is open, a compromised script or browser extension can read the key; the dialog is a demo convenience, not a security boundary. For production, the key should live on a server or proxy and the browser should never see it. If you entered a real key in an earlier version, revoke it and create a dedicated key with a cost limit. Older versions kept the key in `sessionStorage`; the current page removes that old value on load.

### The local model (experimental)

- The model is **Gemma 3 1B**, in the `q4f16` WebLLM/MLC build, run with WebLLM 0.2.89 on WebGPU. It is one model, not four copies; the four personas get different system prompts and histories.
- The first run downloads about 700 MB of model data from Hugging Face. Later runs use the browser cache. No key is needed.
- The model has a 4K context. The local prompt therefore sends only the last eight replies, not the whole transcript. The kernel still owns the schedule and the roles.
- The whole site is in English. The local model is much more stable in English; the earlier Romanian local tests are archived in `archive/roundtable-ro/`.
- Quality is below DeepSeek Flash. We also tried Qwen3.5-2B, Qwen3.5-4B, and Gemma 4 E2B. Qwen3.5-2B produced incoherent Romanian in debate; Qwen3.5-4B was more coherent but still made errors; Gemma 4 E2B wrote coherent text, then repeated itself and filled the budget. Gemma 3 1B was the most stable small model in English.
- WebGPU is required. Without it, the local option is disabled and the choices are the recording and DeepSeek Flash with a key.

## Run it

You need Node 24, pnpm, and Rust with the `wasm32-unknown-unknown` target. `rust-toolchain.toml` pins the stable toolchain and target.

```bash
pnpm install
pnpm build:kernel               # build wasm/src -> web/public/kernel.wasm
DEEPSEEK_API_KEY=sk-... pnpm dev
```

Open `http://127.0.0.1:5173`. Without a key in the environment, the page still runs: it plays the recording, and in Live you can use local Gemma 3 if WebGPU is available. Without WebGPU, Live asks for the DeepSeek key in a dialog.

Production build:

```bash
pnpm build                      # kernel wasm + Vite into dist/
pnpm preview
```

## Tests

```bash
pnpm test                                      # build kernel.wasm and run the Node tests
cargo test --manifest-path wasm/Cargo.toml     # Rust tests for the kernel
```

The tests cover the meeting schedule (opening, rounds, the chair's read, closing), the roles in the manifest, the 160-token budget and prompt, JSON escaping, and error handling. The Node tests run against the exact wasm that the page loads.

The Game of Life experiment has its own tests: `pnpm test:life` and `cargo test --manifest-path sim-wasm/Cargo.toml`.

## Structure

```text
wasm/                  the meeting kernel (Rust, cdylib)
  src/meeting.rs       roles, schedule, transcript, prompts
  src/abi.rs           the wasm-facing interface
web/src/
  main.js              playback, live session, transcript, voices, events, key
  scene.js             the 3D camera, table, four characters, speech bubbles
  personas.js          colours, skin, hair, seats
  kernel-core.js       loading the kernel in the browser and Node
  dialogue.worker.js   one DeepSeek Flash request
  webllm.worker.js     WebLLM handler for local Gemma 3
  data/demo-transcript.json       the recorded English meeting
web/public/chotu-worker.js   Chotu TTS engine (Apache-2.0, built worker)
web/public/chotu/            license notices for Chotu TTS and onnxruntime-web
web/index.html         the panel, transcript, and key dialog
tools/
  build-wasm.mjs       cargo build + copy kernel.wasm
  test-kernel.mjs      Node tests on the wasm
  record.mjs           generate a recorded chat
docs/banner.svg
.github/workflows/pages.yml
```

### History

The first version of the project was a four-colour Game of Life on a living 3D board. Its files are kept in `archive/game-of-life/` and `sim-wasm/`; the main page does not load them.

The roundtable was first written in English, then translated to Romanian, and is now English again. The earlier English kernel and transcript are in `archive/roundtable-en/`. The Romanian generation, with its own Romanian UI text, is in `archive/roundtable-ro/`; the file `web/src/data/demo-transcript-ro.json` is also still there. It is not loaded by the main page. Git keeps the full history.

## Limitations

- The characters are built from simple shapes, with small animations. They are not sculpted models.
- Live replies are generated and can contain mistakes or awkward phrasing.
- Live with DeepSeek needs a key. The local mode needs no key but requires WebGPU and downloads about 700 MB.
- Chotu TTS v0.3 is English-only. It downloads its small model and the onnxruntime-web runtime on first use. The engine has eight voices; the four seats use a fixed set of four.
- The app does not yet choose a language or a cast of personalities; the four roles are fixed. Surprise events are only in Live, not in the recorded chat.
- There is no account, save, or history between visits.
- The 160-token budget is for the answer; prompts are billed separately by the API. With the local model, generation time takes the place of cost, and the cap could be lowered per turn type.

## Roadmap

- A language selector and a configurable cast for the four seats.
- A concrete stake, a final vote, and a conclusion card.
- Clearer gestures and a camera that follows the speaker.
- A larger local model (7-9B) and a systematic comparison of its English quality.
- Per-character memory.
- Transcript export and saved topics.

## Credits

- [Three.js](https://threejs.org/) for the scene.
- [DeepSeek](https://www.deepseek.com/) for the Flash API.
- [WebLLM](https://github.com/mlc-ai/web-llm) and MLC for local inference.
- [Gemma 3 1B](https://huggingface.co/google/gemma-3-1b-it) by Google, used in local mode.
- [Chotu TTS](https://github.com/KingNish24/chotu-tts) v0.3 by KingNish, Apache-2.0, used for the voices and word timings.
- [onnxruntime-web](https://github.com/microsoft/onnxruntime), bundled in the Chotu worker, MIT.
- Instrument Serif, Instrument Sans, and IBM Plex Mono via [Fontsource](https://fontsource.org/).
- John Conway for Game of Life, the experiment in the first version.

## License

MIT. See [LICENSE](LICENSE).
