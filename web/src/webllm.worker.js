// Official WebLLM worker handler. The main thread holds a WebWorkerMLCEngine
// that talks to this handler; the model and WebGPU work stay off the main thread.
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (event) => {
  handler.onmessage(event);
};
