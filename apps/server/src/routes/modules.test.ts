import type { ModuleDetail, ModuleSummary } from "@sokra/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { testContext } from "../test/context.ts";

let ctx: ReturnType<typeof testContext>;
let app: ReturnType<typeof createApp>;

const send = async <T = ModuleDetail>(method: string, path: string, body?: unknown) => {
  const res = await app.request(`/api/modules${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (res.status === 204 ? null : await res.json()) as T };
};

beforeAll(() => {
  ctx = testContext();
  app = createApp(ctx, new IngestQueue(ctx));
});
afterAll(() => ctx.db.$disconnect());

describe("module lifecycle", () => {
  it("creates a module with an outline pasted as text", async () => {
    const { status, body } = await send("POST", "", {
      name: "  Numerical Methods ",
      semester: "Winter 2026/27",
      lecturer: "",
      examDate: "2027-03-11",
      outline: "1 Floating point\n- Machine epsilon\n2 Linear systems\n2.1 LU decomposition\n- Pivoting",
    });
    expect(status).toBe(201);
    expect(body).toMatchObject({
      name: "Numerical Methods",
      lecturer: null,
      examDate: "2027-03-11",
      chapterCount: 2,
      goals: { long_term: 0, until_exam: 0, reference: 0, unassigned: 2 },
    });
    expect(body.outline[1]?.children[0]).toMatchObject({
      title: "LU decomposition",
      terms: [{ label: "Pivoting" }],
    });
  });

  it("rejects a module without a name or with a bad date", async () => {
    expect((await send("POST", "", { name: "  " })).status).toBe(400);
    expect((await send("POST", "", { name: "X", examDate: "11.03.2027" })).status).toBe(400);
  });

  it("renames, archives, restores and deletes", async () => {
    const { body: created } = await send("POST", "", { name: "Statistics" });
    const id = created.id;

    const renamed = await send("PATCH", `/${id}`, {
      name: "Statistics I",
      examDate: null,
      semester: "Summer 2026",
    });
    expect(renamed.body).toMatchObject({ name: "Statistics I", semester: "Summer 2026", archivedAt: null });

    const archived = await send("PATCH", `/${id}`, { archived: true });
    expect(archived.body.archivedAt).not.toBeNull();
    const again = await send("PATCH", `/${id}`, { archived: true });
    expect(again.body.archivedAt).toBe(archived.body.archivedAt);
    expect((await send("PATCH", `/${id}`, { archived: false })).body.archivedAt).toBeNull();

    expect((await send("DELETE", `/${id}`)).status).toBe(204);
    expect((await send("GET", `/${id}`)).status).toBe(404);
    const list = await send<ModuleSummary[]>("GET", "");
    expect(list.body.map((m) => m.id)).not.toContain(id);
    // Soft delete: the row stays for sync.
    expect(await ctx.db.module.findUnique({ where: { id } })).not.toBeNull();
  });
});

describe("outline editing", () => {
  let moduleId: string;
  beforeAll(async () => {
    moduleId = (await send("POST", "", { name: "Linear Algebra" })).body.id;
  });

  it("adds chapters and sections, renames and reorders them", async () => {
    await send("POST", `/${moduleId}/outline`, { title: "Vector spaces" });
    const { body } = await send("POST", `/${moduleId}/outline`, { title: "Matrices" });
    const [vectors, matrices] = body.outline;
    if (!vectors || !matrices) throw new Error("missing chapters");

    const withSection = await send("POST", `/${moduleId}/outline`, { title: "Bases", parentId: vectors.id });
    expect(withSection.body.outline[0]?.children.map((n) => n.title)).toEqual(["Bases"]);

    const moved = await send("PATCH", `/outline/${matrices.id}`, { move: "up" });
    expect(moved.body.outline.map((n) => n.title)).toEqual(["Matrices", "Vector spaces"]);
    const top = await send("PATCH", `/outline/${matrices.id}`, { move: "up", title: "Matrices and maps" });
    expect(top.body.outline.map((n) => n.title)).toEqual(["Matrices and maps", "Vector spaces"]);
  });

  it("adds terms, sets goals, reorders and deletes them", async () => {
    const chapter = (await send("GET", `/${moduleId}`)).body.outline[0];
    if (!chapter) throw new Error("missing chapter");
    await send("POST", `/outline/${chapter.id}/terms`, { label: "Rank" });
    const { body } = await send("POST", `/outline/${chapter.id}/terms`, { label: "Determinant" });
    const [rank, det] = body.outline[0]?.terms ?? [];
    if (!rank || !det) throw new Error("missing terms");

    const goal = await send("PATCH", `/terms/${det.id}`, { goal: "until_exam", move: "up" });
    expect(goal.body.outline[0]?.terms.map((t) => [t.label, t.goal])).toEqual([
      ["Determinant", "until_exam"],
      ["Rank", null],
    ]);
    expect(goal.body.goals).toMatchObject({ until_exam: 1, unassigned: 1 });
    expect((await send("PATCH", `/terms/${det.id}`, { goal: "someday" })).status).toBe(400);

    const deleted = await send("DELETE", `/terms/${rank.id}`);
    expect(deleted.body.outline[0]?.terms.map((t) => t.label)).toEqual(["Determinant"]);
  });

  it("imports pasted text below the existing outline", async () => {
    const { body } = await send("POST", `/${moduleId}/outline/import`, {
      text: "Eigenvalues\n  Diagonalization",
    });
    expect(body.outline.map((n) => n.title)).toEqual(["Matrices and maps", "Vector spaces", "Eigenvalues"]);
    expect(body.outline[2]?.children[0]?.title).toBe("Diagonalization");
  });

  it("deletes a chapter with its sections and terms", async () => {
    const before = (await send("GET", `/${moduleId}`)).body;
    const vectors = before.outline.find((n) => n.title === "Vector spaces");
    if (!vectors) throw new Error("missing chapter");
    const { body } = await send("DELETE", `/outline/${vectors.id}`);
    expect(body.outline.map((n) => n.title)).not.toContain("Vector spaces");
    const section = await ctx.db.moduleOutlineNode.findFirst({ where: { title: "Bases" } });
    expect(section?.deletedAt).not.toBeNull();
  });

  it("answers 404 for unknown or deleted ids", async () => {
    expect((await send("POST", "/nope/outline", { title: "X" })).status).toBe(404);
    expect((await send("PATCH", "/outline/nope", { title: "X" })).status).toBe(404);
    expect((await send("DELETE", "/terms/nope")).status).toBe(404);
  });
});
