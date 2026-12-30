# Sokra

Learning harness: understand study material with an AI (voice or text), then consolidate it with spaced repetition (FSRS). The app is called Sokra everywhere (earlier drafts used the working name “Learn Harness”).

## Language and i18n

- Write code, comments, docs, commit messages, PR descriptions and mockups in **English**.
- The app is internationalized. English (`en`) is the source locale, German (`de`) the first translation. Never hard-code user-facing strings in app code; use message keys. Details in `docs/architecture.md` (Internationalization) and `docs/design-system/README.md` (Voice and language, i18n).

## Architecture

`docs/architecture.md` is the architecture concept (stack, providers, voice, ingestion, knowledge base, i18n, sync). Read it before implementation work and keep it up to date when decisions are made. `docs/implementation-plan.md` holds the stack decisions, repo layout and milestones; each milestone is its own PR, and Ben tests and reviews each one before the next starts.

## App code

- pnpm workspace: `apps/web` (React + Vite), `apps/server` (Hono, binds to 127.0.0.1 only), `packages/shared` (types shared by both). `pnpm dev` runs both; the web dev server proxies `/api` to the server.
- UI components are shadcn/ui (new-york) in `apps/web/src/components/ui/`, owned and customized by us. Add more with `pnpm dlx shadcn add <name>` in `apps/web`. Theming lives in `apps/web/src/styles/app.css`, which only maps shadcn color names onto the design tokens: no hex values in app code, since every color needs its light and dark token value (theme: `apps/web/src/lib/theme.ts`; check new views in both). Type scale via `type-display`, `type-title`, `type-heading`, `type-body`, `type-small`, `type-label`, `type-mono`.
- Strings: `apps/web/src/i18n/locales/en.json` and `de.json` (ICU format), used through `useT()`. Add every key to both; a test checks keys and arguments match.
- New view: route in `apps/web/src/router.tsx`, sidebar entry in `AppSidebar.tsx` if it has one, and an entry in `VIEWS` in `apps/web/e2e/smoke.spec.ts`.
- Phones (below 768 px, `useIsMobile`): a bottom tab bar (`MobileTabBar.tsx`) replaces the sidebar; pushed views get `back` on `Page`, which shows the compact `AppBar` (back, title, `mobileActions` icons); lists run edge to edge (`bleed!`), filters are chips (`chip`, `chip-row`, `chipTabsList`); list + detail views push the detail on phones; dialogs open as bottom sheets. Rules and every view: `docs/mockups/Mobile.html`. The smoke tests check each view in `VIEWS` at 390 px too (no sideways scrolling).
- Before pushing, run `pnpm run ci` (Biome, typecheck, Vitest, build, Playwright smoke tests). Format with `pnpm format`.
- Data: Prisma on SQLite, schema in `apps/server/prisma/schema.prisma` (sync rules in its header comment). Data lives in `~/.sokra` (override `SOKRA_DATA_DIR`): accounts in `auth.db` (Better Auth, own migrations), one workspace per user in `users/<id>/` with its own `sokra.db`, files, settings and API keys. Routes get the user's workspace context; never add data shared across users. After a schema change run `pnpm --filter @sokra/server db:migrate <name>`; it creates the migration against a scratch database in `apps/server/.data`, never against real data. `pnpm dev` applies pending migrations to every workspace on start. `pnpm --filter @sokra/server db:seed` adds the example module.
- Demo: `pnpm build:demo` builds the app with sample data and no server into `apps/web/dist-demo` (not committed), served at demo.sokra.dev. Its stand-in for the server is `apps/web/src/demo/`; when a view reads a new API route, add it to `routes.ts` there. Details in `docs/architecture.md` (Demo).
- One milestone of `docs/implementation-plan.md` per PR.
- Deployment: `Dockerfile` (one image), `scripts/install.sh` and the `scripts/sokra` command; details in `docs/deployment.md`. The release version is `version` in the root `package.json`; raising it on main tags a release and publishes the image. The image runs the server bundled by `apps/server/scripts/bundle.ts`: a new dependency with native code or files loaded by path must be added to `EXTERNAL` there.

## Design: where things live

- `docs/design-system/README.md` – brand book: principles, voice, i18n, color rules, typography, layout. Read before any design work.
- `docs/design-system/tokens.json` – single source for color, type, spacing, radii, shadows (light and dark).
- `docs/design-system/tokens.css` – generated. After every change to `tokens.json`: `python3 scripts/build-tokens.py`.
- `docs/design-system/components.css` – components as CSS classes with the `lh-` prefix. One preview per component in `components/<Name>/preview.html`, description in `components/<Name>/README.md`.
- `docs/mockups/*.html` – one file per view, 1440 px wide, static HTML without a build step. `docs/mockups/index.html` shows all of them; `docs/mockups/flow.html` shows the UI flow. Views: Main (Learning Hub), Modules, Module, Session, Quiz, Bearbeiten (edit cards), Konzepte (concept browser), Material (raw material), Progress (statistics), Settings. The sidebar is the same in every view; when adding an entry, add it everywhere.

## Building and changing mockups

- Every mockup is a self-contained HTML file. No framework, no bundler, no external scripts. Google Fonts is the only external resource.
- Color, spacing and type come from the design system. For new mockups include `../design-system/tokens.css` and `../design-system/components.css` and use `var(--…)` and `lh-` classes instead of fixed hex values. (The six imported views still have values hard-coded; switch them to tokens when reworking them.)
- Views link to each other with relative paths (`Session.html`) so they work the same locally and on GitHub Pages.
- Content is realistic, in English, in the voice from the brand book (direct, no exclamation marks, no emojis). Leave room for German strings, which run about 30 % longer.
- New view: create the file in `docs/mockups/`, add a tile in `docs/mockups/index.html`, and add a node in `SCREENS` plus its transitions in `FLOWS` in `docs/mockups/flow.html`.
- New link between views: also add it as a transition in `FLOWS` (flow.html) so the UI flow stays correct.
- New component: classes in `components.css`, a folder under `components/` with `preview.html` and `README.md`, an entry in `docs/design-system/index.html`.
- To check, take a screenshot with Playwright (Chromium is preinstalled in the cloud container), e.g. `python3 -m http.server -d docs 8000` and open the page.
