import { burst, flyTo } from "./particles.ts";

/**
 * Accepted cards fly as a small stack into Flashcards in the sidebar, which bumps once per card.
 * Shows where the cards went; no particles beyond a small ring on landing.
 */
export function flyCardsToFlashcards(ids: string[]) {
  const target = document.querySelector('[data-nav="/flashcards"]');
  if (!target) return;
  const rows = ids
    .map((id) => document.querySelector(`[data-card-id="${CSS.escape(id)}"]`))
    .filter((el): el is Element => Boolean(el))
    .slice(0, 8);
  rows.forEach((row, i) => {
    void flyTo(row, target, { delay: i * 120 }).then(() => {
      target.animate([{ scale: 1 }, { scale: 1.06, offset: 0.4 }, { scale: 1 }], {
        duration: 360,
        easing: "ease-out",
      });
      if (i === rows.length - 1) burst(target, [{ type: "ring", n: 1, size: 24, grow: 3, palette: "ice" }]);
    });
  });
}
