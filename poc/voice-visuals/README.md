# PoC: voice to visuals

You talk to Gemini Live. When a picture helps, the voice model calls the `visualize` tool; a separate text model draws an SVG, a Mermaid diagram or a KaTeX formula, and the page shows it while the conversation goes on.

![Mock mode](docs/screenshot-mock.png)

## Why a separate graphics model

The voice model decides *when* and *what* to show; a text model decides *how* to draw it.

- Realtime speech models are tuned for talking. Writing 2 to 5 KB of SVG mid-sentence costs output tokens at audio prices, adds latency and draws worse than a text model (same reasoning as `ask_knowledge` in `docs/architecture.md`).
- `visualize` is declared **non-blocking**, so Gemini keeps talking while the picture is made. The result goes back with scheduling `SILENT`: the model knows the visual is on screen without being cut off.
- The graphics model runs through the AI SDK, so it can be swapped per env var (Gemini Flash by default, Claude as an alternative) and compared.
- Output formats are text the model writes well: SVG (sanitized with DOMPurify), Mermaid (strict mode) and LaTeX (KaTeX). Interactive simulations stay with the pre-generated visuals from the architecture; this PoC covers quick sketches during a conversation.

## Flow

```
mic ─16 kHz PCM─▶ VoiceAdapter (Gemini Live) ─toolCall─▶ ToolRegistry ─▶ visualize
                         ▲                                                   │ POST /api/visualize
                         └──── sendToolResult (SILENT) ◀── Visual ◀── graphics model (AI SDK, server)
```

| Part | File |
| --- | --- |
| Voice adapter interface (`connect`, `sendAudio`, `onAudio`, `onToolCall`, `sendToolResult`, `close`) | `src/voice/adapter.ts` |
| Gemini Live implementation (ephemeral token, audio, transcripts, non-blocking tools) | `src/voice/gemini-live.ts` |
| Mock implementation (typed text, no key) | `src/voice/mock.ts` |
| Tool-call adapter: binds provider-neutral tools to any voice adapter | `src/tools/registry.ts` |
| `visualize` tool | `src/tools/visualize.ts` |
| Graphics model prompt and provider switch | `server/visualModel.ts` |
| Rendering (SVG, Mermaid, KaTeX) | `src/visuals/render.ts` |
| UI strings (`en`, `de`) | `src/i18n/` |

API keys stay on the local server. The browser gets a one-time Live API token (30 minutes) from `/api/live-token`.

## Run

```bash
cd poc/voice-visuals
npm install
cp .env.example .env    # add GEMINI_API_KEY
npm run dev             # http://localhost:5173, ?lang=de for German
```

Without `GEMINI_API_KEY` the app runs in mock mode: type into the field, every sentence triggers a canned visual. That checks the UI and the tool path without network calls.

In live mode: click the microphone (or press Space), allow the microphone and ask something like "Explain gradient descent and show me what happens with a large learning rate". You can also type.

| Variable | Default | |
| --- | --- | --- |
| `GEMINI_API_KEY` | | Needed for live mode |
| `LIVE_MODEL` | `gemini-4-live` | Fallback `gemini-3.8-live` |
| `VISUAL_MODEL` | `google:gemini-3.8-flash` | e.g. `anthropic:claude-sonnet-5-5` (needs `ANTHROPIC_API_KEY`) |
| `LIVE_API_VERSION` | `v1alpha` | SDK 3.8 supports ephemeral tokens on v1alpha only |

## Status

- Mock mode tested in Chromium (en and de): tool calls, all three visual kinds, history, no console errors.
- Live mode is built against the current docs and SDK (`@google/genai` 3.8) but **not yet tested with a real key**. Things to watch on the first run: the token API version, the audio output sample rate, and whether the model calls `visualize` often enough (tune the system prompt in `src/main.ts` and the tool description).

## What to measure

- Time from the `visualize` call to the picture (shown in the visual's header and the tool log).
- How often the model calls the tool unprompted, and whether it talks about the picture after it appears.
- Graphics model comparison: Gemini Flash vs. Claude on the same requests.
