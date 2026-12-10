import { describe, expect, it } from "vitest";
import { fromDoc, toDoc } from "./format.ts";

describe("card text and editor document", () => {
  it.each([
    "Plain text",
    "Inline $\\eta_i > \\eta_t$ and more",
    "Line one\nLine two with $x^2$",
    "Before\n$$\n\\int_0^1 f\\,dx\n$$\nAfter",
    "Inline display $$a+b$$ in a line",
  ])("keeps %j", (text) => {
    expect(fromDoc(toDoc(text))).toBe(text);
  });

  it("turns \\( \\) and \\[ \\] into formulas", () => {
    const doc = toDoc("A \\(x\\) and \\[y\\]");
    expect(doc.content?.[0]?.content?.map((n) => n.type)).toEqual(["text", "math", "text", "math"]);
    expect(fromDoc(doc)).toBe("A $x$ and $$y$$");
  });
});
