import type { DataContext } from "../db.ts";
import type { OutlineEntry } from "./link.ts";

/** The module outline flattened with the numbers the module view shows ("2.1") and each node's terms. */
export async function moduleOutline(ctx: DataContext, moduleId: string): Promise<OutlineEntry[]> {
  const nodes = await ctx.db.moduleOutlineNode.findMany({
    where: { moduleId, deletedAt: null },
    orderBy: { position: "asc" },
    include: { terms: { where: { deletedAt: null }, orderBy: { position: "asc" }, select: { label: true } } },
  });
  const result: OutlineEntry[] = [];
  const walk = (parentId: string | null, prefix: string) => {
    nodes
      .filter((n) => n.parentId === parentId)
      .forEach((n, i) => {
        const number = prefix ? `${prefix}.${i + 1}` : String(i + 1);
        result.push({ id: n.id, number, title: n.title, terms: n.terms.map((t) => t.label) });
        walk(n.id, number);
      });
  };
  walk(null, "");
  return result;
}
