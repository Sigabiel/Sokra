// Types shared by the browser app and the local server.

export type VisualKind = "svg" | "mermaid" | "math";

/** What the voice model asks for when it calls the `visualize` tool. */
export interface VisualRequest {
  /** Short topic, e.g. "Gradient descent on a parabola". */
  topic: string;
  /** What the picture should show, in the voice model's words. */
  description: string;
  /** Optional preference from the voice model. The graphics model may pick another kind. */
  kindHint?: VisualKind;
  /** Last lines of the transcript, so the graphics model knows the context. */
  context?: string[];
  /** Interface locale. Labels in the visual follow it unless the material uses another language. */
  locale: string;
}

/** What the graphics model returns. */
export interface Visual {
  id: string;
  kind: VisualKind;
  title: string;
  caption: string;
  /** SVG markup, Mermaid source, or LaTeX (display math, one formula per line). */
  code: string;
  model: string;
  ms: number;
}

export interface ServerConfig {
  /** "live" when GEMINI_API_KEY is set, otherwise "mock" (no network calls). */
  mode: "live" | "mock";
  liveModel: string;
  visualModel: string;
}
