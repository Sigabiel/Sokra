/**
 * Voice adapter: the narrow interface from docs/architecture.md (Providers and models).
 * The rest of the app only knows this interface; Gemini Live, OpenAI Realtime or a
 * cascade (STT + LLM + TTS) each implement it.
 */

/** Provider-neutral tool definition. Parameters are plain JSON Schema. */
export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  /**
   * Non-blocking tools let the model keep talking while the tool runs.
   * Use it for anything slower than a few hundred milliseconds.
   */
  nonBlocking?: boolean;
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResult {
  id: string;
  name: string;
  output: Record<string, unknown>;
  /**
   * How the model should take the result, for non-blocking tools:
   * "silent" adds it to the context only, "when_idle" lets the model mention it after
   * it finishes speaking, "interrupt" makes it react right away.
   */
  scheduling?: "silent" | "when_idle" | "interrupt";
}

export interface TranscriptEvent {
  role: "user" | "model";
  text: string;
  /** True once the turn is complete; until then text arrives in pieces. */
  final: boolean;
}

export interface ConnectOptions {
  systemPrompt: string;
  tools: ToolSpec[];
  locale: string;
}

export interface VoiceAdapter {
  readonly provider: string;
  connect(opts: ConnectOptions): Promise<void>;
  /** 16-bit PCM, mono, 16 kHz. */
  sendAudio(pcm16: Int16Array): void;
  /** Typed input in the same conversation. */
  sendText(text: string): void;
  /** 16-bit PCM, mono, at `sampleRate`. */
  onAudio(cb: (pcm16: Int16Array, sampleRate: number) => void): void;
  onToolCall(cb: (call: ToolCall) => void): void;
  sendToolResult(result: ToolResult): void;
  onTranscript(cb: (e: TranscriptEvent) => void): void;
  /** The user talked over the model: drop queued audio. */
  onInterrupted(cb: () => void): void;
  onClose(cb: (reason: string) => void): void;
  close(): void;
}
