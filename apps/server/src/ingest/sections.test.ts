import { describe, expect, it } from "vitest";
import { linkSections } from "./link.ts";
import { buildSections, findHeadings } from "./sections.ts";

const pages = [
  {
    page: 1,
    text: "Contents\n1 Metric spaces ........ 2\n2 Differentiation ........ 3\n2.1 Partial derivatives 3",
  },
  { page: 2, text: "1 Metric spaces\nA metric is a distance function.\n3 points are needed." },
  { page: 3, text: "2 Differentiation\nIntro text.\n2.1 Partial derivatives\nThe partial derivative of f." },
  { page: 4, text: "More on partial derivatives.\n2.2 The gradient\nThe gradient collects them." },
];

describe("findHeadings", () => {
  it("finds numbered headings, skipping the table of contents and sentences", () => {
    expect(findHeadings(pages).map((h) => [h.title, h.page])).toEqual([
      ["1 Metric spaces", 2],
      ["2 Differentiation", 3],
      ["2.1 Partial derivatives", 3],
      ["2.2 The gradient", 4],
    ]);
  });
});

describe("buildSections", () => {
  it("cuts the text at headings and keeps the front matter", () => {
    const sections = buildSections(pages, { bookmarks: [], kind: "script", title: "Notes" });
    expect(sections.map((s) => [s.title, s.pageStart, s.pageEnd])).toEqual([
      ["Notes", 1, 1],
      ["1 Metric spaces", 2, 2],
      ["2 Differentiation", 3, 3],
      ["2.1 Partial derivatives", 3, 4],
      ["2.2 The gradient", 4, 4],
    ]);
    expect(sections[3]?.text).toContain("More on partial derivatives.");
    expect(sections[3]?.text).not.toContain("The gradient collects");
  });

  it("uses bookmarks when the PDF has them", () => {
    const sections = buildSections(pages, {
      bookmarks: [
        { title: "Metric spaces", page: 2, depth: 0 },
        { title: "Gradient", page: 4, depth: 1 },
      ],
      kind: "script",
      title: "Notes",
    });
    expect(sections.map((s) => [s.title, s.pageStart, s.pageEnd])).toEqual([
      ["Notes", 1, 1],
      ["Metric spaces", 2, 4],
      ["Gradient", 4, 4],
    ]);
  });

  it("makes one section per slide", () => {
    const slides = [
      { page: 1, text: "Gradient descent\n• step" },
      { page: 2, text: "" },
    ];
    expect(buildSections(slides, { bookmarks: [], kind: "slides", title: "Lecture 7" })).toEqual([
      { title: "Gradient descent", pageStart: 1, pageEnd: 1, text: "Gradient descent\n• step" },
      { title: "Lecture 7 2", pageStart: 2, pageEnd: 2, text: "" },
    ]);
  });
});

describe("linkSections", () => {
  const outline = [
    { id: "c1", number: "1", title: "Metric spaces" },
    { id: "c2", number: "2", title: "Differentiation in ℝⁿ" },
    { id: "s21", number: "2.1", title: "Partial derivatives" },
    { id: "s22", number: "2.2", title: "The gradient" },
  ];

  it("matches by words and prefers the same number", () => {
    expect(
      linkSections(
        ["1 Metric spaces", "2.1 Partial derivatives", "2.2 The Gradient", "Front matter", "4 Integrals"],
        outline,
      ),
    ).toEqual(["c1", "s21", "s22", null, null]);
  });

  it("hangs unmatched subsections off their parent's node", () => {
    expect(
      linkSections(["1 Metric spaces", "1.3 Completeness", "1.3.1 Banach spaces", "7.1 Elsewhere"], outline),
    ).toEqual(["c1", "c1", "c1", null]);
  });

  it("ignores accents and the language's small words", () => {
    expect(linkSections(["Kapitel 2 Differentiation im ℝⁿ"], outline)).toEqual(["c2"]);
  });
});
