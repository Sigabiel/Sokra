import type { ApiError, ModuleDetail, ModuleSummary, OutlineNodeDto } from "@sokra/shared";
import { Hono } from "hono";
import type { DataContext } from "../db.ts";

const iso = (date: Date | null) => date?.toISOString() ?? null;

function summary(m: {
  id: string;
  name: string;
  semester: string | null;
  examDate: Date | null;
  archivedAt: Date | null;
}): ModuleSummary {
  return {
    id: m.id,
    name: m.name,
    semester: m.semester,
    examDate: iso(m.examDate),
    archivedAt: iso(m.archivedAt),
  };
}

/** Builds the outline tree from flat rows, ordered by position. */
function buildOutline(
  nodes: { id: string; parentId: string | null; position: number; title: string }[],
  terms: {
    id: string;
    outlineNodeId: string;
    label: string;
    conceptId: string | null;
    goal: OutlineNodeDto["terms"][number]["goal"];
  }[],
): OutlineNodeDto[] {
  const byId = new Map<string, OutlineNodeDto>();
  const sorted = [...nodes].sort((a, b) => a.position - b.position);
  for (const node of sorted) byId.set(node.id, { id: node.id, title: node.title, terms: [], children: [] });
  for (const term of terms) {
    byId.get(term.outlineNodeId)?.terms.push({
      id: term.id,
      label: term.label,
      conceptId: term.conceptId,
      goal: term.goal,
    });
  }
  const roots: OutlineNodeDto[] = [];
  for (const node of sorted) {
    const dto = byId.get(node.id);
    if (!dto) continue;
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    (parent ? parent.children : roots).push(dto);
  }
  return roots;
}

export function moduleRoutes({ db }: DataContext) {
  return new Hono()
    .get("/", async (c) => {
      const modules = await db.module.findMany({
        where: { deletedAt: null },
        orderBy: [{ archivedAt: "asc" }, { name: "asc" }],
      });
      return c.json<ModuleSummary[]>(modules.map(summary));
    })
    .get("/:id", async (c) => {
      const module = await db.module.findFirst({
        where: { id: c.req.param("id"), deletedAt: null },
        include: {
          outline: {
            where: { deletedAt: null },
            include: { terms: { where: { deletedAt: null }, orderBy: { position: "asc" } } },
          },
        },
      });
      if (!module) return c.json<ApiError>({ error: "module_not_found" }, 404);
      const terms = module.outline.flatMap((node) => node.terms);
      return c.json<ModuleDetail>({ ...summary(module), outline: buildOutline(module.outline, terms) });
    });
}
