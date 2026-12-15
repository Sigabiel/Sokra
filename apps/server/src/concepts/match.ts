/**
 * Match check: finds concepts across the knowledge base that are probably the same (often named in
 * different languages, "Ableitung" and "Derivative") or related (prerequisite, is a, related).
 * A text model reads the whole list of concepts with their short definitions and modules, with
 * name overlaps and (with semantic search on) pairs close in meaning found here as hints. Its suggestions go into a queue;
 * nothing changes until the learner decides. Decided pairs are never suggested again.
 */
import type {
  ConceptMatchDecision,
  ConceptMatchDto,
  ConceptMatchKind,
  ConceptMatchState,
} from "@sokra/shared";
import { z } from "zod";
import { type AiContext, generateFor } from "../ai/run.ts";
import { parseJsonObject } from "../ingest/structure.ts";
import { agentLanguage } from "../settings/store.ts";
import {
  addRelation,
  ConceptNotFound,
  conceptSummaries,
  mergeConcepts,
  nameKey,
  stringList,
} from "./store.ts";

const LIVE = { deletedAt: null } as const;
/** Embedding hints: nearest concepts per concept, the similarity they need, and how many in all. */
const SIMILAR_PER_CONCEPT = 3;
const SIMILAR_FLOOR = 0.62;
const MAX_SIMILAR = 150;
/** How many concepts one check reads; beyond that the list is cut (embeddings will take over). */
export const MAX_CONCEPTS = 400;
const MAX_MATCHES = 40;

export const MATCH_PROMPT = `You maintain a student's personal knowledge base of concepts from several university courses. The same idea often appears in several courses, sometimes under another name or in another language (e.g. "Ableitung" and "Derivative"). Find pairs in the list below that should be connected.

Kinds:
- "same": both entries mean the same concept and should become one (different language, synonym, abbreviation, or the same idea with course-specific notation).
- "prerequisite": understanding A requires B.
- "is_a": A is a special case or kind of B.
- "related": closely related and worth comparing, but neither of the above.

Rules:
- Only pairs you are confident about. Prefer fewer, clearly useful pairs; at most ${MAX_MATCHES}.
- Never pair entries listed under "Already decided".
- "a" and "b" are the numbers of the entries. For prerequisite and is_a, the direction matters: A requires B, A is a B.
- "reason": one or two sentences for the student, in the language given below, saying why.
- "confidence": "high", "medium" or "low".

Answer with JSON only:
{"matches":[{"a":1,"b":2,"kind":"same","confidence":"high","reason":"…"}]}`;

const answerSchema = z.object({
  matches: z.array(z.unknown()).transform((items) => items.slice(0, MAX_MATCHES * 2)),
});
const matchSchema = z.object({
  a: z.coerce.number().int().min(1),
  b: z.coerce.number().int().min(1),
  kind: z.enum(["same", "prerequisite", "is_a", "related"]),
  confidence: z.enum(["high", "medium", "low"]).catch("medium"),
  reason: z.string().trim().max(600).catch(""),
});
export type MatchSuggestion = z.infer<typeof matchSchema>;

export interface MatchEntry {
  id: string;
  name: string;
  aliases: string[];
  definition: string;
  modules: string[];
}

/** Pairs whose names or aliases overlap: the same key, or one name containing the other as words. */
export function nameOverlaps(entries: MatchEntry[]): [number, number][] {
  const keys = entries.map((e) => [e.name, ...e.aliases].map(nameKey).filter(Boolean));
  const pairs: [number, number][] = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = keys[i] ?? [];
      const b = keys[j] ?? [];
      const hit = a.some((x) =>
        b.some((y) => x === y || ` ${y} `.includes(` ${x} `) || ` ${x} `.includes(` ${y} `)),
      );
      if (hit) pairs.push([i, j]);
    }
  }
  return pairs;
}

export function matchPrompt(
  entries: MatchEntry[],
  hints: [number, number][],
  decided: [number, number][],
  language: string,
  similar: [number, number][] = [],
): string {
  const lines = entries.map((e, i) => {
    const also = e.aliases.length ? ` (also: ${e.aliases.join(", ")})` : "";
    const def = e.definition ? ` — ${e.definition.slice(0, 160)}` : "";
    return `${i + 1}. ${e.name}${also} [${e.modules.join("; ") || "no module"}]${def}`;
  });
  const pairs = (list: [number, number][]) =>
    list.length ? list.map(([a, b]) => `${a + 1}–${b + 1}`).join(", ") : "(none)";
  return [
    MATCH_PROMPT,
    `Language for "reason": ${language}`,
    `Concepts:\n${lines.join("\n")}`,
    `Names that overlap (check these, they are not necessarily matches): ${pairs(hints)}`,
    ...(similar.length
      ? [`Close in meaning by embeddings (check these too, not necessarily matches): ${pairs(similar)}`]
      : []),
    `Already decided: ${pairs(decided)}`,
  ].join("\n\n");
}

export function parseMatches(text: string, count: number): MatchSuggestion[] | null {
  const json = parseJsonObject(text);
  const parsed = answerSchema.safeParse(json);
  if (!parsed.success) return null;
  const seen = new Set<string>();
  const result: MatchSuggestion[] = [];
  for (const item of parsed.data.matches) {
    const m = matchSchema.safeParse(item);
    if (!m.success || m.data.a === m.data.b || m.data.a > count || m.data.b > count) continue;
    const key = [m.data.a, m.data.b].sort((x, y) => x - y).join("-");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(m.data);
    if (result.length >= MAX_MATCHES) break;
  }
  return result;
}

export class UnreadableMatches extends Error {}

/** Runs one check at a time in the background and keeps its state for the view. */
export class ConceptMatcher {
  private state: Omit<ConceptMatchState, "matches" | "available"> = {
    state: "idle",
    error: null,
    checkedAt: null,
    concepts: 0,
  };

  constructor(private readonly ctx: AiContext) {}

  purpose(): "agent" | "chat" | null {
    const { models } = this.ctx.settings.get();
    return models.agent ? "agent" : models.chat ? "chat" : null;
  }

  async get(): Promise<ConceptMatchState> {
    return { ...this.state, available: this.purpose() !== null, matches: await this.open() };
  }

  /** Starts a check; false if one is running. */
  start(): boolean {
    if (this.state.state === "running") return false;
    this.state = { ...this.state, state: "running", error: null };
    void this.run().then(
      () => {
        this.state = { ...this.state, state: "done", checkedAt: new Date().toISOString() };
      },
      (error: unknown) => {
        this.state = {
          ...this.state,
          state: "error",
          error: error instanceof Error ? error.message : String(error),
        };
      },
    );
    return true;
  }

  /** The check itself, awaitable (tests call it directly). Returns how many new suggestions were stored. */
  async run(): Promise<number> {
    const { db, deviceId } = this.ctx;
    const purpose = this.purpose();
    if (!purpose) throw new Error("No text model chosen");
    const concepts = await db.concept.findMany({
      where: LIVE,
      orderBy: { updatedAt: "desc" },
      take: MAX_CONCEPTS,
      include: {
        contexts: { where: { ...LIVE, module: LIVE }, include: { module: { select: { name: true } } } },
      },
    });
    this.state.concepts = concepts.length;
    if (concepts.length < 2) return 0;
    const entries: MatchEntry[] = concepts.map((c) => ({
      id: c.id,
      name: c.name,
      aliases: stringList(c.aliases),
      definition: c.shortDefinition || c.contexts[0]?.definitionInContext || "",
      modules: c.contexts.map((x) => x.module.name),
    }));
    const index = new Map(entries.map((e, i) => [e.id, i]));
    const pairKey = (a: string, b: string) => [a, b].sort().join(":");

    // Pairs the learner already decided or connected are never suggested again.
    const [matches, relations] = await Promise.all([
      db.conceptMatch.findMany({ where: LIVE }),
      db.conceptRelation.findMany({ where: LIVE }),
    ]);
    const known = new Set([
      ...matches.map((m) => pairKey(m.conceptAId, m.conceptBId)),
      ...relations.map((r) => pairKey(r.fromId, r.toId)),
    ]);
    const decided: [number, number][] = [];
    for (const key of known) {
      const [a, b] = key.split(":");
      const i = index.get(a ?? "");
      const j = index.get(b ?? "");
      if (i !== undefined && j !== undefined) decided.push([i, j]);
    }
    const hints = nameOverlaps(entries).filter(
      ([i, j]) => !known.has(pairKey(entries[i]?.id ?? "", entries[j]?.id ?? "")),
    );

    const similar = this.similarPairs(entries, known, hints);

    const settings = this.ctx.settings.get();
    const result = await generateFor(this.ctx, purpose, "ingestion", {
      maxOutputTokens: 6000,
      prompt: matchPrompt(
        entries,
        hints,
        decided,
        agentLanguage(settings)?.name ?? "the language most entries are written in",
        similar,
      ),
    });
    const suggestions = parseMatches(result.text, entries.length);
    if (!suggestions) throw new UnreadableMatches("The model's answer could not be read as matches.");

    let stored = 0;
    for (const s of suggestions) {
      const a = entries[s.a - 1];
      const b = entries[s.b - 1];
      if (!a || !b || known.has(pairKey(a.id, b.id))) continue;
      known.add(pairKey(a.id, b.id));
      const [first, second] = a.id < b.id ? [a, b] : [b, a];
      await db.conceptMatch.create({
        data: {
          conceptAId: first.id,
          conceptBId: second.id,
          kind: s.kind,
          reversed: first.id !== a.id,
          confidence: s.confidence,
          reason: s.reason,
          deviceId,
        },
      });
      stored++;
    }
    return stored;
  }

  /** Open suggestions, "same" first, then by confidence. */
  async open(): Promise<ConceptMatchDto[]> {
    const rows = await this.ctx.db.conceptMatch.findMany({
      where: { status: "open", ...LIVE, conceptA: LIVE, conceptB: LIVE },
      orderBy: { createdAt: "asc" },
    });
    const summaries = await conceptSummaries(
      this.ctx,
      rows.flatMap((r) => [r.conceptAId, r.conceptBId]),
    );
    const rank = { high: 0, medium: 1, low: 2 } as Record<string, number>;
    return rows
      .map((r) => {
        // Directed kinds read "a requires b" / "a is a b", so a reversed pair is shown the other way round.
        const [aId, bId] = r.reversed ? [r.conceptBId, r.conceptAId] : [r.conceptAId, r.conceptBId];
        const a = summaries.get(aId);
        const b = summaries.get(bId);
        if (!a || !b) return null;
        return {
          id: r.id,
          kind: r.kind as ConceptMatchKind,
          confidence: (r.confidence in rank ? r.confidence : "medium") as ConceptMatchDto["confidence"],
          reason: r.reason,
          a,
          b,
        };
      })
      .filter((m): m is ConceptMatchDto => m !== null)
      .sort(
        (x, y) =>
          Number(x.kind !== "same") - Number(y.kind !== "same") ||
          (rank[x.confidence] ?? 1) - (rank[y.confidence] ?? 1),
      );
  }

  /**
   * Pairs whose vectors are close (local embeddings), as extra hints: the nearest few per concept
   * above a similarity floor, best first. Empty without semantic search.
   */
  private similarPairs(
    entries: MatchEntry[],
    known: Set<string>,
    hints: [number, number][],
  ): [number, number][] {
    const semantic = this.ctx.semantic;
    if (!semantic?.ready) return [];
    const index = new Map(entries.map((e, i) => [e.id, i]));
    const seen = new Set(hints.map(([i, j]) => `${Math.min(i, j)}:${Math.max(i, j)}`));
    const found: { pair: [number, number]; similarity: number }[] = [];
    entries.forEach((entry, i) => {
      for (const hit of semantic.similarConcepts(entry.id, SIMILAR_PER_CONCEPT)) {
        const j = index.get(hit.refId);
        if (j === undefined || hit.similarity < SIMILAR_FLOOR) continue;
        const key = `${Math.min(i, j)}:${Math.max(i, j)}`;
        if (seen.has(key) || known.has([entry.id, hit.refId].sort().join(":"))) continue;
        seen.add(key);
        found.push({ pair: [Math.min(i, j), Math.max(i, j)], similarity: hit.similarity });
      }
    });
    return found
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, MAX_SIMILAR)
      .map((f) => f.pair);
  }

  async decide(id: string, decision: ConceptMatchDecision): Promise<void> {
    const { db, deviceId } = this.ctx;
    const row = await db.conceptMatch.findFirst({ where: { id, status: "open", ...LIVE } });
    if (!row) throw new ConceptNotFound();
    const [aId, bId] = row.reversed ? [row.conceptBId, row.conceptAId] : [row.conceptAId, row.conceptBId];
    if (decision.action === "merge") {
      const [keep, other] = decision.keep === "a" ? [aId, bId] : [bId, aId];
      await mergeConcepts(this.ctx, keep, other, "this");
      await db.conceptMatch.update({ where: { id }, data: { status: "merged", deviceId } });
      return;
    }
    if (decision.action === "link") {
      const [from, to] = decision.reversed ? [bId, aId] : [aId, bId];
      await addRelation(this.ctx, from, to, decision.type);
      await db.conceptMatch.update({ where: { id }, data: { status: "linked", deviceId } });
      return;
    }
    // "Different concepts" is worth showing in the graph; a declined relation just goes away.
    if (row.kind === "same") await addRelation(this.ctx, aId, bId, "distinct_from");
    await db.conceptMatch.update({ where: { id }, data: { status: "rejected", deviceId } });
  }
}
