import type { Visual } from "../../shared.ts";
import type { Tool } from "./registry.ts";

export interface VisualizeArgs {
  topic: string;
  description: string;
}

/**
 * `visualize`: the voice model describes what to show; the graphics model on the
 * server builds an interactive HTML visual. Non-blocking, so the voice keeps talking.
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
        "Show an interactive visual on the learner's screen that supports what you are explaining right now: " +
        "a diagram, a plot, a geometric sketch, a process or a formula. Call it as soon as a concept " +
        "benefits from a picture, then keep talking; the visual appears after a few seconds. " +
        "Describe precisely what to draw, which values to show, and what the learner should be able to " +
        "change or explore. The learner can interact with it while you talk.",
      parameters: {
        type: "object",
        properties: {
          topic: { type: "string", description: "Short title of the visual, max 6 words" },
          description: {
            type: "string",
            description: "What to draw: elements, labels, values, what to emphasize, and what should be interactive",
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
          context: opts.recentTranscript(),
          locale: opts.locale,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
      const visual = (await res.json()) as Visual;
      opts.onVisual(call.id, visual);
      return {
        output: { shown: true, title: visual.title, caption: visual.caption },
        // The learner sees it; the model learns it is on screen without being cut off.
        scheduling: "silent",
      };
    },
  };
}
