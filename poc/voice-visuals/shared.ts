// Types shared by the browser app and the local server.

/** What the voice model asks for when it calls the `visualize` tool. */
export interface VisualRequest {
  /** Short topic, e.g. "Gradient descent on a parabola". */
  topic: string;
  /** What the picture should show, in the voice model's words. */
  description: string;
  /** Last lines of the transcript, so the graphics model knows the context. */
  context?: string[];
  /** Interface locale. Labels in the visual follow it unless the material uses another language. */
  locale: string;
}

/** What the graphics model returns. */
export interface Visual {
  id: string;
  title: string;
  caption: string;
  /** A self-contained HTML document: markup, CSS and optional vanilla JS, no external resources. */
  html: string;
  model: string;
  ms: number;
}

export interface ServerConfig {
  /** "live" when GEMINI_API_KEY is set, otherwise "mock" (no network calls). */
  mode: "live" | "mock";
  liveModel: string;
  visualModel: string;
}
