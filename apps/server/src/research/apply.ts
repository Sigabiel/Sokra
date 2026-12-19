/**
 * "Create module": writes a reviewed research plan into the run's module. Chapters become outline
 * nodes (with the sources they were built from), concepts become terms linked to concepts of the
 * knowledge base, with their definition in this module, cited sections and quotes, relations, and a
 * definition card, suspended: known concepts keep it so, the others start "not covered" until a
 * lecture (or the learner, by hand) unlocks them. The module unlocks concepts one by one. Runs once per run:
 * afterwards the plan never touches the module again.
 */
import type { ResearchModuleInput, ResearchModuleResult, ResearchPlan, ResearchSource } from "@sokra/shared";
import { z } from "zod";
import type { AiContext } from "../ai/run.ts";
import { syncDefinitionCards } from "../cards/definitions.ts";
import { nameKey, sourceQuotes, stringList } from "../concepts/store.ts";
import type { Prisma, ResearchRun } from "../generated/prisma/client.ts";
import { agentLanguage } from "../settings/store.ts";
import { readBrief } from "./brief.ts";

const LIVE = { deletedAt: null } as const;

const name = z.string().trim().min(1).max(200);
export const researchModuleInput = z.object({
  chapters: z
    .array(
      z.object({
        title: name,
        concepts: z
          .array(
            z.object({
              ref: z
                .union([
                  z.object({ chapter: z.number().int().min(0), concept: z.number().int().min(0) }),
                  z.object({ dropped: z.number().int().min(0) }),
                ])
                .nullable(),
              name,
              known: z.boolean(),
            }),
          )
          .max(300),
      }),
    )
    .min(1)
    .max(40),
}) satisfies z.ZodType<ResearchModuleInput>;

export class PlanError extends Error {}

type Tx = Prisma.TransactionClient;

export async function createResearchModule(
  ctx: AiContext,
  run: ResearchRun,
  input: ResearchModuleInput,
): Promise<ResearchModuleResult> {
  const plan = run.plan as unknown as ResearchPlan | null;
  if (run.status !== "done" || !plan) throw new PlanError("plan_not_ready");
  const { deviceId } = ctx;
  const lang = agentLanguage(ctx.settings.get())?.code ?? "und";

  // Every reference must point into the stored plan: definitions and sources come from there only.
  // Dropped concepts can be kept only when they were dropped for too few sources: they come with
  // their written definition and sources, and stay marked as weakly sourced.
  const planned = input.chapters.map((ch) =>
    ch.concepts.map((c) => {
      if (!c.ref) return null;
      if ("dropped" in c.ref) {
        const dropped = plan.dropped[c.ref.dropped];
        if (dropped?.code !== "few_sources" || !dropped.concept) throw new PlanError("invalid_plan");
        return { ...dropped.concept, weak: true };
      }
      const found = plan.chapters[c.ref.chapter]?.concepts[c.ref.concept];
      if (!found) throw new PlanError("invalid_plan");
      return { ...found, weak: false };
    }),
  );

  return ctx.db.$transaction(async (tx) => {
    const fresh = await tx.researchRun.findUniqueOrThrow({ where: { id: run.id } });
    const existing = fresh.moduleId
      ? await tx.module.findFirst({ where: { id: fresh.moduleId, ...LIVE } })
      : null;
    // Created already: the same result again, nothing written twice.
    if (fresh.appliedAt && existing) return summary(tx, existing.id);

    const brief = readBrief(fresh.brief);
    const module =
      existing ??
      (await tx.module.create({
        data: {
          name: brief.topic,
          kind: "research",
          goal: brief.goal,
          depth: brief.depth,
          unlocking: true,
          deviceId,
        },
      }));
    // Research modules unlock concepts one by one, through lectures.
    if (!module.unlocking)
      await tx.module.update({ where: { id: module.id }, data: { unlocking: true, deviceId } });

    const concepts = await tx.concept.findMany({
      where: LIVE,
      select: { id: true, name: true, aliases: true },
    });
    const byName = new Map<string, string>();
    for (const c of concepts)
      for (const n of [c.name, ...stringList(c.aliases)])
        if (!byName.has(nameKey(n))) byName.set(nameKey(n), c.id);

    const chapters = await tx.moduleOutlineNode.findMany({
      where: { moduleId: module.id, parentId: null, ...LIVE },
    });
    let chapterPosition = Math.max(0, ...chapters.map((c) => c.position));
    const created: {
      conceptId: string;
      name: string;
      relations: ResearchPlan["chapters"][number]["concepts"][number]["relations"];
    }[] = [];

    for (const [i, chapter] of input.chapters.entries()) {
      const node =
        chapters.find((c) => nameKey(c.title) === nameKey(chapter.title)) ??
        (await tx.moduleOutlineNode.create({
          data: {
            moduleId: module.id,
            parentId: null,
            title: chapter.title,
            position: ++chapterPosition,
            deviceId,
          },
        }));
      const terms = await tx.moduleTerm.findMany({ where: { outlineNodeId: node.id, ...LIVE } });
      let termPosition = Math.max(0, ...terms.map((t) => t.position));
      const chapterSources = new Set(stringList(node.sourceSectionIds));

      for (const [j, wanted] of chapter.concepts.entries()) {
        const plannedConcept = planned[i]?.[j] ?? null;
        const sources = plannedConcept ? await liveSources(tx, plannedConcept.sources) : [];
        for (const s of sources) chapterSources.add(s.sectionId);
        const definition = plannedConcept?.definitionInContext || plannedConcept?.shortDefinition || "";
        const short = plannedConcept?.shortDefinition || plannedConcept?.definitionInContext || "";

        let conceptId =
          byName.get(nameKey(wanted.name)) ??
          (plannedConcept ? byName.get(nameKey(plannedConcept.name)) : undefined);
        if (!conceptId) {
          const renamed = plannedConcept && nameKey(plannedConcept.name) !== nameKey(wanted.name);
          const concept = await tx.concept.create({
            data: {
              name: wanted.name,
              aliases: renamed ? [plannedConcept.name] : [],
              shortDefinition: short,
              lang,
              deviceId,
            },
          });
          conceptId = concept.id;
          byName.set(nameKey(wanted.name), conceptId);
        }

        const context = await tx.conceptContext.findUnique({
          where: { conceptId_moduleId: { conceptId, moduleId: module.id } },
        });
        const quotes = sourceQuotes(context?.sourceQuotes);
        for (const s of sources) quotes.set(s.sectionId, s.quote);
        const sectionIds = [
          ...new Set([...stringList(context?.sourceSectionIds), ...sources.map((s) => s.sectionId)]),
        ];
        await tx.conceptContext.upsert({
          where: { conceptId_moduleId: { conceptId, moduleId: module.id } },
          create: {
            conceptId,
            moduleId: module.id,
            definitionInContext: definition,
            sourceSectionIds: sectionIds,
            sourceQuotes: [...quotes].map(([sectionId, quote]) => ({ sectionId, quote })),
            weaklySourced: plannedConcept?.weak ?? false,
            deviceId,
          },
          update: {
            deletedAt: null,
            sourceSectionIds: sectionIds,
            sourceQuotes: [...quotes].map(([sectionId, quote]) => ({ sectionId, quote })),
            ...(!context?.definitionInContext && { definitionInContext: definition }),
            // Weak only while nothing better backs it: a well-sourced plan entry clears the mark.
            weaklySourced: (context?.weaklySourced ?? true) && (plannedConcept?.weak ?? false),
            deviceId,
          },
        });
        for (const s of sources) {
          await tx.sectionMention.upsert({
            where: { sectionId_conceptId: { sectionId: s.sectionId, conceptId } },
            create: { sectionId: s.sectionId, conceptId },
            update: {},
          });
        }

        // Not covered until a lecture (or the learner, by hand) puts it into the rotation.
        const state = wanted.known ? "known" : "not_covered";
        const term = terms.find(
          (t) => t.conceptId === conceptId || nameKey(t.label) === nameKey(wanted.name),
        );
        if (term) {
          await tx.moduleTerm.update({
            where: { id: term.id },
            data: { conceptId, state, goal: term.goal ?? "long_term", deviceId },
          });
        } else {
          const row = await tx.moduleTerm.create({
            data: {
              outlineNodeId: node.id,
              label: wanted.name,
              conceptId,
              goal: "long_term",
              state,
              position: ++termPosition,
              deviceId,
            },
          });
          terms.push(row);
        }

        created.push({ conceptId, name: wanted.name, relations: plannedConcept?.relations ?? [] });
        if (plannedConcept) byName.set(nameKey(plannedConcept.name), conceptId);
      }

      await tx.moduleOutlineNode.update({
        where: { id: node.id },
        data: { sourceSectionIds: [...chapterSources], deviceId },
      });
      // Cited parts of the saved pages belong to the chapter, so sessions on it find them.
      await tx.section.updateMany({
        where: { id: { in: [...chapterSources] }, outlineNodeId: null },
        data: { outlineNodeId: node.id },
      });
    }

    // Definition cards the one way every module gets them; suspended until the concept is unlocked.
    await syncDefinitionCards({ db: tx, deviceId }, module.id);

    for (const c of created) {
      for (const relation of c.relations) {
        const toId = byName.get(nameKey(relation.target));
        if (!toId || toId === c.conceptId || !created.some((x) => x.conceptId === toId)) continue;
        await tx.conceptRelation.upsert({
          where: { fromId_toId_type: { fromId: c.conceptId, toId, type: relation.type } },
          create: { fromId: c.conceptId, toId, type: relation.type, deviceId },
          update: { deletedAt: null, deviceId },
        });
      }
    }

    await tx.researchRun.update({
      where: { id: run.id },
      data: { moduleId: module.id, appliedAt: new Date() },
    });
    if (!existing) await tx.session.update({ where: { id: run.sessionId }, data: { moduleId: module.id } });
    return summary(tx, module.id);
  });
}

/** The plan's sources whose saved page still exists, deduplicated by section. */
async function liveSources(tx: Tx, sources: ResearchSource[]): Promise<ResearchSource[]> {
  if (sources.length === 0) return [];
  const sections = await tx.section.findMany({
    where: { id: { in: sources.map((s) => s.sectionId) }, document: LIVE },
    select: { id: true },
  });
  const ok = new Set(sections.map((s) => s.id));
  const seen = new Set<string>();
  return sources.filter((s) => ok.has(s.sectionId) && !seen.has(s.sectionId) && seen.add(s.sectionId));
}

async function summary(tx: Tx, moduleId: string): Promise<ResearchModuleResult> {
  const terms = await tx.moduleTerm.findMany({
    where: { ...LIVE, outlineNode: { moduleId, ...LIVE } },
    select: { state: true },
  });
  return {
    moduleId,
    chapters: await tx.moduleOutlineNode.count({ where: { moduleId, parentId: null, ...LIVE } }),
    concepts: terms.length,
    known: terms.filter((t) => t.state === "known").length,
  };
}
