# PoC: voice to visuals

You talk to Gemini Live. When a picture helps, the voice model calls the `visualize` tool; a separate text model writes a small **interactive HTML document** (markup, CSS, vanilla JS), and the page shows it in a sandboxed iframe while the conversation goes on.

![Mock mode](docs/screenshot-mock.png)

## Why a separate graphics model

The voice model decides *when* and *what* to show; a text model decides *how* to draw it.

- Realtime speech models are tuned for talking. Writing a few KB of HTML mid-sentence costs output tokens at audio prices, adds latency and draws worse than a text model (same reasoning as `ask_knowledge` in `docs/architecture.md`).
- `visualize` is declared **non-blocking**, so Gemini keeps talking while the picture is made. The result goes back with scheduling `SILENT`: the model knows the visual is on screen without being cut off.
- The graphics model runs through the AI SDK, so it can be swapped per env var (Gemini Flash-Lite by default; Claude, Ollama and any OpenAI-compatible endpoint work too) and compared.
- HTML is the format a coding model writes best, and it buys real interaction for free: sliders that change a learning rate, buttons that step an algorithm, hover states, animation. The document is untrusted, so it runs isolated — see below.

## Isolation

The generated document is untrusted code that includes scripts. It runs in an `<iframe sandbox="allow-scripts">` without `allow-same-origin`, so it gets an opaque origin: no access to the parent page, cookies or storage, no top navigation, no popups. A CSP injected into `<head>` blocks every network request (`default-src 'none'`, inline CSS/JS only, `data:` images), so nothing can phone home.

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
| Sandboxed iframe rendering (CSP injection) | `src/visuals/render.ts` |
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
| `VISUAL_MODEL` | `google:gemini-3.1-flash-lite` | `<provider>:<model>`, comma-separated fallback list. Providers: `google`, `anthropic`, `ollama`, `openai-compatible` |
| `VISUAL_TIMEOUT_MS` | per provider | Abort one model attempt after this long: Google 25 s, Anthropic 60 s, Ollama/OpenAI-compatible 90 s |
| `VISUAL_REASONING` | `none` for `ollama` | `reasoning_effort` for the graphics model. Reasoning models think 20k–70k tokens (45–115 s per picture); `none` brings that to a few seconds. `off` omits the field |
| `OLLAMA_API_KEY` | | API key for Ollama Cloud (`ollama` provider) |
| `OLLAMA_BASE_URL` | `https://ollama.com/v1` | Point at `http://localhost:11434/v1` for a local Ollama |
| `OPENAI_COMPATIBLE_BASE_URL` / `_API_KEY` | | Any OpenAI-style endpoint for the `openai-compatible` provider |
| `LIVE_API_VERSION` | `v1alpha` | SDK 3.8 supports ephemeral tokens on v1alpha only |

## Swapping the graphics model

Only the graphics model is pluggable; the voice stays on Gemini Live because it needs realtime audio. Every text provider goes through the AI SDK, and `VISUAL_MODEL` picks one per attempt (fallbacks separated by commas):

```bash
# Ollama Cloud (key from ollama.com/settings/keys)
OLLAMA_API_KEY=...
VISUAL_MODEL=ollama:deepseek-v4.1-flash:1017,google:gemini-3.1-flash-lite

# Local Ollama
OLLAMA_BASE_URL=http://localhost:11434/v1
VISUAL_MODEL=ollama:qwen3-coder

# Claude
VISUAL_MODEL=anthropic:claude-sonnet-5-5

# Anything OpenAI-compatible (OpenRouter, LM Studio, vLLM, OpenAI)
OPENAI_COMPATIBLE_BASE_URL=https://api.openai.com/v1
OPENAI_COMPATIBLE_API_KEY=...
VISUAL_MODEL=openai-compatible:gpt-5-mini
```

Models without native structured outputs get the JSON contract in the prompt and the reply is parsed tolerantly (`json` fences and surrounding prose are stripped), because several providers ignore `response_format`. Reasoning models are called with `reasoning_effort: none` by default: without it they spend 20k–70k thinking tokens and take 45–115 s per picture. The visual's header shows which model actually drew it, which makes A/B comparisons easy.

## Status

- Mock mode tested in Chromium: interactive HTML rendered in the sandboxed iframe, slider and buttons work, no console errors.
- Live mode tested with a real key: voice, transcripts and the `visualize` tool call work; visuals verified against Ollama Cloud (`deepseek-v4.1-flash:1017`, ~5–9 s per interactive document with reasoning off) and Gemini Flash-Lite. Things still worth tuning: how often the model calls `visualize` unprompted, and the system prompt in `src/main.ts` plus the tool description.

## What to measure

- Time from the `visualize` call to the visual (shown in the visual's header and the tool log).
- How often the model calls the tool unprompted, and whether it talks about the visual after it appears.
- Whether the generated document actually fills the frame and its controls work across models.
- Graphics model comparison: Gemini Flash-Lite vs. Claude vs. Ollama Cloud on the same requests.
