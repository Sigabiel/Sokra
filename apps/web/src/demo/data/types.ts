import type {
  ChatMessageDto,
  ConceptMatchKind,
  LearningGoal,
  RelationType,
  SectionRole,
  SourceTrust,
  TermState,
} from "@sokra/shared";

/**
 * The demo's sample content, as written by hand. The store (../store.ts) turns it into what the API
 * answers. Dates are days relative to today, so the demo never looks out of date.
 */

export interface DemoTerm {
  /** ID of the concept. */
  concept: string;
  /** Null: a proposal without a learning goal yet. */
  goal: LearningGoal | null;
  state?: TermState;
  examHint?: boolean;
}

export interface DemoNode {
  id: string;
  title: string;
  terms?: DemoTerm[];
  children?: DemoNode[];
}

export interface DemoModule {
  id: string;
  name: string;
  semester: "current" | "previous" | null;
  lecturer: string | null;
  /** Days until the exam; negative when it is over. */
  examIn: number | null;
  archived?: boolean;
  kind: "material" | "research";
  unlocking?: boolean;
  outline: DemoNode[];
}

export interface DemoContext {
  module: string;
  definition: string;
  notation?: string;
  examples?: string[];
  /** Section IDs, with the passage that supports the definition where one is cited. */
  sources?: (string | { section: string; quote: string })[];
}

export interface DemoConcept {
  id: string;
  name: string;
  aliases?: string[];
  /** One line without context; the back of the definition card. */
  short: string;
  contexts: DemoContext[];
}

export type DemoRelation = [from: string, type: RelationType, to: string];

export interface DemoMatch {
  a: string;
  b: string;
  kind: ConceptMatchKind;
  confidence: "high" | "medium" | "low";
  reason: string;
}

export interface DemoCard {
  module: string;
  concept?: string;
  front: string;
  back: string;
  session?: string;
  section?: string;
  /** Written by the AI after a session and not accepted yet. */
  proposed?: boolean;
}

export interface DemoSection {
  id: string;
  title: string;
  page: number;
  pageEnd?: number;
  /** Outline node it hangs off. */
  node?: string;
  role?: SectionRole;
  /** Start of the text; web pages carry their whole text (Markdown). */
  text: string;
}

export interface DemoDocument {
  id: string;
  title: string;
  module: string | null;
  kind: "script" | "slides" | "web";
  pages: number;
  addedDaysAgo: number;
  sections: DemoSection[];
  web?: { url: string; site: string; trust: SourceTrust };
}

export interface DemoSession {
  id: string;
  kind: "study" | "lecture";
  module: string;
  node: string;
  daysAgo: number;
  messages: Pick<ChatMessageDto, "role" | "text" | "activity">[];
  voice?: boolean;
}
