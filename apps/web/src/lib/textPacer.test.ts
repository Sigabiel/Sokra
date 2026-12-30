import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextPiece, TextPacer } from "./textPacer.ts";

describe("TextPacer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows whole words and speeds up with the backlog", () => {
    expect(nextPiece("The gradient points")).toBe("The ");
    expect(nextPiece("gradient")).toBe("gradient");
    expect(nextPiece("\n\n")).toBe("\n\n");
    expect(nextPiece("word ".repeat(200)).length).toBeGreaterThan(40);
  });

  it("spreads one large chunk over many steps and loses nothing", async () => {
    const shown: string[] = [];
    const pacer = new TextPacer((t) => shown.push(t));
    const text = "The gradient points uphill. ".repeat(20);
    pacer.push(text);
    expect(shown).toHaveLength(1);
    let done = false;
    void pacer.drained().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(false);
    await vi.runAllTimersAsync();
    expect(done).toBe(true);
    expect(shown.length).toBeGreaterThan(20);
    expect(shown.join("")).toBe(text);
  });

  it("waits for the last words to fade in, but not when more text comes", async () => {
    const shown: string[] = [];
    const pacer = new TextPacer((t) => shown.push(t));
    pacer.push("one ");
    let done = false;
    void pacer.drained().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(done).toBe(false);
    pacer.push("two");
    expect(shown.join("")).toBe("one two");
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(true);
  });

  it("shows the rest at once when flushed", async () => {
    const shown: string[] = [];
    const pacer = new TextPacer((t) => shown.push(t));
    pacer.push("one two three four");
    pacer.flush();
    await pacer.drained();
    expect(shown.join("")).toBe("one two three four");
  });

  it("drops the rest when stopped", async () => {
    const shown: string[] = [];
    const pacer = new TextPacer((t) => shown.push(t));
    pacer.push("one two three four");
    pacer.stop();
    await pacer.drained();
    await vi.runAllTimersAsync();
    expect(shown).toHaveLength(1);
  });
});
