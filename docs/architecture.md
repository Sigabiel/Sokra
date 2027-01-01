# Sokra – Architecture

As of December 9, 2026 · Ben

## Goal and principles

Sokra is a local app in which you talk to an AI about study material, by voice or text. While it talks, the AI shows on screen what it is talking about, and it turns the conversations into flashcards that it quizzes you on later.

- **Local first:** The app runs on the learner’s computer. Documents, indexes, cards and learning history are stored locally. Cloud sync comes later, but the data model is already prepared for it.
- **Bring your own provider (BYO):** You connect your own AI providers, as in opencode, including local models via Ollama or LM Studio.
- **Voice everywhere:** Voice mode can be started from any session and takes over its context.
- **Make content visible:** The agent opens sources, highlights passages and drives interactive visualizations while it speaks.
- **Lean context:** The session contains only what is relevant right now. Everything else the model fetches by tool from a knowledge base, so the context does not rot (context rot).
- **The human confirms changes:** Write actions by the AI appear as a proposal with before/after and are only applied after confirmation.
- **Nothing is off limits at first:** In the first phase there are no hard restrictions on providers or features.
- **Internationalized from the start:** English is the source language of code, docs and interface. The interface is localized through message catalogs; German is the first additional locale (see [Internationalization](#internationalization-i18n)).

## System overview and stack

The app consists of four local parts. Only the core talks to AI providers; data and indexes never leave the computer.

```mermaid
flowchart LR
  subgraph App["Local app (web app served locally; Tauri shell later)"]
    direction TB
    UI["<b>Interface</b><br/>Learning Hub, sessions with text and voice, review queue<br/>Visuals in a sandboxed iframe (MCP Apps bridge)"]
    Core["<b>Core (TypeScript)</b><br/>Provider abstraction (AI SDK) and voice adapters<br/>Tools, background agent, FSRS, i18n<br/>Code mode sandbox (Deno or QuickJS)"]
    Worker["<b>Worker (Python)</b><br/>Ingestion: parser, figures<br/>Formulas, local embeddings"]
    Store["<b>Storage</b><br/>SQLite + FTS5 + sqlite-vec<br/>Blob folder (by hash)"]
    UI <-->|"Tool calls, events"| Core
    Core -->|Jobs| Worker
    Core <-->|"Read, write"| Store
    Worker --> Store
  end
  Provider["<b>AI providers</b><br/>Cloud APIs via key<br/>Gemini, OpenAI, …<br/>Ollama, LM Studio"]
  Sync["<b>Cloud sync</b><br/>later, optional<br/>Source data + blobs"]
  Core <-->|API| Provider
  Store <-.->|Sync| Sync
  style Core stroke-width:2px
  style Sync stroke-dasharray: 5 4
```

*Everything runs locally; only model calls leave the computer.*

The core is the hub: it serves the interface, hands ingestion jobs to the worker, reads and writes storage and calls all models, including the vision models used for ingestion.

| Part | Technology | Rationale |
| --- | --- | --- |
| Shell and interface | Local web app first (React + Vite, shadcn/ui), Tauri shell later; no Electron. Installed with a one-line script (`sokra` command) or as one Docker image; the server serves the built app and the API on one port, see [deployment.md](deployment.md) | Fastest path to a usable app; the same setup on laptops and servers; the same UI and Node server can be wrapped by Tauri later |
| Core | TypeScript, Node server (Hono) | One language for providers, tools, sandbox and interface; keeps API keys out of the browser |
| Worker | Python sidecar | Parsers like Marker and ML tooling exist mainly in Python |
| Storage | SQLite via Prisma, FTS5 and sqlite-vec through raw SQL, blob folder | One file, no server; hybrid search (full text + vectors) built in |

## Providers and models

Text and vision models run through a shared provider abstraction, voice through dedicated adapters, embeddings always locally.

| Area | Solution | Rationale |
| --- | --- | --- |
| Text and vision | Vercel AI SDK (as in opencode) | All major providers plus Ollama and LM Studio, unified tool calling |
| Voice (realtime) | Own adapters for Gemini Live and OpenAI Realtime/Live | The realtime APIs differ a lot; there is no shared library |
| Voice (fallback) | Cascade adapter: Whisper + any LLM + TTS | Works with every provider and fully locally; tool calls go through the text model |
| Embeddings | Small multilingual model, locally via ONNX | Independent of the chat provider; otherwise every provider switch means re-indexing everything |
| API keys | Stored by the local server in the user data folder, never sent to the browser; OS keychain once the Tauri shell exists | No keys in the repo or in the browser |

The voice adapter has a narrow interface: `connect`, `sendAudio`, `onAudio`, `onToolCall`, `sendToolResult`, `close`. The rest of the app knows only this interface.

**Reasoning is off for the jobs that answer in JSON** (slide structure, concept extraction, page transcription). A `maxOutputTokens` limit caps reasoning and answer together, and a thinking model that is free to think uses all of it: on the CG deck, DeepSeek on Ollama Cloud spent the whole 8,000-token budget on hidden reasoning and returned an empty answer, which extraction reported as an unusable answer. The shared call in `ai/run.ts` therefore passes `reasoning: "none"` by default; the setting is per call, so a future job that benefits from thinking can ask for it. Claude models that always think (Opus 5.5 and 5.6, Sonnet 5.6, Fable) reject a request that turns it off; they get the lowest effort and extra room for the thinking instead.

**State of tool calling in speech models (December 2026):** The paid realtime models (GPT-Realtime, GPT-Live, Gemini Live, Grok Voice) support function calling reliably. Among open models, NVIDIA VoiceChat 11B can call tools but needs an 80 GB GPU; Moshi and PersonaPlex cannot. The recommended start is Gemini Live: it is the cheapest (about $0.013 per conversation minute) and speaks German well.

## Voice mode

Voice is not a separate area but a channel of every session: a button or hotkey starts it, and the model joins with the session’s context.

**Activation**

1. Every session stores its state: topic, open content, current section, conversation history.
2. On start, the core builds the system prompt from it: the module’s table of contents, the current section, the list of concepts in it (names and IDs) and a summary of the conversation so far.
3. The voice adapter connects to the selected provider and registers the tools of the current mode.
4. Text and voice write to the same transcript. You can switch between them at any time.

**Current state (M8):** A microphone button in the chat starts voice mode in the running session. The server checks the voice model chosen in Settings (Gemini Live only for now) and returns a short-lived single-use token (the API key stays on the server), the tutor's system prompt plus voice rules and the transcript so far, and the tutor's tools as JSON Schema (`visualize` non-blocking). The browser connects to Gemini Live directly (`apps/web/src/voice/`: adapter interface, Gemini Live adapter, 16 kHz mic worklet, gapless player). Tool calls go to the server, which runs the same tools as a text turn; page tools run in order, visuals in parallel. Finished turns (input and output transcription plus activity) are saved into the same transcript with channel *voice*, together with the connected time since the last save as voice cost. Typed text during a call goes into the voice conversation. Ending the call and typing again continues the same session in text.

**Screen sync via frontend tools**

These tools only drive the interface and return immediately, so no pause in speech occurs:

| Tool | Effect |
| --- | --- |
| `show_content(doc_id, section_id)` | Open a section and scroll to it |
| `show_source(doc, page, bbox)` | Show the original PDF page and highlight the region |
| `highlight(section_id, text_span)` | Highlight the passage currently being discussed |
| `show_visual(id)` | Open an interactive visual |
| `goto_step`, `set_param`, `highlight(anchor)`, `play`, `pause` | Drive a visual (see Visualizations) |
| `get_state()` | Read what the user changed in the visual |
| `ask_knowledge(question)` | Delegate to the background agent (see Code mode) |

**Long sessions:** Older turns are regularly condensed into a summary. This keeps the context lean and lowers costs with realtime APIs, because otherwise every turn re-reads the whole history. How it works today: *Session context and compaction* below.

## Raw material and ingestion

Raw material (mostly PDFs and slides) is fully indexed, including formulas and figures. It is the source that concepts, cards and visuals point back to.

**Upload:** Through the chat or the raw material area in the Learning Hub. Both paths land in the same ingestion queue, which runs in the background and shows its status in the hub (e.g. “processed, 3 formulas to review”).

**Pipeline**

1. **Render pages:** Every page is stored as an image.
2. **Parse layout:** Text-heavy documents go through a layout parser (Marker; alternative MinerU, note AGPL-3). Result: text, tables, formulas as LaTeX and figures, each with a bounding box.
3. **Slides via vision model:** Slide decks go page by page as images to a vision model (“transcribe and explain, formulas as LaTeX”). With little text and many images this is more reliable than a parser. The method is chosen per document.
4. **Figures:** Every figure is cropped and stored. A vision model describes it (axes, message, concept shown) and, where possible, extracts structure (data points, nodes, edges) so it can later be rebuilt interactively.
5. **Check formulas:** Detected formulas are rendered with KaTeX and compared against the original crop by a vision model. Differences go to the review queue.
6. **Build sections:** The elements are assembled into sections with stable IDs.
7. **Further processing:** Extract and match concepts (knowledge base), compute embeddings, pre-generate visuals.

**Without a GPU:** Marker works best with a GPU. Without one, the worker sends the page images to the vision model of the connected provider or to a local model such as Qwen-VL.

**Current state (M5):** The core does steps 1, 3 and 6 itself, in TypeScript and without the Python worker. pdf.js extracts the text per page and renders each page to a PNG (`@napi-rs/canvas`). A document counts as slides when most pages are landscape or carry little text; slides and near-empty pages go to the model chosen for “Vision (ingestion)”, if any. Sections come from the PDF bookmarks, else from numbered headings, else one per slide or per five pages, and are linked to the module outline by content: the background model (else the chat model) gets the numbered outline with its terms and each section's title, slide titles and first words, and picks the chapter that covers it, whatever the wording or language. Without a model, when the call fails, or for sections the answer leaves out, number and title words decide. When the outline gains chapters after the upload, sections that are still unlinked are linked in the background once the outline has been quiet for ten seconds (`SectionLinker`), so the order of uploading and adding chapters does not matter; existing links are kept. Slide decks get two levels: the background model (or the chat model) groups consecutive slides into topics, guided by the module outline; without a model, slide series sharing a title prefix are grouped. Sections that only frame the material (title slide, learning outcomes, recap, reading list, acknowledgements) get the role *frame*: searchable, never linked, never turned into concepts. Sections are sources, not concepts: concept extraction reads the content sections of a chapter and proposes concepts for the learner to confirm. **Concept extraction (M5b):** on request per module, the background model (else the chat model) reads each outline chapter's linked content sections, with the lecture's learning outcomes as a hint, the chapter's existing terms, known concepts and earlier rejected proposals. Each proposal becomes a *suggested* term without a goal in that chapter, linked to a concept (reused when name or alias matches) with a module context (definition in context, notation, source sections) and `SectionMention` rows. Setting a goal or renaming makes it the learner's own; dismissing it keeps it as rejected so it is not proposed again, until restored from the dismissed list. Names and definitions are written in the agent language (Settings: like the app, like the material, or fixed). Logged as ingestion cost. Answers are read leniently, because a chapter is a large JSON answer from a model that tends to slip: text is cut to the length the database and UI expect instead of discarding the chapter, a blank or duplicate name drops only that concept, and a LaTeX command the model left unescaped (`\omega` instead of `\\omega`) is repaired instead of losing the answer. Search is SQLite FTS5 over section titles and text. Layout parsing with Marker, figures and formula checks come later with the worker.

**At query time: find by text, show the image.** Search runs over text, LaTeX and figure descriptions. If the hit is visual, the model gets the actual image crop in its context. Optionally, page-image embeddings (ColPali/ColQwen approach) are added to find purely visual pages too.

**Current state (material table):** Raw material, and the Material tab of a module, list documents as a table, one line each. The browser holds the whole list and filters it itself (name and site, files or web pages, module, site, state); filters, order, page (25 documents each) and the open document are part of the address in the Raw material view. Opening a document keeps the scroll position (`resetScroll: false`, `useKeepInPlace`), and Back restores it (`scrollRestoration` on the router). The search field filters names, and hits inside the documents (`/api/search`) are offered as passages. `POST /api/documents/bulk` moves, re-indexes or deletes several documents. Moving drops the links into the old module's outline, and `SectionLinker` links the sections to the new one. Re-indexing keeps the ID of every section that comes back with the same title on the same page (`SectionIds`), because concepts, chapters and cards cite sections by ID. `POST /api/documents/:id/refetch` loads a web page again and replaces the saved copy.

**Current state (M6, text sessions):** A session belongs to a module and optionally to an outline chapter (started from the chapter's Learn button or the Sessions view). Each turn streams as NDJSON from the chat model. The system prompt holds the numbered module outline with the current chapter marked, the chapter's terms with their learning goals, and the content sections linked to the chapter (id, title, document, page); the material itself is fetched by tool. Tools: `search_material` (FTS5, falling back to any-word matching), `read_section` (a section's text with its subsections), `show_source` (opens a section or a document page in the source panel) and `highlight` (marks a quote on the shown page; rectangles come from the pdf.js text layer). Tools run one after another so a highlight lands on the page just opened. In the web app a sent message shows at once, before the server has stored it. The answer is evened out by `TextPacer` (`apps/web/src/lib/textPacer.ts`), since providers send uneven chunks, and new words fade in; formulas wait until they are closed (`components/streamingMarkdown.ts`). Transcript and tool calls are stored per message and replayed on the next turn (what the tutor carries exactly: *Session context and compaction* below), without Claude's thinking of earlier turns: Claude rejects thinking once anything before it changed, and compacting and the system prompt do change it; the last shown source is restored when the session is reopened. Usage is logged as chat cost. Chat commands: `/btw` asks a side question in a panel over the chat (read-only tools, the main conversation as context, not stored, never changes the shown page); `/fork` copies the session with its transcript and continues in the copy. A tutor answer can be rewound to (later messages are soft-deleted) or forked from; editing a learner message replaces it and everything below.

**Session context and compaction:** Models get less reliable long before their window is full, so the tutor works with a budget of 50,000 tokens (60 % of the window for models smaller than that; `sessions/budget.ts`). `SessionDetail.context` says what the next message would carry, split into material (tool results), summary, conversation and instructions, plus model, model limit (from the models.dev catalog), tokens of the last answer, cost and the last compaction. There is no tokenizer: characters are converted with the ratio measured on the last answer (`parts.usage`), so the numbers are estimates. Cost per session comes from `UsageLog.sessionId`; older calls have none, and the details then say since when the cost counts.

- *Compacting* (`POST /api/sessions/:id/compact`, `sessions/context.ts`): the background model (else the chat model) turns the conversation into JSON: understood, still shaky, open question, and notes for the tutor only. The result is stored on the message it follows (`parts.compaction`), so rewinding behind it undoes it, forks take it along and it needs no sync rules of its own. Nothing is deleted.
- *What is replayed* (`sessions/history.ts`): the summary as part of the system prompt, the last six or so messages before it as plain text, and everything after it in full. Text turns, voice and side questions all use this. Card proposals still read the whole transcript. If compacting fails for long, the oldest messages are left out at twice the budget.
- *When:* on request (button, `/compact`) or on its own: after an answer the web app compacts once the budget is used up. It has to be worth it: at least 2,000 tokens of material read, or more than the six messages that stay verbatim anyway. Voice turns count too, but compacting waits for the next text answer.
- *In the chat* (`views/sessions/SessionDetails.tsx`): a ring with the percentage next to the input modes opens the session details (a bottom sheet on phones). A watched compaction plays in the panel first, which then folds into the ring, and the summary unfolds in the chat as a card. Mockup: `docs/mockups/Context.html`.

## Knowledge base

Every concept exists exactly once and has its own form per module. The model queries the knowledge base by tool instead of loading other modules into the session.

**Data model**

```
Concept            id, name, aliases[], short_definition (context-free)
ConceptContext     concept_id, module_id, definition_in_context, notation, examples, source_sections[]
ConceptRelation    from, to, type (prerequisite | is_a | related | distinct_from)
SectionMention     section_id → concept_id
Module             id, name, semester, exam_date, archived_at
ModuleOutlineNode  id, module_id, parent_id, position, title, source_section_ids[]   (the professor's structure)
ModuleTerm         outline_node_id, label, concept_id?, goal (long_term | until_exam | reference)
```

Example: “Gradient” is a concept. In Analysis it is a vector of partial derivatives, in ML the direction for gradient descent; the notation differs (∇f vs. ∂L/∂θ). Those are two `ConceptContext` entries.

**Module structure vs. your knowledge base**

Every module keeps its own outline, the way the professor structures it (chapters and sections from the lecture notes, or built by hand from the syllabus). The knowledge base stays organized the way the learner wants it. `ModuleTerm` connects the two: a term in the professor's outline (e.g. “Step size η”) points to a concept in the knowledge base (e.g. “Learning rate”), or to nothing if it is not worth a concept (e.g. a proof).

Each term also carries a learning goal, chosen per module:

| Goal | Meaning |
| --- | --- |
| Long-term | The concept lives in the knowledge base and stays scheduled after the exam |
| Until exam | Cards are scheduled until the module's exam date, then retired (not deleted) |
| Reference | No cards; the agent can still look it up and point to it |

New terms found during ingestion arrive unassigned and are shown on the module page for the learner to decide. When a module is archived, only long-term concepts keep coming back in reviews.

**Entity resolution (the hard part)**

1. Per section, a text model extracts the concepts that occur, with their local definition.
2. Candidate match via aliases and embedding similarity to existing concepts.
3. An LLM decides: same concept, new context, or new concept.
4. Uncertain cases go to the review queue. There you can merge and split concepts by voice or text.

Concepts from material in different languages (e.g. “Ableitung” in German notes and “derivative” in English slides) are matched the same way: aliases may span languages, and the multilingual embedding model puts them close together.

**Current state (Concepts view):** The Concepts view has three tabs. *List*: search over names and aliases, a module filter, and the concept with its short definition, aliases, one card per module context (definition, notation, place in the outline, sources, cards and retention) and its relations as a small graph centred on the concept. Concepts can be renamed, merged (`Concept.mergedIntoId`; contexts, outline terms, cards, mentions and relations move to the kept concept, the other name becomes an alias, old links forward) and split (one module's context becomes a concept of its own). *Graph*: all concepts laid out with a force simulation (`d3-force`, computed once), pan and zoom (`d3-zoom`); edges are the relations (requires and is-a as arrows, related grey, distinct-from red dotted), dots show the modules; a click highlights the neighbours and opens a side panel with the definitions and cards. *To review*: until embeddings exist, the match check sends the background model (else the chat model) the list of up to 400 concepts with modules and short definitions, plus name overlaps found locally as hints and the pairs already decided. It suggests pairs that are the same (also across languages) or related (prerequisite, is a, related), stored as `ConceptMatch` (pair ordered by id, so a decided pair is never suggested again; logged as ingestion cost). The learner merges, links, or rejects; rejecting a “same” suggestion adds a distinct-from relation.

**Query tools**

| Tool | Returns |
| --- | --- |
| `lookup_concept(name, module_id?)` | Short definition, version in the current module, one line per difference in other modules |
| `compare_concept(concept_id, module_a, module_b)` | Side-by-side of two contexts |
| `related_concepts(concept_id, type?)` | Related concepts, e.g. prerequisites |

**Against context rot**

- Only the module’s table of contents, the current section and that section’s concept list stay in the context permanently (a few hundred tokens).
- Tool responses are short and have a hard upper limit.
- Search is hybrid (full text + vectors), because pure vector search often misses on technical terms and notation.

**Current state (semantic search):** Off by default; Settings → Semantic search downloads the model once (about 310 MB) into `<data>/models`. The model is EmbeddingGemma 300M (`onnx-community/embeddinggemma-300m-ONNX`, 8-bit, 768 dimensions, 100+ languages), run in the server process through `@huggingface/transformers` (ONNX Runtime), with its retrieval prompts for queries and documents. Vectors live in `<data>/vectors.db` (better-sqlite3 + sqlite-vec, a `vec0` table partitioned by module): a file of its own because it is derived data and Prisma never sees it; a different model or size drops it on open. Indexing is a reconcile, not a set of hooks: content sections of ready documents (chunks of about 1,200 characters at paragraph or sentence ends, title in front) and live concepts (name, aliases, short definition, up to three context definitions) are hashed and compared with what is stored; only missing or changed passages are embedded, gone ones dropped. It runs on start, after a document is indexed and, debounced, after any API change. Search (passages in the Material view and the tutor's `search_material`) fuses FTS5 and vector ranks by reciprocal rank fusion (k = 60; the any-word FTS fallback counts half), so exact notation still wins and meaning or another language finds the rest. The concept match check gets pairs close in meaning (three nearest per concept, similarity ≥ 0.62, at most 150) as extra hints. The Python worker is not needed for this.
- Prefetch: when a section is opened, the core preloads the contexts of its concepts. With voice this saves a tool round trip mid-sentence.

## Research modules (topics without lecture material)

Requested 2026-12-18: after university Ben wants to learn topics nobody lectures him on, such as DevOps. A *research module* has no professor and no slides: an interview finds out what the learner knows and wants, then a research agent builds chapters and concepts from the web. Everything after that (sessions, cards, FSRS, Concepts view) works as for any module. Mockups: `docs/mockups/Research.html` (`?s=interview`, `scope`, `progress`, `result`, `concept`).

**Decisions (Ben, 2026-12-18)**

| Question | Decision |
| --- | --- |
| Where knowledge comes from | Only from the web, preferably reputable sites, never from the model's own knowledge. Every chapter and concept carries its sources. |
| Duration and cost | May take long. The agent uses subagents so no single context rots. A progress view shows what each subagent is doing; a notification says when it is done. |
| Interview channel | Text or dictation, like a session. Dictation is transcription only: the interview and research run on a text model, which researches better than a speech model. |
| What the learner already knows | Becomes a concept in the module, but without a card (definition card suspended, can be turned back on). |
| Learning the module | Not all cards at once: lectures teach chapter by chapter and unlock concepts one by one (see Lectures and unlocking concepts). |
| Scope | No graph of prerequisite modules. When the learner packs too much into one module, the agent pushes back, says it is too much and suggests a first module; the rest is named as later modules of their own. |
| Depth | The interview asks how deep it should go: overview, working knowledge, or formal (down to specs and theory). The depth steers how many concepts and how formal their definitions are. |
| Goal | Set by the learner. For now the goal is “the whole module learned”; an exam generator may come later. |
| Practice | Cards are enough for now; practice projects may come later. |
| Changing the plan | The plan stays as accepted. The agent does not rebuild it on its own. |

**Flow**

1. **New module → Research a topic.** A third structure option next to “From the material” and “Start empty”. No semester or exam date.
2. **Interview.** A chat with the interview agent (chat model). It asks what the learner already knows, what they want to be able to do, and how deep it should go; it pushes back when the scope is more than one module. While it talks, a *research brief* fills in next to the chat: topic, goal, depth, already known (concept names), in scope, later modules, and an estimate of chapters, duration and cost. The learner can edit the brief directly. “Start research” freezes it.
3. **Research run** (background job on the server, survives closing the tab, not a restart; a restart resumes from the last finished step).
   - *Plan:* the lead agent splits the brief into topics, about one per expected chapter (4–10), and writes one task per topic (questions to answer, what is out of scope, the depth).
   - *Explore:* one researcher subagent per topic, up to four at once. Each has its own fresh context with only its task, searches, reads pages and returns a short structured result: the subtopics, candidate concepts with a definition, and for every claim the source page and the supporting quote. Only that result goes back to the lead; the pages read stay out of its context.
   - *Outline:* the lead merges the results into chapters and subchapters in learning order, removes overlaps between topics (assigns each concept to one chapter) and drops what is out of scope.
   - *Concepts:* per chapter, a subagent writes the final concepts (name, short definition, definition in context, relations such as prerequisite) at the chosen depth, using only the saved sources.
   - *Check:* a verifier subagent checks every definition against its quoted sources. A claim no source supports is rewritten or dropped. Every concept must meet the source rule (see Sources); before a concept is dropped for too few sources, a source hunter looks for more.
4. **Notification.** In the app (toast, sidebar entry with progress) and as a push notification when the installable app with reminders is set up.
5. **Review the plan.** Chapters on the left, a chapter's summary, concepts and sources on the right. Per concept: *I know this*, *Remove*, or for known ones *Learn it anyway*. “Ask for changes” returns to the interview with the plan as context and runs only the affected steps again. “Create module” writes the module.

**Sources**

- **Search:** Sokra's own tools `web_search(query)` and `read_page(url)`, so every chat model can research, not only the providers with a built-in search. The search backend is chosen in Settings → Web research. First backend: Ollama's web search API (`/api/web_search`, `/api/web_fetch`, needs an ollama.com key, which an Ollama Cloud provider already has). Others (Brave Search, Tavily, a self-hosted SearXNG) fit behind the same interface. Pages are fetched by the server and reduced to their readable text.
- **Quality:** every page is classified before use. *Primary*: official documentation, standards and RFCs, specifications, university courses, peer-reviewed papers. *Reference*: established books and authors, encyclopedias, well-known engineering blogs. *Rejected*: content farms, listicles, SEO pages, pages that only repeat others without a primary source, AI-generated aggregators. The classification is a model judgement guided by a built-in domain list; the learner can always allow or block domains in Settings. Rejected pages are shown in the progress view but never cited.
- **Built-in trust list** (`apps/server/src/web/trust.ts`, added 2026-12-19 after a philosophy run kept 3 of 64 concepts because nearly every page was unrated): covers all fields, not only technology. *Primary*: standards and specifications, papers and scholarly publishers and indexes (arXiv, DOI, PubMed/NCBI, JSTOR, Springer, Cambridge, OUP, …), research institutes (Max Planck, Fraunhofer, CNRS, …), universities by suffix (`.edu`, `.ac.uk`, `.ac.at`, `.edu.au`, …), by a host label such as `uni-*`, `tu-*`, `fh-*`, `univ-*` (`philosophie.uni-muenchen.de`), or by name (ethz.ch, uzh.ch, lmu.de, …), public bodies and legal texts, official documentation. *Reference*: scholarly encyclopedias (Stanford Encyclopedia, IEP, Routledge, Britannica, PhilPapers, Spektrum, Wikipedia), dictionaries (Duden, DWDS, Wiktionary), textbooks (OpenStax, Wikibooks), science journalism and public broadcasters' knowledge sections (Deutschlandfunk, Planet Wissen, Quarks, bpb, BBC), well-known engineering authors. Everything else is *unrated*; the learner's allow and block lists beat the built-in list.
- **Credibility of unrated pages:** `judge_page` takes `credible` and `credibility` (who stands behind the page: a named expert author, a university department, an academy, a publisher). Only unrated pages can be credible; it is stored on `ResearchPage` and carried on the plan's sources (`credible`).
- **Source rule** (`enoughSources` in `research/runner.ts`), after the quotes were checked in code: a concept needs **one primary source**, or **reference sources from two different sites**, or **sources from three different sites of which at least one is a reference source or a page judged credible**. A concept that misses it is dropped with code `few_sources`, but only after the source hunt.
- **Saved copies:** a kept page becomes a `Document` of kind `web` in the module (URL, site, title, fetched date, trust level, readable text as sections). Pages change or disappear; the copy is what the concept was checked against. Because it is ordinary material, the tutor searches, reads, shows and highlights it in sessions like a PDF, and the Raw material view lists it.
- **Sources on every concept:** a concept's sources are the sections its module context points to (`ConceptContext.sourceSectionIds`, already there), now shown in the Concepts view with title, site, trust level and the quote. This works the same for lecture slides. The learner can add a source by hand (a URL, which is fetched and saved, or a section of their material).

**Data model changes**

```
Module            + kind (material | research), goal?, depth? (overview | working | formal)
Document          + kind web, url?, site?, fetchedAt?, trust? (primary | reference)
ModuleTerm        + state (not_covered | in_rotation | known), see Lectures and unlocking concepts
Card.status       + suspended (kept, not scheduled; “Learn it anyway” makes it active)
ResearchRun       id, moduleId, brief (JSON), status, phase, budget, cost, startedAt, finishedAt, error
ResearchTask      id, runId, role (lead | researcher | writer | hunter | verifier), title, status, activity, pagesRead, pagesKept, result (JSON)
ResearchPage      runId, taskId, url, title, trust, reason (for rejected pages), credible, credibility, documentId?
Interview         stored as a Session with kind interview, so the transcript and dictation reuse the session code
```

The progress view polls (or streams) `ResearchRun` with its tasks and the newest pages. Every model call is logged with purpose `research`, and the run stops at the budget set in the brief (default from Settings).

**Current state (steps 2 and 3: interview, research run, progress, notification; plan review and creating the module).**

- *Where it starts:* New module → *Research a topic* (fourth structure option; only the topic is asked) creates a `ResearchRun` in status `interview` with a `Session` of kind `interview` for the transcript (interview sessions never show in the sessions list) and opens `/research/<id>`.
- *Interview* (`apps/server/src/research/interview.ts`): one non-streamed turn per message on the *chat* model, with three tools: `update_brief` (partial update, lists replace; validated and merged on the server, `research/brief.ts`), `offer_choices` (`depth` shows the three depth cards, `scope`/`other` list options with one recommended) and `push_back` (the highlighted “That is more than one module.” note). Pushback and choices are stored in the message's `parts`; the brief is stored on the run after every turn. The learner can edit the brief (pencil in the brief panel, `PATCH /api/research/:id/brief`). The brief is complete with topic, goal, depth and at least one topic in scope. The estimate (chapters from the interview or by depth, 5–8 minutes per chapter, cost from about 160k input and 14k output tokens per chapter at the research model's price) is computed on the server; the run's budget is the learner's, else twice the estimate, at least $3.
- *Dictation:* `apps/web/src/voice/useDictation.ts` is the transcription seam. First backend: the browser's speech recognition (Web Speech API); the text lands in the input and is sent like typed text. Where the browser has none, the button is hidden. A server-side transcription model can replace it later.
- *Start* (`POST /api/research/:id/start`) needs a complete brief, web search (an Ollama Cloud key) and a model; it creates the `Module` (kind `research`, goal, depth) so kept pages can be saved as its material, and queues the run.
- *Run* (`research/runner.ts`, one `ResearchRunner` per workspace, model: *agent*, else *chat*): **plan** (lead, JSON: topics with questions and out of scope, as many as `topicCount`: about one per expected chapter from the brief, at least 4, at most 10) → **explore** (one researcher per topic, four at once; each is one `generateText` agent loop with a fresh context and the tools `web_search`, `read_page` (at most 12 pages, 10,000 characters each; the prompt asks for at least 3 kept pages from different sites before reporting, fewer when less than a quarter of the budget is left), `judge_page` (keep → `saveWebPage` into the module, returns the saved sections with ids; reject with a reason; `credible` for unrated pages) and `report` (subtopics and candidate concepts, each with `section_id` and a word-for-word quote)) → **outline** (the researchers' concepts are merged into candidates by a tolerant name match and numbered `c1`, `c2`, …; the lead sees the candidates with their ids, not the pages, and answers chapters with candidate ids and the ids it drops as out of scope; `research/match.ts` maps the answer back: by id, else by a tolerant name match (case, punctuation, umlauts, parenthetical parts, either side of a parenthesis), and every candidate still unassigned goes to the chapter it overlaps most with (its name, definition and topic against the chapter's title, summary and concepts). Only candidates named like a later module of the brief, or dropped by the lead, are left out (code `out_of_scope`); nothing is dropped for "not part of any chapter") → **concepts** (a writer per chapter, from the quotes and section excerpts only; the candidate's checked sources stay on the written concept even if the writer cites fewer) → **hunt** (a *source hunter* per chapter that has concepts missing the source rule or no concepts at all: role `hunter`, its own fresh context, shown in the progress view under "Source hunt" with its trail; it searches each concept by name on its own, reads up to 10 pages, keeps good ones with `saveWebPage` and reports quotes for those concepts, or for an empty chapter its two to five central concepts, which a writer call then words; skipped when less than an eighth of the budget is left) → **check** (the verifier, a fresh call per chapter: ok, rewrite or drop). Quotes are checked in code against the section text (Markdown and spacing ignored); a source whose quote is not there is dropped. A concept that fails the source rule after the hunt lands in `dropped` with code `few_sources`, its chapter index and the whole written concept, so the review can keep it anyway. Dropped entries carry a code (`out_of_scope`, `duplicate`, `failed_check`, `few_sources`) that the review words through i18n, and the model's own words as `reason`. Each step stores its result (researcher results on their task, the outline on the lead task, hunter results on their task, verdicts on the verifier task), so a restart continues from the last finished step (`ResearchRunner.resume` on workspace open); agents cut off start over. Stop aborts all calls (status `stopped`, resumable); the budget is checked before every call (`research/calls.ts`, every call logged with purpose `research`), a run at its budget stops with error `budget` and resumes with half of it again.
- *Plan:* the finished `ResearchPlan` (chapters, concepts with short and in-context definitions, relations, known flag and sources with section id, document, URL, site, trust and quote; plus `dropped` and `known`) is stored on the run and served by `GET /api/research/:id/plan` (with the page part of every cited section filled in).
- *Review* (step 3, `views/research/ReviewScreen.tsx`): a finished run whose plan is not applied opens on “Review the plan” (mockup `?s=result`); “Show the research” switches to the progress view. Chapters on the left (number, title, concepts · pages; menu to rename, move up/down, remove; later modules and dropped concepts with their translated reason below; concepts dropped for too few sources show their source chips and *Keep anyway*, which adds them to their chapter (or the open one, if that was removed) with a *Weakly sourced* badge), the chapter's summary, source chips and concepts on the right. Every concept shows its short definition and source chips (opening one shows the saved copy with the quote highlighted, `WebPageView`), *I know this* / *Learn it anyway*, rename and *Remove*. Concepts the plan marks known (named in the interview) start as known; known names from the brief that no chapter covers become an extra chapter “What you already know” (no definition, no sources). Counts of chapters, concepts, source pages and known concepts sit above; the line under the title counts the same draft. The draft lives in the page until “Create module”.
- *Create module* (`POST /api/research/:id/module`, `research/apply.ts`): the request carries chapters in the learner's order and names, each concept as a reference into the stored plan (`{ chapter, concept }`, `{ dropped }` for a concept dropped with `few_sources` that the learner keeps anyway, or none, for known names without a chapter), its name and the known flag; definitions and sources always come from the stored plan. In one transaction it writes into the run's module (created again if it was deleted): a chapter per entry, with the cited sections as `ModuleOutlineNode.sourceSectionIds` (the chapter's sources) and those sections linked to the chapter; per concept a `Concept` (reused when a concept of that name or alias exists; a renamed one keeps the plan's name as alias), its `ConceptContext` (definition in context, `sourceSectionIds`, `sourceQuotes` with the quote per section, and `weaklySourced` for concepts kept anyway, shown as a *Weakly sourced* badge on the module page and in the Concepts view), section mentions, a `ModuleTerm` with goal long-term and `state` known or in rotation, the plan's relations between created concepts, and one definition card (`Card.kind` definition, front the name, back the short definition): suspended for every concept (known ones for good, the others until a lecture unlocks them; step 4). A definition card is made once per concept and module, even if it was deleted later. The run gets `appliedAt`; a second request returns the module unchanged. After that the plan never changes the module again.
- *Suspended cards* are kept but never scheduled: the review queue, due counts, the streak, concept card counts and the card editor only read `active` (and `proposed`) cards.
- *Module page* of a research module: “Researched from the web · N sources · Research and plan” under the title, a “Built by research” panel in place of concept extraction (the plan is not rebuilt; extraction is not offered), chapter sources as site chips under each chapter header, web sources of a concept as site chips that open the saved copy at the quote, and “Known · no card” on known concepts. The Concepts view shows a research concept's quote instead of the section's start and highlights it when the source opens.
- *Progress view* (`/research/<id>`, `apps/web/src/views/research/`): polls the run every 1.5 s while it is going. Phases with bars, the lead researcher with progress ring, time, cost of budget and kept/rejected counts, one card per researcher (status, current action with its page address, the trail of sites read, read/kept counts), writers and verifier below, the source feed with trust badges (rejected pages crossed out with their reason), and the note that the page can be closed.
- *Notification:* in the app only for now (no push helper exists yet): running runs appear in the sidebar's module list with a spinner and percentage; a finished run the learner has not seen shows a toast in the corner on any page (also after reopening the app, because `seenAt` is stored on the run) and “ready” in the sidebar. Opening the run or dismissing the toast marks it seen.
- *API:* `GET/POST /api/research`, `GET/DELETE /api/research/:id`, `POST …/messages`, `PATCH …/brief`, `POST …/start`, `…/stop`, `…/resume`, `…/seen`, `GET …/plan`, `POST …/module`.
- *Data (step 3):* `Card.status` + `suspended`, `Card.kind` (question | definition), `ModuleTerm.state` (not_covered | in_rotation | known, default in_rotation; research modules start not_covered since step 4), `ModuleOutlineNode.sourceSectionIds`, `ConceptContext.sourceQuotes` ({ sectionId, quote }[]), `ResearchRun.appliedAt`.
- *Data (source rule, 2026-12-19):* `ResearchRole` + `hunter`, `ResearchPhase` + `hunt` (between concepts and check), `ResearchPage.credible` and `credibility`, `ConceptContext.weaklySourced`; plan sources carry `credible`, dropped entries `code`, `reason`, and for `few_sources` `chapter` and `concept`.
- *Data:* `Module.kind` (material | research), `goal`, `depth`; `Session.kind` (study | interview); `ResearchRun` (brief, plan, status, phase, budget, cost and tokens, `seenAt`), `ResearchTask` (role, status, `activityKind` + `activity` as data the view words through i18n, pages read and kept, input, result, cost), `ResearchPage` (kept or rejected, trust, reason, saved document); usage purpose `research` (counted as text).

**Fake mode (development and e2e only).** `SOKRA_FAKE_AI=1` swaps every model for a scripted one and web search and page reading for made-up pages (`apps/server/src/ai/fake.ts`): the interview asks for the depth, pushes back and completes the brief in three turns; researchers search, read three pages per topic (a university page kept as primary, a handbook kept as unrated, a listicle rejected), and report three concepts each, cited from both kept pages; writers and the verifier answer from what they are given. Topics about philosophy, ethics, epistemology or logic behave like a real humanities run: only unrated sites (a lexicon the researcher judges credible), the second concept of each chapter cited from one site only, an outline that renames one concept, forgets another and adds an empty chapter, and source hunters that find more sites for everything except the "… pitfalls" concepts (only a listicle exists), which end up dropped for too few sources. Lectures are scripted too: the first turn opens the chapter's first source and teaches the first concept not covered with a check question ("Quick check on …"), an answer of three words or more gets `propose_unlock` with the answer as evidence and an improved definition card, a question gets a short answer that suggests /deepen, and /deepen answers with underneath, analogy, example and contrast. `SOKRA_FAKE_DELAY_MS` (default 600) slows every fake call so the progress can be watched. Without a chosen model it uses `openai-compatible:sokra-fake` (no price, so costs show $0). Never on by default; the Playwright config sets it, and the server tests use the same fakes through `withFakes`. To try the whole flow without keys:

```
SOKRA_FAKE_AI=1 SOKRA_FAKE_DELAY_MS=1500 SOKRA_DATA_DIR=/tmp/sokra-fake pnpm dev
```

Then Modules → New module → Research a topic.

### Lectures and unlocking concepts

Added 2026-12-18 (Ben): a research module must not throw all its cards at the learner at once. It is taught like one-to-one tutoring, chapter by chapter, and a concept's cards join the review rotation only once the learner has understood it. Mockups: `docs/mockups/Lecture.html` (`?s=lecture`, `prereq`, `deepen`, `module`, `limit`).

- **Lecture = a session with a teaching goal.** It is an ordinary session (same tools, source and visual panels, transcript, `/btw`, `/fork`) whose system prompt adds the chapter to teach and its concepts with their states. One lecture is meant to be one chapter; it is generated on the fly from the saved sources, with no lesson script prepared in advance. The learner can pause at any time or start a fresh session when the context feels stale; the next lecture continues with the concepts not covered yet.
- **Concept states per module:** *not covered yet*, *in rotation* (its cards are scheduled), *known* (in the module, no cards). Progress is counted per concept, never per lecture. *Learned* is not a state of its own but a measure: a concept in rotation whose cards all have an interval of 21 days or more.
- **Unlocking needs evidence.** The tutor proposes “Add X to your rotation” only after the learner showed understanding, usually by answering a check question; the proposal quotes that evidence. The learner confirms. Without evidence the tutor never unlocks, and when in doubt it asks. A concept never falls back to *not covered*; if its cards keep failing, Sokra suggests a short repeat lecture instead.
- **“I know this” during a lecture** is trusted: the concept becomes *known* without a check.
- **Cards come from the conversation.** Every concept already has a definition card, suspended until the concept is unlocked. When the tutor wants a card, it first decides whether a new card adds something the definition card does not cover, or whether the definition card should simply be improved (shown as a before/after in the same proposal).
- **Manual control:** on the module page every concept has a switch for *in rotation*, so the learner can unlock or lock any concept by hand.
- **Every module:** unlocking is on by default for research modules and, since 2026-12-27 (Ben), for modules from lecture material too. It can be turned off per module in its settings; then all accepted cards are scheduled.
- **Order and prerequisites:** the learner may start any chapter. At the start of a lecture the tutor checks the `prerequisite` relations and earlier chapters; if important ones are not covered, it shows a notice with “Start with …” and “Continue anyway”.
- **Pace:** after two lectures in a day a gentle hint, from the third on a clear recommendation to review instead (with today's unlocked concepts). The main panel then shows a forecast of due cards for the next 14 days, once with and once without this lecture, so the learner can judge the cost; the projection replays each card's FSRS schedule with expected ratings, and new cards of the lecture are estimated from its concepts (definition card plus the module's average cards per concept). Counted per day, reset at midnight.
- **`/deepen`:** like `/btw` a panel over the chat that is not part of the lecture, but with the goal of going deeper on the current concept: details, other explanations, analogies, many examples. The tutor can suggest it when the learner asks questions beyond the chosen depth. Nothing in it unlocks concepts.
- **Two progress bars per module:** *Covered* (concepts in rotation or known, of all concepts) and *Learned with cards* (learned or known, of all concepts). The module goal “whole module learned” is the second bar at 100 %.
- **Dictation mode for sessions:** besides typing and realtime voice, a session gets a third input mode: speech is recorded, transcribed and sent as text to the text model. Fast input with the text model's intelligence (also used by the research interview).

Data model additions: `ModuleTerm.state` (not_covered | in_rotation | known; replaces the `known` flag above), `ModuleTerm.unlockedAt`, `Module.unlocking` (bool), `Session.kind` (+ lecture, interview) with `Session.outlineNodeId` as the chapter to teach, and unlock proposals stored in the message activity like card proposals.

**Current state (step 4: lectures).**

- *States drive cards* (`apps/server/src/lectures/states.ts`): a concept's cards in a module are active when a term of it is in rotation, else suspended (not covered or known); only active and suspended cards move, proposals and dismissed cards stay. `setTermState` changes every term of the concept in the module, stamps `unlockedAt` when it joins the rotation and reconciles the cards; accepting a card from a *study* session covers its concept, since the learner worked on it with the tutor (`coverFromSessions`); any other accepted or hand-written card in an unlocking module stays suspended while its concept is not in rotation. A card that gets another concept or module follows the state there (`settleCards`), and terms that end up on one concept after a merge share one state (`alignStates`). "Edit cards" lists suspended cards as *paused*, with a filter, so they never disappear from view. Definition cards are made suspended for concepts not in rotation. New terms of an unlocking module (by hand or from concept extraction) start not covered.
- *Unlocking per module:* `Module.unlocking`, on for every new module (`apply.ts`, research start, `POST /api/modules`) and switched on for existing ones by data migrations (`lectures` for research, `material_unlocking` for material modules, with the rules below); `PATCH /api/modules/:id { unlocking }` from Module settings. Switching it on puts concepts not learned in Sokra yet back to not covered; concepts with a reviewed card or an accepted card from a study session stay in rotation. Off: every concept not covered goes into the rotation; known stays known.
- *Lecture* = `Session.kind lecture` with the chapter in `outlineNodeId` (`POST /api/sessions { kind: "lecture", outlineNodeId }`; `repeatTermId` makes a short repeat lecture on one concept, in its chapter part). It is a normal session (sources, visuals, /btw, /fork, voice) whose system prompt adds `LECTURE_PROMPT` and the chapter's concepts with term id, state, definition and definition card text (`lectures/lecture.ts`). Two more tools: `propose_unlock(term_id, evidence, definition_back?)` and `propose_card(term_id?, front, back)`. propose_unlock is refused in code unless the concept is in the chapter and not covered, the evidence has at least 20 characters, and the learner's newest message (three words or more) answers an earlier tutor message; voice lectures use the saved transcript for that check. The proposal is an activity (`status` open) with the evidence and, when the card should change, the definition card before and after. `POST /api/sessions/:id/proposals { messageId, index, accept }` decides it once: accept re-checks the evidence, updates the definition card's back and sets the concept in rotation (its cards active and due now); "Not yet" only marks it. propose_card stores a `proposed` card of the session, accepted in the card editor as usual. "I know this" in the plan sets the concept known (`PATCH /api/modules/terms/:id { state }`, also used by every rotation switch).
- *Lecture plan* (`GET /api/sessions/:id/lecture?tz=`, `lecturePlan`): the chapter's concepts (terms kept long term or until the exam, and known ones) with state, "being taught" (the first not covered), learned and card count; prerequisites: the earlier chapter holding a `prerequisite` relation target not covered, else the first earlier chapter with concepts not covered (up to three names); and the pace. The view (`views/lectures/`) shows "Lecture plan" as the first tab next to Source and Visual (a tab on phones), the empty chat shows the notices ("Start with …" starts a lecture on that chapter, "Continue anyway") or "Start the lecture", which sends the first message. "Pause" goes to the module page; the next lecture continues with what is not covered, because the plan is read fresh every turn.
- *Pace* (`lectures/pace.ts`): lectures today are other lecture sessions with a learner message since the start of the learner's day (the browser sends `Date.getTimezoneOffset()`); 2 → gentle hint, 3 or more → serious notice with "Review instead" and, in the plan, today's numbers and the forecast. The forecast replays each active card's FSRS state for 14 days from tomorrow with "good" at every due time (what is due today is reviewed today), counting a card once per day; the lecture's new cards (its concepts not covered × the module's average active cards per concept, at least one) are simulated as new cards learned now. `ForecastChart.tsx` draws it as in the mockup (monotone cubic curves, band, daily goal from Settings with the area above tinted, entrance animation, hover tooltip, table view).
- *Progress* (module detail): `progress` and per chapter `chapters` (total, known, in rotation, learned), `nextChapterId` (first chapter with concepts not covered) and `continueLectureId`. Learned: in rotation and every active card at an interval (`scheduled_days`) of 21 days or more. The module page of an unlocking module shows (once a learning goal is chosen for a concept) "Start lecture: …" / "Continue lecture: …", the two bars, the chapters with small bars and a start button each, and an "In rotation" switch per concept in the outline; the Concepts view has the same switch per module.
- *Repeat lecture:* a concept in rotation with 3 or more "again" ratings on its cards in the last 14 days is `lapsing`; the outline shows "Repeat", which starts a repeat lecture. Nothing ever moves a concept back to not covered on its own.
- */deepen* (`POST /api/sessions/:id/aside { mode: "deepen" }`): the /btw panel with `DEEPEN_PROMPT`, read tools only, nothing stored; without a question it asks about the concept being taught. Available in every session.
- *Dictation mode:* the composer has Type / Dictate / Voice. Dictate uses `useDictation` (browser speech recognition, hidden where missing); the text lands in the input and is sent to the text model, stored with `parts.dictated` and marked in the chat.

**Not in the first version:** exam generator, practice projects, a plan that adapts itself, prerequisite modules.

## Code mode and background agent

Data-heavy queries are written by a background agent as a short script against a typed API. Only the final result enters the context, not the intermediate results.

**Example:** find weak concepts that appear in several modules, in one round trip instead of 20 tool calls:

```ts
const cards = await kb.listCards({ module: "analysis", due: true });
const concepts = await Promise.all(
  [...new Set(cards.map(c => c.conceptId))].map(id => kb.getConcept(id))
);
return concepts
  .filter(c => c.contexts.length > 1 && c.retention < 0.7)
  .map(c => ({ id: c.id, name: c.name, modules: c.contexts.map(x => x.module) }));
```

**Building blocks**

- **API:** TypeScript types with doc comments are generated from the tools and passed as the description of `run_code(code)`.
- **Sandbox:** Deno subprocess without permissions, or QuickJS as WASM. No network, no file system, only the `kb.*` bindings via RPC. Limits on time, memory and size of the return value.
- **Writes only as proposals:** Read calls run freely. Write calls (`updateCard`, `mergeConcepts`, `deleteCard`) produce a diff that the frontend shows and the user confirms.

**Split with voice:** Realtime speech models are optimized for speaking and write worse code with more latency mid-conversation. The voice model therefore only uses fast direct tools and delegates everything else via `ask_knowledge(question)` to the background agent (a strong text model with `run_code`). Meanwhile it bridges the wait verbally. In text chat you talk to the same agent directly.

## Visualizations

Visualizations run on two levels: fixed app UI declaratively, and arbitrary interactive visuals as HTML in a sandbox that the agent drives through a manifest.

**Level 1: declarative app UI.** Flashcard, quiz view, before/after diff and concept comparison come from a fixed component catalog (A2UI or a small catalog of our own). These parts are fast and consistent. A2UI is not suited for arbitrary drawings, because it deliberately executes no code and only knows registered components.

**Level 2: visuals as HTML in a sandbox.** Simulations, animations and diagrams run as HTML in a sandboxed iframe. Communication follows the MCP Apps standard (JSON-RPC 2.0 over postMessage, SDK `@modelcontextprotocol/ext-apps`). This lets the visuals be used in other hosts later.

Every visual ships a manifest through which the agent drives it generically:

```json
{
  "id": "gradient-descent-2d",
  "concepts": ["gradient", "learning-rate"],
  "params":  { "lr": { "min": 0.001, "max": 1, "default": 0.1 } },
  "steps":   ["start", "first-step", "oscillation", "convergence"],
  "anchors": ["loss-surface", "current-point", "gradient-arrow"]
}
```

The model speaks and meanwhile calls `goto_step("oscillation")` and `highlight("gradient-arrow")`. In the other direction the visual reports user actions (“learning rate set to 0.9”) back over the bridge.

Text inside a visual (labels, step names) comes from the visual’s own message table and follows the active locale; IDs such as step and anchor names stay language-neutral.

**Runtime in the iframe:** A curated library instead of free-form HTML, plus `harness.js` for manifest, steps, anchors and bridge.

| Purpose | Library |
| --- | --- |
| Math, graphs | Mafs or JSXGraph, KaTeX for formulas |
| Data, charts | D3 |
| 3D | Three.js |
| Animation | GSAP or Motion |
| Physics | Matter.js |
| Structure diagrams | Mermaid |

**Current state (M7, live visuals in text sessions):** The text tutor has a non-blocking `visualize(topic, description)` tool. The model chosen for the background agent (else the chat model) writes one self-contained interactive HTML document (inline CSS and vanilla JS, app colors, labels in the agent language) with title and caption, as JSON, with medium reasoning: without it models draw plausible scenes with wrong angles. The document draws with a small kit the web app injects (`window.Sokra`, source and API text in `packages/shared/src/visualKit.ts`): math coordinates with y up, angles in degrees, arrows, angle arcs, labels that keep clear of lines, sliders and buttons; the prompt asks for the scene to be computed from its parameters in one draw function. The tutor keeps streaming while it is drawn; the answer's stream stays open until the visual is ready (or failed, after at most three minutes) and then updates the activity line. While nothing else is sent, an empty line goes out every ten seconds (`apps/server/src/keepAlive.ts`, also for visuals in voice sessions), because reverse proxies cut silent responses, nginx after 60 seconds, and a cut connection aborts the drawing. Visuals are stored in the assistant message's activity, logged as visual cost, and shown in a Visual tab next to the Source tab, one at a time with previous/next. The web app runs them in an iframe with `sandbox="allow-scripts"` (opaque origin, no access to the app) and a CSP that blocks every network request. Manifests, the MCP Apps bridge, curated libraries and pre-generation come later.

**Pre-generate instead of live:** Generating a simulation takes seconds to minutes.

1. During ingestion the background agent creates a visual per section or concept and attaches it to the concept. That makes it reusable in every module.
2. Playwright renders it headless, collects console errors and takes screenshots per step. A vision model reviews them; on errors a correction loop runs. Then the user approves it.
3. Live, the voice model only calls finished visuals. If one is missing, it is generated in the background while the conversation continues.

**Live sketches:** During a conversation (text or voice) the tutor calls the non-blocking `visualize(topic, description)` tool. A separate text model draws it (see Current state M7); in voice mode the result goes back to the voice model with “when idle” scheduling so it is not interrupted. The tutor decides when and what to show, the visual model how to draw it. (The proof of concept that established this lived in `poc/voice-visuals` until M8.)

## Flashcards and learning

Every session produces flashcards bound to concepts. Review follows FSRS, in two phases: edit and quiz.

**Creation:** During or after a session the core sends the transcript asynchronously to a text model. It produces cards with front, back, `concept_id`, `context_id`, source section and tags. Because cards hang off concepts, cross-module cards are possible too (“How does X differ between module A and B?”).

**Review:** The FSRS algorithm (e.g. `py-fsrs` or a TS port) computes from the learning history when a card is due, per concept context. This makes it visible that you know a concept well in one module but not in another.

**Current state (M9):** Cards are written on request: “Create cards” in a session sends the transcript, the module's terms (concepts marked *reference* listed as “no cards”), the pages the tutor opened and the module's existing card fronts to the background model (else the chat model), logged as purpose `cards`. Each card is stored as a *proposal* (`Card.status = proposed`) with its module, the concept matched by term label (and its module context) and the section that contains the cited page. Proposals are learned only once the learner accepts them in the edit view (one by one after editing, or all at once); discarded proposals are kept as `dismissed` so they are not written again. The model's answer is read as JSON even when it wraps the object in a code fence or adds prose before or after it, and cards are validated one by one, so a single malformed card does not discard the rest; an answer with no readable object is reported as `unreadable_answer` (502) instead of a crash. Cards can also be written by hand. Review is the classic quiz without AI: front, reveal, rate 1–4. The order is not fixed at the start: a card whose learning step ends during the review goes before the remaining cards (`views/flashcards/reviewRun.ts`; the rating response and the queue say how long until a card is due). Scheduling uses `ts-fsrs` with default parameters and no fuzz (so the intervals on the rating buttons are exact); the state of a card is replayed from its `ReviewEvent` log on every read, so the log stays the only source of truth and merges across devices. A card's goal is its concept's goal in its module (the longest-lasting one if the concept has several terms); until-exam cards retire the day after the module's exam date and come back if the date or goal changes. The hub and the Flashcards view show due cards (due before the end of today), new cards, open proposals, reviews today and retention (share of reviews of spaced-out cards in the last 30 days that were not “again”), overall and per module. The edit view is a compact list (search, filters for module, concept, state and session, sorting, loaded 50 at a time) where a card opens in place for editing; selected cards can be accepted, given a concept, moved to another module, deleted, or have their schedule reset. A reset sets `Card.scheduleResetAt`: earlier reviews stay in the log but are ignored by the replay, so the reset merges like any other change. Not yet: AI quiz and editing by voice, per-context scheduling, a daily limit for new cards.

**Definition cards and the module guide:** Every concept the learner chooses to learn (a term with goal *long term* or *until exam*) gets a definition card right away (`Card.kind = definition`): the concept's name on the front, its general definition (else the module's one) on the back, active without review once the concept is in rotation (until then it waits, see Lectures and unlocking concepts). One per concept and module, made when the goal is set, after concept extraction (for terms that already had a goal) and at server start (for data from before). A deleted definition card is not made again; renaming the concept or changing its definition updates the cards that still show the old text, so the learner's own wording wins. On a merge one definition card per module stays (the oldest). The module page shows “Next steps” until the first card of the module is reviewed (or the learner hides it): chapters, material, concept proposals, choosing what to learn, learning, each with its action in place. While no concept is covered yet, the last step starts the first lecture instead of a review. The Concepts view has a “Propose” button that runs concept extraction for a chosen module.

**Daily streak:** A day counts once the learner reaches the daily goal (Settings, default 20 reviews) or reviews every card that was due, when fewer were due; a day with no due cards counts on its own. Every 14 days of streak earn a streak freeze (at most two held); a missed day uses one automatically, keeping the streak without growing it. Milestones at 7, 30, 100 and 365 days earn a badge. Everything is derived from the `ReviewEvent` log: how many cards were due on a past day is replayed from each card's due timeline. Past days are closed once into `StreakDay` (status, due, reviews, goal) and never rewritten, so deleting cards or changing the goal later does not change past streaks; today is computed live. Freezes, the current and best streak and milestones are a pure walk over the closed days (`apps/server/src/streak/walk.ts`). Days use the server's local date. The hub shows the streak card (week, freezes, what today needs, a notice when a freeze covered a day or a streak ended), the header pill opens a calendar and milestones, and the sidebar shows the count. Reaching the goal in a review shows the streak moment; see design-system README › Motion for the rules on particles.

**Two modes with their own prompt and tool set**

| Mode | Tools |
| --- | --- |
| Edit | `list_cards`, `show_card`, `update_card`, `create_card`, `delete_card`, `merge_cards` |
| Quiz | `next_due_card`, `show_card(hidden_back)`, `reveal_card`, `grade_card(again\|hard\|good\|easy)` |
| Both | `set_mode(edit\|quiz)` |

- **Quizzing:** The model asks the question by voice, grades the free answer and turns it into an FSRS rating. The user can override the rating by click or sentence, because models tend to grade too generously.
- **Editing by voice:** Every change appears as before/after and is only saved after confirmation, so speech recognition errors cannot destroy cards.

**Usage and costs:** The core meters every model call locally (provider, model, purpose, input and output tokens, audio minutes) and estimates cost from current list prices. Prices come from the [models.dev](https://models.dev) catalog (the one opencode uses), fetched at most once a day and cached in the data folder; a built-in table covers models the catalog lacks and realtime voice, which is priced per minute. Ollama Cloud is its own provider (OpenAI-compatible API at ollama.com with an API key), so its per-token prices are known as well. Settings show spending per day and per provider, split into voice, text and ingestion. An optional monthly limit pauses voice and switches text to local models when reached.

**Learning Hub (usable without an AI session)**

- Flashcard overview and due reviews, also quizzable the classic way without AI
- Concept browser with all contexts and links to the sources
- Raw material area with upload and ingestion status per document
- Review queue: uncertain formulas, concept assignments and new visuals for approval
- Modules: all modules including archived ones, creating a module, and per module the professor's outline with a learning goal per term
- Settings: providers and model per purpose, usage and costs; later the spaced repetition algorithm and its parameters

## Installable app and reminders

Sokra is a Progressive Web App: any Chromium browser (Chrome, Edge) offers to install it, and it then runs in its own window with an icon in the dock or start menu. Safari installs it by hand (Mac: File, Add to Dock; iPhone and iPad: Share, Add to Home Screen). Installing needs a secure context, which `localhost` is; a server reached over the network needs its public HTTPS address (`docs/deployment.md`, Public address and HTTPS).

| Part | Where |
| --- | --- |
| Manifest and icons | `apps/web/public/manifest.webmanifest`, `apps/web/public/icons/` (rendered from the logo mark by `apps/web/scripts/build-icons.mjs`). Android's navigation bar takes the manifest's `theme_color`, so a picked light or dark theme links `manifest-light` or `manifest-dark.webmanifest`, and "system" the one without that color; keep all three in step |
| Service worker | `apps/web/public/sw.js`, plain JavaScript at `/sw.js` so its scope is the whole app. Pages come from the server, with the last good copy as a fallback when it is down (the app then says "Local server not reachable" instead of the browser's error page); hashed assets from `/assets/` are cached; `/api` is never cached. It shows push notifications and opens the app on a click. |
| Install offer | `apps/web/src/lib/pwa.ts` keeps Chrome's `beforeinstallprompt` event; the sidebar footer (`AppNotice`) and Settings, App and reminders, open the browser's install dialog with it. The browser's own entry in the address bar stays. Once Sokra runs installed, the sidebar offers reminders instead. |
| Reminders | Web Push with VAPID. The server creates one key pair on first use, in `vapid.json` in the data folder. Each user's subscribed devices are in `push.json` in their workspace (both mode 600; endpoints are capability URLs), and each workspace runs its own reminder check. Each device subscribes in Settings and sends its time zone. `apps/server/src/push/reminders.ts` checks once a minute: after the reminder time (Settings, default 18:00, each device's local time) and once per local day, it asks its reminder sources what to say and sends the first answer. Texts are the `push.*` keys of the web catalogs, formatted by the server in the app language. |

Reminder sources are functions (`ReminderSource`) that return a message or nothing, asked in order: first a running streak whose daily goal is still open ("Keep your 12-day streak", with the cards left), then the cards due today. The first answer is sent, so a device gets at most one notification a day.

Limits: push goes from the Sokra server through the browser vendor's push service (Google, Mozilla, Apple), so the server must be running at reminder time and reach that service; a reminder missed while it was stopped comes when it starts again the same day. A desktop browser must be running to show it; a phone shows it with the browser closed. iPhone and iPad show web notifications only for the installed app, and only over HTTPS, so they need Sokra at a public address. The payload is encrypted end to end and holds only the notification text.

## Demo

`pnpm build:demo` builds the real web app as static files that need no server (`apps/web/dist-demo`, Vite mode `demo`), served at [demo.sokra.dev](https://demo.sokra.dev). It is for people who want to click around before installing Sokra.

- `apps/web/src/demo/install.ts` replaces `fetch` for `/api`: `routes.ts` answers from an in-memory store (`store.ts`) filled with sample content (`data/`, `material/`). Nothing leaves the browser, and a reload starts over. Cards are scheduled by the server's own FSRS and streak code, and dates are relative to today, so a visitor always finds a dozen due cards.
- What a learner does by hand works: reviews, goals, editing, sorting, decisions on proposals. Every write that is not in `routes.ts` (anything that needs a model, or creates modules, cards or material) is blocked and opens the "This is only a demo" dialog. Chat messages get a fixed answer that says so.
- The normal build does not contain the demo: `main.tsx` loads it behind `import.meta.env.MODE === "demo"`. A new API route the views read needs an entry in `routes.ts`; the type check covers the shapes, and `e2e/demo.spec.ts` opens the main views.
- The script and slide pages are drawn by `apps/web/scripts/demo-material.mjs`. The web sources are our own texts on reserved example domains.

## Theme

Light, dark or like the operating system (the default), chosen under Settings › Theming and stored per device (`sokra.theme`), not synced. `apps/web/src/lib/theme.ts` sets `data-theme` on the root element, which switches the design tokens, and gives the title bar the page color; a small script in `index.html` applies the same rule before the first paint. Views need no theme code of their own as long as they use the tokens. Exceptions: PDF pages stay white paper, and generated visuals are inverted by CSS, so visuals from before dark mode work too and a switch needs no new model call.

## Internationalization (i18n)

English is the source language for code, docs, mockups and interface strings. The interface is localized; learning content is not.

| Layer | Approach |
| --- | --- |
| Interface strings | Message catalogs per locale (`en` source, `de` first translation), keyed by ID, ICU message format for plurals and variables. FormatJS (`react-intl`) in the web app. |
| Formatting | Dates, times, numbers, relative times and lists via `Intl` with the active locale |
| Locale choice | Follows the operating system by default; can be overridden in settings. Stored per device, not synced. |
| AI output | The system prompt carries the interface locale; the agent answers in it unless the learner speaks another language or asks otherwise |
| Chat strings | Everything inside a chat follows the agent language (Settings), not the interface: the app's own lines in the tutor's or interviewer's voice (interview opening, depth and scope choices, pushback, lecture notices, unlock proposals, tutor activity lines) and the dictation language. The web app uses `useAgentT()` / `useAgentLocale()` for them; an agent language without a catalog falls back to the interface locale. Chrome around the chat (brief panel, composer, buttons outside messages) stays in the interface language. |
| Voice | The voice adapter passes the locale to the provider (speech recognition and synthesis language); spoken commands and ratings are matched against the active locale’s words |
| Learning content | Material, cards, concepts and transcripts keep the language they were created in. Each card stores its `lang`. |
| Visuals | Labels come from the visual’s message table; IDs stay language-neutral |
| Quality | CI checks that every key in `en` exists in every shipped locale; screens are tested with the `de` locale because German strings run about 30 % longer |

## Users and sign-in

Sokra has accounts from the start, even when only one person uses it on their laptop. Decided 2026-12-17 (see [deployment.md](deployment.md) for the setup).

- **Local mode** (no public address): no sign-in. On first start Sokra creates the local user; every request belongs to it.
- **Online mode** (`SOKRA_PUBLIC_URL` or `sokra config set url`): everyone signs in. A one-time setup turns the local user into the first admin. HTTPS comes from a reverse proxy, never from Sokra. The server still listens on 127.0.0.1 only; `sokra config set host` opens it for a proxy on another machine and only counts in online mode, so a Sokra without sign-in is never open to the network by configuration.
- **Library:** [Better Auth](https://better-auth.com) (MIT) with email and password, passkeys (`@better-auth/passkey`), single sign-on over OpenID Connect (`genericOAuth`) and the admin plugin (roles, disabling). Its tables live in their own SQLite file `auth.db`, created and updated by Better Auth's own migrations, so the learning schema stays Prisma's. Sokra's own sign-in tables sit next to them (`sokra_setting`, `sokra_invite`, `sokra_oidc_provider`, `apps/server/src/auth/store.ts`). Telemetry is off.
- **Sign-in methods:** passkeys are always on and the default when creating an account; email and password can be turned off by an admin; OIDC providers (Authentik, Keycloak, Google, …) are added in Settings with issuer, client ID and secret, checked against the issuer's discovery document, and use the redirect URL `<public address>/api/auth/callback/<id>`. Accounts are never linked by matching email; a signed-in user links a provider account on purpose in Settings. Nobody can remove their last way to sign in.
- **New accounts:** by invite code (default), open, or closed, set by an admin. An invite code has a note, a number of uses and an expiry; a link `/?invite=CODE` fills it in. Passkey and single sign-on registrations carry the code through the ceremony (the passkey `context`, or a short-lived cookie before the provider redirect) and are checked again on the server (`apps/server/src/auth/registration.ts`).
- **Admins** see all users, make others admin, disable accounts (ends their sessions), create one-time password reset links (valid a day; Sokra sends no email) and delete accounts. Deleting moves the user's workspace folder to `deleted/` in the data folder instead of erasing it. Sokra always keeps one active admin.
- **One workspace per user:** every user has a folder `users/<id>/` with their own learning database, blobs, page images, vectors, settings and API keys. There are no global provider keys: each user configures their own providers, models and budget. Request handling picks the user's workspace once (`apps/server/src/app.ts`), and every route below works inside it unchanged, so one user's data can never show up in another's queries. Moving a user's progress to another Sokra later means moving that folder. The shared parts are only the embedding model in memory, the price list and the device ID.
- Data from before workspaces (Sokra 0.1, one database in the data folder) moves into the local user's folder on first start.

## Progress statistics

View `/progress` (`apps/web/src/views/progress/`, mockup `docs/mockups/Progress.html`): what the learner did and what stuck, for a range and optionally one module. It has its own sidebar entry; the hub stays free of statistics (streak, where the learner left off, modules, then cards to review and recent sessions). Nothing is recorded for it: every number is counted from data the app keeps anyway, so past months show up as well.

`GET /api/progress` returns one `ProgressDto`: cards per day and module, lectures and sessions with their days, and each concept with the day it joined, the day it was learned and how it stands. `apps/server/src/progress/compute.ts` counts it (pure; the demo uses the same code), `store.ts` reads the rows. The web app adds the days up for the chosen range and module (`stats.ts`), so switching needs no request.

| Number | Counted from |
| --- | --- |
| New concepts | The first of `ModuleTerm.unlockedAt` (terms in rotation) and the concept's first review. A concept used in several modules counts once. |
| Concepts repeated | Distinct concepts with at least one `ReviewEvent` in the range |
| Concepts learned | Concepts whose active cards are all at 21 days or more now (`LEARNED_DAYS`), dated by the last card to get there, by replaying the review log. A lapse takes the concept back out; cards retired after an exam still count. |
| Cards reviewed, remembered | `ReviewEvent` rows, also of cards deleted since; remembered is every rating except “Forgot” |
| Learning time | Cards: `ReviewEvent.durationMs`. Lectures and sessions: time between messages, where a pause of more than 5 minutes counts as 5. Interviews, deleted sessions and the messages a fork copied do not count. |
| Learning goal | The concept's goal now (long-term, until the exam, reference); goal changes are not dated. With several modules or terms the longest-lasting one counts. Splits cards, concepts over time and recall. Reference concepts have no cards, so the view lists them even when nothing dates them. |
| What you still know | An estimate: each card's FSRS forgetting curve since its last review (stability by replaying the log), averaged per concept, then per goal. Past today it assumes no further reviews. Cards of exam concepts retire after the exam, so this is where they fade. |
| What stuck | Per lecture, the concepts whose unlock proposal was accepted: learned, remembered or forgot on the last day they came up, not repeated yet (reviewed on one day at most) |

Ranges are 7 days, 30 days, 12 months (calendar months) and all time (since the first day with a review, lecture or session). 7 and 30 days are compared with the same time before, once the learner has been around that long. Beyond three months the charts count per month; all time shows one calendar strip per year.

The learning calendar counts lectures, sessions and cards together. The streak stays on flashcards only. Days are local dates of the server, as for the streak.

## Data model and sync preparation

Sync comes later. These rules cost nothing today and make it easy then.

| Rule | Why |
| --- | --- |
| UUIDv7 as the ID everywhere, no auto-increment | IDs do not collide across devices and sort by time |
| Store source data and derived data separately | Only source data has to be synced; the rest can be recomputed on every device |
| Usage log (model call, tokens, minutes, cost) stored per device | Costs are local information; summing logs across devices later is trivial |
| Learning history as an append-only event log (card, time, rating) | FSRS state is computed from it; logs from several devices merge without conflicts |
| `updated_at`, `deleted_at`, `device_id` on editable rows | Basis for conflict resolution; soft delete instead of deleting |
| Blobs named by hash | Existing files never have to be transferred again |
| Store the model ID per embedding | A model switch is detectable and can be re-indexed selectively |

**Source data:** Raw documents, cards, own edits, concept merges and splits, approvals, learning events.

**Derived data:** Parse results, figure descriptions, embeddings, FTS index, generated visuals (these can be synced as a cache, because regenerating them is expensive).

**Options for later:** SQLite sync solutions such as cr-sqlite, PowerSync or Turso, or a small sync server of our own. Blobs fit into any S3-compatible storage, including self-hosted.

## Open questions and next steps

**Open questions**

- How many modules are typical, and how many pages of raw material per module? The effort for ingestion and entity resolution depends on it.
- Which subjects come first (math/engineering vs. text)? That decides how important formulas and simulations are compared with text.
- A component catalog of our own or A2UI for the declarative app UI?
- ~~Which local embedding model (multilinguality, size)?~~ Decided: EmbeddingGemma 300M, see Current state (semantic search).

**Order:** see [implementation-plan.md](implementation-plan.md) for the stack decisions and the milestone sequence.
