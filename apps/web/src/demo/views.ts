import type {
  CardOverview,
  CardPage,
  CardPageQuery,
  ChapterProgress,
  ChatMessageDto,
  ConceptDetail,
  ConceptGraph,
  ConceptListItem,
  ConceptMatchState,
  ConceptProgress,
  ConceptSource,
  DocumentDetail,
  DocumentSummary,
  ExtractionStatus,
  ForecastDay,
  GoalCounts,
  LecturePlan,
  ModuleCardStats,
  ModuleDetail,
  ModuleSummary,
  OutlineNodeDto,
  ProgressDto,
  ReviewQueue,
  SearchHit,
  SessionContext,
  SessionDetail,
  SessionSummary,
  SourceView,
  TermSource,
} from "@sokra/shared";
import {
  endOfDay,
  newCard,
  projectReviews,
  retention,
  reviewCardDto,
} from "../../../server/src/cards/schedule.ts";
import { computeProgress } from "../../../server/src/progress/compute.ts";
import type { DemoContext, DemoDocument, DemoSection } from "./data/types.ts";
import { settings } from "./settings.ts";
import {
  conceptCards,
  DAY,
  dayKey,
  daysFromNow,
  db,
  findSection,
  goalOf,
  inRotation,
  isLapsing,
  isLearned,
  type LoadedCard,
  loadCards,
  type ModuleRow,
  type NodeRow,
  type SessionRow,
  startOfDay,
  type TermRow,
} from "./store.ts";

/** What the API answers, read from the store. Mirrors the routes in apps/server/src/routes. */

/** A 404 like the server's. */
export class NotFound extends Error {}

export function found<T>(value: T | undefined | null, error = "not_found"): T {
  if (value === undefined || value === null) throw new NotFound(error);
  return value;
}

// ---------- Modules ----------

const termsOf = (moduleId: string) => db.terms.filter((t) => t.moduleId === moduleId && !t.dismissed);

/** Nodes of a module in reading order with their number ("2.1") and depth. */
function numbered(moduleId: string, parentId: string | null = null, prefix = "", depth = 0) {
  const nodes = db.nodes.filter((n) => n.moduleId === moduleId && n.parentId === parentId);
  return nodes.flatMap((node, i): { node: NodeRow; number: string; depth: number }[] => {
    const number = prefix ? `${prefix}.${i + 1}` : String(i + 1);
    return [{ node, number, depth }, ...numbered(moduleId, node.id, number, depth + 1)];
  });
}

/** A node with everything below it. */
function subtree(nodeId: string): string[] {
  return [nodeId, ...db.nodes.filter((n) => n.parentId === nodeId).flatMap((n) => subtree(n.id))];
}

const sourceEntries = (context: DemoContext | undefined) =>
  (context?.sources ?? []).map((s) =>
    typeof s === "string" ? { section: s, quote: null } : { section: s.section, quote: s.quote },
  );

const contextOf = (conceptId: string, moduleId: string) =>
  db.concepts.find((c) => c.id === conceptId)?.contexts.find((c) => c.module === moduleId);

function termSources(context: DemoContext | undefined): TermSource[] {
  return sourceEntries(context).flatMap(({ section: id, quote }) => {
    const hit = findSection(id);
    if (!hit) return [];
    const { document, section } = hit;
    return [
      {
        sectionId: section.id,
        documentId: document.id,
        documentTitle: document.title,
        title: section.title,
        page: section.page,
        documentUrl: document.web?.url ?? null,
        site: document.web?.site ?? null,
        trust: document.web?.trust ?? null,
        quote,
      },
    ];
  });
}

function termDto(t: TermRow): OutlineNodeDto["terms"][number] {
  const cards = conceptCards(t.moduleId, t.conceptId);
  const context = contextOf(t.conceptId, t.moduleId);
  return {
    id: t.id,
    label: t.label,
    conceptId: t.conceptId,
    goal: t.goal,
    suggested: t.suggested,
    examHint: t.examHint,
    state: t.state,
    learned: isLearned(t.state, cards),
    lapsing: isLapsing(t.state, cards),
    definition: context?.definition ?? null,
    notation: context?.notation ?? null,
    sources: termSources(context),
    weaklySourced: false,
  };
}

function outline(module: ModuleRow, parentId: string | null = null): OutlineNodeDto[] {
  return db.nodes
    .filter((n) => n.moduleId === module.id && n.parentId === parentId)
    .map((n) => {
      const terms = termsOf(module.id)
        .filter((t) => t.nodeId === n.id)
        .map(termDto);
      const pages = new Map(
        terms.flatMap((t) => t.sources).map((s) => [s.documentId, { ...s, quote: null }]),
      );
      return {
        id: n.id,
        title: n.title,
        sources: module.kind === "research" ? [...pages.values()] : [],
        terms,
        children: outline(module, n.id),
      };
    });
}

export function moduleSummary(m: ModuleRow): ModuleSummary {
  const goals: GoalCounts = { long_term: 0, until_exam: 0, reference: 0, unassigned: 0 };
  for (const t of termsOf(m.id)) goals[t.goal ?? "unassigned"]++;
  return {
    id: m.id,
    name: m.name,
    semester: m.semester,
    lecturer: m.lecturer,
    examDate: m.examDate,
    archivedAt: m.archivedAt,
    kind: m.kind,
    chapterCount: db.nodes.filter((n) => n.moduleId === m.id && !n.parentId).length,
    goals,
  };
}

const allTerms = (nodes: OutlineNodeDto[]): OutlineNodeDto["terms"] =>
  nodes.flatMap((n) => [...n.terms, ...allTerms(n.children)]);

function progress(terms: OutlineNodeDto["terms"]): ConceptProgress {
  const counted = terms.filter(
    (t) => t.state === "known" || t.goal === "long_term" || t.goal === "until_exam",
  );
  return {
    total: counted.length,
    known: counted.filter((t) => t.state === "known").length,
    inRotation: counted.filter((t) => t.state === "in_rotation").length,
    learned: counted.filter((t) => t.learned).length,
  };
}

export function moduleDetail(id: string): ModuleDetail {
  const m = found(
    db.modules.find((x) => x.id === id),
    "module_not_found",
  );
  const nodes = outline(m);
  const chapters = nodes.map(
    (n, i): ChapterProgress => ({
      id: n.id,
      number: String(i + 1),
      title: n.title,
      ...progress(allTerms([n])),
    }),
  );
  const next = chapters.find((c) => c.total > c.known + c.inRotation);
  const lecture = db.sessions
    .filter((s) => s.kind === "lecture" && s.nodeId === next?.id && s.messages.length > 0)
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
  return {
    ...moduleSummary(m),
    outline: nodes,
    dismissed: db.terms
      .filter((t) => t.moduleId === id && t.dismissed)
      .map((t) => ({
        id: t.id,
        label: t.label,
        chapter: db.nodes.find((n) => n.id === t.nodeId)?.title ?? "",
      })),
    unlocking: m.unlocking,
    progress: progress(allTerms(nodes)),
    chapters,
    nextChapterId: next?.id ?? null,
    continueLectureId: lecture?.id ?? null,
  };
}

export function extraction(moduleId: string): ExtractionStatus {
  const chapters = db.nodes.filter((n) => n.moduleId === moduleId && !n.parentId);
  const linked = new Set(db.documents.flatMap((d) => d.sections.map((s) => s.node)));
  const withMaterial = chapters.filter((c) => subtree(c.id).some((id) => linked.has(id))).length;
  return {
    state: "idle",
    chaptersDone: 0,
    chaptersTotal: 0,
    proposed: 0,
    error: null,
    available: true,
    chaptersWithMaterial: withMaterial,
  };
}

// ---------- Material ----------

export function documentSummary(d: DemoDocument): DocumentSummary {
  const added = daysFromNow(-d.addedDaysAgo - 0.02).toISOString();
  return {
    id: d.id,
    title: d.title,
    moduleId: d.module,
    moduleName: db.modules.find((m) => m.id === d.module)?.name ?? null,
    pageCount: d.pages,
    kind: d.kind,
    status: "ready",
    progress: d.pages,
    error: null,
    visionPages: d.kind === "slides" ? d.pages : 0,
    sectionCount: d.sections.length,
    linkedSections: d.sections.filter((s) => s.node).length,
    createdAt: added,
    url: d.web?.url ?? null,
    site: d.web?.site ?? null,
    trust: d.web?.trust ?? null,
    fetchedAt: d.web ? added : null,
  };
}

/** The first sentences of a section, without Markdown marks. */
function excerpt(text: string, max = 220): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^#+ .*$/gm, "")
    .replace(/[*_`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length <= max ? plain : `${plain.slice(0, max).replace(/\s+\S*$/, "")} …`;
}

export function documentDetail(id: string): DocumentDetail {
  const d = found(db.documents.find((x) => x.id === id));
  const own = new Set(d.sections.map((s) => s.id));
  return {
    ...documentSummary(d),
    sections: d.sections.map((s) => ({
      id: s.id,
      parentId: null,
      role: s.role ?? "content",
      title: s.title,
      pageStart: s.page,
      pageEnd: s.pageEnd ?? s.page,
      outlineNodeId: s.node ?? null,
      preview: excerpt(s.text, 160),
    })),
    citedBy: db.concepts
      .filter((c) => c.contexts.some((x) => sourceEntries(x).some((s) => own.has(s.section))))
      .map((c) => ({ id: c.id, name: c.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function search(q: string, moduleId: string | null): SearchHit[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hit = (d: DemoDocument, s: DemoSection): SearchHit | null => {
    const text = excerpt(s.text, 4000);
    const lower = `${s.title} ${text}`.toLowerCase();
    if (!words.every((w) => lower.includes(w))) return null;
    const at = Math.max(0, text.toLowerCase().indexOf(words[0] ?? ""));
    const from = Math.max(0, text.lastIndexOf(" ", Math.max(0, at - 60)));
    let snippet = text.slice(from, from + 200).trim();
    for (const w of words)
      snippet = snippet.replace(
        new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
        (m) => `\u0002${m}\u0003`,
      );
    return {
      sectionId: s.id,
      documentId: d.id,
      documentTitle: d.title,
      moduleId: d.module,
      title: s.title,
      pageStart: s.page,
      pageEnd: s.pageEnd ?? s.page,
      snippet,
      documentUrl: d.web?.url ?? null,
    };
  };
  return db.documents
    .filter((d) => !moduleId || d.module === moduleId)
    .flatMap((d) => d.sections.map((s) => hit(d, s)))
    .filter((h): h is SearchHit => h !== null);
}

// ---------- Sessions ----------

export function sessionSummary(s: SessionRow): SessionSummary {
  const line = numbered(s.moduleId).find((l) => l.node.id === s.nodeId);
  return {
    id: s.id,
    kind: s.kind,
    title: s.title,
    moduleId: s.moduleId,
    moduleName: db.modules.find((m) => m.id === s.moduleId)?.name ?? null,
    outlineNodeId: s.nodeId,
    chapterLabel: line ? `${line.number} ${line.node.title}` : null,
    forkedFromId: s.forkedFromId,
    messageCount: s.messages.length,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

function lastSource(s: SessionRow): SourceView | null {
  const shown = s.messages.flatMap((m) =>
    m.activity.flatMap((a) => (a.tool === "show_source" || a.tool === "highlight" ? [a.source] : [])),
  );
  return shown.at(-1) ?? null;
}

export const findSession = (id: string) =>
  found(
    db.sessions.find((s) => s.id === id),
    "session_not_found",
  );

export function sessionDetail(id: string): SessionDetail {
  const s = findSession(id);
  const lines = numbered(s.moduleId);
  const path: string[] = [];
  for (let node = db.nodes.find((n) => n.id === s.nodeId); node; ) {
    const { id: at, parentId } = node;
    const line = lines.find((l) => l.node.id === at);
    path.unshift(`${line?.number} ${line?.node.title}`);
    node = db.nodes.find((n) => n.id === parentId);
  }
  const inside = new Set(s.nodeId ? subtree(s.nodeId) : lines.map((l) => l.node.id));
  const summary = sessionSummary(s);
  return {
    ...summary,
    breadcrumb: [summary.moduleName ?? "", ...path].filter(Boolean),
    terms: termsOf(s.moduleId)
      .filter((t) => inside.has(t.nodeId) && t.goal !== "reference")
      .slice(0, 12)
      .map((t) => ({ id: t.id, label: t.label, goal: t.goal })),
    messages: s.messages,
    source: lastSource(s),
    available: true,
    voiceAvailable: true,
    context: sessionContext(s.messages),
  };
}

/** Plausible numbers for the session details: pages count as read material, the rest by length. */
export function sessionContext(messages: ChatMessageDto[]): SessionContext {
  const budget = 50_000;
  const upTo = messages.findLastIndex((m) => m.compaction);
  const fresh = messages.slice(upTo + 1);
  const pages = fresh.flatMap((m) => m.activity).filter((a) => a.tool !== "highlight").length;
  const length = messages.slice(Math.max(0, upTo - 5)).reduce((sum, m) => sum + m.text.length, 0);
  const parts = {
    material: pages * 4200,
    state: upTo >= 0 ? 260 : 0,
    talk: Math.round(length / 3.5),
    rules: 2700,
  };
  const used = parts.material + parts.state + parts.talk + parts.rules;
  const answers = messages.filter((m) => m.role === "assistant");
  return {
    used,
    budget,
    percent: Math.round((used / budget) * 100),
    parts,
    model: settings.models.chat?.split(":").slice(1).join(":") ?? null,
    modelLimit: 1_000_000,
    lastAnswer: answers.length
      ? { input: used, output: Math.round((answers.at(-1)?.text.length ?? 0) / 3.5) }
      : null,
    costUsd: answers.length * 0.031,
    costSince: null,
    compactedAt: messages[upTo]?.compaction?.at ?? null,
    canCompact: fresh.length >= 4,
  };
}

/** Cards due per day for the next two weeks, with and without `added` new ones. */
function forecast(added: number): ForecastDay[] {
  const now = new Date();
  const from = startOfDay(daysFromNow(1));
  const until = new Date(from.getTime() + 14 * DAY);
  const perDay = (cards: Parameters<typeof projectReviews>[0][]) => {
    const days = new Array<number>(14).fill(0);
    for (const card of cards) {
      const hit = new Set(
        projectReviews(card, now, until).map((at) => Math.floor((at.getTime() - from.getTime()) / DAY)),
      );
      for (const i of hit) if (i >= 0 && i < 14) days[i] = (days[i] ?? 0) + 1;
    }
    return days;
  };
  const cards = loadCards((c) => c.status === "active").filter(inRotation);
  const without = perDay(cards.map((c) => c.replayed.card));
  const each = perDay([newCard(now)]);
  return without.map((n, i) => ({
    date: dayKey(new Date(from.getTime() + (i + 0.5) * DAY)),
    without: n,
    with: n + (each[i] ?? 0) * added,
  }));
}

export function lecturePlan(id: string, dailyGoal: number): LecturePlan {
  const s = findSession(id);
  const lines = numbered(s.moduleId);
  const nodeId = found(s.nodeId);
  const line = found(lines.find((l) => l.node.id === nodeId));
  const tops = lines.filter((l) => l.depth === 0);
  const inNode = (node: string) => termsOf(s.moduleId).filter((t) => subtree(node).includes(t.nodeId));
  const terms = inNode(nodeId);
  const now = terms.find((t) => t.state === "not_covered");
  const top = tops.findIndex((l) => subtree(l.node.id).includes(nodeId));
  const open = tops
    .slice(0, top)
    .map((l) => ({ line: l, terms: inNode(l.node.id).filter((t) => t.state === "not_covered") }))
    .find((c) => c.terms.length > 0);
  const newConcepts = terms.filter((t) => t.state === "not_covered").length;
  const today = startOfDay(new Date());
  const lecturesToday = db.sessions.filter(
    (x) =>
      x.id !== id &&
      x.kind === "lecture" &&
      x.messages.some((m) => m.role === "user" && new Date(m.createdAt) >= today),
  ).length;
  const repeat = db.terms.find((t) => t.id === s.repeatTermId);
  return {
    sessionId: id,
    moduleId: s.moduleId,
    moduleName: db.modules.find((m) => m.id === s.moduleId)?.name ?? "",
    chapterId: nodeId,
    chapterNumber: line.number,
    chapterTitle: line.node.title,
    chapterCount: tops.length,
    repeat: repeat ? { termId: repeat.id, label: repeat.label } : null,
    concepts: terms.map((t) => {
      const cards = conceptCards(t.moduleId, t.conceptId);
      return {
        termId: t.id,
        label: t.label,
        state: t.state,
        now: t.id === now?.id,
        learned: isLearned(t.state, cards),
        cards: cards.length,
      };
    }),
    prerequisites:
      open && !repeat
        ? {
            chapterId: open.line.node.id,
            chapterNumber: open.line.number,
            chapterTitle: open.line.node.title,
            concepts: open.terms.slice(0, 3).map((t) => t.label),
          }
        : null,
    pace: {
      lecturesToday,
      unlockedToday: db.terms.filter((t) => t.unlockedAt && t.unlockedAt >= today).length,
      newConcepts,
      newCards: newConcepts,
      dailyGoal,
      level: lecturesToday >= 3 ? "serious" : lecturesToday >= 2 ? "gentle" : "none",
      forecast: forecast(newConcepts),
    },
  };
}

// ---------- Flashcards ----------

const phaseRank = (c: LoadedCard) => {
  const { phase } = c.dto.schedule;
  return phase === "learning" || phase === "relearning" ? 0 : phase === "review" ? 1 : 2;
};
const byDue = (a: LoadedCard, b: LoadedCard) => a.replayed.card.due.getTime() - b.replayed.card.due.getTime();

export function reviewQueue(moduleId: string | null): ReviewQueue {
  const now = new Date();
  const today = endOfDay(now);
  const cards = loadCards((c) => c.status === "active" && (!moduleId || c.moduleId === moduleId)).filter(
    (c) => inRotation(c) && c.replayed.card.due <= today,
  );
  // Learning steps later today are not due yet; spaced reviews count for the whole day.
  const waiting = (c: LoadedCard) => phaseRank(c) === 0 && c.replayed.card.due > now;
  const dto = (c: LoadedCard) => reviewCardDto(c.dto, c.replayed.card, now);
  return {
    cards: cards
      .filter((c) => !waiting(c))
      .sort((a, b) => phaseRank(a) - phaseRank(b) || byDue(a, b))
      .map(dto),
    later: cards.filter(waiting).sort(byDue).map(dto),
  };
}

export function cardOverview(): CardOverview {
  const now = new Date();
  const today = endOfDay(now);
  const monthAgo = daysFromNow(-30);
  const cards = loadCards((c) => c.status !== "dismissed");
  const recalls = (list: LoadedCard[]) =>
    list.flatMap((c) => c.replayed.recalls.filter((r) => r.at >= monthAgo));
  const active = cards.filter((c) => c.row.status !== "proposed");
  const learning = active.filter(inRotation);
  const isDue = (c: LoadedCard) => c.replayed.card.due <= today;
  const isNew = (c: LoadedCard) => c.dto.schedule.phase === "new";
  const proposed = cards.filter((c) => c.row.status === "proposed");
  return {
    due: learning.filter(isDue).length,
    dueNew: learning.filter((c) => isDue(c) && isNew(c)).length,
    proposals: proposed.length,
    proposalSessions: db.sessions.flatMap((s) => {
      const count = proposed.filter((c) => c.row.sessionId === s.id).length;
      const moduleName = db.modules.find((m) => m.id === s.moduleId)?.name ?? null;
      return count ? [{ sessionId: s.id, title: s.title, moduleName, count }] : [];
    }),
    retention: retention(recalls(active)),
    reviewsToday: active.flatMap((c) => c.row.reviews).filter((r) => r.reviewedAt >= startOfDay(now)).length,
    modules: db.modules
      .filter((m) => !m.archivedAt)
      .map((m): ModuleCardStats => {
        const own = learning.filter((c) => c.row.moduleId === m.id);
        return {
          moduleId: m.id,
          moduleName: m.name,
          examDate: m.examDate,
          cards: own.length,
          due: own.filter(isDue).length,
          dueNew: own.filter((c) => isDue(c) && isNew(c)).length,
          reviewed: own.filter((c) => c.row.reviews.length > 0).length,
          retention: retention(recalls(own)),
        };
      }),
  };
}

function facet(cards: LoadedCard[], key: (c: LoadedCard) => [string | null, string | null]) {
  const counts = new Map<string, { name: string; count: number }>();
  for (const card of cards) {
    const [id, name] = key(card);
    if (id) counts.set(id, { name: name ?? "", count: (counts.get(id)?.count ?? 0) + 1 });
  }
  return [...counts].map(([id, v]) => ({ id, ...v })).sort((a, b) => a.name.localeCompare(b.name));
}

export function cardPage(query: CardPageQuery): CardPage {
  const base = loadCards(
    (c) => c.status !== "dismissed" && (!query.moduleId || c.moduleId === query.moduleId),
  );
  const needle = (query.q ?? "").toLowerCase();
  const state = query.state ?? "all";
  const inState = (c: LoadedCard) => {
    if (state === "all") return true;
    if (state === "proposed") return c.row.status === "proposed";
    if (state === "paused") return c.row.status === "suspended";
    if (c.row.status !== "active") return false;
    const { phase } = c.dto.schedule;
    return state === "learning" ? phase === "learning" || phase === "relearning" : phase === state;
  };
  const sort = query.sort ?? "due";
  const matching = base
    .filter(
      (c) =>
        (!query.conceptId || c.row.conceptId === query.conceptId) &&
        (!query.sessionId || c.row.sessionId === query.sessionId) &&
        inState(c) &&
        `${c.row.front}\n${c.row.back}`.toLowerCase().includes(needle),
    )
    .sort((a, b) => {
      if (sort === "alpha") return a.row.front.localeCompare(b.row.front);
      if (sort === "newest") return b.dto.createdAt.localeCompare(a.dto.createdAt);
      if (sort === "oldest") return a.dto.createdAt.localeCompare(b.dto.createdAt);
      const rank = (c: LoadedCard) =>
        c.row.status === "proposed" ? 2 : c.row.status === "suspended" ? 1 : 0;
      return rank(a) - rank(b) || byDue(a, b);
    });
  const offset = Number(query.offset ?? 0);
  return {
    cards: matching.slice(offset, offset + Number(query.limit ?? 50)).map((c) => c.dto),
    total: matching.length,
    all: base.length,
    facets: {
      concepts: facet(base, (c) => [c.dto.conceptId, c.dto.conceptName]),
      sessions: facet(base, (c) => [c.dto.sessionId, c.dto.sessionTitle]).map(({ name, ...s }) => ({
        ...s,
        title: name,
      })),
    },
  };
}

// ---------- Concepts ----------

const moduleRef = (id: string) => ({ id, name: db.modules.find((m) => m.id === id)?.name ?? "" });

export function conceptList(q: string | null, moduleId: string | null): ConceptListItem[] {
  const needle = (q ?? "").trim().toLowerCase();
  return db.concepts
    .filter(
      (c) =>
        (!moduleId || c.contexts.some((x) => x.module === moduleId)) &&
        [c.name, ...(c.aliases ?? [])].some((n) => n.toLowerCase().includes(needle)),
    )
    .map((c) => ({
      id: c.id,
      name: c.name,
      aliases: c.aliases ?? [],
      modules: c.contexts.map((x) => moduleRef(x.module)),
      cards: db.cards.filter((card) => card.conceptId === c.id && card.status === "active").length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** "Differentiation in ℝⁿ › The gradient" */
function chapterOf(term: TermRow): string {
  const node = db.nodes.find((n) => n.id === term.nodeId);
  const parent = db.nodes.find((n) => n.id === node?.parentId);
  return [parent?.title, node?.title].filter(Boolean).join(" › ");
}

function conceptSources(context: DemoContext): ConceptSource[] {
  return termSources(context).map((s) => ({
    sectionId: s.sectionId,
    documentId: s.documentId,
    label: s.documentTitle,
    page: s.page,
    title: s.title,
    excerpt: excerpt(findSection(s.sectionId)?.section.text ?? ""),
    quote: s.quote,
    url: s.documentUrl,
    site: s.site,
    trust: s.trust,
  }));
}

export function conceptDetail(id: string): ConceptDetail {
  const concept = found(
    db.concepts.find((c) => c.id === id),
    "concept_not_found",
  );
  const cards = loadCards((c) => c.conceptId === id && c.status === "active");
  const monthAgo = daysFromNow(-30);
  const recalls = (list: LoadedCard[]) =>
    retention(list.flatMap((c) => c.replayed.recalls.filter((r) => r.at >= monthAgo)));
  const other = (conceptId: string) => ({
    id: conceptId,
    name: db.concepts.find((c) => c.id === conceptId)?.name ?? "",
  });
  return {
    id,
    name: concept.name,
    aliases: concept.aliases ?? [],
    shortDefinition: concept.short,
    updatedAt: daysFromNow(-6).toISOString(),
    contexts: concept.contexts.map((x) => {
      const terms = termsOf(x.module).filter((t) => t.conceptId === id);
      const own = cards.filter((c) => c.row.moduleId === x.module);
      const module = db.modules.find((m) => m.id === x.module);
      return {
        id: `${id}@${x.module}`,
        moduleId: x.module,
        moduleName: module?.name ?? "",
        definition: x.definition,
        notation: x.notation ?? null,
        examples: x.examples ?? [],
        goal: goalOf(x.module, id),
        terms: terms.map((t) => ({ id: t.id, label: t.label, chapter: chapterOf(t) })),
        sources: conceptSources(x),
        weaklySourced: false,
        cards: own.length,
        retention: recalls(own),
        rotation: module?.unlocking && terms[0] ? { termId: terms[0].id, state: terms[0].state } : null,
      };
    }),
    relations: db.relations
      .filter((r) => r.from === id || r.to === id)
      .map((r) => ({
        id: r.id,
        type: r.type,
        direction: r.from === id ? "out" : "in",
        concept: other(r.from === id ? r.to : r.from),
        createdAt: r.createdAt.toISOString(),
      })),
    cards: cards.length,
    due: cards.filter((c) => inRotation(c) && c.replayed.card.due <= endOfDay(new Date())).length,
    retention: recalls(cards),
  };
}

export function conceptGraph(): ConceptGraph {
  return {
    nodes: conceptList(null, null).map((c) => ({
      id: c.id,
      name: c.name,
      moduleIds: c.modules.map((m) => m.id),
      cards: c.cards,
    })),
    edges: db.relations.map(({ id, from, to, type }) => ({ id, from, to, type })),
    modules: db.modules.filter((m) => !m.archivedAt && m.id !== "memory").map((m) => moduleRef(m.id)),
  };
}

export function matchState(): ConceptMatchState {
  const summary = (id: string) => {
    const c = found(db.concepts.find((x) => x.id === id));
    return {
      id,
      name: c.name,
      aliases: c.aliases ?? [],
      shortDefinition: c.short,
      contexts: c.contexts.map((x) => {
        const term = termsOf(x.module).find((t) => t.conceptId === id);
        return {
          moduleName: moduleRef(x.module).name,
          definition: x.definition,
          notation: x.notation ?? null,
          chapter: term ? chapterOf(term) : null,
        };
      }),
      cards: db.cards.filter((card) => card.conceptId === id && card.status === "active").length,
    };
  };
  return {
    state: "done",
    error: null,
    checkedAt: daysFromNow(-1.1).toISOString(),
    concepts: db.concepts.length,
    available: true,
    matches: db.matches.map((m) => ({
      id: m.id,
      kind: m.kind,
      confidence: m.confidence,
      reason: m.reason,
      a: summary(m.a),
      b: summary(m.b),
    })),
  };
}

// ---------- Progress statistics, counted by the server's own code ----------

/** The sample reviews carry no duration; this is a usual one. */
const REVIEW_MS = 14_000;

export function progressStats(dailyGoal: number): ProgressDto {
  return computeProgress(
    {
      today: dayKey(new Date()),
      dailyGoal,
      modules: db.modules.map((m) => ({ id: m.id, name: m.name, exam: m.examDate })),
      concepts: db.concepts,
      terms: db.terms.map((t) => ({
        id: t.id,
        moduleId: t.moduleId,
        conceptId: t.conceptId,
        goal: t.dismissed ? null : t.goal,
        unlockedAt: t.state === "in_rotation" ? t.unlockedAt : null,
      })),
      cards: db.cards.map((c) => ({
        moduleId: c.moduleId,
        conceptId: c.conceptId,
        active: c.status === "active",
        deleted: false,
        retired: false,
        createdAt: c.createdAt,
        resetAt: null,
        reviews: c.reviews.map((r) => ({ ...r, durationMs: REVIEW_MS })),
      })),
      sessions: db.sessions.map((s) => ({
        id: s.id,
        lecture: s.kind === "lecture",
        title: s.title,
        moduleId: s.moduleId,
        createdAt: s.createdAt,
        messages: s.messages.map((m) => ({
          fromLearner: m.role === "user",
          at: new Date(m.createdAt),
          unlocked: m.activity.flatMap((a) =>
            a.tool === "propose_unlock" && a.status === "accepted" ? [a.termId] : [],
          ),
        })),
      })),
    },
    dayKey,
  );
}
