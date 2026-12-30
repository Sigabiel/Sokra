import type { ReviewCard } from "@sokra/shared";
import { describe, expect, it } from "vitest";
import { advance, nextDueAt, type ReviewRun, startRun } from "./reviewRun.ts";

const MINUTE = 60_000;
const card = (id: string, dueInMs = 0) => ({ id, dueInMs }) as ReviewCard;
const ids = (run: ReviewRun) => run.due.map((c) => c.id);

describe("review run", () => {
  it("puts a card that is due again before the remaining cards", () => {
    let run = startRun({ cards: ["a", "b", "c", "d"].map((id) => card(id)), later: [] }, 0);
    run = advance(run, card("a", MINUTE), 0);
    expect(ids(run)).toEqual(["b", "c", "d"]);
    expect(nextDueAt(run)).toBe(MINUTE);
    // Not a minute yet: the order stays.
    run = advance(run, card("b", 4 * 24 * 60 * MINUTE), MINUTE / 2);
    expect(ids(run)).toEqual(["c", "d"]);
    run = advance(run, card("c", 10 * MINUTE), MINUTE);
    expect(ids(run)).toEqual(["a", "d"]);
    // The card now has its new schedule, and can come back once more.
    run = advance(run, card("a", MINUTE), 2 * MINUTE);
    expect(ids(run)).toEqual(["d"]);
    run = advance(run, card("d", 4 * 24 * 60 * MINUTE), 20 * MINUTE);
    expect(ids(run)).toEqual(["a", "c"]);
    expect(nextDueAt(run)).toBeNull();
  });

  it("includes cards that were waiting before the review started, longest due first", () => {
    let run = startRun(
      { cards: [card("a"), card("b")], later: [card("x", 2 * MINUTE), card("y", MINUTE)] },
      0,
    );
    run = advance(run, card("a", 5 * 24 * 60 * MINUTE), 3 * MINUTE);
    expect(ids(run)).toEqual(["y", "x", "b"]);
  });

  it("leaves cards that are spaced out by days alone", () => {
    const run = advance(startRun({ cards: [card("a")], later: [] }, 0), card("a", 24 * 60 * MINUTE), 0);
    expect(run).toEqual({ due: [], waiting: [] });
  });
});
