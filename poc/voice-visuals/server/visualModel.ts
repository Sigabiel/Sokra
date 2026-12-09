import { generateText, Output } from "ai";
import { google } from "@ai-sdk/google";
import { anthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { Visual, VisualRequest } from "../shared.ts";

/**
 * The graphics model: a text model that turns a short request from the voice model
 * into SVG, Mermaid or LaTeX. It runs through the AI SDK, like every text model in
 * the architecture, so the provider can be swapped with VISUAL_MODEL.
 *
 * VISUAL_MODEL format: "<provider>:<model id>", e.g. "google:gemini-3.1-flash-lite"
 * or "anthropic:claude-sonnet-5-5". A comma-separated list is tried in order, so an
 * overloaded model falls through to the next one instead of leaving the visual pending.
 */
const VISUAL_MODELS = (process.env.VISUAL_MODEL ?? "google:gemini-3.1-flash-lite,google:gemini-flash-lite-latest")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

/** Primary model, for the UI and logs. */
export const VISUAL_MODEL = VISUAL_MODELS[0];

/** Per-provider cap. Without it an overloaded model can leave the request hanging for minutes. */
const DEFAULT_TIMEOUTS: Record<string, number> = {
  google: 25_000,
  anthropic: 60_000,
  ollama: 90_000,
  "openai-compatible": 90_000,
};

/**
 * Reasoning models on Ollama spend 20k to 70k thinking tokens before writing the SVG
 * (45 to 115 s per picture). "none" cuts that to a few seconds. Set VISUAL_REASONING=off
 * for servers that do not understand the field.
 */
const REASONING = process.env.VISUAL_REASONING;

function reasoningFor(provider: string) {
  const effort = REASONING ?? (provider === "ollama" ? "none" : undefined);
  return effort && effort !== "off" ? effort : undefined;
}

function specProvider(spec: string) {
  return spec.slice(0, spec.indexOf(":"));
}

function timeoutFor(spec: string) {
  const override = process.env.VISUAL_TIMEOUT_MS;
  return override ? Number(override) : DEFAULT_TIMEOUTS[specProvider(spec)] ?? 60_000;
}

/** Any OpenAI-compatible endpoint (Ollama, OpenRouter, LM Studio, vLLM, OpenAI itself). */
function openAICompatible(name: string, baseURL: string, apiKey: string | undefined) {
  return createOpenAICompatible({
    name,
    baseURL,
    // Local servers ignore the key; cloud endpoints (Ollama Cloud, OpenAI) need it.
    apiKey: apiKey ?? "none",
    // We parse the reply ourselves for these providers, so no structured-output mode.
    supportsStructuredOutputs: false,
  });
}

function resolveModel(spec: string) {
  const colon = spec.indexOf(":");
  if (colon < 0) throw new Error(`VISUAL_MODEL needs "<provider>:<model>", got: ${spec}`);
  const provider = spec.slice(0, colon);
  const id = spec.slice(colon + 1);

  switch (provider) {
    case "google":
      // @ai-sdk/google reads GOOGLE_GENERATIVE_AI_API_KEY; fall back to GEMINI_API_KEY.
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ??= process.env.GEMINI_API_KEY;
      return google(id);
    case "anthropic":
      return anthropic(id);
    case "ollama": {
      // Ollama Cloud by default; set OLLAMA_BASE_URL=http://localhost:11434/v1 for a local server.
      const baseURL = process.env.OLLAMA_BASE_URL ?? "https://ollama.com/v1";
      const apiKey = process.env.OLLAMA_API_KEY;
      if (!apiKey && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(baseURL)) {
        throw new Error("OLLAMA_API_KEY is not set (or point OLLAMA_BASE_URL at a local Ollama)");
      }
      return openAICompatible("ollama", baseURL, apiKey)(id);
    }
    case "openai-compatible": {
      const baseURL = process.env.OPENAI_COMPATIBLE_BASE_URL;
      if (!baseURL) throw new Error("OPENAI_COMPATIBLE_BASE_URL is not set");
      return openAICompatible("openai-compatible", baseURL, process.env.OPENAI_COMPATIBLE_API_KEY)(id);
    }
    default:
      throw new Error(`Unknown provider "${provider}" in VISUAL_MODEL: ${spec}. Use google, anthropic, ollama or openai-compatible.`);
  }
}

const schema = z.object({
  title: z.string().describe("Short title, max 6 words"),
  caption: z.string().describe("One sentence that says what the visual shows"),
  html: z.string().describe("A complete, self-contained HTML document"),
});

const SYSTEM = `You write one small interactive HTML document that teaches a single idea. A voice tutor is
explaining a concept and asks you for a visual that supports what it is saying right now.

Output rules:
- Return one complete document: <!doctype html>, <html>, <head> with <style>, <body>. Inline <script>
  with plain vanilla JS when interactivity helps. No external resources of any kind: no CDN scripts,
  no web fonts, no remote images, no fetch/XHR. Inline SVG and data: URIs are fine.
- Fill the viewport: html, body and the stage use 100% width and height, no scrolling. Design it to
  look right from 640x400 up to 1200x800; use relative units and keep the layout breathing.
- Colors: ink #1A1C19, muted #5E6259, line #DEDAD0, accent #0B6E69, accent-soft #D8EEEA,
  highlight #8A5A00, surface #FBFAF7, raised #FFFFFF. Font: "IBM Plex Sans", system-ui, sans-serif.
- Make it interactive when that helps: a range slider to change a parameter, a button to step an
  algorithm, hover states, animated transitions. Label controls and make them keyboard reachable.
- No alert, prompt or confirm, no navigation, no localStorage, no external links.
- Draw the actual thing (plot, diagram, geometry, formula), not a paragraph of text. Use big labels,
  a clear focus, and only the elements that carry meaning. No decoration, no drop shadows.

Write labels, title and caption in the language given as locale, unless the concept's own terms
are in another language. No exclamation marks, no emojis. Keep the document under 10 KB.`;

const NATIVE_SCHEMA_PROVIDERS = new Set(["google", "anthropic"]);

const JSON_CONTRACT = `

Answer with one JSON object and nothing else, no prose, no code fences:
{"title": string, "caption": string, "html": string}
"html" is the complete document as a single JSON string, with newlines escaped.`;

/** Providers that ignore response_format still wrap the object in ```json fences or add prose. */
function extractJson(text: string): unknown {
  let s = text.trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fence) s = fence[1].trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start >= 0 && end > start) s = s.slice(start, end + 1);
  return JSON.parse(s);
}

export async function generateVisual(req: VisualRequest): Promise<Visual> {
  const started = Date.now();
  const prompt = [
    `Locale: ${req.locale}`,
    `Topic: ${req.topic}`,
    `What to show: ${req.description}`,
    req.context?.length ? `Recent conversation:\n${req.context.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  let lastError: unknown;
  for (const spec of VISUAL_MODELS) {
    const provider = specProvider(spec);
    try {
      const native = NATIVE_SCHEMA_PROVIDERS.has(provider);
      const effort = native ? undefined : reasoningFor(provider);
      const providerOptions = effort ? { [provider]: { reasoningEffort: effort } } : undefined;

      const { output, text } = await generateText({
        model: resolveModel(spec),
        system: native ? SYSTEM : SYSTEM + JSON_CONTRACT,
        prompt,
        // Native providers get a real schema; the rest answer JSON in text, parsed below.
        ...(native ? { output: Output.object({ schema }) } : {}),
        ...(providerOptions ? { providerOptions } : {}),
        // One shot per model: retrying an overloaded model just burns the timeout.
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(timeoutFor(spec)),
      });

      const visual = native ? output : schema.parse(extractJson(text));
      return { id: randomUUID(), ...visual, model: spec, ms: Date.now() - started };
    } catch (err) {
      lastError = err;
      console.warn(`[visualize] ${spec} failed after ${Date.now() - started} ms, trying next:`, String(err).slice(0, 200));
    }
  }
  throw lastError;
}
