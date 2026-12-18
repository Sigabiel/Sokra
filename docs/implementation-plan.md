# Sokra – Implementation plan

As of December 9, 2026 · Ben

Builds on [architecture.md](architecture.md) and the mockups in `docs/mockups/` (the voice PoC in `poc/voice-visuals` was removed in M8).

## Guiding idea

The PoC already proved the core loop (talk to a tutor, see visuals while it talks). The real app therefore starts from the foundation: modules and indexed material first, then sessions on top of that material, then flashcards, then the rest.

- Every milestone is one pull request (two at most) and ends with something Ben can try in the browser.
- Ben tests and reviews each PR himself. The next milestone starts only after the previous one is merged.
- `main` stays runnable after every merge.

## Stack

| Area | Choice | Why |
| --- | --- | --- |
| Delivery | Local web app: `pnpm dev` starts a Node server and the Vite dev server, the app opens in the browser | Fastest way to a usable app. A desktop shell (Tauri, not Electron) can wrap the same web UI and server later. |
| Language | TypeScript everywhere, strict | One language for server, providers, tools and UI. |
| UI | React + Vite | |
| Components | shadcn/ui on Tailwind CSS v4, themed from `docs/design-system/tokens.json` | Accessible components that we only customize. The tokens build script also emits the Tailwind/shadcn theme variables, so colors, radii and type still come from one source. The existing `lh-` components are rebuilt as customized shadcn components when their view is implemented. |
| Routing and data fetching | TanStack Router + TanStack Query | Typed routes, caching and loading states for server data. |
| Server | Node with Hono, requests validated with zod, typed client for the web app | Small and typed end to end. Keeps API keys out of the browser, as the PoC server does. |
| Database | SQLite through Prisma (driver adapter `better-sqlite3`), Prisma Migrate | Full-text search (FTS5) and later vector search (`sqlite-vec`) are set up in hand-written SQL migrations and queried with `$queryRaw`, because Prisma does not model them. |
| IDs | UUIDv7, generated in the app | Sync rule from the architecture. |
| AI | Vercel AI SDK: Google, Anthropic, Ollama, OpenAI-compatible | Provider registry and `<provider>:<model>` strings carry over from the PoC. |
| Voice | `@google/genai` Live with the PoC's adapter interface | The server hands out ephemeral tokens, the browser talks to Gemini Live directly, as in the PoC. |
| Spaced repetition | `ts-fsrs` | TypeScript FSRS, no Python needed for scheduling. |
| API keys | Entered in Settings, stored by the server in a local file outside the repo (readable only by the user), never sent to the browser | A browser has no keychain. With Tauri this moves to the OS keychain. |
| Data location | `~/.sokra/` (database, blobs, keys), overridable with `SOKRA_DATA_DIR` | Keeps learning data out of the repo. |
| i18n | FormatJS (`react-intl`), ICU messages, catalogs `en.json` and `de.json` | ICU format as required by the architecture. |
| PDF handling | pdf.js on the server for page images and text, the provider's vision model for slides and figures | No Python needed at first. The Python worker (Marker) comes later for formula-heavy scripts. |
| Tests | Vitest for server and shared code, Playwright for one smoke test per view (also with the `de` locale) | |
| Lint and format | Biome | One tool instead of ESLint + Prettier. |
| Package manager | pnpm workspaces | |
| CI | GitHub Actions: typecheck, lint, tests, i18n key check | |

## Repo layout

```
apps/
  web/                     React + Vite: routes per view, shadcn components, voice client, visual iframe host
    src/components/ui/     shadcn components, customized
    src/locales/           en.json, de.json
  server/                  Hono API, Prisma, AI providers, ingestion jobs, keys, usage metering
    prisma/                schema.prisma, migrations (incl. hand-written FTS5 SQL)
packages/
  shared/                  types and zod schemas shared by web and server, tool definitions
docs/                      architecture, design system, mockups, this plan
```

## Milestones

**M0 – Tooling.** pnpm workspace, TypeScript, Biome, Vitest, CI, `pnpm dev` starting server and web together. Done when `pnpm dev` serves an empty page and CI is green.

**M1 – App skeleton.** Tailwind + shadcn themed from the design tokens, sidebar from the mockups, routes for all nine views as empty shells, i18n with `en` and `de`, locale from the browser with an override in Settings, CI check that every `en` key exists in `de`. Done when every sidebar entry opens its view and German works.

**M2 – Data model.** Prisma schema and first migration for Module, ModuleOutlineNode, ModuleTerm, Concept, ConceptContext, Document, Section, Session, Message, Card, ReviewEvent, UsageLog and Blob, all with UUIDv7 and the sync columns (`updatedAt`, `deletedAt`, `deviceId`). Seed script with one example module. Done when the database is created on first start and the seed data shows up through the API.

**M3 – Providers, keys and costs.** Settings view: connect providers, enter keys, choose a model per purpose (chat, voice, visuals, ingestion, cards), price table, every model call written to UsageLog, spending per day and provider split into voice, text and ingestion. Done when a key entered in Settings is used by a test call that then shows up with its cost.

**M4 – Module creation and management.** Modules and Module views on real data: create, rename and archive a module, set the exam date, build the professor's outline, set a learning goal per term. Done when Ben can create a real module with its chapter structure and it survives a restart.

**M5 – Document indexing.** (PR 8) Material view: upload PDFs and slides per module, background queue with status, page images, text via pdf.js, slides and figures via the vision model, sections with stable IDs linked to the module outline, FTS5 search. Done when a real script is indexed, searchable, and its sections hang off the module's chapters.

**M5b – Concept extraction.** (PR 9) Decided 2026-12-09: before sessions. Per outline chapter, a text model reads the linked content sections (never frame sections; learning outcomes serve as a hint for exam relevance) and proposes concepts with a short definition and their source sections. Ben confirms, merges or drops each proposal and sets its learning goal; confirmed concepts appear as terms in the module outline and get `SectionMention` links. Done when the CG deck yields a concept list Ben accepts with few edits.

**M6 – Text session.** (PR 10) Session view with streaming chat on a module section, transcript stored, system prompt from the module outline and the current section, tools `show_content`, `show_source`, `highlight` and search over the indexed material. Done when Ben can learn a chapter in text while the tutor opens and highlights the right page.

**M7 – Visuals in the session.** (PR 11) Port `visualize` and the sandboxed iframe (CSP, opaque origin) from the PoC into the session's visual panel. Done when the text tutor draws interactive visuals next to the chat.

**M8 – Voice mode.** (PR 12) Port the Gemini Live adapter, mic worklet, player and tool registry; voice toggle inside the session, shared transcript between text and voice, audio minutes in UsageLog. Delete `poc/`. Done when Ben can switch a running session to voice and back without losing context.

**M9 – Flashcards and FSRS.** (PR 13) After a session a text model proposes cards bound to concepts; proposals appear as before/after and are saved only after confirmation. Bearbeiten view, classic Quiz without AI (ts-fsrs, append-only ReviewEvent log), due counts in the Learning Hub, learning goals respected (until-exam cards retire after the exam date). Done when Ben reviews yesterday's cards the next morning.

**Deployment.** Decided 2026-12-15: one Docker image on Docker Hub (single container, data in a `/data` volume, embedding model downloaded into it) and a one-line install script with a `sokra` command (start, update, uninstall). The version lives in the root `package.json`; a merge that raises it tags a release and publishes the image. See [deployment.md](deployment.md).

**Login and users.** Decided 2026-12-17: Better Auth; local mode without sign-in (local user), online mode with `SOKRA_PUBLIC_URL` behind a reverse proxy; one workspace (own database and API keys) per user. Planned as four PRs, done in one at Ben's request (PR 26): (1) accounts, local user, workspaces, password sign-in online, public address; (2) passkeys; (3) registration by invite code or open, user management, reset links; (4) OIDC providers. Mockups: `docs/mockups/Login.html`, Settings (Account, Users and invites, Sign-in). See architecture.md, Users and sign-in.

**Streak and celebrations.** Requested 2026-12-17: a daily streak on flashcards (a daily goal, default 20, or all due cards when fewer are due; days with nothing due count on their own), a streak freeze every 14 days of streak (hold two), milestones at 7/30/100/365 days, and animations with particles at those moments only. Mockups in `docs/mockups/Streak.html`.

**Research modules.** Requested 2026-12-18: modules on topics without lecture material, built from an interview and a web research run with subagents. Design and decisions in architecture.md, Research modules; mockups in `docs/mockups/Research.html`. Proposed as three PRs: (1) web sources: Settings → Web research (Ollama web search first), `Document` kind `web` with saved copies, sources with trust level shown on every concept, adding a source by URL; (2) interview with research brief and scope pushback, the research run (lead, researchers, writers, verifier) as a resumable background job, progress view, notification; (3) reviewing the plan, creating the module, known concepts with suspended definition cards; (4) lectures: concept states and unlocking with evidence, prerequisite notice, daily pace hints, `/deepen`, two progress bars, dictation mode for sessions, unlocking as an option for modules from lecture material. Mockups for (4) in `docs/mockups/Lecture.html`. Status: (1) done; (2) done (current state in architecture.md, Research modules; dev fake mode `SOKRA_FAKE_AI=1`); (3) done: plan review, `POST /api/research/:id/module`, known concepts with suspended definition cards (`Card.status` suspended, `Card.kind` definition, `ModuleTerm.state`), chapter sources, quotes on concept sources. (4) done: lecture sessions (`Session.kind` lecture) with unlock proposals that need evidence, concept states driving card statuses, `Module.unlocking` (module settings), prerequisite and pace notices with the 14-day forecast, `/deepen`, two progress bars and rotation switches, repeat lectures for lapsing concepts, dictation mode in sessions; current state in architecture.md, Lectures and unlocking concepts.

**Afterwards (order agreed when we get there):** AI quiz and editing by text and voice; concept extraction, matching across modules, review queue and Konzepte view; local embeddings with `sqlite-vec`; code mode and `ask_knowledge`; Python worker with Marker and formula checks; pre-generated visuals with manifest and Playwright review; more voice adapters (OpenAI Realtime, local cascade); Tauri shell; sync.

## Open

- **First real module:** which module and PDF serve as the test case from M4 on.
- **Concepts before sessions:** decided, see M5b.
