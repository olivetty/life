// One live roundtable request at a time. The wasm kernel has already built the
// system and user messages; this worker only talks to the model and returns
// the reply text. In dev it uses the Vite proxy. On a static host it calls
// DeepSeek directly with the key from the tab.

let apiUrl = "/api/chat";
let apiKey = "";
let busy = false;

self.onmessage = async (event) => {
  const message = event.data;
  if (message.type === "init" || message.type === "config") {
    if (message.apiUrl) apiUrl = message.apiUrl;
    if (typeof message.apiKey === "string") apiKey = message.apiKey;
    return;
  }
  if (message.type !== "chat") return;
  if (busy) {
    self.postMessage({
      type: "error",
      requestId: message.requestId,
      error: "Un răspuns este deja în curs.",
    });
    return;
  }
  busy = true;
  try {
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const response = await fetch(apiUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...message.body, model: "deepseek-flash", stream: false }),
    });
    const raw = await response.text();
    if (!response.ok) {
      throw new Error(`DeepSeek HTTP ${response.status}: ${raw.slice(0, 180)}`);
    }
    const data = JSON.parse(raw);
    const text = data.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) throw new Error("DeepSeek a răspuns fără text.");
    self.postMessage({
      type: "reply",
      requestId: message.requestId,
      text,
      usage: data.usage ?? null,
    });
  } catch (error) {
    self.postMessage({
      type: "error",
      requestId: message.requestId,
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    busy = false;
  }
};
