import { describe, expect, it } from "vitest";
import { normalizeMath } from "./Markdown.tsx";

describe("normalizeMath", () => {
  it("turns \\( \\) and \\[ \\] into dollar delimiters", () => {
    expect(normalizeMath("from glass (\\(\\eta_i>\\eta_t\\)) on")).toBe("from glass ($\\eta_i>\\eta_t$) on");
    expect(normalizeMath("Snell:\n\\[ \\eta_i\\sin\\theta_i=\\eta_t\\sin\\theta_t . \\]\nso")).toBe(
      "Snell:\n\n\n$$\n\\eta_i\\sin\\theta_i=\\eta_t\\sin\\theta_t .\n$$\n\n\nso",
    );
  });

  it("leaves dollar math and code untouched", () => {
    expect(normalizeMath("$a^2$ and `\\(x\\)`")).toBe("$a^2$ and `\\(x\\)`");
    expect(normalizeMath("```\n\\[x\\]\n```")).toBe("```\n\\[x\\]\n```");
  });
});

describe("normalizeMath in tables", () => {
  it("keeps display math inline inside a table row", () => {
    expect(normalizeMath("| a | \\[x^2\\] |\n|---|---|")).toBe("| a | $x^2$ |\n|---|---|");
  });

  it("escapes pipes in math inside table rows only", () => {
    expect(normalizeMath("| $|x|$ | $\\|v\\|$ |")).toBe("| $\\vert x\\vert $ | $\\Vert v\\Vert $ |");
    expect(normalizeMath("$|x|$ outside")).toBe("$|x|$ outside");
  });
});
