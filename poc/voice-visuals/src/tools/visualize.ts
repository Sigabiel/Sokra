import type { Visual, VisualKind } from "../../shared.ts";
import type { Tool } from "./registry.ts";

export interface VisualizeArgs {
  topic: string;
  description: string;
  kind?: VisualKind;
}

/**
 * `visualize`: the voice model describes what to show; the graphics model on the
 * server draws it. Non-blocking, so the voice keeps talking while the picture is made.
 */
export function visualizeTool(opts: {
  locale: string;
  recentTranscript: () => string[];
  onPending: (callId: string, args: VisualizeArgs) => void;
  onVisual: (callId: string, visual: Visual) => void;
}): Tool<VisualizeArgs> {
  return {
    spec: {
      name: "visualize",
      nonBlocking: true,
      description:
        "Show a visual on the learner's screen that supports what you are explaining right now: " +
        "a diagram, a plot, a geometric sketch, a process or a formula. Call it as soon as a concept " +
        "benefits from a picture, then keep talking; the visual appears after a few seconds. " +
        "Describe precisely what to draw, including labels and values.",
      parameters: {
        type: "object",
        properties: {
          topic: { type: "string", description: "Short title of the visual, max 6 words" },
          description: {
            type: "string",
            description: "What to draw: elements, labels, values, what to emphasize",
          },
          kind: {
            type: "string",
            enum: ["svg", "mermaid", "math"],
            description: "Optional: svg for spatial or plots, mermaid for processes and structure, math for formulas",
          },
        },
        required: ["topic", "description"],
      },
    },
    async run(args, call) {
      opts.onPending(call.id, args);
      const res = await fetch("/api/visualize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topic: args.topic,
          description: args.description,
          kindHint: args.kind,
          context: opts.recentTranscript(),
          locale: opts.locale,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
      const visual = (await res.json()) as Visual;
      opts.onVisual(call.id, visual);
      return {
        output: { shown: true, title: visual.title, caption: visual.caption, kind: visual.kind },
        // The learner sees it; the model learns it is on screen without being cut off.
        scheduling: "silent",
      };
    },
  };
}
