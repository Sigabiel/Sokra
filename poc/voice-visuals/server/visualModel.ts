import { generateText, Output } from "ai";
import { google } from "@ai-sdk/google";
import { anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { Visual, VisualRequest } from "../shared.ts";

/**
 * The graphics model: a text model that turns a short request from the voice model
 * into SVG, Mermaid or LaTeX. It runs through the AI SDK, like every text model in
 * the architecture, so the provider can be swapped with VISUAL_MODEL.
 *
 * VISUAL_MODEL format: "<provider>:<model id>", e.g. "google:gemini-3.8-flash"
 * or "anthropic:claude-sonnet-5-5".
 */
export const VISUAL_MODEL = process.env.VISUAL_MODEL ?? "google:gemini-3.8-flash";

function resolveModel(spec: string) {
  const [provider, ...rest] = spec.split(":");
  const id = rest.join(":");
  switch (provider) {
    case "google":
      // @ai-sdk/google reads GOOGLE_GENERATIVE_AI_API_KEY; fall back to GEMINI_API_KEY.
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ??= process.env.GEMINI_API_KEY;
      return google(id);
    case "anthropic":
      return anthropic(id);
    default:
      throw new Error(`Unknown provider in VISUAL_MODEL: ${spec}`);
  }
}

const schema = z.object({
  kind: z.enum(["svg", "mermaid", "math"]),
  title: z.string().describe("Short title, max 6 words"),
  caption: z.string().describe("One sentence that says what the visual shows"),
  code: z.string().describe("SVG markup, Mermaid source, or LaTeX lines (no $ delimiters)"),
});

const SYSTEM = `You draw teaching visuals for a learning app. A voice tutor is explaining a concept
and asks you for one visual that supports what it is saying right now.

Pick the kind that fits best:
- "svg": geometry, plots of functions, vectors, physical setups, anything spatial.
  Return one <svg> element with viewBox="0 0 640 400", no width/height attributes, no <script>,
  no external references, no <foreignObject>. Use these colors only: ink #1A1C19, muted #5E6259,
  line #DEDAD0, accent #0B6E69, accent-soft #D8EEEA, highlight #8A5A00.
  Font: font-family="IBM Plex Sans, sans-serif", sizes 13 to 16. Label axes and key parts.
  Keep it clean: no decoration, no drop shadows, no gradients.
- "mermaid": processes, dependencies, hierarchies, state machines, timelines.
  Return valid Mermaid source only (flowchart, sequenceDiagram, stateDiagram-v2, mindmap, timeline).
  Quote node labels that contain parentheses or special characters.
- "math": when the point is a formula or a short derivation. Return 1 to 6 lines of LaTeX,
  one display formula per line, no $ or \\[ delimiters.

Write labels, title and caption in the language given as locale, unless the concept's own terms
are in another language. No exclamation marks, no emojis.`;

export async function generateVisual(req: VisualRequest): Promise<Visual> {
  const started = Date.now();
  const prompt = [
    `Locale: ${req.locale}`,
    `Topic: ${req.topic}`,
    `What to show: ${req.description}`,
    req.kindHint ? `Preferred kind (may override): ${req.kindHint}` : "",
    req.context?.length ? `Recent conversation:\n${req.context.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const { output } = await generateText({
    model: resolveModel(VISUAL_MODEL),
    system: SYSTEM,
    prompt,
    output: Output.object({ schema }),
  });

  return { id: randomUUID(), ...output, model: VISUAL_MODEL, ms: Date.now() - started };
}
