<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/logo-dark.png">
    <img src=".github/readme/logo-light.png" alt="Sokra: understand it with an AI tutor, keep it with spaced repetition" width="560">
  </picture>
</p>

<p align="center">
  <a href="https://sokra.dev/demo/"><b>Live demo</b></a> ·
  <a href="#quick-start"><b>Quick start</b></a> ·
  <a href="#features"><b>Features</b></a> ·
  <a href="docs/architecture.md"><b>Architecture</b></a> ·
  <a href="docs/design-system/README.md"><b>Design system</b></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/runs-locally-0B6E69?style=flat-square" alt="Runs locally">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022-0B6E69?style=flat-square" alt="Node 22 or newer">
  <img src="https://img.shields.io/badge/scheduler-FSRS-8A5A00?style=flat-square" alt="FSRS scheduler">
  <img src="https://img.shields.io/badge/i18n-en%20%C2%B7%20de-5E6259?style=flat-square" alt="English and German">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-5E6259?style=flat-square" alt="License: AGPL-3.0"></a>
</p>

Sokra is a learning harness for university courses. Finally a tool, that gives you the pace of AI with the depth of real learning. You can insert your learning materials and Sokra will destill the important concepts and cutting all the boilerplate. 

**[Try the demo](https://sokra.dev/demo/)** in your browser, without installing anything: the real app with sample data and no AI.

It runs on your computer. Your material, notes and API keys stay in a local folder, and you bring your own model providers.

<p align="center">
  <img src=".github/readme/hub.png" alt="Learning Hub with cards due today, retention, modules and recent sessions" width="100%">
</p>

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/loop-dark.png">
  <img src=".github/readme/loop-light.png" alt="1 Collect: create a module and upload material. 2 Understand: learn a chapter with the tutor. 3 Keep: review the proposed cards with FSRS." width="100%">
</picture>

## Features

### Modules that follow your professor

Each course is a module with its exam date and the outline from the lecture notes: chapters, subchapters and the terms in them. Paste the table of contents and Sokra builds the tree. For every term you decide how long you want to keep it: long-term, until the exam, or only as a reference the tutor can look up.

<img src=".github/readme/module.png" alt="Module view with the outline of Analysis II and a learning goal per term" width="100%">

### Your material, indexed

Upload scripts and slide decks as PDF. A background queue reads every page with pdf.js, lets a vision model read slides, figures and formulas, groups slides into topics and links the sections to your outline. Everything is searchable with SQLite full-text search, and a text model proposes the concepts of each chapter for you to accept, merge or drop.

### Sessions in text or voice, with visuals

Pick a chapter and start learning. The tutor reads your material, opens and highlights the page it is talking about, and draws interactive visuals next to the chat when a picture helps. Switch the same session to voice (Gemini Live) and back without losing context. Formulas render with KaTeX everywhere, and you can type them with a formula editor.

<img src=".github/readme/session.png" alt="Session on the gradient: chat with rendered formulas and an interactive visual of level sets" width="100%">

### Flashcards with FSRS

After a session a model proposes cards bound to the concepts you discussed. You see them before anything is saved, edit them in place, and keep only what you want. Reviews are scheduled with [FSRS](https://github.com/open-spaced-repetition/ts-fsrs) on an append-only log, until-exam cards retire after the exam, and every card leads back to the session it came from.

<table>
  <tr>
    <td width="50%"><img src=".github/readme/review.png" alt="Review of a card with the four ratings and their next intervals"></td>
    <td width="50%" valign="top">
      <b>Keyboard first.</b> Space shows the answer, 1 to 4 rates it.<br><br>
      <b>Honest intervals.</b> Each rating shows when you will see the card again.<br><br>
      <b>Talk about it.</b> Stuck on a card? Open a session on it with one click.
    </td>
  </tr>
</table>

### One knowledge base across modules

A concept exists once, with its own definition in each module where it appears. The concept graph shows how they connect (requires, is a, related to, distinct from), and a match check finds the same or related concepts across modules, for example that a norm in Linear Algebra induces the metric you use in Analysis.

<img src=".github/readme/concepts.png" alt="Concept graph across Analysis II and Linear Algebra I" width="100%">

### Your providers, your costs

Connect Anthropic, Google Gemini, OpenAI, Ollama (local or cloud) or any OpenAI-compatible server, and choose a model for chat, background work, voice and vision. Keys are stored in your data folder and never reach the browser. Every call is logged with its cost from current list prices, split into voice, text and ingestion, with a monthly limit and a warning before you reach it.

<img src=".github/readme/costs.png" alt="Usage and costs per day, per provider and model" width="100%">

### An app on your desktop and phone, with reminders

Sokra is a Progressive Web App. Chrome and Edge offer to install it, on Safari you add it to the Dock or Home Screen, and it then opens in its own window with its own icon. Turn on a daily reminder per device: at the time you choose, Sokra tells you how many cards are due, or how many more keep your streak. Notifications come from your Sokra server through the browser's push service, encrypted end to end. If the server is not running, the app still opens and says so.

On a phone, install Sokra from its [public HTTPS address](docs/deployment.md#public-address-and-https); iPhone and iPad show notifications only for the installed app.

<img src=".github/readme/app.png" alt="Settings: Sokra installed as an app, daily reminder at 18:00 with a test button" width="100%">

### Coming next

- **Local semantic search** with on-device embeddings, for concepts and material (in review).
- A desktop shell and sync between devices; the data model is already prepared for it.

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/Sigabiel/Sokra/main/scripts/install.sh | bash
```

Then run `sokra` in a new terminal: it starts Sokra in the background on <http://localhost:8787> (`sokra stop` ends it, `sokra update` installs new releases). Or with Docker:

```bash
docker run -d --name sokra -p 127.0.0.1:8787:8787 -v sokra-data:/data sigabiel/sokra
```

Your data stays on your device (`~/.sokra`, or the `/data` volume). Details, updates and servers: [docs/deployment.md](docs/deployment.md).

## Development

You need Node 22 or newer and pnpm (`corepack enable` installs the pinned version).

```bash
pnpm install
pnpm dev                              # web app on http://localhost:5173, API on 127.0.0.1:8787
pnpm --filter @sokra/server db:seed   # optional: example module "Analysis II"
```

Open <http://localhost:5173>, connect a provider in **Settings**, and create your first module. Your data (database, files, settings, keys) lives in `~/.sokra`, in a workspace folder per user under `users/`; set `SOKRA_DATA_DIR` to use another folder. The API server only listens on `127.0.0.1`; to reach it from other devices, see [Public address and HTTPS](docs/deployment.md#public-address-and-https).

Before you push, run all checks as CI does:

```bash
pnpm run ci     # Biome, typecheck, Vitest, build and Playwright smoke tests
pnpm format     # fix formatting
```

## Project layout

| Path | What |
| --- | --- |
| `apps/web` | React + Vite web app, shadcn/ui themed from the design tokens |
| `apps/server` | Local API server (Hono, Prisma on SQLite); holds keys and data |
| `packages/shared` | Types and constants shared by both |
| `docs/` | Architecture, implementation plan, design system and mockups |

## Docs and design

- [`docs/architecture.md`](docs/architecture.md): stack, providers, voice mode, ingestion, knowledge base, visuals, i18n and sync preparation.
- [`docs/implementation-plan.md`](docs/implementation-plan.md): stack decisions and milestones, one pull request each.
- [`docs/design-system/`](docs/design-system/): [brand book](docs/design-system/README.md), tokens and components.
- [`docs/mockups/`](docs/mockups/): one static HTML file per view; [`flow.html`](docs/mockups/flow.html) shows which view leads to which. Open `docs/index.html`, or run `python3 -m http.server -d docs 8000`.

Code, docs and mockups are written in English. The app is internationalized: English is the source locale, German the first translation. How we work in this repo is described in [`CLAUDE.md`](CLAUDE.md).

## License

Copyright (C) 2026 [Sigabiel](https://github.com/Sigabiel). Sokra is free software under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`). You may use, change and share it. If you distribute a changed version, or let others use it over a network, you must offer them its source code under the same license.
