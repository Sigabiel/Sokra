import type { SessionDetail, SessionVisual, SourceView, ToolActivity } from "@sokra/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api.ts";
import type { ToolCall, VoiceAdapter } from "./adapter.ts";
import { Mic, Player } from "./audio.ts";
import { GeminiLiveAdapter } from "./geminiLive.ts";

export type VoiceStatus = "idle" | "connecting" | "live";

/** A spoken turn that is not saved yet. */
export interface LiveTurn {
  role: "user" | "assistant";
  text: string;
  activity: ToolActivity[];
}

interface Parts {
  adapter: VoiceAdapter;
  mic: Mic;
  player: Player;
}

/**
 * Voice mode for one learning session. The browser talks to the realtime model directly (with a
 * short-lived token from the server), runs the model's tool calls on the server, and saves the
 * finished turns into the same transcript as typed messages.
 */
export function useVoice({
  session,
  source,
  onSource,
  onVisual,
  onSaved,
}: {
  session: SessionDetail;
  source: SourceView | null;
  onSource: (source: SourceView) => void;
  onVisual: (topic: string, visual: SessionVisual | null, failed: boolean) => void;
  onSaved: (detail: SessionDetail) => void;
}) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<LiveTurn[]>([]);
  const [level, setLevel] = useState(0);
  const [speaking, setSpeaking] = useState(false);

  const parts = useRef<Parts | null>(null);
  const turnsRef = useRef<LiveTurn[]>([]);
  const current = useRef<SourceView | null>(source);
  const lastSave = useRef(0);
  const pending = useRef(0);
  const turnDone = useRef(false);
  const toolChain = useRef<Promise<unknown>>(Promise.resolve());
  // The latest callbacks, so the adapter's handlers (set up once per connection) never go stale.
  const latest = useRef({ onSource, onVisual, onSaved, sessionId: session.id });
  latest.current = { onSource, onVisual, onSaved, sessionId: session.id };

  useEffect(() => {
    current.current = source;
  }, [source]);

  const update = useCallback((fn: (t: LiveTurn[]) => LiveTurn[]) => {
    turnsRef.current = fn(turnsRef.current);
    setTurns(turnsRef.current);
  }, []);

  const append = useCallback(
    (role: LiveTurn["role"], text: string) =>
      update((t) => {
        const last = t.at(-1);
        if (last?.role === role) return [...t.slice(0, -1), { ...last, text: last.text + text }];
        return [...t, { role, text, activity: [] }];
      }),
    [update],
  );

  /** Adds activity to the tutor's current turn; returns where it sits so it can be replaced. */
  const addActivity = useCallback(
    (activity: ToolActivity) => {
      let at: [number, number] = [0, 0];
      update((t) => {
        const turns =
          t.at(-1)?.role === "assistant" ? t : [...t, { role: "assistant" as const, text: "", activity: [] }];
        const index = turns.length - 1;
        const turn = turns[index] as LiveTurn;
        at = [index, turn.activity.length];
        return [...turns.slice(0, index), { ...turn, activity: [...turn.activity, activity] }];
      });
      return at;
    },
    [update],
  );

  const replaceActivity = useCallback(
    ([turn, index]: [number, number], activity: ToolActivity) =>
      update((t) =>
        t.map((x, i) =>
          i === turn ? { ...x, activity: x.activity.map((a, j) => (j === index ? activity : a)) } : x,
        ),
      ),
    [update],
  );

  /** Saves the finished turns once the tutor's turn is over and no tool is still running. */
  const save = useCallback(
    async (force = false) => {
      if (!force && (!turnDone.current || pending.current > 0)) return;
      const saving = turnsRef.current;
      const now = performance.now();
      const audioSeconds = lastSave.current ? (now - lastSave.current) / 1000 : 0;
      lastSave.current = now;
      turnDone.current = false;
      if (saving.length === 0 && audioSeconds === 0) return;
      try {
        const detail = await api.saveVoiceTurns(latest.current.sessionId, { turns: saving, audioSeconds });
        update((t) => t.slice(saving.length));
        latest.current.onSaved(detail);
      } catch (e) {
        setError(String(e));
      }
    },
    [update],
  );

  const runTool = useCallback(
    async (call: ToolCall) => {
      const adapter = parts.current?.adapter;
      const visual = call.name === "visualize";
      const topic = String(call.args.topic ?? "");
      let slot: [number, number] | null = null;
      if (visual) {
        slot = addActivity({ tool: "visualize", topic, visual: null });
        latest.current.onVisual(topic, null, false);
      }
      pending.current++;
      try {
        // Page tools run in order (a highlight needs the page opened just before); visuals do not wait.
        const run = () =>
          api.voiceTool(latest.current.sessionId, {
            name: call.name,
            args: call.args,
            current: current.current,
          });
        let result: Awaited<ReturnType<typeof run>>;
        if (visual) result = await run();
        else {
          const queued = toolChain.current.then(run, run);
          toolChain.current = queued.catch(() => {});
          result = await queued;
        }
        for (const a of result.activity) {
          if (a.tool === "visualize" && slot) {
            replaceActivity(slot, a);
            latest.current.onVisual(a.topic, a.visual, Boolean(a.failed));
            continue;
          }
          addActivity(a);
          if (a.tool === "show_source" || a.tool === "highlight") {
            current.current = a.source;
            latest.current.onSource(a.source);
          }
        }
        adapter?.sendToolResult({
          id: call.id,
          name: call.name,
          output: { result: result.output },
          ...(visual ? { scheduling: "when_idle" as const } : {}),
        });
      } catch (e) {
        if (slot) {
          replaceActivity(slot, { tool: "visualize", topic, visual: null, failed: true });
          latest.current.onVisual(topic, null, true);
        }
        adapter?.sendToolResult({ id: call.id, name: call.name, output: { error: String(e) } });
      } finally {
        pending.current--;
        void save();
      }
    },
    [addActivity, replaceActivity, save],
  );

  const stop = useCallback(async () => {
    const p = parts.current;
    parts.current = null;
    if (!p) return;
    p.mic.stop();
    p.adapter.close();
    p.player.close();
    setStatus("idle");
    setLevel(0);
    setSpeaking(false);
    await save(true);
    lastSave.current = 0;
  }, [save]);

  const start = useCallback(async () => {
    if (parts.current) return;
    setError(null);
    setStatus("connecting");
    const player = new Player();
    const mic = new Mic();
    try {
      await player.resume();
      const setup = await api.startVoice(session.id);
      const adapter = new GeminiLiveAdapter(setup);
      adapter.onAudio((pcm, rate) => player.play(pcm, rate));
      adapter.onInterrupted(() => player.interrupt());
      adapter.onTranscript((e) => {
        if (e.text) append(e.role === "user" ? "user" : "assistant", e.text);
        if (e.final) {
          turnDone.current = true;
          void save();
        }
      });
      adapter.onToolCall((call) => void runTool(call));
      adapter.onClose((reason) => {
        if (parts.current?.adapter === adapter) {
          setError(reason === "closed" ? null : reason);
          void stop();
        }
      });
      await adapter.connect({ systemPrompt: setup.systemPrompt, tools: setup.tools });
      parts.current = { adapter, mic, player };
      lastSave.current = performance.now();
      await mic.start((pcm) => adapter.sendAudio(pcm));
      setStatus("live");
    } catch (e) {
      mic.stop();
      player.close();
      parts.current?.adapter.close();
      parts.current = null;
      setStatus("idle");
      const message = e instanceof Error ? e.message : String(e);
      setError(e instanceof DOMException && e.name === "NotAllowedError" ? "mic_denied" : message);
    }
  }, [session.id, append, save, runTool, stop]);

  /** Typed text while talking goes into the same voice conversation. */
  const sendText = useCallback(
    (text: string) => {
      const adapter = parts.current?.adapter;
      if (!adapter) return false;
      append("user", text);
      adapter.sendText(text);
      return true;
    },
    [append],
  );

  // Meter: the louder of microphone and tutor, about ten times a second.
  useEffect(() => {
    if (status !== "live") return;
    const timer = setInterval(() => {
      const p = parts.current;
      if (!p) return;
      setSpeaking(p.player.speaking);
      setLevel(Math.max(p.mic.level, p.player.level()));
    }, 100);
    return () => clearInterval(timer);
  }, [status]);

  // Leaving the session ends the call.
  useEffect(
    () => () => {
      void stop();
    },
    [stop],
  );

  return { status, error, turns, level, speaking, start, stop, sendText };
}
