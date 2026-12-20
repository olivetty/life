import { defineConfig } from "vite";
import { Buffer } from "node:buffer";

// The browser never sees the key. In dev, Vite holds it and forwards
// /api/chat to DeepSeek. A static build without this server stays on rules.
function lifeApi() {
  return {
    name: "life-api",
    configureServer(server) {
      server.middlewares.use("/api/info", (_req, res) => {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ai: Boolean(process.env.DEEPSEEK_API_KEY) }));
      });

      server.middlewares.use("/api/chat", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("POST only");
          return;
        }
        const key = process.env.DEEPSEEK_API_KEY;
        if (!key) {
          res.statusCode = 503;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: { message: "DEEPSEEK_API_KEY is not set" } }));
          return;
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 200_000) {
            res.statusCode = 413;
            res.end("request too large");
            return;
          }
          chunks.push(chunk);
        }
        try {
          const upstream = await fetch("https://api.deepseek.com/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${key}`,
            },
            body: Buffer.concat(chunks),
          });
          const text = await upstream.text();
          res.statusCode = upstream.status;
          res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json");
          res.end(text);
        } catch (error) {
          res.statusCode = 502;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: { message: "DeepSeek request failed" } }));
        }
      });
    },
  };
}

export default defineConfig({
  root: "web",
  base: "./",
  plugins: [lifeApi()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "es2022",
    chunkSizeWarningLimit: 700,
  },
});
