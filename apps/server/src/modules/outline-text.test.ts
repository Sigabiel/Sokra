import { describe, expect, it } from "vitest";
import { parseOutline } from "./outline-text.ts";

describe("parseOutline", () => {
  it("reads numbered chapters, sections and bullet terms", () => {
    const outline = parseOutline(`
3 Differential calculus in ℝⁿ
3.1 Partial derivatives ........ 31
- Partial derivative
- Schwarz's theorem
3.2. The gradient 37
• Gradient ∇f
4 Optimization
`);
    expect(outline).toEqual([
      {
        title: "Differential calculus in ℝⁿ",
        terms: [],
        children: [
          { title: "Partial derivatives", terms: ["Partial derivative", "Schwarz's theorem"], children: [] },
          { title: "The gradient", terms: ["Gradient ∇f"], children: [] },
        ],
      },
      { title: "Optimization", terms: [], children: [] },
    ]);
  });

  it("uses indentation when lines have no numbers", () => {
    const outline = parseOutline("Metric spaces\n  Open sets\n\tCompactness\n    - Heine-Borel\nIntegrals");
    expect(outline.map((n) => n.title)).toEqual(["Metric spaces", "Integrals"]);
    expect(outline[0]?.children.map((n) => n.title)).toEqual(["Open sets", "Compactness"]);
    expect(outline[0]?.children[1]?.terms).toEqual(["Heine-Borel"]);
  });

  it("never skips a level and caps the depth", () => {
    const outline = parseOutline("1.2.3.4 Deep first line\n2 Next");
    expect(outline.map((n) => n.title)).toEqual(["Deep first line", "Next"]);
    const deep = parseOutline("1 A\n1.1 B\n1.1.1 C\n1.1.1.1 D");
    expect(deep[0]?.children[0]?.children.map((n) => n.title)).toEqual(["C", "D"]);
  });

  it("keeps a title that is only a number and treats leading bullets as chapters", () => {
    expect(parseOutline("2026")[0]?.title).toBe("2026");
    expect(parseOutline("- Loose term")[0]?.title).toBe("Loose term");
  });
});
