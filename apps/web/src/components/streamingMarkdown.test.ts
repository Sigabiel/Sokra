import type { Root } from "hast";
import { describe, expect, it } from "vitest";
import { rehypeFadeWords, showable } from "./streamingMarkdown.ts";

describe("showable", () => {
  it("holds a formula back until it is closed", () => {
    expect(showable("The slope $\\frac{1")).toBe("The slope ");
    expect(showable("The slope $\\frac{1}{2}$ is")).toBe("The slope $\\frac{1}{2}$ is");
    expect(showable("So:\n\n$$\na = b")).toBe("So:\n\n");
    expect(showable("So:\n\n$$\na = b\n$$\n\nand")).toBe("So:\n\n$$\na = b\n$$\n\nand");
    expect(showable("So \\(a")).toBe("So ");
    expect(showable("So \\[a\\] then \\[b")).toBe("So \\[a\\] then ");
  });

  it("does not wait forever for a plain dollar sign", () => {
    const price = `It costs $5 ${"and more ".repeat(30)}`;
    expect(showable(price)).toBe(price);
    expect(showable("It costs $5.\nNext line")).toBe("It costs $5.\nNext line");
    expect(showable("It costs \\$5")).toBe("It costs \\$5");
  });

  it("closes bold text early", () => {
    expect(showable("The **grad")).toBe("The **grad**");
    expect(showable("The **")).toBe("The ");
    expect(showable("The **gradient** is")).toBe("The **gradient** is");
  });

  it("leaves code alone", () => {
    expect(showable("Run `echo")).toBe("Run ");
    expect(showable("Run `echo $HOME` now")).toBe("Run `echo $HOME` now");
    expect(showable("```sh\necho $HOME **")).toBe("```sh\necho $HOME **");
  });
});

describe("rehypeFadeWords", () => {
  const paragraph = (value: string): Root => ({
    type: "root",
    children: [{ type: "element", tagName: "p", properties: {}, children: [{ type: "text", value }] }],
  });

  it("keeps the start of a word's fade and spreads words that come together", () => {
    const old = performance.now() - 5000;
    const born = [old];
    const tree = paragraph("Old new words");
    rehypeFadeWords(born)()(tree);
    expect(tree.children[0]).toMatchObject({
      children: [
        { tagName: "fade-word", properties: { born: old }, children: [{ value: "Old " }] },
        { tagName: "fade-word", children: [{ value: "new " }] },
        { tagName: "fade-word", children: [{ value: "words" }] },
      ],
    });
    expect((born[2] ?? 0) - (born[1] ?? 0)).toBeCloseTo(25);
  });

  it("fades a formula as one piece", () => {
    const tree = paragraph("");
    const formula = { type: "element" as const, tagName: "span", properties: { className: ["katex"] } };
    tree.children = [{ ...formula, children: [{ type: "text", value: "a b" }] }];
    rehypeFadeWords([])()(tree);
    expect(tree.children).toMatchObject([{ tagName: "fade-word", children: [formula] }]);
  });
});
