import { describe, expect, it } from "vitest";
import { applyPlan, type BuiltSection, buildSections } from "./sections.ts";
import {
  cleanTitle,
  heuristicPlan,
  isFrameTitle,
  parseJsonObject,
  type SlideInfo,
  structurePrompt,
  validatePlan,
} from "./structure.ts";

const TITLES = [
  "Prof. Dr. Example · University",
  "Learning outcomes",
  "The BRDF",
  "Energy conservation",
  "Worked receiver: material response",
  "Worked receiver: solution",
  "Snell's law at an interface",
  "Total internal reflection",
  "Recap",
  "Suggested reading",
];
const slides: SlideInfo[] = TITLES.map((title, i) => ({
  page: i + 1,
  title,
  text: `${title}\n• first point of slide ${i + 1}`,
}));
const built: BuiltSection[] = slides.map((s) => ({
  title: s.title,
  pageStart: s.page,
  pageEnd: s.page,
  text: s.text,
}));

describe("cleanTitle", () => {
  it("strips Markdown that vision models put around titles", () => {
    expect(cleanTitle("# Learning outcomes")).toBe("Learning outcomes");
    expect(cleanTitle("## 2.1 Snell's law")).toBe("2.1 Snell's law");
    expect(cleanTitle("**Fresnel reflection**")).toBe("Fresnel reflection");
    expect(cleanTitle("C# basics")).toBe("C# basics");
  });

  it("is used for slide titles", () => {
    const [first] = buildSections([{ page: 1, text: "# Learning outcomes\n- Define a BRDF" }], {
      bookmarks: [],
      kind: "slides",
      title: "Deck",
    });
    expect(first?.title).toBe("Learning outcomes");
  });
});

describe("isFrameTitle", () => {
  it("knows organisational slides in English and German", () => {
    for (const t of [
      "Learning outcomes",
      "Recap",
      "Suggested reading",
      "Source acknowledgement",
      "Lernziele",
      "Literatur",
      "Zusammenfassung",
      "Agenda",
      "Questions?",
    ])
      expect(isFrameTitle(t), t).toBe(true);
    for (const t of ["The BRDF", "Reflection from an incident light field", "Summary statistics of a sample"])
      expect(isFrameTitle(t), t).toBe(false);
  });
});

describe("heuristicPlan", () => {
  it("marks the title slide and frame slides and groups slide series", () => {
    expect(heuristicPlan(slides)).toEqual({
      topics: [{ title: "Worked receiver", start: 5, end: 6 }],
      frame: [1, 2, 9, 10],
    });
  });
});

describe("validatePlan", () => {
  it("accepts a sound plan and cleans titles", () => {
    const plan = validatePlan(
      parseJsonObject(
        '```json\n{"topics":[{"title":"# BRDF basics","start":3,"end":6},{"title":"Refraction","start":7,"end":8}],"frame":[1,2,9,10,99]}\n```',
      ),
      slides,
    );
    expect(plan).toEqual({
      topics: [
        { title: "BRDF basics", start: 3, end: 6 },
        { title: "Refraction", start: 7, end: 8 },
      ],
      frame: [1, 2, 9, 10],
    });
  });

  it("rejects overlapping, reversed or missing topics and non-JSON answers", () => {
    const bad = [
      {
        topics: [
          { title: "A", start: 3, end: 6 },
          { title: "B", start: 5, end: 8 },
        ],
        frame: [],
      },
      { topics: [{ title: "A", start: 6, end: 3 }], frame: [] },
      { topics: [{ title: "A", start: 3, end: 40 }], frame: [] },
      { frame: [1] },
    ];
    for (const raw of bad) expect(validatePlan(raw, slides)).toBeNull();
    expect(parseJsonObject("I cannot help with that.")).toBeNull();
  });

  it("reads the JSON when the model left a LaTeX command unescaped", () => {
    // A single backslash before these letters is not valid JSON; the command must survive as a command.
    for (const notation of ["$\\omega_o$", "$\\theta_i$", "$\\frac{1}{2}$", "$\\mathbf{n}$"]) {
      expect(parseJsonObject(`{"notation":"${notation}"}`)).toEqual({ notation });
    }
    expect(parseJsonObject('{"note":"first\\nsecond"}')).toEqual({ note: "first\nsecond" });
  });

  it("ignores prose around the object, even when it holds braces", () => {
    expect(parseJsonObject('```json\n{"a":1}\n```\nChecks: $\\frac{1{,}5}{2}$ is right.')).toEqual({
      a: 1,
    });
    expect(parseJsonObject('{"a":{"b":2}}\nThen {"c":3} was also considered.')).toEqual({ a: { b: 2 } });
    expect(parseJsonObject('{"text":"a } inside a string"}\ntrailing {')).toEqual({
      text: "a } inside a string",
    });
    expect(parseJsonObject('Here: {"a":1}\nAnd note $x={1{,}5}$ above.')).toEqual({ a: 1 });
  });
});

describe("applyPlan", () => {
  it("puts topic slides under a topic and keeps frame slides out of topics", () => {
    const tree = applyPlan(built, {
      topics: [
        { title: "BRDF basics", start: 2, end: 6 },
        { title: "Refraction", start: 7, end: 8 },
        { title: "Lonely", start: 10, end: 10 },
      ],
      frame: [1, 2, 9, 10],
    });
    expect(
      tree.map((s) => [
        s.title,
        s.role ?? "content",
        s.pageStart,
        s.pageEnd,
        s.children?.map((c) => c.pageStart),
      ]),
    ).toEqual([
      ["Prof. Dr. Example · University", "frame", 1, 1, undefined],
      ["Learning outcomes", "frame", 2, 2, undefined],
      ["BRDF basics", "content", 3, 6, [3, 4, 5, 6]],
      ["Refraction", "content", 7, 8, [7, 8]],
      ["Recap", "frame", 9, 9, undefined],
      ["Suggested reading", "frame", 10, 10, undefined],
    ]);
  });
});

describe("structurePrompt", () => {
  it("lists every slide with its first words and the outline", () => {
    const prompt = structurePrompt(slides, ["1 Light transport", "2 Materials"]);
    expect(prompt).toContain("3. The BRDF | first point of slide 3");
    expect(prompt).toContain("2 Materials");
  });
});
