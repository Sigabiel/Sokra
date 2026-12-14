import type {
  CardDto,
  ConceptDetail,
  ConceptGraph,
  ConceptListItem,
  ConceptMatchState,
  ModuleDetail,
} from "@sokra/shared";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { ConceptMatcher, matchPrompt, nameOverlaps, parseMatches } from "../concepts/match.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { testContext } from "../test/context.ts";

let ctx: ReturnType<typeof testContext>;
let app: ReturnType<typeof createApp>;
let analysis: ModuleDetail;
let ml: ModuleDetail;
const ids: Record<string, string> = {};
let answer = "";
const prompts: string[] = [];

const json = async <T>(res: Response) => (await res.json()) as T;
const send = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** A concept with a context in a module and a term in its first chapter, as extraction would leave it. */
async function concept(
  name: string,
  module: ModuleDetail,
  opts: { aliases?: string[]; goal?: "long_term" } = {},
) {
  const c = await ctx.db.concept.create({
    data: {
      name,
      aliases: opts.aliases ?? [],
      shortDefinition: `${name} defined`,
      lang: "en",
      deviceId: ctx.deviceId,
    },
  });
  await ctx.db.conceptContext.create({
    data: {
      conceptId: c.id,
      moduleId: module.id,
      definitionInContext: `${name} in ${module.name}`,
      deviceId: ctx.deviceId,
    },
  });
  const node = module.outline[0];
  if (node)
    await ctx.db.moduleTerm.create({
      data: {
        outlineNodeId: node.id,
        label: name,
        conceptId: c.id,
        goal: opts.goal ?? null,
        position: 99,
        deviceId: ctx.deviceId,
      },
    });
  ids[name] = c.id;
  return c.id;
}

beforeAll(async () => {
  ctx = testContext();
  app = createApp(ctx, new IngestQueue(ctx));
  analysis = await json<ModuleDetail>(
    await send("POST", "/modules", { name: "Analysis II", outline: "1 Differentiation" }),
  );
  ml = await json<ModuleDetail>(
    await send("POST", "/modules", { name: "Machine Learning", outline: "2 Optimisation" }),
  );
  await concept("Ableitung", analysis, { aliases: ["Differentialquotient"], goal: "long_term" });
  await concept("Derivative", ml);
  await concept("Gradient", analysis);
  await concept("Gradient descent", ml);
  await concept("Partial derivative", analysis);
  ctx.model = () =>
    new MockLanguageModelV4({
      doGenerate: async (options) => {
        prompts.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: "text", text: answer }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 100, text: 100, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });
});
afterAll(() => ctx.db.$disconnect());

describe("concept list and relations", () => {
  it("lists concepts with modules and finds them by alias, without accents", async () => {
    const all = await json<ConceptListItem[]>(await send("GET", "/concepts"));
    expect(all.map((c) => c.name)).toEqual([
      "Ableitung",
      "Derivative",
      "Gradient",
      "Gradient descent",
      "Partial derivative",
    ]);
    const byAlias = await json<ConceptListItem[]>(await send("GET", "/concepts?q=differential"));
    expect(byAlias.map((c) => c.name)).toEqual(["Ableitung"]);
    const inMl = await json<ConceptListItem[]>(await send("GET", `/concepts?moduleId=${ml.id}`));
    expect(inMl.map((c) => c.name)).toEqual(["Derivative", "Gradient descent"]);
  });

  it("adds and removes relations, shown from both sides and in the graph", async () => {
    let detail = await json<ConceptDetail>(
      await send("POST", `/concepts/${ids.Gradient}/relations`, {
        toId: ids["Partial derivative"],
        type: "prerequisite",
      }),
    );
    expect(detail.relations).toMatchObject([
      { type: "prerequisite", direction: "out", concept: { name: "Partial derivative" } },
    ]);
    const other = await json<ConceptDetail>(await send("GET", `/concepts/${ids["Partial derivative"]}`));
    expect(other.relations).toMatchObject([
      { type: "prerequisite", direction: "in", concept: { name: "Gradient" } },
    ]);
    expect(
      (await send("POST", `/concepts/${ids.Gradient}/relations`, { toId: ids.Gradient, type: "related" }))
        .status,
    ).toBe(400);

    const graph = await json<ConceptGraph>(await send("GET", "/concepts/graph"));
    expect(graph.nodes).toHaveLength(5);
    expect(graph.edges).toMatchObject([
      { from: ids.Gradient, to: ids["Partial derivative"], type: "prerequisite" },
    ]);

    const relationId = detail.relations[0]?.id ?? "";
    detail = await json<ConceptDetail>(
      await send("DELETE", `/concepts/${ids.Gradient}/relations/${relationId}`),
    );
    expect(detail.relations).toEqual([]);
  });

  it("edits name, definition and aliases", async () => {
    const detail = await json<ConceptDetail>(
      await send("PATCH", `/concepts/${ids.Gradient}`, {
        aliases: ["∇f", "grad f", "∇f"],
        shortDefinition: "Vector of partials",
      }),
    );
    expect(detail.aliases).toEqual(["∇f", "grad f"]);
    expect(detail.shortDefinition).toBe("Vector of partials");
    expect(detail.contexts[0]).toMatchObject({ moduleName: "Analysis II", terms: [{ label: "Gradient" }] });
  });
});

describe("match check", () => {
  it("finds name overlaps and reads the model's answer leniently", () => {
    const entries = ["Gradient", "Gradient descent", "Ableitung"].map((name, i) => ({
      id: String(i),
      name,
      aliases: [],
      definition: "",
      modules: [],
    }));
    expect(nameOverlaps(entries)).toEqual([[0, 1]]);
    expect(matchPrompt(entries, [[0, 1]], [], "German")).toContain(
      "Names that overlap (check these, they are not necessarily matches): 1–2",
    );
    expect(
      parseMatches(
        'Sure: {"matches":[{"a":1,"b":2,"kind":"is_a","reason":"x"},{"a":2,"b":1,"kind":"same"},{"a":1,"b":9,"kind":"same"},{"a":3,"b":3,"kind":"same"},{"a":1,"b":3,"kind":"odd"}]}',
        3,
      ),
    ).toEqual([{ a: 1, b: 2, kind: "is_a", confidence: "medium", reason: "x" }]);
    expect(parseMatches("no json", 3)).toBeNull();
  });

  it("needs a model, stores suggestions and never suggests a decided pair again", async () => {
    const noModel = await json<ConceptMatchState>(await send("GET", "/concepts/matches"));
    expect(noModel.matches).toEqual([]);
    ctx.settings.update((s) => {
      s.models.agent = "google:gemini-test";
    });
    const matcher = new ConceptMatcher(ctx);

    // Concepts are listed most recently changed first; find each one's number from the prompt.
    answer = "{}";
    await matcher.run().catch(() => undefined);
    const prompt = prompts.at(-1) ?? "";
    const number = (name: string) => Number(new RegExp(`(\\d+)\\. ${name} `).exec(prompt)?.[1]);
    answer = JSON.stringify({
      matches: [
        {
          a: number("Ableitung"),
          b: number("Derivative"),
          kind: "same",
          confidence: "high",
          reason: "Same idea.",
        },
        {
          a: number("Gradient descent"),
          b: number("Gradient"),
          kind: "prerequisite",
          confidence: "high",
          reason: "Needs it.",
        },
        {
          a: number("Partial derivative"),
          b: number("Gradient"),
          kind: "related",
          confidence: "low",
          reason: "Close.",
        },
      ],
    });
    expect(await matcher.run()).toBe(3);
    let state = await json<ConceptMatchState>(await send("GET", "/concepts/matches"));
    expect(state.matches.map((m) => [m.kind, m.a.name, m.b.name])).toEqual([
      ["same", "Ableitung", "Derivative"],
      ["prerequisite", "Gradient descent", "Gradient"],
      ["related", "Partial derivative", "Gradient"],
    ]);
    expect(state.matches[0]?.a.contexts[0]).toMatchObject({
      moduleName: "Analysis II",
      chapter: "Differentiation",
    });

    // Running again with the same answer adds nothing.
    expect(await matcher.run()).toBe(0);

    const [same, pre, rel] = state.matches;
    state = await json<ConceptMatchState>(
      await send("POST", `/concepts/matches/${pre?.id}/decide`, { action: "link", type: "prerequisite" }),
    );
    const gd = await json<ConceptDetail>(await send("GET", `/concepts/${ids["Gradient descent"]}`));
    expect(gd.relations).toMatchObject([
      { type: "prerequisite", direction: "out", concept: { name: "Gradient" } },
    ]);

    await send("POST", `/concepts/matches/${rel?.id}/decide`, { action: "reject" });
    const pd = await json<ConceptDetail>(await send("GET", `/concepts/${ids["Partial derivative"]}`));
    expect(pd.relations).toEqual([]);

    state = await json<ConceptMatchState>(
      await send("POST", `/concepts/matches/${same?.id}/decide`, { action: "merge", keep: "a" }),
    );
    expect(state.matches).toEqual([]);
    expect((await send("POST", `/concepts/matches/${same?.id}/decide`, { action: "reject" })).status).toBe(
      404,
    );
  });
});

describe("merge and split", () => {
  it("merged the matched pair: contexts, terms, cards and aliases moved, old id forwards", async () => {
    const merged = await json<ConceptDetail>(await send("GET", `/concepts/${ids.Derivative}`));
    expect(merged.id).toBe(ids.Ableitung);
    expect(merged.name).toBe("Ableitung");
    expect(merged.aliases).toEqual(["Derivative", "Differentialquotient"]);
    expect(merged.contexts.map((c) => [c.moduleName, c.goal])).toEqual([
      ["Analysis II", "long_term"],
      ["Machine Learning", null],
    ]);
    const list = await json<ConceptListItem[]>(await send("GET", "/concepts"));
    expect(list.map((c) => c.name)).not.toContain("Derivative");
  });

  it("merges by hand, moving cards, and splits a module's context back out", async () => {
    const card = await json<CardDto>(
      await send("POST", "/cards", {
        moduleId: ml.id,
        front: "Q",
        back: "A",
        conceptId: ids["Gradient descent"],
      }),
    );
    // Gradient descent (ML) into Gradient (Analysis): the relation between them disappears.
    const merged = await json<ConceptDetail>(
      await send("POST", `/concepts/${ids.Gradient}/merge`, {
        otherId: ids["Gradient descent"],
        keepName: "this",
      }),
    );
    expect(merged.contexts.map((c) => c.moduleName)).toEqual(["Analysis II", "Machine Learning"]);
    expect(merged.relations).toEqual([]);
    expect(merged.cards).toBe(1);
    expect(merged.aliases).toContain("Gradient descent");

    const split = await json<ConceptDetail>(
      await send("POST", `/concepts/${ids.Gradient}/split`, { moduleId: ml.id }),
    );
    expect(split.contexts.map((c) => c.moduleName)).toEqual(["Machine Learning"]);
    expect(split.cards).toBe(1);
    expect(split.contexts[0]?.terms.map((t) => t.label)).toEqual(["Gradient descent"]);
    const moved = await ctx.db.card.findUnique({ where: { id: card.id } });
    expect(moved?.conceptId).toBe(split.id);
    const rest = await json<ConceptDetail>(await send("GET", `/concepts/${ids.Gradient}`));
    expect(rest.contexts.map((c) => c.moduleName)).toEqual(["Analysis II"]);
    expect((await send("POST", `/concepts/${ids.Gradient}/split`, { moduleId: analysis.id })).status).toBe(
      400,
    );
    expect(
      (await send("POST", `/concepts/${ids.Gradient}/merge`, { otherId: ids.Gradient, keepName: "this" }))
        .status,
    ).toBe(400);
  });
});
