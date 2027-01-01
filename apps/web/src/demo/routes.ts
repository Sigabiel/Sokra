import type {
  AuthState,
  CardBulkInput,
  CardUpdate,
  ChatMessageDto,
  ChatStreamEvent,
  ConceptMatchDecision,
  ConceptMergeInput,
  ConceptRelationInput,
  ConceptUpdate,
  DocumentBulkInput,
  ForkInput,
  LearningGoal,
  ModuleUpdate,
  OutlineNodeUpdate,
  PushConfig,
  ReviewInput,
  RewindInput,
  SectionUpdate,
  SessionInput,
  TermState,
  TermUpdate,
  UnlockDecision,
  UsageRange,
} from "@sokra/shared";
import { reviewCardDto } from "../../../server/src/cards/schedule.ts";
import highlights from "./material/highlights.json";
import { researchPlan, researchRun, researchRuns, researchSeen } from "./research.ts";
import { modelOptions, PROVIDERS, settings, usage } from "./settings.ts";
import {
  type CardRow,
  db,
  findSection,
  loadCard,
  newId,
  streak,
  syncTermCards,
  type TermRow,
} from "./store.ts";
import * as views from "./views.ts";

/**
 * The demo's stand-in for the server. Reading works everywhere, and so does everything a learner does
 * by hand: reviewing, goals, editing, sorting. Whatever needs a model or creates content is not
 * listed here, and every unlisted write answers "blocked" (see install.ts).
 */

export interface Call {
  /** The parts of the path matched by the route's `:name` segments, in order. */
  ids: string[];
  query: URLSearchParams;
  body: unknown;
}

type Handler = (call: Call) => unknown;

/** What the tutor of the demo answers to any message. */
export const DEMO_REPLY =
  "This is only a demo, so there is no AI behind this chat.\n\nIn the real app, your tutor answers here: it reads your own material, shows you the page it talks about, draws interactive visuals and asks you questions back. The other sessions in this demo show what that looks like.\n\nSokra is free and open source, and it runs on your own computer. [Get it on GitHub](https://github.com/Sigabiel/Sokra).";

/** What stands in the summary when a visitor compacts a session. */
const DEMO_SUMMARY =
  "This is only a demo. In the real app, your tutor writes here what you have understood and what is still shaky.";

const first = (call: Call) => call.ids[0] ?? "";
const second = (call: Call) => call.ids[1] ?? "";
const body = <T>(call: Call) => call.body as T;

const findCard = (id: string) => views.found(db.cards.find((c) => c.id === id));
const findTerm = (id: string) => views.found(db.terms.find((t) => t.id === id));
const findModule = (id: string) => views.found(db.modules.find((m) => m.id === id));
const findConcept = (id: string) => views.found(db.concepts.find((c) => c.id === id));

/** Swaps an item with its neighbor among the items `same` accepts. */
function move<T>(list: T[], item: T, direction: "up" | "down", same: (other: T) => boolean) {
  const group = list.filter(same);
  const other = group[group.indexOf(item) + (direction === "up" ? -1 : 1)];
  if (!other) return;
  const [a, b] = [list.indexOf(item), list.indexOf(other)];
  list[a] = other;
  list[b] = item;
}

function setState(term: TermRow, state: TermState) {
  if (state === "in_rotation" && term.state !== "in_rotation") term.unlockedAt = new Date();
  term.state = state;
  term.suggested = false;
  syncTermCards(term);
}

function setGoal(term: TermRow, goal: LearningGoal | null) {
  term.goal = goal;
  term.suggested = false;
  syncTermCards(term);
}

/**
 * As on the server: a card from a study session covers its concept; other accepted cards of a concept
 * not covered yet stay suspended.
 */
function acceptCard(card: CardRow) {
  if (card.status !== "proposed") return;
  const term = db.terms.find((t) => t.moduleId === card.moduleId && t.conceptId === card.conceptId);
  const studied = db.sessions.find((s) => s.id === card.sessionId)?.kind === "study";
  if (studied && term?.state === "not_covered") setState(term, "in_rotation");
  card.status = term && term.state !== "in_rotation" ? "suspended" : "active";
  card.createdAt = new Date();
}

const removeCards = (ids: string[]) => {
  db.cards = db.cards.filter((c) => !ids.includes(c.id));
};
const removeTerm = (id: string) => {
  db.terms = db.terms.filter((t) => t.id !== id);
};

function mergeConcepts(keepId: string, goneId: string, keepName: boolean) {
  const keep = findConcept(keepId);
  const gone = findConcept(goneId);
  const name = keepName ? keep.name : gone.name;
  keep.aliases = [
    ...new Set([...(keep.aliases ?? []), ...(gone.aliases ?? []), keep.name, gone.name]),
  ].filter((a) => a !== name);
  keep.name = name;
  for (const context of gone.contexts)
    if (!keep.contexts.some((c) => c.module === context.module)) keep.contexts.push(context);
  for (const t of db.terms) if (t.conceptId === goneId) t.conceptId = keepId;
  for (const c of db.cards) if (c.conceptId === goneId) c.conceptId = keepId;
  for (const r of db.relations) {
    if (r.from === goneId) r.from = keepId;
    if (r.to === goneId) r.to = keepId;
  }
  db.relations = db.relations.filter((r) => r.from !== r.to);
  db.concepts = db.concepts.filter((c) => c.id !== goneId);
  db.matches = db.matches.filter((m) => m.a !== goneId && m.b !== goneId);
}

const addRelation = (from: string, { toId, type }: ConceptRelationInput) => {
  if (!db.relations.some((r) => r.from === from && r.to === toId && r.type === type))
    db.relations.push({ id: newId("relation"), from, to: toId, type, createdAt: new Date() });
};

function createSession(input: SessionInput) {
  const module = findModule(input.moduleId);
  const repeat = db.terms.find((t) => t.id === input.repeatTermId);
  const nodeId = repeat?.nodeId ?? input.outlineNodeId ?? null;
  const now = new Date();
  const id = newId("session");
  db.sessions.unshift({
    id,
    kind: input.kind ?? "study",
    title: db.nodes.find((n) => n.id === nodeId)?.title ?? module.name,
    moduleId: module.id,
    nodeId,
    repeatTermId: repeat?.id ?? null,
    forkedFromId: null,
    messages: [],
    createdAt: now,
    updatedAt: now,
  });
  return views.sessionDetail(id);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The answer to a message, streamed word by word as the real tutor's is. */
export async function* answer(
  sessionId: string,
  aside: boolean,
  input: { text?: string; dictated?: boolean },
): AsyncGenerator<ChatStreamEvent> {
  const session = views.findSession(sessionId);
  const message = (role: ChatMessageDto["role"], text: string): ChatMessageDto => ({
    id: newId("message"),
    role,
    channel: "text",
    text,
    activity: [],
    createdAt: new Date().toISOString(),
  });
  const user = { ...message("user", input.text ?? ""), dictated: input.dictated };
  const reply = message("assistant", DEMO_REPLY);
  if (!aside) {
    session.messages = [...session.messages, user, reply];
    session.updatedAt = new Date();
    yield { type: "user", message: user };
  }
  await wait(500);
  for (const word of DEMO_REPLY.split(/(?<=\s)/)) {
    yield { type: "text", text: word };
    await wait(14);
  }
  yield { type: "done", message: reply };
}

const auth: AuthState = {
  mode: "local",
  publicUrl: null,
  user: { id: "demo", name: "Demo", email: null, role: "admin", hasPassword: false },
  setupRequired: false,
  minPasswordLength: 10,
  registration: "closed",
  passwordEnabled: true,
  providers: [],
};
const push: PushConfig = { publicKey: "", time: "18:00", devices: 0 };

const ROUTES: [route: string, handler: Handler][] = [
  ["GET /health", () => ({ status: "ok", version: "demo" })],
  ["GET /auth-state", () => auth],
  ["GET /updates", () => ({ current: "demo", latest: null, available: false, url: null, install: "script" })],
  ["GET /push", () => push],

  // Modules
  ["GET /modules", () => db.modules.map(views.moduleSummary)],
  ["GET /modules/:id", (c) => views.moduleDetail(first(c))],
  [
    "PATCH /modules/:id",
    (c) => {
      const { archived, unlocking, ...change } = body<ModuleUpdate>(c);
      const module = findModule(first(c));
      Object.assign(module, change);
      if (archived !== undefined) module.archivedAt = archived ? new Date().toISOString() : null;
      if (unlocking !== undefined) {
        module.unlocking = unlocking;
        for (const t of db.terms.filter((x) => x.moduleId === module.id)) {
          const reviewed = db.cards.some(
            (x) =>
              x.moduleId === module.id &&
              x.conceptId === t.conceptId &&
              (x.reviews.length > 0 ||
                (x.status === "active" && db.sessions.find((s) => s.id === x.sessionId)?.kind === "study")),
          );
          if (unlocking && t.state === "in_rotation" && !reviewed) setState(t, "not_covered");
          if (!unlocking && t.state === "not_covered") setState(t, "in_rotation");
        }
      }
      return views.moduleDetail(module.id);
    },
  ],
  ["GET /modules/:id/extraction", (c) => views.extraction(first(c))],
  [
    "POST /modules/:id/dismissed/restore",
    (c) => {
      for (const t of db.terms) if (t.moduleId === first(c)) t.dismissed = false;
      return views.moduleDetail(first(c));
    },
  ],
  [
    "PATCH /modules/outline/:id",
    (c) => {
      const node = views.found(db.nodes.find((n) => n.id === first(c)));
      const change = body<OutlineNodeUpdate>(c);
      if (change.title) node.title = change.title;
      if (change.move)
        move(
          db.nodes,
          node,
          change.move,
          (n) => n.moduleId === node.moduleId && n.parentId === node.parentId,
        );
      return views.moduleDetail(node.moduleId);
    },
  ],
  [
    "PATCH /modules/terms/:id",
    (c) => {
      const term = findTerm(first(c));
      const change = body<TermUpdate>(c);
      if (change.label) term.label = change.label;
      if (change.goal !== undefined) setGoal(term, change.goal);
      if (change.state) setState(term, change.state);
      if (change.move) move(db.terms, term, change.move, (t) => t.nodeId === term.nodeId && !t.dismissed);
      return views.moduleDetail(term.moduleId);
    },
  ],
  [
    "POST /modules/terms/:id/:action",
    (c) => {
      const term = findTerm(first(c));
      term.dismissed = second(c) === "dismiss";
      return views.moduleDetail(term.moduleId);
    },
  ],
  [
    "DELETE /modules/terms/:id",
    (c) => {
      const { moduleId } = findTerm(first(c));
      removeTerm(first(c));
      return views.moduleDetail(moduleId);
    },
  ],

  // Material
  [
    "GET /documents",
    (c) => {
      const moduleId = c.query.get("moduleId");
      return db.documents.filter((d) => !moduleId || d.module === moduleId).map(views.documentSummary);
    },
  ],
  ["GET /documents/:id", (c) => views.documentDetail(first(c))],
  [
    "GET /documents/:id/text/:page",
    (c) => {
      const d = views.found(db.documents.find((x) => x.id === first(c)));
      const section = views.found(d.sections.find((s) => s.page === Number(second(c))));
      const { url, site, fetchedAt } = views.documentSummary(d);
      return {
        documentId: d.id,
        page: section.page,
        pageCount: d.pages,
        title: d.title,
        text: section.text,
        url,
        site,
        fetchedAt,
      };
    },
  ],
  [
    "GET /documents/:id/pages/:page/highlight",
    (c) => {
      const key = `${first(c)}:${second(c)}:${c.query.get("q")}`;
      return { rects: (highlights as Record<string, unknown>)[key] ?? [] };
    },
  ],
  [
    "PATCH /sections/:id",
    (c) => {
      const { section } = views.found(findSection(first(c)));
      const change = body<SectionUpdate>(c);
      if (change.outlineNodeId !== undefined) section.node = change.outlineNodeId ?? undefined;
      if (change.role) section.role = change.role;
      return { ok: true };
    },
  ],
  ["GET /search", (c) => views.search(c.query.get("q") ?? "", c.query.get("moduleId"))],

  // Sessions
  [
    "GET /sessions",
    (c) => {
      const moduleId = c.query.get("moduleId");
      return db.sessions
        .filter((s) => !moduleId || s.moduleId === moduleId)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .map(views.sessionSummary);
    },
  ],
  ["POST /sessions", (c) => createSession(body<SessionInput>(c))],
  ["GET /sessions/:id", (c) => views.sessionDetail(first(c))],
  [
    "DELETE /sessions/:id",
    (c) => {
      db.sessions = db.sessions.filter((s) => s.id !== first(c));
    },
  ],
  ["GET /sessions/:id/lecture", (c) => views.lecturePlan(first(c), settings.streak.dailyGoal)],
  [
    "POST /sessions/:id/proposals",
    (c) => {
      const { messageId, index, accept } = body<UnlockDecision>(c);
      const session = views.findSession(first(c));
      const message = views.found(session.messages.find((m) => m.id === messageId));
      message.activity = message.activity.map((a, i) => {
        if (i !== index || a.tool !== "propose_unlock") return a;
        if (accept) setState(findTerm(a.termId), "in_rotation");
        return { ...a, status: accept ? "accepted" : "declined" };
      });
      return views.sessionDetail(session.id);
    },
  ],
  [
    "POST /sessions/:id/fork",
    (c) => {
      const session = views.findSession(first(c));
      const end = session.messages.findIndex((m) => m.id === body<ForkInput>(c).upToMessageId);
      const id = newId("session");
      const now = new Date();
      const messages = end < 0 ? session.messages : session.messages.slice(0, end + 1);
      db.sessions.unshift({
        ...session,
        id,
        forkedFromId: session.id,
        messages: messages.map((m) => ({ ...m, id: newId("message") })),
        createdAt: now,
        updatedAt: now,
      });
      return views.sessionDetail(id);
    },
  ],
  [
    "POST /sessions/:id/compact",
    (c) => {
      const session = views.findSession(first(c));
      const last = session.messages.at(-1);
      const before = views.sessionContext(session.messages);
      if (!last || !before.canCompact) return views.sessionDetail(session.id);
      const question = session.messages
        .findLast((m) => m.role === "assistant" && m.text.includes("?"))
        ?.text.match(/[^.?!\n]+\?/g)
        ?.at(-1);
      last.compaction = {
        understood: [DEMO_SUMMARY],
        shaky: [],
        open: question?.trim() ?? null,
        from: before.percent,
        to: 0,
        at: new Date().toISOString(),
      };
      last.compaction.to = views.sessionContext(session.messages).percent;
      return views.sessionDetail(session.id);
    },
  ],
  [
    "POST /sessions/:id/rewind",
    (c) => {
      const { messageId, keep } = body<RewindInput>(c);
      const session = views.findSession(first(c));
      const at = session.messages.findIndex((m) => m.id === messageId);
      session.messages = session.messages.slice(0, keep ? at + 1 : at);
      return views.sessionDetail(session.id);
    },
  ],

  // Flashcards
  [
    "GET /cards",
    (c) => {
      const statuses = (c.query.get("status") ?? "proposed,active").split(",");
      const [moduleId, sessionId] = [c.query.get("moduleId"), c.query.get("sessionId")];
      return db.cards
        .filter(
          (x) =>
            statuses.includes(x.status) &&
            (!moduleId || x.moduleId === moduleId) &&
            (!sessionId || x.sessionId === sessionId),
        )
        .map((x) => loadCard(x).dto);
    },
  ],
  ["GET /cards/page", (c) => views.cardPage(Object.fromEntries(c.query))],
  ["GET /cards/queue", (c) => views.reviewQueue(c.query.get("moduleId"))],
  ["GET /cards/overview", () => views.cardOverview()],
  [
    "POST /cards/bulk",
    (c) => {
      const { ids, action, conceptId, moduleId } = body<CardBulkInput>(c);
      if (action === "delete") return removeCards(ids);
      for (const card of db.cards.filter((x) => ids.includes(x.id))) {
        if (action === "accept") acceptCard(card);
        if (action === "setConcept") card.conceptId = conceptId ?? null;
        if (action === "moveModule" && moduleId) card.moduleId = moduleId;
        if (action === "resetSchedule") {
          card.reviews = [];
          card.createdAt = new Date();
        }
      }
    },
  ],
  [
    "POST /cards/accept",
    (c) => {
      for (const id of body<{ ids: string[] }>(c).ids) acceptCard(findCard(id));
    },
  ],
  [
    "PATCH /cards/:id",
    (c) => {
      const card = findCard(first(c));
      Object.assign(card, body<CardUpdate>(c));
      return loadCard(card).dto;
    },
  ],
  ["DELETE /cards/:id", (c) => removeCards([first(c)])],
  [
    "POST /cards/:id/accept",
    (c) => {
      const card = findCard(first(c));
      acceptCard(card);
      return loadCard(card).dto;
    },
  ],
  [
    "POST /cards/:id/dismiss",
    (c) => {
      findCard(first(c)).status = "dismissed";
    },
  ],
  [
    "POST /cards/:id/review",
    (c) => {
      const card = findCard(first(c));
      card.reviews.push({ rating: body<ReviewInput>(c).rating, reviewedAt: new Date() });
      const rated = loadCard(card);
      return reviewCardDto(rated.dto, rated.replayed.card, new Date());
    },
  ],
  ["GET /streak", () => streak(settings.streak.dailyGoal)],
  ["GET /progress", () => views.progressStats(settings.streak.dailyGoal)],

  // Concepts
  ["GET /concepts", (c) => views.conceptList(c.query.get("q"), c.query.get("moduleId"))],
  ["GET /concepts/graph", () => views.conceptGraph()],
  ["GET /concepts/matches", () => views.matchState()],
  [
    "POST /concepts/matches/:id/decide",
    (c) => {
      const match = views.found(db.matches.find((m) => m.id === first(c)));
      const decision = body<ConceptMatchDecision>(c);
      db.matches = db.matches.filter((m) => m !== match);
      if (decision.action === "merge") {
        const keepA = decision.keep === "a";
        mergeConcepts(keepA ? match.a : match.b, keepA ? match.b : match.a, true);
      }
      if (decision.action === "link") {
        const [from, toId] = decision.reversed ? [match.b, match.a] : [match.a, match.b];
        addRelation(from, { toId, type: decision.type });
      }
      return views.matchState();
    },
  ],
  ["GET /concepts/:id", (c) => views.conceptDetail(first(c))],
  [
    "PATCH /concepts/:id",
    (c) => {
      const concept = findConcept(first(c));
      const change = body<ConceptUpdate>(c);
      const before = { front: concept.name, back: concept.short };
      concept.name = change.name ?? concept.name;
      concept.short = change.shortDefinition ?? concept.short;
      concept.aliases = change.aliases ?? concept.aliases;
      // Definition cards follow the concept unless the learner edited them.
      for (const card of db.cards)
        if (card.conceptId === concept.id && card.kind === "definition") {
          if (card.front === before.front) card.front = concept.name;
          if (card.back === before.back) card.back = concept.short;
        }
      return views.conceptDetail(concept.id);
    },
  ],
  [
    "POST /concepts/:id/relations",
    (c) => {
      addRelation(first(c), body<ConceptRelationInput>(c));
      return views.conceptDetail(first(c));
    },
  ],
  [
    "DELETE /concepts/:id/relations/:relation",
    (c) => {
      db.relations = db.relations.filter((r) => r.id !== second(c));
      return views.conceptDetail(first(c));
    },
  ],
  [
    "POST /concepts/:id/merge",
    (c) => {
      const { otherId, keepName } = body<ConceptMergeInput>(c);
      mergeConcepts(first(c), otherId, keepName === "this");
      return views.conceptDetail(first(c));
    },
  ],

  // Research
  ["GET /research", () => researchRuns()],
  ["GET /research/:id", (c) => researchRun(first(c))],
  ["GET /research/:id/plan", (c) => researchPlan(first(c))],
  ["POST /research/:id/seen", (c) => researchSeen(first(c))],

  // Settings
  ["GET /usage", (c) => usage((c.query.get("range") ?? "month") as UsageRange)],
  [
    "GET /semantic",
    () => ({ enabled: true, model: "ready", progress: null, indexed: 74, pending: 0, error: null }),
  ],
  ["GET /settings/providers", () => PROVIDERS],
  ["GET /settings/providers/:id/models", (c) => modelOptions(first(c), c.query.get("kind"))],
  ["GET /settings/models", () => settings.models],
  ["GET /settings/language", () => settings.language],
  ["PUT /settings/language", (c) => Object.assign(settings.language, c.body)],
  ["GET /settings/budget", () => settings.budget],
  ["PUT /settings/budget", (c) => Object.assign(settings.budget, c.body)],
  ["GET /settings/web", () => settings.web],
  ["PUT /settings/web", (c) => Object.assign(settings.web, c.body)],
  ["GET /settings/streak", () => settings.streak],
  ["PUT /settings/streak", (c) => Object.assign(settings.streak, c.body)],
  [
    "POST /documents/bulk",
    (c) => {
      const { ids, moduleId } = body<DocumentBulkInput>(c);
      for (const d of db.documents) if (ids.includes(d.id)) d.module = moduleId ?? null;
    },
  ],
];

const TABLE = ROUTES.map(([route, handler]) => {
  const [method = "", path = ""] = route.split(" ");
  return { method, path: new RegExp(`^${path.replace(/:\w+/g, "([^/]+)")}$`), handler };
});

/** The handler for a request, or null when the demo does not do this. */
export function match(method: string, path: string, payload: unknown): { run: () => unknown } | null {
  const url = new URL(path, "http://demo");
  // Moving documents to another module works; reading them again or deleting them does not.
  if (url.pathname === "/documents/bulk" && (payload as DocumentBulkInput).action !== "moveModule")
    return null;
  for (const route of TABLE) {
    const hit = route.method === method && route.path.exec(url.pathname);
    if (hit) {
      const ids = hit.slice(1).map(decodeURIComponent);
      return { run: () => route.handler({ ids, query: url.searchParams, body: payload }) };
    }
  }
  return null;
}
