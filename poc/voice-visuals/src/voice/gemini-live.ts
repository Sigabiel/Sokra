import {
  Behavior,
  FunctionResponseScheduling,
  GoogleGenAI,
  Modality,
  type LiveServerMessage,
  type Session,
} from "@google/genai";
import type { ConnectOptions, ToolCall, ToolResult, TranscriptEvent, VoiceAdapter } from "./adapter.ts";

const SCHEDULING = {
  silent: FunctionResponseScheduling.SILENT,
  when_idle: FunctionResponseScheduling.WHEN_IDLE,
  interrupt: FunctionResponseScheduling.INTERRUPT,
} as const;

function toBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Int16Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/** Gemini Live API adapter. Uses an ephemeral token from the local server. */
export class GeminiLiveAdapter implements VoiceAdapter {
  readonly provider = "Gemini Live";
  private session?: Session;
  private audioCb?: (pcm: Int16Array, rate: number) => void;
  private toolCb?: (call: ToolCall) => void;
  private transcriptCb?: (e: TranscriptEvent) => void;
  private interruptedCb?: () => void;
  private closeCb?: (reason: string) => void;

  constructor(
    private model: string,
    private getToken: () => Promise<{ token: string; apiVersion: string }>,
  ) {}

  async connect(opts: ConnectOptions): Promise<void> {
    const { token, apiVersion } = await this.getToken();
    const ai = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion } });
    this.session = await ai.live.connect({
      model: this.model,
      config: {
        responseModalities: [Modality.AUDIO],
        systemInstruction: opts.systemPrompt,
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [
          {
            functionDeclarations: opts.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parametersJsonSchema: t.parameters,
              behavior: t.nonBlocking ? Behavior.NON_BLOCKING : Behavior.BLOCKING,
            })),
          },
        ],
      },
      callbacks: {
        onmessage: (m) => this.handle(m),
        onerror: (e) => console.error("[gemini-live]", e),
        onclose: (e) => this.closeCb?.(e.reason || "closed"),
      },
    });
  }

  private handle(m: LiveServerMessage) {
    const c = m.serverContent;
    if (c?.interrupted) this.interruptedCb?.();
    for (const part of c?.modelTurn?.parts ?? []) {
      const data = part.inlineData?.data;
      if (data && part.inlineData?.mimeType?.startsWith("audio/")) {
        const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType)?.[1] ?? 24000);
        this.audioCb?.(fromBase64(data), rate);
      }
    }
    if (c?.inputTranscription?.text) this.transcriptCb?.({ role: "user", text: c.inputTranscription.text, final: false });
    if (c?.outputTranscription?.text) this.transcriptCb?.({ role: "model", text: c.outputTranscription.text, final: false });
    if (c?.turnComplete) this.transcriptCb?.({ role: "model", text: "", final: true });

    for (const fc of m.toolCall?.functionCalls ?? []) {
      this.toolCb?.({ id: fc.id ?? crypto.randomUUID(), name: fc.name ?? "", args: (fc.args ?? {}) as Record<string, unknown> });
    }
    if (m.goAway) console.warn("[gemini-live] server will close soon", m.goAway.timeLeft);
  }

  sendAudio(pcm16: Int16Array) {
    this.session?.sendRealtimeInput({ audio: { data: toBase64(pcm16), mimeType: "audio/pcm;rate=16000" } });
  }

  sendText(text: string) {
    this.session?.sendRealtimeInput({ text });
  }

  sendToolResult(r: ToolResult) {
    this.session?.sendToolResponse({
      functionResponses: [
        {
          id: r.id,
          name: r.name,
          response: r.output,
          ...(r.scheduling ? { scheduling: SCHEDULING[r.scheduling] } : {}),
        },
      ],
    });
  }

  onAudio(cb: (pcm: Int16Array, rate: number) => void) { this.audioCb = cb; }
  onToolCall(cb: (call: ToolCall) => void) { this.toolCb = cb; }
  onTranscript(cb: (e: TranscriptEvent) => void) { this.transcriptCb = cb; }
  onInterrupted(cb: () => void) { this.interruptedCb = cb; }
  onClose(cb: (reason: string) => void) { this.closeCb = cb; }
  close() { this.session?.close(); this.session = undefined; }
}
