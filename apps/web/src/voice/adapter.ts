/**
 * Voice adapter: the narrow interface from docs/architecture.md (Providers and models). The session
 * only knows this interface; Gemini Live, OpenAI Realtime or a cascade (STT + LLM + TTS) each
 * implement it.
 */
import type { VoiceToolSpec } from "@sokra/shared";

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
   * How the model takes the result of a non-blocking tool: "silent" only adds it to the context,
   * "when_idle" lets the model mention it after it finishes speaking, "interrupt" right away.
   */
  scheduling?: "silent" | "when_idle" | "interrupt";
}

export interface TranscriptEvent {
  role: "user" | "model";
  /** A piece of the current turn; empty when only `final` is reported. */
  text: string;
  /** True once the model's turn is complete. */
  final: boolean;
}

export interface ConnectOptions {
  systemPrompt: string;
  tools: VoiceToolSpec[];
}

export interface VoiceAdapter {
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
  /** The learner talked over the model: drop queued audio. */
  onInterrupted(cb: () => void): void;
  onClose(cb: (reason: string) => void): void;
  close(): void;
}
