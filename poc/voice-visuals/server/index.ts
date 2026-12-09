import express from "express";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import type { ServerConfig, VisualRequest } from "../shared.ts";
import { generateVisual, VISUAL_MODEL } from "./visualModel.ts";
import { mockVisual } from "./mockVisuals.ts";

/**
 * Local server. It keeps the API keys: the browser gets a short-lived Live API token
 * and calls /api/visualize for graphics. Keys never reach the page.
 */
const PORT = Number(process.env.PORT ?? 5173);
const LIVE_MODEL = process.env.LIVE_MODEL ?? "gemini-4-live";
const API_KEY = process.env.GEMINI_API_KEY;
// The SDK (3.8) supports ephemeral tokens on v1alpha only, the docs mention v1beta. Override if needed.
const LIVE_API_VERSION = process.env.LIVE_API_VERSION ?? "v1alpha";
const MOCK = !API_KEY || process.env.MOCK === "1";

const app = express();
app.use(express.json({ limit: "256kb" }));

app.get("/api/config", (_req, res) => {
  const config: ServerConfig = {
    mode: MOCK ? "mock" : "live",
    liveModel: MOCK ? "mock" : LIVE_MODEL,
    visualModel: MOCK ? "mock" : VISUAL_MODEL,
  };
  res.json(config);
});

// Ephemeral token for the browser's Live API session (one session, 30 minutes).
app.post("/api/live-token", async (_req, res) => {
  if (MOCK) return res.status(400).json({ error: "mock mode" });
  try {
    const ai = new GoogleGenAI({ apiKey: API_KEY, httpOptions: { apiVersion: LIVE_API_VERSION } });
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60 * 1000).toISOString(),
      },
    });
    res.json({ token: token.name, model: LIVE_MODEL, apiVersion: LIVE_API_VERSION });
  } catch (err) {
    console.error("[live-token]", err);
    res.status(500).json({ error: String(err) });
  }
});

app.post("/api/visualize", async (req, res) => {
  const body = req.body as VisualRequest;
  if (!body?.topic || !body?.description) return res.status(400).json({ error: "topic and description required" });
  try {
    const visual = MOCK ? await mockVisual(body) : await generateVisual(body);
    console.log(`[visualize] ${visual.kind} "${visual.title}" in ${visual.ms} ms (${visual.model})`);
    res.json(visual);
  } catch (err) {
    console.error("[visualize]", err);
    res.status(500).json({ error: String(err) });
  }
});

const vite = await createViteServer({
  server: { middlewareMode: true, fs: { allow: ["../.."] } },
  appType: "spa",
});
app.use(vite.middlewares);

app.listen(PORT, () => {
  console.log(`Sokra PoC on http://localhost:${PORT}  (mode: ${MOCK ? "mock" : "live"}, live: ${LIVE_MODEL}, visuals: ${VISUAL_MODEL})`);
});
