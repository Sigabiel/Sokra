import "../../../docs/design-system/tokens.css";
import "../../../docs/design-system/components.css";
import "katex/dist/katex.min.css";
import "./styles.css";

import type { ServerConfig, Visual } from "../shared.ts";
import { applyI18n, locale, t } from "./i18n/index.ts";
import type { TranscriptEvent, VoiceAdapter } from "./voice/adapter.ts";
import { GeminiLiveAdapter } from "./voice/gemini-live.ts";
import { MockVoiceAdapter } from "./voice/mock.ts";
import { ToolRegistry } from "./tools/registry.ts";
import { visualizeTool, type VisualizeArgs } from "./tools/visualize.ts";
import { renderVisual } from "./visuals/render.ts";
import { Mic } from "./audio/mic.ts";
import { Player } from "./audio/player.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const LANGUAGE_NAMES: Record<string, string> = { en: "English", de: "German" };

function systemPrompt(): string {
  return `You are a patient tutor in a learning app. The learner talks to you by voice.
Explain concepts in short spoken sentences, check understanding, and build on what the learner says.

The learner's screen can show visuals. Call the visualize tool whenever a picture, plot, diagram,
process or formula would help, ideally right as you start explaining that part. Describe exactly what
to draw (elements, labels, values). Do not wait for the visual: keep talking, it appears after a few
seconds. Refer to it naturally once it is there ("on the left you see..."). Make a new visual when the
explanation moves to a new idea; do not redraw the same thing.

Speak ${LANGUAGE_NAMES[locale] ?? "English"} unless the learner speaks another language.
No exclamation marks, no praise theater. Keep turns short so the learner can interrupt.`;
}

// ---------- state ----------
let config: ServerConfig;
let voice: VoiceAdapter | undefined;
const mic = new Mic();
let player: Player | undefined;
let micLevel = 0;
const transcript: { role: "user" | "model"; text: string; el: HTMLElement }[] = [];
let openLine: (typeof transcript)[number] | undefined;
const visuals: Visual[] = [];

// ---------- transcript ----------
function addTranscript(e: TranscriptEvent) {
  if (e.text) {
    if (!openLine || openLine.role !== e.role) {
      const el = document.createElement("p");
      el.className = `line ${e.role}`;
      el.innerHTML = `<b>${t(e.role === "user" ? "transcript.you" : "transcript.tutor")}</b><span></span>`;
      $("transcript").append(el);
      openLine = { role: e.role, text: "", el };
      transcript.push(openLine);
    }
    openLine.text += e.text;
    openLine.el.querySelector("span")!.textContent = openLine.text;
    $("transcript").scrollTop = $("transcript").scrollHeight;
  }
  if (e.final) openLine = undefined;
}

const recentTranscript = () => transcript.slice(-8).map((l) => `${l.role}: ${l.text.trim()}`);

// ---------- visuals ----------
function showPending(args: VisualizeArgs) {
  const card = $("current");
  card.classList.add("is-pending");
  let p = card.querySelector<HTMLElement>(".pending");
  if (!p) {
    p = document.createElement("div");
    p.className = "pending";
    card.append(p);
  }
  p.textContent = t("stage.pending", { topic: args.topic });
}

async function showVisual(v: Visual) {
  const card = $("current");
  const prev = visuals.at(-1);
  visuals.push(v);
  card.classList.remove("is-pending");
  card.innerHTML = `
    <header class="visual-head"><h2></h2><span class="meta"></span></header>
    <div class="visual-body"></div>
    <p class="caption"></p>`;
  card.querySelector("h2")!.textContent = v.title;
  card.querySelector(".meta")!.textContent = t("stage.meta", {
    kind: v.kind,
    model: v.model,
    seconds: (v.ms / 1000).toFixed(1),
  });
  card.querySelector(".caption")!.textContent = v.caption;
  try {
    await renderVisual(card.querySelector(".visual-body")!, v);
  } catch (err) {
    card.querySelector(".visual-body")!.innerHTML = `<pre class="render-error"></pre>`;
    card.querySelector(".render-error")!.textContent = `${err}\n\n${v.code}`;
  }
  if (prev) addThumb(prev);
}

async function addThumb(v: Visual) {
  $("history-wrap").hidden = false;
  const b = document.createElement("button");
  b.className = "thumb";
  b.type = "button";
  b.innerHTML = `<div class="thumb-body"></div><span></span>`;
  b.querySelector("span")!.textContent = v.title;
  b.onclick = () => {
    const i = visuals.indexOf(v);
    visuals.splice(i, 1);
    b.remove();
    void showVisual(v);
  };
  $("history").prepend(b);
  await renderVisual(b.querySelector(".thumb-body")!, { ...v, id: `${v.id}-t${Date.now()}` }).catch(() => {});
}

// ---------- tool log ----------
const registry = new ToolRegistry();
registry.register(
  visualizeTool({
    locale,
    recentTranscript,
    onPending: (_id, args) => showPending(args),
    onVisual: (_id, v) => void showVisual(v),
  }),
);
registry.onEvent((e) => {
  let li = document.querySelector<HTMLElement>(`[data-call="${e.call.id}"]`);
  if (!li) {
    li = document.createElement("li");
    li.dataset.call = e.call.id;
    li.innerHTML = `<code></code><span class="status"></span><small></small>`;
    li.querySelector("code")!.textContent = e.call.name;
    li.querySelector("small")!.textContent = JSON.stringify(e.call.args);
    $("tool-log").prepend(li);
  }
  const s = li.querySelector(".status")!;
  li.className = e.type;
  s.textContent =
    e.type === "start" ? t("tools.running") : e.type === "done" ? t("tools.done", { ms: Math.round(e.ms) }) : t("tools.error", { error: e.error });
});

// ---------- voice ----------
function setStatus(status: string, hint = "") {
  $("voice-status").textContent = status;
  $("voice-hint").textContent = hint;
}

async function start() {
  if (voice) return;
  player = new Player();
  await player.resume();
  setStatus(t("voice.connecting"));
  $("voicebar").classList.add("is-live");
  $("mic").classList.add("is-mic");
  $("end").hidden = false;

  voice =
    config.mode === "mock"
      ? new MockVoiceAdapter()
      : new GeminiLiveAdapter(config.liveModel, async () => {
          const r = await fetch("/api/live-token", { method: "POST" });
          if (!r.ok) throw new Error((await r.json()).error);
          return (await r.json()) as { token: string; apiVersion: string };
        });

  voice.onAudio((pcm, rate) => player?.play(pcm, rate));
  voice.onInterrupted(() => player?.interrupt());
  voice.onTranscript(addTranscript);
  voice.onClose((reason) => {
    stop();
    setStatus(t("voice.closed", { reason }));
  });
  registry.attach(voice);

  try {
    await voice.connect({ systemPrompt: systemPrompt(), tools: registry.specs(), locale });
  } catch (err) {
    stop();
    setStatus(t("error.connect", { error: String(err) }));
    return;
  }

  if (config.mode === "live") {
    try {
      await mic.start((pcm, level) => {
        micLevel = level;
        voice?.sendAudio(pcm);
      });
    } catch (err) {
      setStatus(t("error.mic", { error: String(err) }));
      return;
    }
  }
  setStatus(t("voice.listening"), voice.provider);
}

function stop() {
  const v = voice;
  voice = undefined;
  mic.stop();
  player?.interrupt();
  v?.close();
  $("voicebar").classList.remove("is-live");
  $("mic").classList.remove("is-mic");
  $("end").hidden = true;
  setStatus(t("voice.idle"), t("voice.idleHint"));
}

// level meter
const bars = [...$("wave").querySelectorAll("i")];
function animate() {
  const speaking = player?.speaking ?? false;
  const level = voice ? (speaking ? player!.readLevel() : micLevel) : 0;
  bars.forEach((b, i) => {
    const h = 4 + level * 20 * (0.5 + 0.5 * Math.sin(performance.now() / 120 + i * 1.3));
    b.style.height = `${Math.min(24, h)}px`;
  });
  if (voice && $("voice-status").textContent !== t("voice.connecting")) {
    $("voice-status").textContent = t(speaking ? "voice.speaking" : "voice.listening");
  }
  micLevel *= 0.92;
  requestAnimationFrame(animate);
}

// ---------- boot ----------
async function boot() {
  applyI18n();
  $("mic").setAttribute("aria-label", t("voice.start"));
  config = await (await fetch("/api/config")).json();
  $("mode").textContent = t(config.mode === "mock" ? "mode.mock" : "mode.live");
  $("mode").classList.toggle("is-mock", config.mode === "mock");
  $("voice-model").textContent = config.liveModel;
  $("visual-model").textContent = config.visualModel;
  setStatus(t("voice.idle"), t("voice.idleHint"));

  $("mic").onclick = () => (voice ? stop() : void start());
  $("end").onclick = stop;
  $("ask").onsubmit = async (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>("ask-input");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    await start();
    if (config.mode === "live") addTranscript({ role: "user", text, final: true });
    voice?.sendText(text);
  };
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && document.activeElement === document.body) {
      e.preventDefault();
      voice ? stop() : void start();
    }
  });
  requestAnimationFrame(animate);
}

void boot();
