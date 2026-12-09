# Sokra

Learn harness to accelerate understanding concepts and learning them fast afterwards through spaced repetition.

## Run

Requires Node 22+ and pnpm (`corepack enable` installs the pinned version).

```bash
pnpm install
pnpm dev        # web app on http://localhost:5173, API server on 127.0.0.1:8787
pnpm ci         # lint, typecheck, tests, build and Playwright, as in CI
pnpm --filter @sokra/server db:seed   # optional: add the example module "Analysis II"
```

Your data (database, files, device ID) lives in `~/.sokra`; set `SOKRA_DATA_DIR` to use another folder.

| Path | What |
| --- | --- |
| `apps/web` | React + Vite web app |
| `apps/server` | Local API server (Hono); holds keys and data, never exposed to the network |
| `packages/shared` | Types and constants shared by both |

## Architecture

[`docs/architecture.md`](docs/architecture.md): stack, providers, voice mode, ingestion, knowledge base, visualizations, i18n, sync preparation.

[`docs/implementation-plan.md`](docs/implementation-plan.md): stack decisions, repo layout and the milestones, one pull request each.

## Design

Mockups and the design system live as plain HTML files in [`docs/`](docs/). No build step:

- **View locally:** open `docs/index.html` in a browser, or run `python3 -m http.server -d docs 8000` and go to <http://localhost:8000>.
- **Views:** [`docs/mockups/`](docs/mockups/) – Learning Hub, session with voice, quiz, edit cards, concept browser, raw material. [`flow.html`](docs/mockups/flow.html) shows which view leads to which.
- **Design system:** [`docs/design-system/`](docs/design-system/) – [brand book](docs/design-system/README.md), tokens, components.

## Language

Code, docs and mockups are written in English. The app is internationalized: English is the source locale, German the first translation.

How new mockups are made and where things go is described in [`CLAUDE.md`](CLAUDE.md).
