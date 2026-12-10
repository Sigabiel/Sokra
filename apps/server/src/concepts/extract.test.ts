import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtractionStatus, ModuleDetail, ModuleTermDto } from "@sokra/shared";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { ensureSearchIndex } from "../ingest/search.ts";
import { testContext } from "../test/context.ts";
import { ConceptExtractor, extractionPrompt, parseProposals } from "./extract.ts";

let ctx: ReturnType<typeof testContext>;
let queue: IngestQueue;
let extractor: ConceptExtractor;
let app: ReturnType<typeof createApp>;
let moduleId: string;
const prompts: string[] = [];
const reasoning: unknown[] = [];

/** Answers every chapter with the same two concepts, one of them a term the outline already has. */
const ANSWER = {
  lang: "en",
  concepts: [
    {
      name: "Gradient",
      aliases: ["Gradient vector"],
      definition: "The vector of partial derivatives.",
      inContext: "Points in the direction of steepest ascent; $\\nabla f$.",
      notation: "\\nabla f",
      sections: [1],
      examRelevant: false,
      existing: null,
    },
    {
      name: "Metric",
      aliases: ["Metrik"],
      definition: "A distance function.",
      sections: [1, 9],
      examRelevant: true,
      existing: null,
    },
    { name: "metric", definition: "duplicate" },
  ],
};

const json = async <T>(res: Response) => (await res.json()) as T;
const send = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const terms = (m: ModuleDetail): (ModuleTermDto & { chapter: string })[] => {
  const all: (ModuleTermDto & { chapter: string })[] = [];
  const walk = (nodes: ModuleDetail["outline"]) => {
    for (const n of nodes) {
      all.push(...n.terms.map((t) => ({ ...t, chapter: n.title })));
      walk(n.children);
    }
  };
  walk(m.outline);
  return all;
};

beforeAll(async () => {
  ctx = testContext();
  await ensureSearchIndex(ctx.db);
  queue = new IngestQueue(ctx);
  extractor = new ConceptExtractor(ctx);
  app = createApp(ctx, queue, extractor);
  ctx.model = () =>
    new MockLanguageModelV4({
      doGenerate: async (options) => {
        prompts.push(JSON.stringify(options.prompt));
        reasoning.push(options.reasoning);
        return {
          content: [{ type: "text", text: `\`\`\`json\n${JSON.stringify(ANSWER)}\n\`\`\`` }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 10, text: 10, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });
  const created = await send("POST", "/modules", {
    name: "Analysis II",
    outline:
      "1 Metric spaces\n2 Differentiation\n2.1 Partial derivatives\n2.2 The gradient\n- Gradient\n3 Implicit functions",
  });
  moduleId = (await json<ModuleDetail>(created)).id;
  await app.request(`/api/documents?moduleId=${moduleId}&name=notes.pdf`, {
    method: "POST",
    headers: { "content-type": "application/pdf" },
    body: readFileSync(join(import.meta.dirname, "../test/fixtures/notes.pdf")),
  });
  await queue.idle();
});
afterAll(() => ctx.db.$disconnect());

describe("concept extraction", () => {
  it("needs a text model", async () => {
    const status = await json<ExtractionStatus>(await send("GET", `/modules/${moduleId}/extraction`));
    expect(status).toMatchObject({ state: "idle", available: false, chaptersWithMaterial: 4 });
    expect((await send("POST", `/modules/${moduleId}/extraction`, {})).status).toBe(400);
  });

  it("proposes concepts per chapter as suggested terms, linked to one concept each", async () => {
    ctx.settings.update((s) => {
      s.models.agent = "anthropic:claude-haiku-5-5";
    });
    expect((await send("POST", `/modules/${moduleId}/extraction`, {})).status).toBe(202);
    expect((await send("POST", `/modules/${moduleId}/extraction`, {})).status).toBe(409);
    await extractor.idle();
    const status = await json<ExtractionStatus>(await send("GET", `/modules/${moduleId}/extraction`));
    expect(status).toMatchObject({ state: "done", chaptersDone: 4, chaptersTotal: 4, error: null });

    const module = await json<ModuleDetail>(await send("GET", `/modules/${moduleId}`));
    const all = terms(module);
    // The existing term "Gradient" in 2.2 is linked, not duplicated; the duplicate "metric" is dropped.
    expect(all.filter((t) => t.chapter === "The gradient").map((t) => [t.label, t.suggested])).toEqual([
      ["Gradient", false],
      ["Metric", true],
    ]);
    expect(all.filter((t) => t.label === "Metric")).toHaveLength(4);
    expect(status.proposed).toBe(7);
    // One concept per name across chapters, with the module's view and its sources.
    expect(await ctx.db.concept.count()).toBe(2);
    const gradient = all.find((t) => t.chapter === "The gradient" && t.label === "Gradient");
    expect(gradient).toMatchObject({
      goal: null,
      definition: "Points in the direction of steepest ascent; $\\nabla f$.",
      notation: "\\nabla f",
    });
    expect(gradient?.sources.length).toBeGreaterThan(0);
    expect(gradient?.sources[0]).toMatchObject({ documentTitle: "notes" });
    const metric = all.find((t) => t.label === "Metric");
    expect(metric).toMatchObject({ suggested: true, examHint: true, goal: null });
    expect(await ctx.db.usageLog.count({ where: { purpose: "ingestion" } })).toBe(4);

    const prompt = prompts.find((p) => p.includes("Chapter: 2.2 The gradient"));
    expect(prompt).toContain("Terms already in this chapter:\\n- Gradient");
  });

  it("makes a suggestion the learner's own once a goal is set, and does not propose rejected ones again", async () => {
    let module = await json<ModuleDetail>(await send("GET", `/modules/${moduleId}`));
    const [first, second] = terms(module).filter((t) => t.chapter === "Metric spaces");
    expect(first?.label).toBe("Gradient");
    module = await json<ModuleDetail>(
      await send("PATCH", `/modules/terms/${second?.id}`, { goal: "long_term" }),
    );
    expect(terms(module).find((t) => t.id === second?.id)).toMatchObject({
      suggested: false,
      goal: "long_term",
    });
    await send("POST", `/modules/terms/${first?.id}/dismiss`);

    const node = module.outline[0];
    expect((await send("POST", `/modules/${moduleId}/extraction`, { nodeId: node?.id })).status).toBe(202);
    await extractor.idle();
    module = await json<ModuleDetail>(await send("GET", `/modules/${moduleId}`));
    expect(
      terms(module)
        .filter((t) => t.chapter === "Metric spaces")
        .map((t) => t.label),
    ).toEqual(["Metric"]);
    expect(prompts.at(-1)).toContain("Rejected:\\n- Gradient");
    // A thinking model that is let loose spends the whole budget on reasoning and answers nothing.
    expect(reasoning.at(-1)).toBe("none");
  });
});

describe("dismissed proposals and language", () => {
  it("lists dismissed proposals and restores them", async () => {
    let module = await json<ModuleDetail>(await send("GET", `/modules/${moduleId}`));
    expect(module.dismissed).toEqual([
      { id: expect.any(String), label: "Gradient", chapter: "Metric spaces" },
    ]);
    const id = module.dismissed[0]?.id;
    module = await json<ModuleDetail>(await send("POST", `/modules/terms/${id}/restore`));
    expect(module.dismissed).toEqual([]);
    expect(terms(module).find((t) => t.id === id)).toMatchObject({ suggested: true, label: "Gradient" });

    await send("POST", `/modules/terms/${id}/dismiss`);
    module = await json<ModuleDetail>(await send("POST", `/modules/${moduleId}/dismissed/restore`));
    expect(module.dismissed).toEqual([]);
  });

  it("deletes for good: gone from the dismissed list, proposed again, concept removed when unused", async () => {
    let module = await json<ModuleDetail>(await send("GET", `/modules/${moduleId}`));
    const chapter = (title: string) => terms(module).filter((t) => t.chapter === title);
    const [gradient] = chapter("Differentiation");
    expect(gradient?.label).toBe("Gradient");
    // A manual term cannot be dismissed, only deleted.
    const manual = chapter("The gradient").find((t) => !t.suggested);
    expect((await send("POST", `/modules/terms/${manual?.id}/dismiss`)).status).toBe(400);

    await send("POST", `/modules/terms/${gradient?.id}/dismiss`);
    module = await json<ModuleDetail>(await send("GET", `/modules/${moduleId}`));
    expect(module.dismissed.map((d) => d.id)).toContain(gradient?.id);
    module = await json<ModuleDetail>(await send("DELETE", `/modules/terms/${gradient?.id}`));
    expect(module.dismissed.map((d) => d.id)).not.toContain(gradient?.id);

    // Deleting every Metric term removes the concept and its module context.
    for (const t of terms(module).filter((t) => t.label === "Metric")) {
      module = await json<ModuleDetail>(await send("DELETE", `/modules/terms/${t.id}`));
    }
    const metric = await ctx.db.concept.findFirst({ where: { name: "Metric" } });
    expect(metric?.deletedAt).not.toBeNull();
    expect(await ctx.db.conceptContext.count({ where: { conceptId: metric?.id, deletedAt: null } })).toBe(0);
    expect(await ctx.db.sectionMention.count({ where: { conceptId: metric?.id } })).toBe(0);

    const node = module.outline[1];
    await send("POST", `/modules/${moduleId}/extraction`, { nodeId: node?.id });
    await extractor.idle();
    module = await json<ModuleDetail>(await send("GET", `/modules/${moduleId}`));
    expect(chapter("Differentiation").map((t) => t.label)).toEqual(["Gradient", "Metric"]);
    expect(await ctx.db.concept.count({ where: { name: "Metric", deletedAt: null } })).toBe(1);
  });

  it("writes in the agent language: like the app by default, or fixed, or like the material", async () => {
    const put = (body: object) => send("PUT", "/settings/language", body);
    expect(await json(await put({ app: "de" }))).toEqual({ app: "de", agent: "app" });
    await send("POST", `/modules/${moduleId}/extraction`, {
      nodeId: (await json<ModuleDetail>(await send("GET", `/modules/${moduleId}`))).outline[0]?.id,
    });
    await extractor.idle();
    expect(prompts.at(-1)).toContain('in German (\\"de\\")');

    await put({ agent: "material" });
    await send("POST", `/modules/${moduleId}/extraction`, {});
    await extractor.idle();
    expect(prompts.at(-1)).toContain("Output language: the language of the material.");
    expect((await put({ agent: "not a language" })).status).toBe(400);
  });
});

describe("prompt and answer", () => {
  it("numbers the sections and cuts long chapters to the budget", () => {
    const prompt = extractionPrompt(
      {
        nodeId: "n",
        number: "2",
        title: "Optics",
        sections: [
          { id: "a", title: "Snell", text: "x".repeat(60_000) },
          { id: "b", title: "Fresnel", text: "y".repeat(20_000) },
        ],
      },
      { module: "CG", outcomes: "", known: [], terms: [], rejected: [] },
    );
    expect(prompt).toContain("### S1: Snell");
    expect(prompt).toContain("### S2: Fresnel");
    expect(prompt.length).toBeLessThan(45_000);
  });

  it("rejects answers that are not the expected JSON", () => {
    expect(parseProposals("Sorry.")).toBeNull();
    expect(parseProposals('{"concepts":[{"title":"x"}]}')).toBeNull();
    expect(parseProposals('{"concepts":[]}')).toEqual({ lang: null, concepts: [] });
  });

  it("cuts over-long fields instead of dropping the whole chapter", () => {
    const answer = {
      lang: "en",
      concepts: [
        {
          name: " Reflection ",
          aliases: Array.from({ length: 14 }, (_, i) => `alias ${i}`),
          definition: "d".repeat(500),
          inContext: "c".repeat(1500),
          notation: `$${"n".repeat(400)}$`,
          sections: [1],
        },
        { name: "   " },
      ],
    };
    const parsed = parseProposals(JSON.stringify(answer));
    expect(parsed?.concepts).toHaveLength(1);
    const [concept] = parsed?.concepts ?? [];
    expect(concept?.name).toBe("Reflection");
    expect(concept?.aliases).toHaveLength(10);
    expect(concept?.definition).toHaveLength(400);
    expect(concept?.inContext).toHaveLength(1200);
    expect(concept?.notation).toHaveLength(200);
  });

  it("reads an answer that left LaTeX unescaped", () => {
    const text = 'Here it is:\n```json\n{"concepts":[{"name":"Gradient","inContext":"$\\omega_o$"}]}\n```';
    expect(parseProposals(text)?.concepts[0]?.inContext).toBe("$\\omega_o$");
  });
});
