import { describe, expect, it } from "vitest";
import { mathParts } from "./MathText.tsx";

describe("mathParts", () => {
  it("splits inline and display math from text", () => {
    expect(mathParts("Defined as $f_r = \\rho/\\pi$ in sr.")).toEqual([
      { math: false, display: false, value: "Defined as " },
      { math: true, display: false, value: "f_r = \\rho/\\pi" },
      { math: false, display: false, value: " in sr." },
    ]);
    expect(mathParts("$$a^2$$")).toEqual([{ math: true, display: true, value: "a^2" }]);
  });

  it("leaves an unclosed dollar as text", () => {
    expect(mathParts("costs 5 $ each")).toEqual([{ math: false, display: false, value: "costs 5 $ each" }]);
  });
});
