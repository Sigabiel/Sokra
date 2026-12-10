import { randomUUID } from "node:crypto";
import { type SessionVisual, VISUAL_KIT_API } from "@sokra/shared";
import { z } from "zod";
import { outputLanguage } from "../ai/language.ts";
import { type AiContext, generateFor } from "../ai/run.ts";
import { parseJsonObject } from "../ingest/structure.ts";
import { agentLanguage } from "../settings/store.ts";

/** Generation takes seconds to a minute; past this the tutor's turn ends without the visual. */
const TIMEOUT_MS = 180_000;
const MAX_HTML = 60_000;

/**
 * Prompt for the visual model (ported from the voice PoC, removed in M8). Colors and font mirror the light
 * theme of docs/design-system/tokens.json, so a visual looks like part of the app.
 */
export const VISUAL_PROMPT = `You write one small interactive HTML document that teaches a single idea. A tutor is
explaining a concept from a university course and asks you for a visual that supports what it is explaining right now.

Output rules:
- Return one complete document: <!doctype html>, <html>, <head> with <style>, <body>. Inline <script>
  with plain vanilla JS. No external resources of any kind: no CDN scripts, no web fonts, no remote
  images, no fetch/XHR.
- Fill the viewport: html and body at 100% width and height, no scrolling. A column layout works well:
  title row, controls row, then the drawing area with flex: 1 and min-height: 0. Design for 480x360 up
  to 1200x900.
- Background #F7F5F0, text #1A1C19, font "IBM Plex Sans", system-ui, sans-serif. No drop shadows, no
  decoration. Do not repeat the title as a heading if the space is tight; the app shows title and caption.
- Make it interactive when that helps: a slider for the parameter the tutor talks about, buttons for
  telling values or steps. Animate only if motion is the point.
- No alert, prompt or confirm, no navigation, no localStorage, no external links.
- Use the course's notation. Formulas as text with sub- and superscripts (no KaTeX available).
- No exclamation marks, no emojis. Keep the document under 20 KB.

${VISUAL_KIT_API}

How to get the geometry right:
- Put the whole scene in one function draw(params) that calls stage.clear() and then computes every
  point from the parameters with Sokra.polar and the physics or math formulas. No hard-coded coordinates
  for anything that depends on a parameter.
- Before writing code, decide the coordinate system and write down, as a comment, every direction as an
  angle in the kit's convention (0 = right, 90 = up). Example for refraction at a horizontal interface
  y = 0, glass below (y < 0), air above, normal along the y axis: the incoming ray travels up toward the
  origin and arrives from the lower left, so it starts at polar(L, 270 - θi) and ends at the origin; the
  reflected ray leaves the origin into the glass at angle 270 + θi; the refracted ray leaves into the air
  at angle 90 - θt. Angles of incidence and refraction are measured from the normal, not the surface.
- Arrows point the way things move: from the source toward the interface, and away from it after.
- Angle arcs go between the two lines they measure (use Sokra.between), labelled with their symbol.
- Labels never sit on a line: use stage.labelLine or label with away. Keep labels short.
- Show the computed values (e.g. "θ_t = 70,0°") next to the controls, formatted with Sokra.fmt.
- Then check the scene for one parameter value by hand: does each arrow start and end where it should,
  does each drawn angle match its value, is anything outside the coordinate range?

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
    // Geometry needs thinking: without it models draw plausible-looking scenes with wrong angles.
    reasoning: "medium",
    maxOutputTokens: 48_000,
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
