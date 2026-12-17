import type { CardDto, ModuleDetail } from "@sokra/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { testContext } from "../test/context.ts";
import { syncDefinitionCards } from "./definitions.ts";

let ctx: ReturnType<typeof testContext>;
let app: ReturnType<typeof createApp>;
let module: ModuleDetail;

const json = async <T>(res: Response) => (await res.json()) as T;
const send = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** A suggested term with its concept, as extraction leaves it. */
async function proposal(name: string, shortDefinition: string) {
  const concept = await ctx.db.concept.create({
    data: { name, shortDefinition, lang: "en", deviceId: ctx.deviceId },
  });
  await ctx.db.conceptContext.create({
    data: {
      conceptId: concept.id,
      moduleId: module.id,
      definitionInContext: `${name} as this course uses it`,
      deviceId: ctx.deviceId,
    },
  });
  const term = await ctx.db.moduleTerm.create({
    data: {
      outlineNodeId: module.outline[0]?.id ?? "",
      label: name,
      conceptId: concept.id,
      suggested: true,
      position: 1,
      deviceId: ctx.deviceId,
    },
  });
  return { conceptId: concept.id, termId: term.id };
}

const definitionCards = async () =>
  (await json<CardDto[]>(await send("GET", `/cards?moduleId=${module.id}`))).filter(
    (c) => c.kind === "definition",
  );

beforeAll(async () => {
  ctx = testContext();
  app = createApp(ctx, new IngestQueue(ctx));
  module = await json<ModuleDetail>(
    await send("POST", "/modules", { name: "Rendering", outline: "1 Light" }),
  );
});
afterAll(() => ctx.db.$disconnect());

describe("definition cards", () => {
  it("are made once the learner chooses to learn a concept, not for proposals or reference", async () => {
    const brdf = await proposal("BRDF", "Ratio of reflected radiance to incoming irradiance.");
    const albedo = await proposal("Albedo", "");
    const lumen = await proposal("Lumen", "Unit of luminous flux.");
    expect(await definitionCards()).toEqual([]);

    await send("PATCH", `/modules/terms/${lumen.termId}`, { goal: "reference" });
    await send("PATCH", `/modules/terms/${brdf.termId}`, { goal: "long_term" });
    await send("PATCH", `/modules/terms/${albedo.termId}`, { goal: "until_exam" });
    const cards = await definitionCards();
    expect(cards).toMatchObject([
      {
        front: "BRDF",
        back: "Ratio of reflected radiance to incoming irradiance.",
        status: "active",
        conceptId: brdf.conceptId,
        goal: "long_term",
      },
      // Without a general definition, the module's one is used.
      { front: "Albedo", back: "Albedo as this course uses it", goal: "until_exam" },
    ]);
    expect(cards[0]?.schedule.reps).toBe(0);

    // Setting the goal again does not make a second card.
    await send("PATCH", `/modules/terms/${brdf.termId}`, { goal: "until_exam" });
    expect(await definitionCards()).toHaveLength(2);
  });

  it("follow the concept's name and definition until the learner edits them", async () => {
    const [brdf, albedo] = await definitionCards();
    await send("PATCH", `/cards/${albedo?.id}`, { back: "My own words" });
    await send("PATCH", `/concepts/${brdf?.conceptId}`, { name: "BRDF f_r", shortDefinition: "New text." });
    await send("PATCH", `/concepts/${albedo?.conceptId}`, {
      name: "Surface albedo",
      shortDefinition: "Other.",
    });
    const after = await definitionCards();
    expect(after.map((c) => [c.front, c.back])).toEqual([
      ["BRDF f_r", "New text."],
      ["Surface albedo", "My own words"],
    ]);
  });

  it("are not made again after the learner deleted one", async () => {
    const [brdf] = await definitionCards();
    await send("DELETE", `/cards/${brdf?.id}`);
    expect(await syncDefinitionCards(ctx)).toBe(0);
    expect((await definitionCards()).map((c) => c.front)).toEqual(["Surface albedo"]);
  });
});
