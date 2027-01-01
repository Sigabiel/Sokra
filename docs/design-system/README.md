# Sokra — Design system

Sokra is a local learning app: you talk or type with an AI about study material, it shows on screen what it is talking about, and it turns the conversation into flashcards. The design system is calm, precise and close to the source. It should carry hours of studying, not compete for attention.

## Principles

1. **Calm over stimulus.** Warm paper surfaces (`surface`), structure through lines (`line`) instead of shadows. Color is rare and always means something.
2. **The source stays visible.** Every statement the AI makes can point to a place: a PDF region, a section, a concept. Source references are set in `ink-muted`, never hidden.
3. **The AI shows, the human decides.** Changes the AI makes to cards or concepts appear as a proposal (`diff-add`, `diff-remove`) and are only applied after confirmation.
4. **Live is unmistakable.** When the microphone is open, you can see it: only then does `live` appear.

## Voice and language

- The source language of the interface and of all mockups is **English**. Every user-facing string goes through i18n (see below); German is the first additional locale.
- Address the learner directly, in short sentences. Verbs first on buttons: “Save card”, “Accept proposal”.
- The AI talks about the material, not about itself. Instead of “I created 4 cards!”: “4 new cards from this session”.
- No exclamation marks, no emojis, no praise theater when quizzing. A “Correct” is enough.
- Technical terms stay as they appear in the material, in whatever language the material uses.

## Internationalization (i18n)

- **Locales:** `en` is the source locale. `de` ships as the first translation. More can follow without code changes.
- **No hard-coded strings:** UI text lives in message catalogs keyed by ID (for example `review.start` → “Start review” / „Wiederholung starten“). Mockups write the English text directly, but each visible string should map to one message.
- **Content is not translated:** Learning material, flashcards, concept names and transcripts stay in the language they were created in. Only the interface (chrome) is localized. The AI answers in the learner’s chosen language unless asked otherwise.
- **Layout leaves room:** German strings run about 30 % longer than English. Buttons and labels must not rely on fixed widths; test views with the `de` locale.
- **Formatting via the platform:** dates, times, numbers and relative times use `Intl` with the active locale (“Wednesday, December 9” / „Mittwoch, 9. Dezember“, “64%” / „64 %“).
- **Rating labels:** the four FSRS ratings are messages too (Forgot, Hard, Good, Easy / Vergessen, Schwer, Gut, Leicht). Voice input accepts the words of the active locale.
- In German the interface uses the informal “du”.

## Color

| Token | Means | Never for |
| --- | --- | --- |
| `accent` | Primary action, active navigation, progress, focus | Decoration, areas larger than a button |
| `live` | Voice is active | Anything else, including “new” or warnings |
| `concept` | A concept from the knowledge base | Regular links |
| `rate-again` … `rate-easy` | The four FSRS ratings; again and hard also for errors and warnings | Color without a label |
| `diff-add`, `diff-remove` | Change proposals from the AI | Success or error messages |
| `streak`, `streak-tip`, `streak-core`, `streak-ink`, `streak-soft` | The daily streak: the flame (the only gradient in the system), counted days, streak numbers and notices | Voice (that is `live`), anything outside the streak |
| `freeze`, `freeze-light`, `freeze-ink`, `freeze-soft` | Streak freezes: the ice crystal, frozen days, the freeze notice | Rating “Easy” or links |
| `ember` | An unlit flame (no active streak) and locked milestones | Disabled controls |
| `chart-1` … `chart-3` | Categorical series in charts, in this fixed order, always with a legend (validated for color vision deficiency) | Anything that is not a chart series |

### Dark mode

Every token has a light and a dark value; `data-theme="dark"` on the root element switches all of them, and on any other element it themes just that part (the pictures in Settings). The learner picks System, Light or Dark under Settings › Theming; System is the default. Mockups stay light unless the attribute is set; the “Switch theme” button in `docs/mockups/index.html` shows them all in dark. `docs/mockups/DarkMode.html` compares the palettes the dark theme was chosen from.

- Depth comes from lightness, not shadow: `surface-sunken` is the darkest, `surface-raised` the lightest surface.
- Never write a hex value or `white` into a view: a color without a token is wrong in one of the two themes.
- Source pages (PDF) stay white paper, slightly dimmed, with the light marker color. Generated visuals are drawn light and inverted by the app (`visual-night` in `app.css`), hues kept.
- After a change to a token, `apps/web/src/lib/theme.test.ts` checks the contrast of text and borders in both themes.

At most one filled `accent` area per view. The rating colors also differ in lightness and always appear with text (“Forgot”, “Hard”, “Good”, “Easy”).

## Typography

- **IBM Plex Sans** (`sans`) for the whole interface, styles `display` through `label`.
- **Source Serif 4** (`serif`) for learning content: the front and back of a flashcard (`card-face`) and read text (`reading`). This tells material apart from interface at a glance.
- **IBM Plex Mono** (`mono`) for code, paths, concept IDs.
- Formulas are set with KaTeX, in `ink`, display formulas on `surface-sunken`.

## Layout

- The main view is a workspace with three areas: navigation on the left (modules, sessions), content in the middle (PDF, section or visual), the conversation on the right. The voice bar floats at the bottom over the middle.
- 4 px grid (`space-1` to `space-12`). Panels have `space-4` padding, the flashcard `space-8`.
- Corners: `radius-md` for controls, `radius-lg` for flashcards and visuals, `radius-pill` only for the voice bar.
- Shadows appear only twice in the system: the active flashcard and the floating voice bar (`shadow-card`).

- **Mobile (below 768 px):** a bottom tab bar (Hub, Modules, Sessions, Flashcards, More) replaces the sidebar; one app bar per view; list views push their detail as a page; dialogs, popovers and selects open as bottom sheets; Session, Review and the card editor hide the tab bar and dock their controls at the bottom; touch targets at least 44 px. Every view on a phone: `docs/mockups/Mobile.html`.

## Motion

Motion explains where something came from; it never decorates. Tokens: `duration-fast`, `duration-base`, `duration-slow`, `ease-out`, `ease-in-out`, `ease-panel`, `stagger`.

- Things arrive with `ease-out`: a short fade with a few pixels of travel (messages, sources, panel content). Nothing bounces, nothing loops except progress indicators.
- Side panels slide in from the edge they belong to with `ease-panel` and `duration-slow`, and slide out the same way with their content still in place.
- Something that replaces something else in place (a new page of the source, the next visual) crossfades; paging moves in the direction of the step.
- A table row unfolds and folds up in place with `duration-base` (`Expander`); the clicked row stays where it is on the screen, even when another row closes above it.
- Highlights in the source are drawn like a marker, left to right, once the page is visible.
- Groups that appear together are staggered by `stagger`, capped so the last item waits at most about 300 ms.
- **Streak moments are the one exception.** Reaching the daily goal, earning or using a streak freeze, and milestones may overshoot slightly and use particles (sparks, embers, ice shards, glints, snow, rings; `apps/web/src/lib/particles.ts`). Particles appear only at real success moments: never during a session, while reading, or in voice mode, and nothing at all for “Forgot”. Accepting proposals flies the cards into Flashcards in the sidebar, without particles. All of it is off when the learner turns off “Streak animations” in Settings.
- **Progress builds itself up.** On the Progress view numbers count, bars rise and settle with a slight overshoot, the calendar fills in a wave, concepts are stamped in and curves draw themselves. Each panel plays once when it comes into view, and again when the range or module changes; choosing a day only moves that day’s details. Everything rests after about two and a half seconds. No particles (`docs/mockups/Progress.html`).
- `prefers-reduced-motion: reduce` turns every animation and transition into an instant change; spinners keep turning slowly so progress stays visible.

## Logo

The mark is a single accent-colored stroke with three loops, each one different and further from the last: going back to something is how it sticks, and the gaps grow like review intervals. No background tile. The wordmark “Sokra” sits to its right in IBM Plex Sans 600. Rules, sizes and files: `components/Logo/README.md` and `logo/`.

## Iconography

Line icons with a 1.5 px stroke, 20 px grid, round caps (Lucide style). Icons take `currentColor`. The microphone icon is the only one allowed to carry `live`. No custom icon files yet: use Lucide until then.

## Focus and accessibility

- Focus: 2 px gap in the surface color, then a 2 px `accent` ring.
- Text reaches 4.5:1 on its surfaces in both themes, control borders (`line-strong`) 3:1.
- Everything the voice AI does is also possible by keyboard and click. Ratings: keys 1–4.

## Components

Logo, Button, ConceptChip, Flashcard, VoiceBar, RatingBar, ProposalDiff. The components are implemented as CSS classes with the `lh-` prefix in `components.css`; the previews show the markup.
