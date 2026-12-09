import type { ConnectOptions, ToolCall, ToolResult, TranscriptEvent, VoiceAdapter } from "./adapter.ts";

/**
 * Stand-in for a speech model, for trying the loop without an API key.
 * Typed text counts as speech; every sentence triggers one `visualize` call.
 */
export class MockVoiceAdapter implements VoiceAdapter {
  readonly provider = "Mock";
  private toolCb?: (call: ToolCall) => void;
  private transcriptCb?: (e: TranscriptEvent) => void;
  private closeCb?: (reason: string) => void;
  private tools: string[] = [];

  async connect(opts: ConnectOptions) { this.tools = opts.tools.map((t) => t.name); }

  sendAudio() { /* no speech recognition in mock mode */ }

  sendText(text: string) {
    this.transcriptCb?.({ role: "user", text, final: true });
    if (!this.tools.includes("visualize")) return;
    setTimeout(() => {
      this.transcriptCb?.({ role: "model", text: `(mock) Let me sketch that: ${text}`, final: true });
      this.toolCb?.({ id: crypto.randomUUID(), name: "visualize", args: { topic: text.slice(0, 48), description: text } });
    }, 300);
  }

  sendToolResult(r: ToolResult) { console.info("[mock] tool result", r); }
  onAudio() {}
  onToolCall(cb: (call: ToolCall) => void) { this.toolCb = cb; }
  onTranscript(cb: (e: TranscriptEvent) => void) { this.transcriptCb = cb; }
  onInterrupted() {}
  onClose(cb: (reason: string) => void) { this.closeCb = cb; }
  close() { this.closeCb?.("closed"); }
}
