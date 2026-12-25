import {
  type ApiError,
  type ChapterProgress,
  type ExtractionStatus,
  type GoalCounts,
  LEARNING_GOALS,
  type ModuleDetail,
  type ModuleSummary,
  type OutlineNodeDto,
  type SectionLinkStatus,
  type TermSource,
} from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AiContext } from "../ai/run.ts";
import { syncDefinitionCards } from "../cards/definitions.ts";
import { loadCards } from "../cards/store.ts";
import { ConceptExtractor } from "../concepts/extract.ts";
import { sourceQuotes } from "../concepts/store.ts";
import type { LearningGoal, TermState } from "../generated/prisma/enums.ts";
import { SectionLinker } from "../ingest/relink.ts";
import {
  type ConceptCards,
  cardsByConcept,
  counts,
  isLapsing,
  isLearned,
  progressOf,
} from "../lectures/progress.ts";
import { initialTermState, setTermState, setUnlocking } from "../lectures/states.ts";
import { type ParsedNode, parseOutline } from "../modules/outline-text.ts";

const iso = (date: Date | null) => date?.toISOString() ?? null;
/** Exam dates are calendar dates, stored as UTC midnight. */
const toDay = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const fromDay = (day: string | null | undefined) =>
  day === undefined ? undefined : day === null ? null : new Date(`${day}T00:00:00Z`);

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(v)))
  .nullish();
const move = z.enum(["up", "down"]).optional();

const moduleInput = z.object({
  name: text(120),
  semester: optionalText(60),
  lecturer: optionalText(120),
  examDate: day,
  outline: z.string().max(50_000).optional(),
});
const moduleUpdate = z.object({
  name: text(120).optional(),
  semester: optionalText(60),
  lecturer: optionalText(120),
  examDate: day,
  archived: z.boolean().optional(),
  unlocking: z.boolean().optional(),
});
const nodeInput = z.object({ title: text(200), parentId: z.string().nullish() });
const nodeUpdate = z.object({ title: text(200).optional(), move });
const termInput = z.object({ label: text(200) });
const termUpdate = z.object({
  label: text(200).optional(),
  goal: z.enum(LEARNING_GOALS).nullish(),
  move,
  state: z.enum(["not_covered", "in_rotation", "known"]).optional(),
});
const extractionInput = z.object({ nodeId: z.string().nullish() });
const importInput = z.object({ text: z.string().min(1).max(50_000) });

class NotFound extends Error {}

type Row = {
  id: string;
  parentId: string | null;
  position: number;
  title: string;
  sourceSectionIds: unknown;
};
type TermRow = {
  id: string;
  outlineNodeId: string;
  label: string;
  conceptId: string | null;
  goal: LearningGoal | null;
  suggested: boolean;
  examHint: boolean;
  state: TermState;
  concept: {
    shortDefinition: string;
    contexts: {
      moduleId: string;
      definitionInContext: string;
      notation: string | null;
      sourceSectionIds: unknown;
      sourceQuotes: unknown;
      weaklySourced: boolean;
    }[];
  } | null;
};

const contextOf = (term: TermRow, moduleId: string) =>
  term.concept?.contexts.find((c) => c.moduleId === moduleId);
const idList = (ids: unknown): string[] =>
  Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
const sourceIds = (term: TermRow, moduleId: string): string[] =>
  idList(contextOf(term, moduleId)?.sourceSectionIds);

/** Builds the outline tree from flat rows, ordered by position. */
function buildOutline(
  moduleId: string,
  nodes: Row[],
  terms: TermRow[],
  sources: Map<string, TermSource>,
  cards: Map<string, ConceptCards>,
  now: Date,
): OutlineNodeDto[] {
  const byId = new Map<string, OutlineNodeDto>();
  const sorted = [...nodes].sort((a, b) => a.position - b.position);
  const pick = (ids: string[], quotes = new Map<string, string>()) =>
    ids
      .map((id) => sources.get(id))
      .filter((s): s is TermSource => Boolean(s))
      .map((s) => ({ ...s, quote: quotes.get(s.sectionId) ?? null }));
  for (const node of sorted)
    byId.set(node.id, {
      id: node.id,
      title: node.title,
      sources: pick(idList(node.sourceSectionIds)),
      terms: [],
      children: [],
    });
  for (const term of terms) {
    const context = contextOf(term, moduleId);
    const conceptCards = term.conceptId ? cards.get(term.conceptId) : undefined;
    byId.get(term.outlineNodeId)?.terms.push({
      id: term.id,
      label: term.label,
      conceptId: term.conceptId,
      goal: term.goal,
      suggested: term.suggested,
      examHint: term.examHint,
      state: term.state,
      learned: isLearned(term.state, conceptCards),
      lapsing: isLapsing(term.state, conceptCards, now),
      definition: context?.definitionInContext || term.concept?.shortDefinition || null,
      notation: context?.notation ?? null,
      sources: pick(sourceIds(term, moduleId), sourceQuotes(context?.sourceQuotes)),
      weaklySourced: context?.weaklySourced ?? false,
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

function countGoals(terms: { goal: LearningGoal | null }[]): GoalCounts {
  const counts: GoalCounts = { long_term: 0, until_exam: 0, reference: 0, unassigned: 0 };
  for (const term of terms) counts[term.goal ?? "unassigned"]++;
  return counts;
}

const LIVE = { deletedAt: null } as const;
const moduleInclude = {
  outline: {
    where: LIVE,
    include: {
      terms: {
        where: LIVE,
        orderBy: { position: "asc" as const },
        include: {
          concept: {
            select: {
              shortDefinition: true,
              contexts: {
                where: LIVE,
                select: {
                  moduleId: true,
                  definitionInContext: true,
                  notation: true,
                  sourceSectionIds: true,
                  sourceQuotes: true,
                  weaklySourced: true,
                },
              },
            },
          },
        },
      },
    },
  },
};

type ModuleRow = {
  id: string;
  name: string;
  semester: string | null;
  lecturer: string | null;
  examDate: Date | null;
  archivedAt: Date | null;
  kind: "material" | "research";
  unlocking: boolean;
  outline: (Row & { terms: TermRow[] })[];
};

function summary(m: ModuleRow): ModuleSummary {
  return {
    id: m.id,
    name: m.name,
    semester: m.semester,
    lecturer: m.lecturer,
    examDate: toDay(m.examDate),
    archivedAt: iso(m.archivedAt),
    kind: m.kind,
    chapterCount: m.outline.filter((n) => !n.parentId).length,
    goals: countGoals(m.outline.flatMap((n) => n.terms)),
  };
}

/** Progress per chapter (a top-level node with everything below it), in outline order. */
export function chapterProgress(outline: OutlineNodeDto[]): ChapterProgress[] {
  const termsOf = (node: OutlineNodeDto): OutlineNodeDto["terms"] => [
    ...node.terms,
    ...node.children.flatMap(termsOf),
  ];
  return outline.map((node, i) => ({
    id: node.id,
    number: String(i + 1),
    title: node.title,
    ...progressOf(termsOf(node).filter(counts)),
  }));
}

function detail(
  m: ModuleRow,
  sources: Map<string, TermSource>,
  dismissed: ModuleDetail["dismissed"],
  cards: Map<string, ConceptCards>,
  continueLecture: (chapterId: string) => string | null,
  now: Date,
): ModuleDetail {
  const outline = buildOutline(
    m.id,
    m.outline,
    m.outline.flatMap((n) => n.terms),
    sources,
    cards,
    now,
  );
  const chapters = chapterProgress(outline);
  const next = chapters.find((c) => c.total > c.known + c.inRotation) ?? null;
  return {
    ...summary(m),
    dismissed,
    outline,
    unlocking: m.unlocking,
    progress: progressOf(
      outline
        .flatMap(function all(n): OutlineNodeDto["terms"] {
          return [...n.terms, ...n.children.flatMap(all)];
        })
        .filter(counts),
    ),
    chapters,
    nextChapterId: next?.id ?? null,
    continueLectureId: next ? continueLecture(next.id) : null,
  };
}

function fail(c: Context, error: unknown) {
  if (error instanceof NotFound) return c.json<ApiError>({ error: error.message }, 404);
  if (error instanceof z.ZodError) return c.json<ApiError>({ error: "invalid_request" }, 400);
  throw error;
}

export function moduleRoutes(
  ctx: AiContext,
  extractor = new ConceptExtractor(ctx),
  linker = new SectionLinker(ctx),
) {
  const { db, deviceId } = ctx;
  async function load(id: string) {
    const module = await db.module.findFirst({ where: { id, ...LIVE }, include: moduleInclude });
    if (!module) throw new NotFound("module_not_found");
    return module;
  }
  const loadDetail = async (id: string) => {
    const module = await load(id);
    const ids = module.outline.flatMap((n) => [
      ...idList(n.sourceSectionIds),
      ...n.terms.flatMap((t) => sourceIds(t, module.id)),
    ]);
    const sections = ids.length
      ? await db.section.findMany({
          where: { id: { in: ids }, document: LIVE },
          select: {
            id: true,
            title: true,
            pageStart: true,
            documentId: true,
            document: { select: { title: true, url: true, site: true, trust: true } },
          },
        })
      : [];
    const sources = new Map(
      sections.map((s): [string, TermSource] => [
        s.id,
        {
          sectionId: s.id,
          documentId: s.documentId,
          documentTitle: s.document.title,
          title: s.title,
          page: s.pageStart,
          documentUrl: s.document.url,
          site: s.document.site,
          trust: s.document.trust,
          quote: null,
        },
      ]),
    );
    const dismissed = await db.moduleTerm.findMany({
      where: { suggested: true, deletedAt: { not: null }, outlineNode: { moduleId: module.id, ...LIVE } },
      orderBy: { label: "asc" },
      select: { id: true, label: true, outlineNode: { select: { title: true } } },
    });
    const cards = cardsByConcept(await loadCards(ctx, { moduleId: module.id, status: "active" }));
    // The newest lecture on a chapter that has started: "Continue lecture" opens it.
    const lectures = await db.session.findMany({
      where: { ...LIVE, moduleId: module.id, kind: "lecture", repeatTermId: null, messages: { some: LIVE } },
      orderBy: { updatedAt: "desc" },
      select: { id: true, outlineNodeId: true },
    });
    return detail(
      module,
      sources,
      dismissed.map((d) => ({ id: d.id, label: d.label, chapter: d.outlineNode.title })),
      cards,
      (chapterId) => lectures.find((l) => l.outlineNodeId === chapterId)?.id ?? null,
      new Date(),
    );
  };
  const extraction = async (moduleId: string): Promise<ExtractionStatus> => ({
    ...extractor.get(moduleId),
    available: extractor.purpose() !== null,
    chaptersWithMaterial: (await extractor.chapters(moduleId)).length,
  });

  async function nextPosition(
    where: { moduleId: string; parentId: string | null } | { outlineNodeId: string },
  ) {
    const last =
      "moduleId" in where
        ? await db.moduleOutlineNode.findFirst({
            where: { ...where, ...LIVE },
            orderBy: { position: "desc" },
          })
        : await db.moduleTerm.findFirst({ where: { ...where, ...LIVE }, orderBy: { position: "desc" } });
    return (last?.position ?? 0) + 1;
  }

  /** Appends parsed outline nodes (and their terms) under `parentId`. */
  async function insertOutline(moduleId: string, parsed: ParsedNode[], parentId: string | null) {
    let position = await nextPosition({ moduleId, parentId });
    for (const node of parsed) {
      const created = await db.moduleOutlineNode.create({
        data: { moduleId, parentId, title: node.title.slice(0, 200), position: position++, deviceId },
      });
      for (const [i, label] of node.terms.entries()) {
        await db.moduleTerm.create({
          data: { outlineNodeId: created.id, label: label.slice(0, 200), position: i + 1, deviceId },
        });
      }
      await insertOutline(moduleId, node.children, created.id);
    }
  }

  async function nodeOf(id: string) {
    const node = await db.moduleOutlineNode.findFirst({ where: { id, ...LIVE, module: LIVE } });
    if (!node) throw new NotFound("outline_node_not_found");
    return node;
  }
  async function termOf(id: string) {
    const term = await db.moduleTerm.findFirst({
      where: { id, ...LIVE, outlineNode: { ...LIVE, module: LIVE } },
      include: { outlineNode: true },
    });
    if (!term) throw new NotFound("term_not_found");
    return term;
  }

  /**
   * After a term is deleted: removes the module's view of its concept when no other term of the module
   * uses it, and the concept itself when no term anywhere does. Dismissed terms count as users,
   * since they can be restored.
   */
  async function dropUnusedConcept(conceptId: string, moduleId: string, now: Date) {
    const users = { conceptId, OR: [{ deletedAt: null }, { suggested: true }] };
    const inModule = await db.moduleTerm.count({ where: { ...users, outlineNode: { moduleId, ...LIVE } } });
    if (inModule === 0) {
      await db.conceptContext.updateMany({
        where: { conceptId, moduleId, ...LIVE },
        data: { deletedAt: now, deviceId },
      });
      await db.sectionMention.deleteMany({ where: { conceptId, section: { document: { moduleId } } } });
    }
    if ((await db.moduleTerm.count({ where: users })) === 0) {
      await db.concept.update({ where: { id: conceptId }, data: { deletedAt: now, deviceId } });
    }
  }

  /** Swaps position with the previous or next sibling. */
  async function moveRow(
    kind: "node" | "term",
    row: { id: string; position: number },
    siblings: { id: string; position: number }[],
    direction: "up" | "down",
  ) {
    const sorted = [...siblings].sort((a, b) => a.position - b.position);
    const index = sorted.findIndex((s) => s.id === row.id);
    const other = sorted[direction === "up" ? index - 1 : index + 1];
    if (!other) return;
    const update = (id: string, position: number) =>
      kind === "node"
        ? db.moduleOutlineNode.update({ where: { id }, data: { position, deviceId } })
        : db.moduleTerm.update({ where: { id }, data: { position, deviceId } });
    await db.$transaction([update(row.id, other.position), update(other.id, row.position)]);
  }

  /** Soft-deletes a node with everything below it. */
  async function deleteNode(id: string, now: Date) {
    const children = await db.moduleOutlineNode.findMany({ where: { parentId: id, ...LIVE } });
    for (const child of children) await deleteNode(child.id, now);
    await db.moduleTerm.updateMany({
      where: { outlineNodeId: id, ...LIVE },
      data: { deletedAt: now, deviceId },
    });
    await db.moduleOutlineNode.update({ where: { id }, data: { deletedAt: now, deviceId } });
  }

  return (
    new Hono()
      .get("/", async (c) => {
        const modules = await db.module.findMany({
          where: LIVE,
          include: moduleInclude,
          orderBy: [{ archivedAt: "asc" }, { name: "asc" }],
        });
        return c.json<ModuleSummary[]>(modules.map(summary));
      })
      .post("/", async (c) => {
        try {
          const body = moduleInput.parse(await c.req.json());
          const created = await db.module.create({
            data: {
              name: body.name,
              semester: body.semester ?? null,
              lecturer: body.lecturer ?? null,
              examDate: fromDay(body.examDate) ?? null,
              deviceId,
            },
          });
          if (body.outline?.trim()) await insertOutline(created.id, parseOutline(body.outline), null);
          return c.json<ModuleDetail>(await loadDetail(created.id), 201);
        } catch (error) {
          return fail(c, error);
        }
      })
      .get("/:id", async (c) => {
        try {
          return c.json<ModuleDetail>(await loadDetail(c.req.param("id")));
        } catch (error) {
          return fail(c, error);
        }
      })
      .get("/:id/extraction", async (c) => {
        try {
          const id = c.req.param("id");
          await load(id);
          return c.json<ExtractionStatus>(await extraction(id));
        } catch (error) {
          return fail(c, error);
        }
      })
      .post("/:id/extraction", async (c) => {
        try {
          const id = c.req.param("id");
          await load(id);
          const body = extractionInput.parse(await c.req.json().catch(() => ({})));
          if (!extractor.purpose()) return c.json<ApiError>({ error: "no_text_model" }, 400);
          if (body.nodeId) await nodeOf(body.nodeId);
          if (!extractor.start(id, body.nodeId ?? undefined))
            return c.json<ApiError>({ error: "extraction_running" }, 409);
          return c.json<ExtractionStatus>(await extraction(id), 202);
        } catch (error) {
          return fail(c, error);
        }
      })
      .get("/:id/section-links", async (c) => {
        try {
          const id = c.req.param("id");
          await load(id);
          return c.json<SectionLinkStatus>(linker.get(id));
        } catch (error) {
          return fail(c, error);
        }
      })
      .post("/:id/section-links", async (c) => {
        try {
          const id = c.req.param("id");
          await load(id);
          // A run that is already going does the same work: report it instead of failing.
          linker.start(id);
          return c.json<SectionLinkStatus>(linker.get(id), 202);
        } catch (error) {
          return fail(c, error);
        }
      })
      .patch("/:id", async (c) => {
        try {
          const id = c.req.param("id");
          const current = await load(id);
          const body = moduleUpdate.parse(await c.req.json());
          await db.module.update({
            where: { id },
            data: {
              name: body.name,
              semester: body.semester,
              lecturer: body.lecturer,
              examDate: fromDay(body.examDate),
              archivedAt:
                body.archived === undefined
                  ? undefined
                  : body.archived
                    ? (current.archivedAt ?? new Date())
                    : null,
              deviceId,
            },
          });
          if (body.unlocking !== undefined && body.unlocking !== current.unlocking)
            await setUnlocking(ctx, id, body.unlocking);
          return c.json<ModuleDetail>(await loadDetail(id));
        } catch (error) {
          return fail(c, error);
        }
      })
      .delete("/:id", async (c) => {
        try {
          const id = c.req.param("id");
          await load(id);
          // Soft delete (sync rule): the outline stays attached, hidden with its module.
          await db.module.update({ where: { id }, data: { deletedAt: new Date(), deviceId } });
          return c.body(null, 204);
        } catch (error) {
          return fail(c, error);
        }
      })
      // ---------- Outline ----------
      .post("/:id/outline", async (c) => {
        try {
          const moduleId = c.req.param("id");
          await load(moduleId);
          const body = nodeInput.parse(await c.req.json());
          const parentId = body.parentId ?? null;
          if (parentId && (await nodeOf(parentId)).moduleId !== moduleId)
            throw new NotFound("outline_node_not_found");
          await db.moduleOutlineNode.create({
            data: {
              moduleId,
              parentId,
              title: body.title,
              position: await nextPosition({ moduleId, parentId }),
              deviceId,
            },
          });
          return c.json<ModuleDetail>(await loadDetail(moduleId), 201);
        } catch (error) {
          return fail(c, error);
        }
      })
      .post("/:id/outline/import", async (c) => {
        try {
          const moduleId = c.req.param("id");
          await load(moduleId);
          const body = importInput.parse(await c.req.json());
          await insertOutline(moduleId, parseOutline(body.text), null);
          // Material uploaded before the outline finds its chapters now.
          linker.start(moduleId);
          return c.json<ModuleDetail>(await loadDetail(moduleId));
        } catch (error) {
          return fail(c, error);
        }
      })
      .patch("/outline/:nodeId", async (c) => {
        try {
          const node = await nodeOf(c.req.param("nodeId"));
          const body = nodeUpdate.parse(await c.req.json());
          if (body.title) {
            await db.moduleOutlineNode.update({
              where: { id: node.id },
              data: { title: body.title, deviceId },
            });
          }
          if (body.move) {
            const siblings = await db.moduleOutlineNode.findMany({
              where: { moduleId: node.moduleId, parentId: node.parentId, ...LIVE },
            });
            await moveRow("node", node, siblings, body.move);
          }
          return c.json<ModuleDetail>(await loadDetail(node.moduleId));
        } catch (error) {
          return fail(c, error);
        }
      })
      .delete("/outline/:nodeId", async (c) => {
        try {
          const node = await nodeOf(c.req.param("nodeId"));
          await deleteNode(node.id, new Date());
          return c.json<ModuleDetail>(await loadDetail(node.moduleId));
        } catch (error) {
          return fail(c, error);
        }
      })
      // ---------- Terms ----------
      .post("/outline/:nodeId/terms", async (c) => {
        try {
          const node = await nodeOf(c.req.param("nodeId"));
          const body = termInput.parse(await c.req.json());
          await db.moduleTerm.create({
            data: {
              outlineNodeId: node.id,
              label: body.label,
              position: await nextPosition({ outlineNodeId: node.id }),
              state: await initialTermState(db, node.moduleId),
              deviceId,
            },
          });
          return c.json<ModuleDetail>(await loadDetail(node.moduleId), 201);
        } catch (error) {
          return fail(c, error);
        }
      })
      .patch("/terms/:termId", async (c) => {
        try {
          const term = await termOf(c.req.param("termId"));
          const body = termUpdate.parse(await c.req.json());
          if (body.label !== undefined || body.goal !== undefined) {
            await db.moduleTerm.update({
              where: { id: term.id },
              // Any decision of the learner makes a suggestion their own.
              data: { label: body.label, goal: body.goal, suggested: false, deviceId },
            });
            // Choosing to learn a concept gives it a definition card.
            if (body.goal) await syncDefinitionCards(ctx, term.outlineNode.moduleId);
          }
          // By hand: into the rotation, out of it, or known. Cards follow the state.
          if (body.state !== undefined && body.state !== term.state)
            await setTermState(ctx, term.id, body.state);
          if (body.move) {
            const siblings = await db.moduleTerm.findMany({
              where: { outlineNodeId: term.outlineNodeId, ...LIVE },
            });
            await moveRow("term", term, siblings, body.move);
          }
          return c.json<ModuleDetail>(await loadDetail(term.outlineNode.moduleId));
        } catch (error) {
          return fail(c, error);
        }
      })
      .post("/terms/:termId/restore", async (c) => {
        try {
          const term = await db.moduleTerm.findFirst({
            where: { id: c.req.param("termId"), suggested: true, deletedAt: { not: null } },
            include: { outlineNode: true },
          });
          if (!term || term.outlineNode.deletedAt) throw new NotFound("term_not_found");
          await db.moduleTerm.update({ where: { id: term.id }, data: { deletedAt: null, deviceId } });
          return c.json<ModuleDetail>(await loadDetail(term.outlineNode.moduleId));
        } catch (error) {
          return fail(c, error);
        }
      })
      .post("/:id/dismissed/restore", async (c) => {
        try {
          const id = c.req.param("id");
          await load(id);
          await db.moduleTerm.updateMany({
            where: { suggested: true, deletedAt: { not: null }, outlineNode: { moduleId: id, ...LIVE } },
            data: { deletedAt: null, deviceId },
          });
          return c.json<ModuleDetail>(await loadDetail(id));
        } catch (error) {
          return fail(c, error);
        }
      })
      .post("/terms/:termId/dismiss", async (c) => {
        try {
          // Dismissing keeps the proposal as rejected, so extraction does not propose it again.
          const term = await termOf(c.req.param("termId"));
          if (!term.suggested) return c.json<ApiError>({ error: "not_a_suggestion" }, 400);
          await db.moduleTerm.update({ where: { id: term.id }, data: { deletedAt: new Date(), deviceId } });
          return c.json<ModuleDetail>(await loadDetail(term.outlineNode.moduleId));
        } catch (error) {
          return fail(c, error);
        }
      })
      .delete("/terms/:termId", async (c) => {
        try {
          // Deleting removes the term for good, also from the dismissed list, and with it what
          // extraction stored for it, unless another term still uses the concept.
          const term = await db.moduleTerm.findFirst({
            where: {
              id: c.req.param("termId"),
              OR: [{ deletedAt: null }, { suggested: true }],
              outlineNode: { ...LIVE, module: LIVE },
            },
            include: { outlineNode: true },
          });
          if (!term) throw new NotFound("term_not_found");
          const now = new Date();
          await db.moduleTerm.update({
            where: { id: term.id },
            data: { deletedAt: term.deletedAt ?? now, suggested: false, deviceId },
          });
          if (term.conceptId) await dropUnusedConcept(term.conceptId, term.outlineNode.moduleId, now);
          return c.json<ModuleDetail>(await loadDetail(term.outlineNode.moduleId));
        } catch (error) {
          return fail(c, error);
        }
      })
  );
}
