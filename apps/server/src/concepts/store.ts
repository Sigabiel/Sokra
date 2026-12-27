/** The knowledge base as the Concepts view sees it: list, detail, graph, and merging and splitting concepts. */
import type {
  ConceptDetail,
  ConceptGraph,
  ConceptListItem,
  ConceptSource,
  ConceptSummary,
  LearningGoal,
  RelationType,
} from "@sokra/shared";
import { dedupeDefinitionCards, refreshDefinitionCards } from "../cards/definitions.ts";
import { endOfDay, retention } from "../cards/schedule.ts";
import { inRotation, loadCards } from "../cards/store.ts";
import type { DataContext } from "../db.ts";
import { alignStates } from "../lectures/states.ts";

const LIVE = { deletedAt: null } as const;
const DAY = 24 * 3600 * 1000;
const GOAL_ORDER: LearningGoal[] = ["long_term", "until_exam", "reference"];

export class ConceptNotFound extends Error {
  constructor() {
    super("concept_not_found");
  }
}

export class InvalidConceptChange extends Error {}

export function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "")
    : [];
}

/** A context's cited passages (`sourceQuotes`, { sectionId, quote }[]) by section ID. */
export function sourceQuotes(value: unknown): Map<string, string> {
  const result = new Map<string, string>();
  if (!Array.isArray(value)) return result;
  for (const entry of value) {
    const { sectionId, quote } = (entry ?? {}) as { sectionId?: unknown; quote?: unknown };
    if (typeof sectionId === "string" && typeof quote === "string" && quote.trim())
      result.set(sectionId, quote);
  }
  return result;
}

/** Lowercase, without accents and punctuation: how names and aliases are compared. */
export function nameKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Live concepts that appear in a live (not archived) module, or in none. */
export async function listConcepts(
  ctx: DataContext,
  filter: { q?: string; moduleId?: string } = {},
): Promise<ConceptListItem[]> {
  const concepts = await ctx.db.concept.findMany({
    where: LIVE,
    select: {
      id: true,
      name: true,
      aliases: true,
      contexts: {
        where: { ...LIVE, module: LIVE },
        select: { module: { select: { id: true, name: true } } },
      },
      _count: { select: { cards: { where: { ...LIVE, status: "active" } } } },
    },
  });
  const needle = filter.q ? nameKey(filter.q) : "";
  return concepts
    .map((c) => ({
      id: c.id,
      name: c.name,
      aliases: stringList(c.aliases),
      modules: c.contexts.map((x) => x.module),
      cards: c._count.cards,
    }))
    .filter(
      (c) =>
        (!filter.moduleId || c.modules.some((m) => m.id === filter.moduleId)) &&
        (!needle || [c.name, ...c.aliases].some((n) => nameKey(n).includes(needle))),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function sourcesFor(ctx: DataContext, sectionIds: string[]): Promise<Map<string, ConceptSource>> {
  if (sectionIds.length === 0) return new Map();
  const sections = await ctx.db.section.findMany({
    where: { id: { in: sectionIds } },
    select: {
      id: true,
      documentId: true,
      pageStart: true,
      title: true,
      text: true,
      document: { select: { title: true, deletedAt: true, url: true, site: true, trust: true } },
    },
  });
  return new Map(
    sections
      .filter((s) => !s.document.deletedAt)
      .map((s) => [
        s.id,
        {
          sectionId: s.id,
          documentId: s.documentId,
          label: s.document.title,
          page: s.pageStart,
          title: s.title,
          excerpt: excerptOf(s.text),
          url: s.document.url,
          site: s.document.site,
          trust: s.document.trust,
          quote: null,
        },
      ]),
  );
}

/** The first sentences of a section, without Markdown marks, for a source's quote. */
export function excerptOf(text: string, max = 220): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#+\s+/gm, "")
    .replace(/[*_`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "));
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")} …`;
}

/** Top-level chapter title of an outline node, for "where the concept sits". */
async function chapterTitles(ctx: DataContext, nodeIds: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (nodeIds.length === 0) return result;
  const nodes = await ctx.db.moduleOutlineNode.findMany({
    where: { id: { in: nodeIds } },
    select: { id: true, title: true, parent: { select: { title: true } } },
  });
  for (const n of nodes) result.set(n.id, n.parent ? `${n.parent.title} › ${n.title}` : n.title);
  return result;
}

export async function conceptDetail(ctx: DataContext, id: string, now = new Date()): Promise<ConceptDetail> {
  const concept = await ctx.db.concept.findFirst({
    where: { id, ...LIVE },
    include: {
      contexts: {
        where: { ...LIVE, module: LIVE },
        include: { module: { select: { name: true, unlocking: true } } },
      },
      terms: {
        where: { ...LIVE, outlineNode: { ...LIVE, module: LIVE } },
        include: { outlineNode: { select: { id: true, moduleId: true } } },
      },
      relationsFrom: { where: { ...LIVE, to: LIVE }, include: { to: { select: { id: true, name: true } } } },
      relationsTo: {
        where: { ...LIVE, from: LIVE },
        include: { from: { select: { id: true, name: true } } },
      },
    },
  });
  if (!concept) throw new ConceptNotFound();
  const cards = await loadCards(ctx, { conceptId: id, status: "active" });
  const sources = await sourcesFor(
    ctx,
    concept.contexts.flatMap((c) => stringList(c.sourceSectionIds)),
  );
  const chapters = await chapterTitles(
    ctx,
    concept.terms.map((t) => t.outlineNode.id),
  );
  const monthAgo = new Date(now.getTime() - 30 * DAY);
  const today = endOfDay(now);

  const contexts = concept.contexts
    .map((c) => {
      const terms = concept.terms.filter((t) => t.outlineNode.moduleId === c.moduleId);
      const goals = terms.map((t) => t.goal).filter((g): g is LearningGoal => Boolean(g));
      const goal = GOAL_ORDER.find((g) => goals.includes(g)) ?? null;
      const moduleCards = cards.filter((card) => card.row.moduleId === c.moduleId);
      return {
        id: c.id,
        moduleId: c.moduleId,
        moduleName: c.module.name,
        definition: c.definitionInContext,
        notation: c.notation,
        examples: stringList(c.examples),
        goal,
        terms: terms.map((t) => ({
          id: t.id,
          label: t.label,
          chapter: chapters.get(t.outlineNode.id) ?? "",
        })),
        sources: stringList(c.sourceSectionIds)
          .map((s) => sources.get(s))
          .filter((s): s is ConceptSource => Boolean(s))
          .map((s) => ({ ...s, quote: sourceQuotes(c.sourceQuotes).get(s.sectionId) ?? null })),
        weaklySourced: c.weaklySourced,
        cards: moduleCards.length,
        retention: retention(
          moduleCards.flatMap((card) => card.replayed.recalls.filter((r) => r.at >= monthAgo)),
        ),
        rotation:
          c.module.unlocking && terms[0]
            ? {
                termId: terms[0].id,
                state: terms.some((t) => t.state === "in_rotation")
                  ? ("in_rotation" as const)
                  : terms[0].state,
              }
            : null,
      };
    })
    .sort((a, b) => a.moduleName.localeCompare(b.moduleName));

  return {
    id: concept.id,
    name: concept.name,
    aliases: stringList(concept.aliases),
    shortDefinition: concept.shortDefinition,
    updatedAt: concept.updatedAt.toISOString(),
    contexts,
    relations: [
      ...concept.relationsFrom.map((r) => ({
        id: r.id,
        type: r.type as RelationType,
        direction: "out" as const,
        concept: r.to,
        createdAt: r.createdAt.toISOString(),
      })),
      ...concept.relationsTo.map((r) => ({
        id: r.id,
        type: r.type as RelationType,
        direction: "in" as const,
        concept: r.from,
        createdAt: r.createdAt.toISOString(),
      })),
    ],
    cards: cards.length,
    due: cards.filter((c) => inRotation(c) && c.replayed.card.due <= today).length,
    retention: retention(cards.flatMap((card) => card.replayed.recalls.filter((r) => r.at >= monthAgo))),
  };
}

/** Short form of a concept for the match queue: its contexts with definition and where it sits. */
export async function conceptSummaries(
  ctx: DataContext,
  ids: string[],
): Promise<Map<string, ConceptSummary>> {
  const concepts = await ctx.db.concept.findMany({
    where: { id: { in: ids } },
    include: {
      contexts: { where: { ...LIVE, module: LIVE }, include: { module: { select: { name: true } } } },
      terms: {
        where: { ...LIVE, outlineNode: LIVE },
        select: { outlineNode: { select: { id: true, moduleId: true } } },
      },
      _count: { select: { cards: { where: { ...LIVE, status: "active" } } } },
    },
  });
  const chapters = await chapterTitles(
    ctx,
    concepts.flatMap((c) => c.terms.map((t) => t.outlineNode.id)),
  );
  return new Map(
    concepts.map((c) => [
      c.id,
      {
        id: c.id,
        name: c.name,
        aliases: stringList(c.aliases),
        shortDefinition: c.shortDefinition,
        contexts: c.contexts.map((x) => {
          const term = c.terms.find((t) => t.outlineNode.moduleId === x.moduleId);
          return {
            moduleName: x.module.name,
            definition: x.definitionInContext,
            notation: x.notation,
            chapter: term ? (chapters.get(term.outlineNode.id) ?? null) : null,
          };
        }),
        cards: c._count.cards,
      },
    ]),
  );
}

export async function conceptGraph(ctx: DataContext): Promise<ConceptGraph> {
  const list = await listConcepts(ctx);
  const ids = new Set(list.map((c) => c.id));
  const relations = await ctx.db.conceptRelation.findMany({ where: LIVE });
  const modules = await ctx.db.module.findMany({
    where: { ...LIVE, archivedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  return {
    nodes: list.map((c) => ({
      id: c.id,
      name: c.name,
      moduleIds: c.modules.map((m) => m.id),
      cards: c.cards,
    })),
    edges: relations
      .filter((r) => ids.has(r.fromId) && ids.has(r.toId))
      .map((r) => ({ id: r.id, from: r.fromId, to: r.toId, type: r.type as RelationType })),
    modules,
  };
}

/** Adds a relation (or brings back a removed one). Relations are directed; "related" and "distinct_from" are read both ways. */
export async function addRelation(
  ctx: DataContext,
  fromId: string,
  toId: string,
  type: RelationType,
): Promise<string> {
  if (fromId === toId) throw new InvalidConceptChange("relation_to_itself");
  const found = await ctx.db.concept.count({ where: { id: { in: [fromId, toId] }, ...LIVE } });
  if (found !== 2) throw new ConceptNotFound();
  const symmetric = type === "related" || type === "distinct_from";
  if (symmetric) {
    const reverse = await ctx.db.conceptRelation.findFirst({
      where: { fromId: toId, toId: fromId, type, ...LIVE },
    });
    if (reverse) return reverse.id;
  }
  const relation = await ctx.db.conceptRelation.upsert({
    where: { fromId_toId_type: { fromId, toId, type } },
    create: { fromId, toId, type, deviceId: ctx.deviceId },
    update: { deletedAt: null, deviceId: ctx.deviceId },
  });
  return relation.id;
}

/**
 * Merges `otherId` into `keepId`: contexts, outline terms, cards, mentions and relations move over,
 * the other name becomes an alias, and the other concept is soft-deleted with a pointer to the kept one.
 * Where both have a context in the same module, the kept context stays and gains the other's sources.
 */
export async function mergeConcepts(
  ctx: DataContext,
  keepId: string,
  otherId: string,
  keepName: "this" | "other",
): Promise<void> {
  if (keepId === otherId) throw new InvalidConceptChange("merge_with_itself");
  const { db, deviceId } = ctx;
  const [keep, other] = await Promise.all([
    db.concept.findFirst({ where: { id: keepId, ...LIVE }, include: { contexts: { where: LIVE } } }),
    db.concept.findFirst({ where: { id: otherId, ...LIVE }, include: { contexts: { where: LIVE } } }),
  ]);
  if (!keep || !other) throw new ConceptNotFound();
  const now = new Date();

  await db.$transaction(async (tx) => {
    const name = keepName === "other" ? other.name : keep.name;
    const seen = new Set([nameKey(name)]);
    const aliases: string[] = [];
    for (const alias of [keep.name, other.name, ...stringList(keep.aliases), ...stringList(other.aliases)]) {
      if (seen.has(nameKey(alias))) continue;
      seen.add(nameKey(alias));
      aliases.push(alias);
    }
    await tx.concept.update({
      where: { id: keepId },
      data: { name, aliases, shortDefinition: keep.shortDefinition || other.shortDefinition, deviceId },
    });

    for (const context of other.contexts) {
      const target = keep.contexts.find((c) => c.moduleId === context.moduleId);
      if (!target) {
        await tx.conceptContext.update({ where: { id: context.id }, data: { conceptId: keepId, deviceId } });
        continue;
      }
      const sources = [
        ...new Set([...stringList(target.sourceSectionIds), ...stringList(context.sourceSectionIds)]),
      ];
      await tx.conceptContext.update({
        where: { id: target.id },
        data: {
          sourceSectionIds: sources,
          sourceQuotes: [
            ...new Map([...sourceQuotes(context.sourceQuotes), ...sourceQuotes(target.sourceQuotes)]),
          ].map(([sectionId, quote]) => ({ sectionId, quote })),
          notation: target.notation ?? context.notation,
          definitionInContext: target.definitionInContext || context.definitionInContext,
          deviceId,
        },
      });
      await tx.card.updateMany({
        where: { conceptContextId: context.id },
        data: { conceptContextId: target.id, deviceId },
      });
      await tx.conceptContext.update({ where: { id: context.id }, data: { deletedAt: now, deviceId } });
    }

    await tx.moduleTerm.updateMany({ where: { conceptId: otherId }, data: { conceptId: keepId, deviceId } });
    await tx.card.updateMany({ where: { conceptId: otherId }, data: { conceptId: keepId, deviceId } });
    // Both may have had a definition card in a module: keep one, showing the merged name.
    await dedupeDefinitionCards(tx, deviceId, keepId, now);
    await alignStates({ db: tx, deviceId }, keepId);
    const merged = { name, shortDefinition: keep.shortDefinition || other.shortDefinition };
    for (const before of [keep, other]) await refreshDefinitionCards(tx, deviceId, keepId, before, merged);

    const mentions = await tx.sectionMention.findMany({ where: { conceptId: otherId } });
    for (const m of mentions) {
      await tx.sectionMention.upsert({
        where: { sectionId_conceptId: { sectionId: m.sectionId, conceptId: keepId } },
        create: { sectionId: m.sectionId, conceptId: keepId },
        update: {},
      });
    }
    await tx.sectionMention.deleteMany({ where: { conceptId: otherId } });

    const relations = await tx.conceptRelation.findMany({
      where: { OR: [{ fromId: otherId }, { toId: otherId }], ...LIVE },
    });
    for (const r of relations) {
      const fromId = r.fromId === otherId ? keepId : r.fromId;
      const toId = r.toId === otherId ? keepId : r.toId;
      await tx.conceptRelation.update({ where: { id: r.id }, data: { deletedAt: now, deviceId } });
      // A relation between the two merged concepts (e.g. "distinct from") no longer means anything.
      if (fromId === toId) continue;
      await tx.conceptRelation.upsert({
        where: { fromId_toId_type: { fromId, toId, type: r.type } },
        create: { fromId, toId, type: r.type, deviceId },
        update: { deletedAt: null, deviceId },
      });
    }

    await tx.conceptMatch.updateMany({
      where: { OR: [{ conceptAId: otherId }, { conceptBId: otherId }], status: "open", ...LIVE },
      data: { deletedAt: now, deviceId },
    });
    await tx.concept.update({
      where: { id: otherId },
      data: { deletedAt: now, mergedIntoId: keepId, deviceId },
    });
  });
}

/**
 * Moves one module's context out into a concept of its own (same name, the context's definition),
 * with that module's outline terms, cards and source mentions. The pair is remembered as decided,
 * so the match check does not suggest merging them again. Returns the new concept's id.
 */
export async function splitConcept(ctx: DataContext, id: string, moduleId: string): Promise<string> {
  const { db, deviceId } = ctx;
  const concept = await db.concept.findFirst({
    where: { id, ...LIVE },
    include: { contexts: { where: LIVE } },
  });
  if (!concept) throw new ConceptNotFound();
  const context = concept.contexts.find((c) => c.moduleId === moduleId);
  if (!context) throw new InvalidConceptChange("no_context_in_module");
  if (concept.contexts.length < 2) throw new InvalidConceptChange("only_context");

  return db.$transaction(async (tx) => {
    const created = await tx.concept.create({
      data: {
        name: concept.name,
        aliases: stringList(concept.aliases),
        shortDefinition: context.definitionInContext || concept.shortDefinition,
        lang: concept.lang,
        deviceId,
      },
    });
    await tx.conceptContext.update({ where: { id: context.id }, data: { conceptId: created.id, deviceId } });
    await tx.moduleTerm.updateMany({
      where: { conceptId: id, outlineNode: { moduleId } },
      data: { conceptId: created.id, deviceId },
    });
    await tx.card.updateMany({
      where: { conceptId: id, moduleId },
      data: { conceptId: created.id, deviceId },
    });
    const sectionIds = stringList(context.sourceSectionIds);
    // Mentions follow the moved context, unless another context of the old concept also cites the section.
    const kept = new Set(
      concept.contexts.filter((c) => c.id !== context.id).flatMap((c) => stringList(c.sourceSectionIds)),
    );
    for (const sectionId of sectionIds) {
      await tx.sectionMention.upsert({
        where: { sectionId_conceptId: { sectionId, conceptId: created.id } },
        create: { sectionId, conceptId: created.id },
        update: {},
      });
      if (!kept.has(sectionId)) await tx.sectionMention.deleteMany({ where: { sectionId, conceptId: id } });
    }
    const [a, b] = [id, created.id].sort();
    await tx.conceptMatch.create({
      data: {
        conceptAId: a ?? id,
        conceptBId: b ?? created.id,
        kind: "same",
        confidence: "high",
        reason: "Split by the learner.",
        status: "rejected",
        deviceId,
      },
    });
    return created.id;
  });
}
