import type { ToolCall, ToolResult, ToolSpec, VoiceAdapter } from "../voice/adapter.ts";

/**
 * Tool-call adapter: binds provider-neutral tools to a voice adapter.
 * The voice adapter only delivers calls and takes results; the registry runs the
 * handler, catches errors and reports back in the same shape for every provider.
 */
export interface Tool<A = Record<string, unknown>> {
  spec: ToolSpec;
  run(args: A, call: ToolCall): Promise<Omit<ToolResult, "id" | "name">>;
}

export type ToolEvent =
  | { type: "start"; call: ToolCall }
  | { type: "done"; call: ToolCall; ms: number; result: ToolResult }
  | { type: "error"; call: ToolCall; ms: number; error: string };

export class ToolRegistry {
  private tools = new Map<string, Tool<any>>();
  private listeners: ((e: ToolEvent) => void)[] = [];

  register<A>(tool: Tool<A>) { this.tools.set(tool.spec.name, tool); return this; }
  specs(): ToolSpec[] { return [...this.tools.values()].map((t) => t.spec); }
  onEvent(cb: (e: ToolEvent) => void) { this.listeners.push(cb); }

  attach(voice: VoiceAdapter) {
    voice.onToolCall((call) => void this.dispatch(voice, call));
  }

  private emit(e: ToolEvent) { for (const l of this.listeners) l(e); }

  private async dispatch(voice: VoiceAdapter, call: ToolCall) {
    const started = performance.now();
    this.emit({ type: "start", call });
    const tool = this.tools.get(call.name);
    try {
      if (!tool) throw new Error(`Unknown tool: ${call.name}`);
      const partial = await tool.run(call.args, call);
      const result: ToolResult = { id: call.id, name: call.name, ...partial };
      voice.sendToolResult(result);
      this.emit({ type: "done", call, ms: performance.now() - started, result });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      voice.sendToolResult({ id: call.id, name: call.name, output: { error }, scheduling: "silent" });
      this.emit({ type: "error", call, ms: performance.now() - started, error });
    }
  }
}
