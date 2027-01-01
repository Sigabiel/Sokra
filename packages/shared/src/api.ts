/** Response and request shapes of the local API. Timestamps are ISO 8601 strings; calendar dates are YYYY-MM-DD. */

export const LEARNING_GOALS = ["long_term", "until_exam", "reference"] as const;
export type LearningGoal = (typeof LEARNING_GOALS)[number];

export type ModuleKind = "material" | "research";

/** How many terms of a module have which goal; `unassigned` until the learner chooses. */
export type GoalCounts = Record<LearningGoal | "unassigned", number>;

export interface ModuleSummary {
  id: string;
  name: string;
  semester: string | null;
  lecturer: string | null;
  /** Calendar date of the exam (YYYY-MM-DD). */
  examDate: string | null;
  archivedAt: string | null;
  /** From lecture material, or researched from the web. */
  kind: ModuleKind;
  /** Top-level outline nodes (chapters). */
  chapterCount: number;
  goals: GoalCounts;
}

/** A place in the material that explains a term. */
export interface TermSource {
  sectionId: string;
  documentId: string;
  documentTitle: string;
  title: string;
  page: number;
  /** Set when the document is a saved web page. */
  documentUrl: string | null;
  /** Web pages only. */
  site: string | null;
  trust: SourceTrust | null;
  /** The passage that supports the definition (research modules), highlighted when the source opens. */
  quote: string | null;
}

/**
 * Where a concept of a module stands: not covered yet, in rotation (cards scheduled), or known (in
 * the module, definition card suspended). Modules without unlocking keep every term in rotation.
 */
export type TermState = "not_covered" | "in_rotation" | "known";

export interface ModuleTermDto {
  id: string;
  label: string;
  conceptId: string | null;
  /** Null until the learner chooses. */
  goal: LearningGoal | null;
  /** Proposed from the material and not reviewed yet. */
  suggested: boolean;
  /** Named in the lecture's learning outcomes. */
  examHint: boolean;
  state: TermState;
  /** In rotation and every card of the concept in this module at an interval of 21 days or more. */
  learned: boolean;
  /** In rotation, but its cards keep lapsing (3 or more "again" in 14 days): a repeat lecture helps. */
  lapsing: boolean;
  /** How this module uses the concept, else its general definition. */
  definition: string | null;
  notation: string | null;
  sources: TermSource[];
  /** Research modules: kept by the learner although its sources did not meet the source rule. */
  weaklySourced: boolean;
}

export interface ExtractionStatus {
  state: "idle" | "running" | "done" | "failed";
  chaptersDone: number;
  chaptersTotal: number;
  /** New terms proposed in this run. */
  proposed: number;
  error: string | null;
  /** Whether a text model (background or chat) is chosen. */
  available: boolean;
  /** Chapters that have linked material, i.e. what a run would read. */
  chaptersWithMaterial: number;
}

export interface OutlineNodeDto {
  id: string;
  title: string;
  /** Research modules: the saved pages the chapter was built from. */
  sources: TermSource[];
  terms: ModuleTermDto[];
  children: OutlineNodeDto[];
}

export interface ModuleDetail extends ModuleSummary {
  outline: OutlineNodeDto[];
  /** Proposals the learner dismissed; extraction does not propose them again unless restored. */
  dismissed: { id: string; label: string; chapter: string }[];
  /** Concepts join the rotation one by one, through lectures or by hand (see TermState). */
  unlocking: boolean;
  progress: ConceptProgress;
  /** Per chapter (top-level node, with its sections), in outline order. */
  chapters: ChapterProgress[];
  /** The chapter the next lecture teaches: the first one with concepts not covered yet. */
  nextChapterId: string | null;
  /** The newest lecture on the next chapter that has started, to continue it. */
  continueLectureId: string | null;
}

/**
 * Progress counted per concept (terms kept long term or until the exam, and known ones). Covered in
 * lectures: in rotation or known. Learned with cards: learned or known.
 */
export interface ConceptProgress {
  total: number;
  known: number;
  /** Includes the learned ones. */
  inRotation: number;
  learned: number;
}

export interface ChapterProgress extends ConceptProgress {
  id: string;
  /** "3", as numbered in the outline. */
  number: string;
  title: string;
}

export interface ModuleInput {
  name: string;
  semester?: string | null;
  lecturer?: string | null;
  examDate?: string | null;
  /** Optional outline to start with, in the format of the outline import. */
  outline?: string;
}

export interface ModuleUpdate {
  name?: string;
  semester?: string | null;
  lecturer?: string | null;
  examDate?: string | null;
  archived?: boolean;
  /** Switching it on puts concepts without any reviews back to "not covered yet" (cards suspended). */
  unlocking?: boolean;
}

export type Move = "up" | "down";

export interface OutlineNodeInput {
  title: string;
  /** Null or omitted for a chapter. */
  parentId?: string | null;
}

export interface OutlineNodeUpdate {
  title?: string;
  move?: Move;
}

export interface TermInput {
  label: string;
}

export interface TermUpdate {
  label?: string;
  goal?: LearningGoal | null;
  move?: Move;
  /** By hand: in rotation (cards scheduled), not covered (cards suspended), or known. */
  state?: TermState;
}

export interface ApiError {
  error: string;
}

// ---------- Documents (raw material) ----------

export type DocumentStatus = "queued" | "processing" | "ready" | "failed";
export type DocumentKind = "script" | "slides" | "web";

/**
 * How far a web source can be trusted. primary: official documentation, standards, specifications,
 * university courses, papers. reference: established books, encyclopedias, well-known authors.
 * unrated: neither list knows the site; the learner judges it.
 */
export type SourceTrust = "primary" | "reference" | "unrated";

export interface DocumentSummary {
  id: string;
  title: string;
  moduleId: string | null;
  moduleName: string | null;
  pageCount: number | null;
  kind: DocumentKind | null;
  status: DocumentStatus;
  /** Pages done while indexing. */
  progress: number;
  error: string | null;
  /** Pages read by the vision model. */
  visionPages: number;
  sectionCount: number;
  /** Sections hung off the module outline. */
  linkedSections: number;
  createdAt: string;
  /** Web pages only: where the saved copy came from, and when. */
  url: string | null;
  site: string | null;
  trust: SourceTrust | null;
  fetchedAt: string | null;
}

/** content: material to learn; frame: title slide, learning outcomes, recap, reading list and the like. */
export type SectionRole = "content" | "frame";

export interface SectionDto {
  id: string;
  /** Topic the section belongs to (slides grouped into topics); null at the top level. */
  parentId: string | null;
  role: SectionRole;
  title: string;
  pageStart: number;
  pageEnd: number;
  outlineNodeId: string | null;
  /** First words of the section text; empty for topics, whose text is in their slides. */
  preview: string;
}

export interface DocumentDetail extends DocumentSummary {
  sections: SectionDto[];
  /** Concepts whose definition cites a passage of this document, by name. */
  citedBy: { id: string; name: string }[];
}

export type DocumentBulkAction = "moveModule" | "reindex" | "delete";

/** Changes several documents at once. */
export interface DocumentBulkInput {
  ids: string[];
  action: DocumentBulkAction;
  /** For moveModule; null takes them out of their module. */
  moduleId?: string | null;
}

export interface SectionUpdate {
  outlineNodeId?: string | null;
  role?: SectionRole;
}

export interface SearchHit {
  sectionId: string;
  documentId: string;
  documentTitle: string;
  moduleId: string | null;
  title: string;
  pageStart: number;
  pageEnd: number;
  /** Excerpt with hits between \u0002 and \u0003. */
  snippet: string;
  /** Set when the document is a saved web page. */
  documentUrl: string | null;
}

// ---------- Sessions ----------

/** A study session, or a lecture that teaches one chapter and unlocks its concepts. */
export type SessionKind = "study" | "lecture";

export interface SessionSummary {
  id: string;
  kind: SessionKind;
  title: string;
  moduleId: string | null;
  moduleName: string | null;
  outlineNodeId: string | null;
  /** "2.1 The gradient", as numbered in the module outline. */
  chapterLabel: string | null;
  /** Set when the session is a copy made with /fork. */
  forkedFromId: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SessionInput {
  moduleId: string;
  /** Chapter to learn; the whole module when omitted. Lectures need one. */
  outlineNodeId?: string | null;
  kind?: SessionKind;
  /** A short repeat lecture on one concept whose cards keep lapsing. */
  repeatTermId?: string | null;
}

/** A page the tutor put in front of the learner, with the passage it points at. */
export interface SourceView {
  documentId: string;
  documentTitle: string;
  page: number;
  pageCount: number | null;
  quote: string | null;
  /** Set for a saved web page: its "pages" are parts of the text, shown as text, not as images. */
  url?: string | null;
}

/** One part of a saved web page, as the source panel shows it. */
export interface WebPageText {
  documentId: string;
  page: number;
  pageCount: number;
  title: string;
  /** Markdown. */
  text: string;
  url: string;
  site: string;
  fetchedAt: string;
}

/**
 * An interactive visual the tutor had drawn: a self-contained HTML document (markup, CSS, vanilla
 * JS, no external resources). Untrusted: the web app only runs it in a sandboxed iframe.
 */
export interface SessionVisual {
  id: string;
  title: string;
  caption: string;
  html: string;
  model: string;
  ms: number;
}

/** What the tutor did besides talking, shown as a small line in the chat. */
export type ToolActivity =
  | { tool: "search_material"; query: string; hits: number }
  | { tool: "read_section"; title: string; documentTitle: string; page: number }
  | { tool: "show_source"; source: SourceView }
  | { tool: "highlight"; source: SourceView }
  /** `visual` is null while it is drawn; `failed` when drawing it did not work. */
  | { tool: "visualize"; topic: string; visual: SessionVisual | null; failed?: boolean }
  /** Lectures: the learner showed understanding; adding the concept to the rotation waits for them. */
  | {
      tool: "propose_unlock";
      termId: string;
      concept: string;
      /** What the learner said or did that shows it. */
      evidence: string;
      /** The definition card improved instead of a new card, as before and after. */
      definition: { cardId: string; before: string; after: string } | null;
      status: "open" | "accepted" | "declined";
    }
  /** Lectures: a card that adds something the definition card does not, stored as a proposal. */
  | { tool: "propose_card"; cardId: string; concept: string | null; front: string; back: string };

export interface ChatMessageDto {
  id: string;
  role: "user" | "assistant";
  /** Typed or spoken. */
  channel: "text" | "voice";
  /** Spoken, transcribed in the browser and sent as text (dictation mode). */
  dictated?: boolean;
  text: string;
  activity: ToolActivity[];
  /** The session was compacted after this message: the tutor no longer carries what came before in full. */
  compaction?: SessionCompaction;
  createdAt: string;
}

/** What the tutor remembers of the part of a session that was compacted. */
export interface SessionCompaction {
  understood: string[];
  shaky: string[];
  open: string | null;
  /** Share of the working budget before and after, in percent. */
  from: number;
  to: number;
  at: string;
}

/** What the tutor carries with every answer, and the technical facts of a session. Tokens are estimates. */
export interface SessionContext {
  used: number;
  /** The working budget: what the tutor should carry at most, well below most models' limit. */
  budget: number;
  /** `used` as a share of `budget`; can pass 100 until the session is compacted. */
  percent: number;
  parts: {
    /** Course material the tutor read or found. */
    material: number;
    /** Summary of the compacted part. */
    state: number;
    /** The conversation itself. */
    talk: number;
    /** Instructions, tools and the course outline. */
    rules: number;
  };
  model: string | null;
  /** The model's own context window, when the catalog knows it. */
  modelLimit: number | null;
  lastAnswer: { input: number; output: number } | null;
  /** Null when nothing was logged, or no price is known for the model. */
  costUsd: number | null;
  /** Set when older answers were not logged per session: the cost counts from then on. */
  costSince: string | null;
  compactedAt: string | null;
  /** Whether compacting would gain anything right now. */
  canCompact: boolean;
}

export interface SessionDetail extends SessionSummary {
  /** Module, chapter path, for the breadcrumb. */
  breadcrumb: string[];
  /** Terms of the chapter (and its subchapters), shown as chips. */
  terms: { id: string; label: string; goal: LearningGoal | null }[];
  messages: ChatMessageDto[];
  /** The page the tutor showed last. */
  source: SourceView | null;
  /** Whether a chat model is chosen. */
  available: boolean;
  /** Whether a voice model is chosen. */
  voiceAvailable: boolean;
  context: SessionContext;
}

/** Events of a streamed tutor answer, one JSON object per line. */
export type ChatStreamEvent =
  | { type: "user"; message: ChatMessageDto }
  | { type: "text"; text: string }
  | { type: "activity"; activity: ToolActivity }
  /** An earlier activity of this answer changed, e.g. a visual finished drawing. */
  | { type: "activity_update"; index: number; activity: ToolActivity }
  | { type: "done"; message: ChatMessageDto }
  | { type: "error"; error: string };

/** Rewinds a session to a message: later messages are deleted, and the message itself unless `keep`. */
export interface RewindInput {
  messageId: string;
  keep: boolean;
}

/** Copies a session, optionally only up to and including one message. */
export interface ForkInput {
  upToMessageId?: string;
}

/** A side question (/btw): the side conversation so far, ending with the new question. Not stored. */
export interface AsideInput {
  messages: { role: "user" | "assistant"; text: string }[];
  /** /deepen: go deeper on the current concept (details, other explanations, examples). Default btw. */
  mode?: "btw" | "deepen";
}

/** A message from the learner; `dictated` when it was spoken and transcribed. */
export interface MessageInput {
  text: string;
  dictated?: boolean;
}

// ---------- Lectures ----------

export interface LectureConcept {
  termId: string;
  label: string;
  state: TermState;
  /** The concept being taught: the first one of the chapter not covered yet. */
  now: boolean;
  learned: boolean;
  /** Active cards of the concept in this module (the definition card counts). */
  cards: number;
}

/** Concepts of an earlier chapter that this one builds on and that are not covered yet. */
export interface LecturePrerequisites {
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string;
  concepts: string[];
}

/** One day of the due-cards forecast. */
export interface ForecastDay {
  /** YYYY-MM-DD in the learner's time zone. */
  date: string;
  without: number;
  with: number;
}

/** How many lectures today, and what this one would add to the reviews of the next 14 days. */
export interface LecturePace {
  /** Lectures today before this one (the learner's local day). */
  lecturesToday: number;
  unlockedToday: number;
  /** Concepts of this lecture not covered yet. */
  newConcepts: number;
  /** Cards this lecture is expected to add: definition cards plus the module's average per concept. */
  newCards: number;
  dailyGoal: number;
  /** none; gentle after two lectures today; serious from the third. */
  level: "none" | "gentle" | "serious";
  forecast: ForecastDay[];
}

export interface LecturePlan {
  sessionId: string;
  moduleId: string;
  moduleName: string;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string;
  chapterCount: number;
  repeat: { termId: string; label: string } | null;
  concepts: LectureConcept[];
  prerequisites: LecturePrerequisites | null;
  pace: LecturePace;
}

/** The learner's answer to an unlock proposal in a lecture message. */
export interface UnlockDecision {
  messageId: string;
  /** Index of the proposal in the message's activity. */
  index: number;
  accept: boolean;
}

/** A tool the voice model may call, with its parameters as JSON Schema. */
export interface VoiceToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  /** Slow tools (visuals) let the model keep talking while they run. */
  nonBlocking: boolean;
}

/** What the browser needs to open a realtime voice session for a learning session. */
export interface VoiceSetup {
  /** Short-lived, single-use token; the API key stays on the server. */
  token: string;
  apiVersion: string;
  /** Model id without provider, e.g. "gemini-4-live". */
  model: string;
  systemPrompt: string;
  tools: VoiceToolSpec[];
}

/** A tool call from the voice model, run by the server. */
export interface VoiceToolInput {
  name: string;
  args: Record<string, unknown>;
  /** The page shown right now; highlights apply to it. */
  current: SourceView | null;
}

export interface VoiceToolResult {
  /** What goes back to the voice model. */
  output: unknown;
  activity: ToolActivity[];
}

/** Finished voice turns to add to the shared transcript, with the audio time since the last save. */
export interface VoiceTurnsInput {
  turns: { role: "user" | "assistant"; text: string; activity: ToolActivity[] }[];
  audioSeconds: number;
}

/** Where a quote sits on a page, as rectangles in fractions of the page size (0–1, origin top left). */
export interface PageHighlight {
  rects: { x: number; y: number; w: number; h: number }[];
}

// ---------- Flashcards ----------

export const RATINGS = ["again", "hard", "good", "easy"] as const;
export type Rating = (typeof RATINGS)[number];

/** `suspended`: kept but not scheduled (the definition card of a concept the learner already knows). */
export type CardStatus = "proposed" | "active" | "dismissed" | "suspended";

/** Where a card is in FSRS: never reviewed, still in short learning steps, or spaced out. */
export type CardPhase = "new" | "learning" | "review" | "relearning";

/** Scheduling state, computed from the review log. */
export interface CardSchedule {
  phase: CardPhase;
  /** When the card is due next. */
  due: string;
  reps: number;
  lapses: number;
  lastReviewedAt: string | null;
  lastRating: Rating | null;
}

/** definition: made automatically for a concept the learner chose to learn (name → definition). */
export type CardKind = "question" | "definition";

export interface CardDto {
  id: string;
  status: CardStatus;
  kind: CardKind;
  front: string;
  back: string;
  lang: string;
  moduleId: string | null;
  moduleName: string | null;
  conceptId: string | null;
  conceptName: string | null;
  sessionId: string | null;
  sessionTitle: string | null;
  /** The section the card was written from, to open it next to the card. */
  source: { sectionId: string; documentId: string; label: string; page: number } | null;
  /** Learning goal of the card's concept in its module; null when the concept has none. */
  goal: LearningGoal | null;
  /** Set when an until-exam card passed the exam date. */
  retiredAt: string | null;
  schedule: CardSchedule;
  createdAt: string;
}

export interface CardInput {
  moduleId: string;
  front: string;
  back: string;
  conceptId?: string | null;
}

export interface CardUpdate {
  front?: string;
  back?: string;
  conceptId?: string | null;
}

/** Filter of the card list: proposals, a learning phase, or retired until-exam cards. */
/** "paused": kept but not scheduled, since the concept is not covered yet or known (status suspended). */
export const CARD_FILTER_STATES = [
  "all",
  "proposed",
  "new",
  "learning",
  "review",
  "paused",
  "retired",
] as const;
export type CardFilterState = (typeof CARD_FILTER_STATES)[number];

export const CARD_SORTS = ["due", "newest", "oldest", "alpha"] as const;
export type CardSort = (typeof CARD_SORTS)[number];

export interface CardPageQuery {
  moduleId?: string;
  conceptId?: string;
  sessionId?: string;
  state?: CardFilterState;
  q?: string;
  sort?: CardSort;
  offset?: number;
  limit?: number;
}

/** One page of the card list, with what the filters can offer for the current module and session. */
export interface CardPage {
  cards: CardDto[];
  /** Cards matching all filters. */
  total: number;
  /** Proposed and active cards in the module (or everywhere), before the other filters. */
  all: number;
  facets: {
    concepts: { id: string; name: string; count: number }[];
    sessions: { id: string; title: string; count: number }[];
  };
}

export type CardBulkAction = "accept" | "delete" | "setConcept" | "moveModule" | "resetSchedule";

export interface CardBulkInput {
  ids: string[];
  action: CardBulkAction;
  /** For setConcept; null removes the concept. */
  conceptId?: string | null;
  /** For moveModule. */
  moduleId?: string;
}

/** Result of asking a model for cards from a session. */
export interface CardProposalResult {
  proposed: number;
}

/** A card to quiz, with what each rating would do. */
export interface ReviewCard extends CardDto {
  /** When the card would be due again after each rating, if rated at `nextFrom`. */
  next: Record<Rating, string>;
  /** When `next` was computed for: now, or the due time of a card that is not due yet. */
  nextFrom: string;
  /** Milliseconds until the card is due, 0 if it is. Relative, so the clocks need not agree. */
  dueInMs: number;
}

export interface ReviewQueue {
  /** Due cards, oldest due first, new cards after reviews. */
  cards: ReviewCard[];
  /** Cards that come due later today (mostly learning steps), next one first. */
  later: ReviewCard[];
}

export interface ReviewInput {
  rating: Rating;
  durationMs?: number;
}

export interface ModuleCardStats {
  moduleId: string;
  moduleName: string;
  examDate: string | null;
  cards: number;
  due: number;
  dueNew: number;
  /** Cards reviewed at least once. */
  reviewed: number;
  /** Share of reviews of spaced-out cards in the last 30 days that were not "again"; null without reviews. */
  retention: number | null;
}

/** Numbers for the Learning Hub and the Flashcards view. */
export interface CardOverview {
  due: number;
  dueNew: number;
  proposals: number;
  /** Sessions with open proposals, newest first. */
  proposalSessions: { sessionId: string; title: string; moduleName: string | null; count: number }[];
  retention: number | null;
  reviewsToday: number;
  modules: ModuleCardStats[];
}

// ---------- Concepts (knowledge base) ----------

export const RELATION_TYPES = ["prerequisite", "is_a", "related", "distinct_from"] as const;
export type RelationType = (typeof RELATION_TYPES)[number];

export interface ConceptListItem {
  id: string;
  name: string;
  aliases: string[];
  modules: { id: string; name: string }[];
  cards: number;
}

export interface ConceptSource {
  sectionId: string;
  documentId: string;
  /** Document title. */
  label: string;
  page: number;
  /** Title of the section. */
  title: string;
  /** The start of the section's text. */
  excerpt: string;
  /** The passage that supports the definition, when one was cited (research). */
  quote: string | null;
  /** Web pages only. */
  url: string | null;
  site: string | null;
  trust: SourceTrust | null;
}

export interface AddSourceRequest {
  moduleId: string;
  /** A section of the module's material, or a web page to fetch and save. */
  sectionId?: string;
  url?: string;
}

/** How a concept appears in one module. */
export interface ConceptContextDto {
  id: string;
  moduleId: string;
  moduleName: string;
  definition: string;
  notation: string | null;
  examples: string[];
  /** The longest-lasting goal of the concept's terms in this module. */
  goal: LearningGoal | null;
  /** Where the concept sits in the module outline. */
  terms: { id: string; label: string; chapter: string }[];
  sources: ConceptSource[];
  /** Research modules: kept by the learner although its sources did not meet the source rule. */
  weaklySourced: boolean;
  cards: number;
  /** Share of recalls in the last 30 days that were not "again"; null without reviews. */
  retention: number | null;
  /** Modules that unlock concepts one by one: where the concept stands, switchable by hand. */
  rotation: { termId: string; state: TermState } | null;
}

export interface ConceptRelationDto {
  id: string;
  type: RelationType;
  /** "out": this concept requires / is a / … the other one; "in": the other way round. */
  direction: "out" | "in";
  concept: { id: string; name: string };
  createdAt: string;
}

export interface ConceptDetail {
  id: string;
  name: string;
  aliases: string[];
  shortDefinition: string;
  updatedAt: string;
  contexts: ConceptContextDto[];
  relations: ConceptRelationDto[];
  cards: number;
  /** Cards of this concept that are due today and in rotation. */
  due: number;
  retention: number | null;
}

export interface ConceptUpdate {
  name?: string;
  shortDefinition?: string;
  aliases?: string[];
}

/** A relation from the concept in the URL to `toId`. */
export interface ConceptRelationInput {
  toId: string;
  type: RelationType;
}

export interface ConceptMergeInput {
  /** The concept that is merged into this one and then removed. */
  otherId: string;
  /** Which name the merged concept keeps; the other becomes an alias. */
  keepName: "this" | "other";
}

export interface ConceptGraph {
  nodes: { id: string; name: string; moduleIds: string[]; cards: number }[];
  edges: { id: string; from: string; to: string; type: RelationType }[];
  modules: { id: string; name: string }[];
}

export type ConceptMatchKind = "same" | "prerequisite" | "is_a" | "related";

export interface ConceptSummary {
  id: string;
  name: string;
  aliases: string[];
  shortDefinition: string;
  contexts: { moduleName: string; definition: string; notation: string | null; chapter: string | null }[];
  cards: number;
}

/** A suggestion from the match check. For prerequisite and is_a: "a requires b" / "a is a b". */
export interface ConceptMatchDto {
  id: string;
  kind: ConceptMatchKind;
  confidence: "high" | "medium" | "low";
  reason: string;
  a: ConceptSummary;
  b: ConceptSummary;
}

export interface ConceptMatchState {
  state: "idle" | "running" | "done" | "error";
  error: string | null;
  checkedAt: string | null;
  /** Concepts compared in the last check. */
  concepts: number;
  /** Whether a text model is chosen for the check. */
  available: boolean;
  matches: ConceptMatchDto[];
}

export type ConceptMatchDecision =
  | { action: "merge"; keep: "a" | "b" }
  | { action: "link"; type: Exclude<RelationType, "distinct_from">; reversed?: boolean }
  | { action: "reject" };

/** Local embeddings for semantic search (Settings). */
export interface SemanticStatus {
  enabled: boolean;
  /** off: not enabled; downloading: first download (progress 0…1); loading: from disk. */
  model: "off" | "downloading" | "loading" | "ready" | "error";
  progress: number | null;
  /** Passages (section chunks and concepts) with a vector, and those still waiting. */
  indexed: number;
  pending: number;
  error: string | null;
}

// ---------- Daily streak ----------

/** How a day looks in the streak: done (goal reached), auto (nothing due), frozen, missed, open (today). */
export type StreakDayState = "done" | "auto" | "frozen" | "missed" | "open";

/** A streak freeze is earned every this many days of streak. */
export const FREEZE_EVERY = 14;
/** How many freezes the learner can hold at once. */
export const FREEZE_MAX = 2;
/** Streak lengths that earn a badge. */
export const STREAK_MILESTONES = [7, 30, 100, 365] as const;

export interface StreakDto {
  /** Today (YYYY-MM-DD, local date of the server). */
  today: string;
  current: number;
  best: number;
  /** First day of the current streak, or null without one. */
  since: string | null;
  goal: { reviews: number; due: number; dailyGoal: number; target: number; state: "done" | "auto" | "open" };
  freezes: {
    have: number;
    max: number;
    every: number;
    /** Days of streak counted towards the next freeze (0 … every-1). */
    progress: number;
    /** Day the last freeze was earned. */
    lastEarned: string | null;
    /** Day the last freeze covered. */
    lastUsed: string | null;
  };
  /** The last streak that ended, for the "your streak ended" notice. */
  lost: { length: number; endedOn: string } | null;
  milestones: { days: number; reachedOn: string | null }[];
  /** Every day from the first review on, oldest first. */
  days: { day: string; state: StreakDayState }[];
}

// ---------- Progress statistics ----------

/**
 * How a concept stands after its last repetition: learned (every card at 21 days or more), kept
 * (remembered on the last day it came up), forgot (forgot a card that day), or new (not repeated yet).
 */
export type ConceptStanding = "learned" | "kept" | "forgot" | "new";

export interface ProgressConcept {
  id: string;
  name: string;
  moduleId: string | null;
  /** Day the learner first had it: unlocked, or its first review. Null when neither happened. */
  added: string | null;
  /** Day its last card reached 21 days; null while it is not learned. */
  learned: string | null;
  standing: ConceptStanding;
  /** What the learner wants to keep it for now; null while undecided. */
  goal: LearningGoal | null;
  /**
   * One list per reviewed card: after the last review of a day, how many days its memory lasts (FSRS
   * stability). With `ProgressDto.forgetting` this gives the chance to still know it on any day.
   */
  memory: [day: string, stability: number][][];
}

/** Cards of one module and learning goal on one day. */
export interface ProgressCardDay {
  day: string;
  moduleId: string | null;
  /** The goal of the card's concept now; null while undecided or without a concept. */
  goal: LearningGoal | null;
  reviews: number;
  forgot: number;
  ms: number;
  /** Reviewed concepts, as indexes into `ProgressDto.concepts`. */
  concepts: number[];
}

/** A lecture or session with the days the learner took part in it. */
export interface ProgressSession {
  id: string;
  lecture: boolean;
  title: string;
  moduleId: string | null;
  /** Oldest first, never empty. `concepts` (indexes) are the ones unlocked in the lecture that day. */
  days: { day: string; ms: number; concepts: number[] }[];
}

/**
 * Everything the Progress view counts, per day and module. The view adds it up for the chosen range
 * and module itself, so switching between them needs no request.
 */
export interface ProgressDto {
  /** Today (YYYY-MM-DD, local date of the server). */
  today: string;
  /** First day with a review, lecture or session; null before the first one. */
  first: string | null;
  dailyGoal: number;
  /** Forgetting curve: after `t` days a card of stability `s` is known with (1 + factor * t / s) ** decay. */
  forgetting: { decay: number; factor: number };
  /** Modules that have anything to show, by name, with the day of the exam. */
  modules: { id: string; name: string; exam: string | null }[];
  /** One entry per concept and module, including every concept kept for reference only. */
  concepts: ProgressConcept[];
  cardDays: ProgressCardDay[];
  sessions: ProgressSession[];
}

// ---------- Research modules ----------

export const RESEARCH_DEPTHS = ["overview", "working", "formal"] as const;
/** How deep a research module goes: overview, working knowledge, or formal (specs and theory). */
export type ResearchDepth = (typeof RESEARCH_DEPTHS)[number];

/** What the interview found out; the research run works from it. */
export interface ResearchBrief {
  topic: string;
  /** What the learner wants to be able to do afterwards. */
  goal: string | null;
  /** Concept names the learner already knows: they become concepts without cards. */
  known: string[];
  depth: ResearchDepth | null;
  /** Topics this module covers. */
  inScope: string[];
  /** Topics left for later modules of their own. */
  later: string[];
  /** How much time the learner has, as they said it ("about 5 hours a week"). */
  timePerWeek: string | null;
  /** The interview agent's estimate of the module's size. */
  chapters: { min: number; max: number } | null;
  /** Spending limit for the research run in US dollars; null takes the default. */
  budgetUsd: number | null;
}

export interface ResearchEstimate {
  chapters: { min: number; max: number } | null;
  minutes: { min: number; max: number } | null;
  /** Null when the model's price is unknown. */
  costUsd: number | null;
  /** The model the research would run on, or null when none is chosen. */
  model: string | null;
}

export type ResearchStatus = "interview" | "queued" | "running" | "done" | "failed" | "stopped";
export const RESEARCH_PHASES = ["plan", "explore", "outline", "concepts", "hunt", "check"] as const;
export type ResearchPhase = (typeof RESEARCH_PHASES)[number];
/** A hunter looks for more sources for the under-sourced concepts of one chapter. */
export type ResearchRole = "lead" | "researcher" | "writer" | "hunter" | "verifier";
export type ResearchTaskStatus = "queued" | "running" | "done" | "failed";
/**
 * What an agent is doing; the progress view words it (with `activity` as the detail: a query, a page
 * title, a count). Researchers and hunters: search, read, judge, report, done. Lead: plan, wait, merge,
 * write, hunt, verify.
 */
export type ResearchActivityKind =
  | "queued"
  | "search"
  | "read"
  | "judge"
  | "report"
  | "plan"
  | "wait"
  | "merge"
  | "write"
  | "hunt"
  | "verify"
  | "done"
  | "failed";

export interface InterviewChoice {
  label: string;
  note: string | null;
  recommended: boolean;
}

/** One turn of the interview. Assistant turns may carry a scope pushback and choices to click. */
export interface InterviewMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  pushback: string | null;
  /** "depth" choices are shown as the three depth levels; others list their options. */
  choices: { kind: "depth" | "scope" | "other"; options: InterviewChoice[] } | null;
  createdAt: string;
}

export interface ResearchTaskDto {
  id: string;
  role: ResearchRole;
  title: string;
  status: ResearchTaskStatus;
  activity: string | null;
  activityKind: ResearchActivityKind | null;
  activityUrl: string | null;
  pagesRead: number;
  pagesKept: number;
  /** Sites of the pages read, in order, for the trail of small icons. */
  trail: { site: string; kept: boolean; trust: SourceTrust | null }[];
}

export interface ResearchPageDto {
  id: string;
  /** Title of the researcher's topic. */
  topic: string;
  url: string;
  site: string;
  title: string;
  kept: boolean;
  trust: SourceTrust | null;
  /** Why a page was rejected (or, for kept pages, why it was kept). */
  reason: string | null;
  documentId: string | null;
  createdAt: string;
}

export interface ResearchRunSummary {
  id: string;
  topic: string;
  moduleId: string | null;
  status: ResearchStatus;
  phase: ResearchPhase | null;
  /** 0–100. */
  progress: number;
  costUsd: number;
  budgetUsd: number;
  startedAt: string | null;
  finishedAt: string | null;
  /** The learner has seen the "ready" notification. */
  seen: boolean;
  /** When the reviewed plan was written into the module; null while it waits for review. */
  appliedAt: string | null;
  chapters: number;
  concepts: number;
  sourcesKept: number;
  sourcesRejected: number;
  error: string | null;
}

export interface ResearchRunDetail extends ResearchRunSummary {
  brief: ResearchBrief;
  /** Topic, goal, depth and scope are set: the research can start. */
  briefComplete: boolean;
  estimate: ResearchEstimate;
  messages: InterviewMessage[];
  tasks: ResearchTaskDto[];
  /** Newest first, at most 60. */
  pages: ResearchPageDto[];
  /** Web search is set up (or faked in dev). */
  searchReady: boolean;
}

export interface ResearchInput {
  topic: string;
}

export interface InterviewInput {
  text: string;
}

export type ResearchBriefUpdate = Partial<Omit<ResearchBrief, "chapters">>;

export interface ResearchSource {
  sectionId: string;
  documentId: string;
  url: string;
  site: string;
  title: string;
  trust: SourceTrust | null;
  /** The researcher judged the (unrated) page credible: a named author or institution stands behind it. */
  credible?: boolean;
  quote: string;
  /** The part of the saved page the section is (filled in when the plan is served). */
  page?: number;
}

export interface ResearchConcept {
  name: string;
  shortDefinition: string;
  definitionInContext: string;
  /** The learner already knows it: a concept without an active card. */
  known: boolean;
  relations: { type: "prerequisite" | "is_a" | "related"; target: string }[];
  sources: ResearchSource[];
}

export interface ResearchChapter {
  title: string;
  summary: string;
  concepts: ResearchConcept[];
}

/**
 * Why a concept was left out: out of scope by the brief (later modules), merged into another
 * concept, failed the verifier's check, or too few reliable sources (see the source rule in
 * docs/architecture.md). The review words the code; `reason` keeps the model's own words as detail.
 */
export const RESEARCH_DROP_CODES = ["out_of_scope", "duplicate", "failed_check", "few_sources"] as const;
export type ResearchDropCode = (typeof RESEARCH_DROP_CODES)[number];

export interface ResearchDropped {
  name: string;
  /** Missing in plans written before codes existed; `reason` is then the whole explanation. */
  code?: ResearchDropCode;
  /** Free-text detail (often the model's words). */
  reason?: string | null;
  /** Only `few_sources`: the written concept and the chapter it belonged to, for "Keep anyway". */
  chapter?: number;
  concept?: ResearchConcept;
}

/** What a finished run proposes; reviewed and turned into the module in the next step. */
export interface ResearchPlan {
  chapters: ResearchChapter[];
  /** Concepts left out, with the reason (out of scope, failed the check, too few reliable sources). */
  dropped: ResearchDropped[];
  /** Known concepts from the brief. */
  known: string[];
}

/**
 * The reviewed plan, sent with "Create module": chapters in the learner's order and names. A concept
 * points into the stored plan (`ref`, its definition and sources come from there) or, for something
 * the learner said they know that no chapter covers, has no ref.
 */
export interface ResearchModuleInput {
  chapters: {
    title: string;
    concepts: { ref: ResearchConceptRef | null; name: string; known: boolean }[];
  }[];
}

/**
 * A concept of the stored plan: in a chapter, or among the dropped ones the learner keeps anyway
 * (only those dropped for too few sources; they are marked weakly sourced in the module).
 */
export type ResearchConceptRef = { chapter: number; concept: number } | { dropped: number };

export interface ResearchModuleResult {
  moduleId: string;
  chapters: number;
  concepts: number;
  known: number;
}
