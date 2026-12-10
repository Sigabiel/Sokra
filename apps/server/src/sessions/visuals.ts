import { randomUUID } from "node:crypto";
import type { SessionVisual } from "@sokra/shared";
import { z } from "zod";
import { outputLanguage } from "../ai/language.ts";
import { type AiContext, generateFor } from "../ai/run.ts";
import { parseJsonObject } from "../ingest/structure.ts";
import { agentLanguage } from "../settings/store.ts";

/** Generation takes seconds to a minute; past this the tutor's turn ends without the visual. */
const TIMEOUT_MS = 120_000;
const MAX_HTML = 60_000;

/**
 * Prompt for the visual model (ported from poc/voice-visuals). Colors and font mirror the light
 * theme of docs/design-system/tokens.json, so a visual looks like part of the app.
 */
export const VISUAL_PROMPT = `You write one small interactive HTML document that teaches a single idea. A tutor is
explaining a concept from a university course and asks you for a visual that supports what it is explaining right now.

Output rules:
- Return one complete document: <!doctype html>, <html>, <head> with <style>, <body>. Inline <script>
  with plain vanilla JS when interactivity helps. No external resources of any kind: no CDN scripts,
  no web fonts, no remote images, no fetch/XHR. Inline SVG and data: URIs are fine.
- Fill the viewport: html, body and the stage use 100% width and height, no scrolling. Design it to
  look right from 480x360 up to 1200x900; use relative units and keep the layout breathing.
- Colors: ink #1A1C19, muted #5E6259, line #DEDAD0, accent #0B6E69, accent-soft #D8EEEA,
  highlight #8A5A00, surface #F7F5F0, raised #FFFFFF. Font: "IBM Plex Sans", system-ui, sans-serif.
- Make it interactive when that helps: a range slider to change a parameter, a button to step through
  a process, hover states, animated transitions. Label controls and make them keyboard reachable.
- No alert, prompt or confirm, no navigation, no localStorage, no external links.
- Draw the actual thing (plot, diagram, geometry, formula), not a paragraph of text. Use big labels,
  a clear focus, and only the elements that carry meaning. No decoration, no drop shadows.
- Use the course's notation. Formulas as plain text or SVG text (no KaTeX available).
- No exclamation marks, no emojis. Keep the document under 15 KB.

Answer with one JSON object and nothing else, no prose, no code fences:
{"title": string, "caption": string, "html": string}
"title" has at most 6 words, "caption" is one sentence that says what the visual shows and how to use it,
"html" is the complete document as a single JSON string with newlines escaped.`;

const answer = z.object({
  title: z.string().trim().min(1).max(120),
  caption: z.string().trim().max(400).default(""),
  html: z.string().min(20).max(MAX_HTML),
});

/** Visuals use the background agent's model, else the chat model. */
export function visualPurpose(ctx: AiContext): "agent" | "chat" | null {
  const { models } = ctx.settings.get();
  return models.agent ? "agent" : models.chat ? "chat" : null;
}

/** Providers without a JSON mode wrap the object in fences or prose; take the object out. */
function readAnswer(text: string): z.infer<typeof answer> | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1] ?? text;
  for (const candidate of [fenced, text]) {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(candidate.slice(start, end + 1));
    } catch {
      parsed = parseJsonObject(candidate);
    }
    const result = answer.safeParse(parsed);
    if (result.success) return result.data;
  }
  return null;
}

/** Asks the visual model for one interactive HTML visual. Throws when the answer is unusable. */
export async function generateVisual(
  ctx: AiContext,
  request: { topic: string; description: string; course: string; chapter: string | null; recent: string[] },
  signal?: AbortSignal,
): Promise<SessionVisual> {
  const purpose = visualPurpose(ctx);
  if (!purpose) throw new Error("No model chosen for visuals");
  const language = agentLanguage(ctx.settings.get());
  const prompt = [
    `Course: ${request.course}`,
    request.chapter ? `Chapter: ${request.chapter}` : "",
    `Topic: ${request.topic}`,
    `What to show: ${request.description}`,
    request.recent.length ? `Recent conversation:\n${request.recent.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const started = performance.now();
  const result = await generateFor(ctx, purpose, "visual", {
    system: `${VISUAL_PROMPT}\n\n${outputLanguage(language)} This applies to title, caption and every label.`,
    prompt,
    maxOutputTokens: 16_000,
    abortSignal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])
      : AbortSignal.timeout(TIMEOUT_MS),
  });
  const visual = readAnswer(result.text);
  if (!visual) throw new Error("The visual model gave no usable document");
  return {
    id: randomUUID(),
    title: visual.title,
    caption: visual.caption,
    html: visual.html,
    model: result.spec,
    ms: Math.round(performance.now() - started),
  };
}
