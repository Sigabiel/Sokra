/**
 * The agents of a research run. Each call starts from a fresh context with only its task, so no
 * context grows over the whole run: the lead plans topics and later merges results, a researcher per
 * topic searches and reads the web, a writer per chapter words the concepts, a verifier checks them.
 * Knowledge comes only from the pages kept; every claim carries the section it comes from and a quote.
 */
import type { ResearchActivityKind, ResearchBrief, ResearchDepth } from "@sokra/shared";
import { hasToolCall, stepCountIs, tool } from "ai";
import { z } from "zod";
import { outputLanguage } from "../ai/language.ts";
import type { AiContext } from "../ai/run.ts";
import { parseJsonObject } from "../ingest/structure.ts";
import { agentLanguage } from "../settings/store.ts";
import { WebError } from "../web/ollama.ts";
import type { ReadPage } from "../web/reader.ts";
import { normalUrl, saveWebPage } from "../web/save.ts";
import type { WebTools } from "../web/tools.ts";
import { judgeSource, siteOf } from "../web/trust.ts";
import type { RunLedger } from "./calls.ts";

/** Pages one researcher may read; enough for a topic, and a cap on cost. */
export const MAX_READS = 8;
const MAX_STEPS = 24;
/** Characters of a page the researcher sees. */
const PAGE_CHARS = 10_000;
/** Characters of a cited section shown to writers and the verifier. */
const EXCERPT_CHARS = 1_500;

const DEPTH_NOTE: Record<ResearchDepth, string> = {
  overview: "overview: what each part is for and how the parts fit together; few, plain concepts",
  working:
    "working knowledge: how it works inside, enough to set it up and debug it; concrete mechanisms and commands",
  formal: "formal: down to the specifications, protocols and theory; precise definitions",
};

const capped = (max: number) =>
  z
    .string()
    .trim()
    .transform((s) => s.slice(0, max));
const atMost = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z
    .array(item)
    .default([])
    .transform((items) => items.slice(0, max));

function briefLines(brief: ResearchBrief): string {
  return [
    `Topic: ${brief.topic}`,
    `Goal: ${brief.goal ?? "(not set)"}`,
    `Depth: ${brief.depth ? DEPTH_NOTE[brief.depth] : "working knowledge"}`,
    `In scope: ${brief.inScope.join("; ") || "(the topic as a whole)"}`,
    `Out of scope (later modules): ${brief.later.join("; ") || "(nothing named)"}`,
    `Already known: ${brief.known.join("; ") || "(nothing named)"}`,
  ].join("\n");
}

function language(ctx: AiContext) {
  return outputLanguage(agentLanguage(ctx.settings.get())).replace("of the material", "of the brief");
}

function parseJson<T extends z.ZodTypeAny>(schema: T, text: string): z.infer<T> {
  const parsed = schema.safeParse(parseJsonObject(text));
  if (!parsed.success)
    throw new Error(`The model's answer did not match: ${parsed.error.message.slice(0, 300)}`);
  return parsed.data;
}

// ---------- Plan ----------

export const PLAN_PROMPT = `You are the lead researcher of Sokra, a learning app. A learner wants a study module built only from reputable web sources. Split the brief below into 4 to 8 research topics, in learning order, one per future chapter. Each topic gets a few concrete questions a researcher should answer from the web, and what is out of scope for it (other topics, later modules), so researchers do not overlap.

Answer with JSON only:
{"topics":[{"title":"…","questions":["…"],"outOfScope":["…"]}]}`;

const planSchema = z.object({
  topics: z
    .array(
      z.object({
        title: capped(120),
        questions: atMost(capped(300), 8),
        outOfScope: atMost(capped(200), 8),
      }),
    )
    .min(1)
    .transform((t) => t.slice(0, 8)),
});
export type ResearchTopic = z.infer<typeof planSchema>["topics"][number];

export async function planTopics(ctx: AiContext, ledger: RunLedger, taskId: string, brief: ResearchBrief) {
  const result = await ledger.generate(taskId, {
    system: [PLAN_PROMPT, language(ctx)].join("\n\n"),
    prompt: briefLines(brief),
    maxOutputTokens: 4000,
  });
  return parseJson(planSchema, result.text).topics;
}

// ---------- Explore ----------

export const RESEARCHER_PROMPT = `You are a researcher for Sokra, a learning app. You research one topic of a study module on the web, using only the tools. You never answer from your own knowledge: every concept and claim you report must come from a page you read and kept.

How you work:
- web_search to find pages, read_page to read one. Prefer primary sources (official documentation, standards and RFCs, specifications, university courses, peer-reviewed papers), then reference sources (established books and authors, encyclopedias, well-known engineering blogs). The search results carry the site's trust level as far as Sokra knows it.
- After reading a page, call judge_page: keep it if it is reputable and useful for the topic; reject content farms, listicles, SEO pages, pages that only repeat others without a primary source, and AI-generated aggregators, with a short reason. Keeping a page saves it and returns its sections with their ids.
- Read at most ${MAX_READS} pages. Stop earlier when the questions are answered by good sources.
- Finish with report: the subtopics you found and the candidate concepts (name, one-sentence definition), each with sources: section_id of a kept page and a quote copied word for word from that section that supports the definition.`;

const reportSchema = z.object({
  summary: capped(1200).optional(),
  subtopics: atMost(capped(160), 20),
  concepts: atMost(
    z.object({
      name: capped(120),
      definition: capped(600),
      sources: atMost(z.object({ section_id: z.string(), quote: capped(600) }), 6),
    }),
    30,
  ),
});

/** A source of a concept after its quote was found in the section. */
export interface CheckedSource {
  sectionId: string;
  documentId: string;
  quote: string;
}

export interface ResearcherResult {
  summary: string;
  subtopics: string[];
  concepts: { name: string; definition: string; sources: CheckedSource[] }[];
}

export interface ResearcherHooks {
  activity: (kind: ResearchActivityKind, detail: string | null, url?: string | null) => Promise<void>;
  /** A page was read (counts it). */
  read: () => Promise<void>;
  /** A page was judged; kept pages come with their saved document. */
  judged: (page: {
    url: string;
    title: string;
    kept: boolean;
    trust: "primary" | "reference" | "unrated" | null;
    reason: string;
    documentId: string | null;
  }) => Promise<void>;
}

const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/[*_`#>[\]()|\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Whether a quote is in a section: word for word (ignoring Markdown and spacing), or nearly so. */
export function quoteSupported(quote: string, sectionText: string): boolean {
  const q = squash(quote);
  const s = squash(sectionText);
  if (q.length < 8) return false;
  if (s.includes(q)) return true;
  const words = q.split(" ").filter((w) => w.length > 3);
  if (words.length < 4) return false;
  const hits = words.filter((w) => s.includes(w)).length;
  return hits / words.length >= 0.85;
}

/** Keeps the sources whose section belongs to the module and whose quote is in it. */
export async function checkSources(
  ctx: AiContext,
  moduleId: string,
  sources: { section_id: string; quote: string }[],
): Promise<CheckedSource[]> {
  const sections = await ctx.db.section.findMany({
    where: { id: { in: sources.map((s) => s.section_id) }, document: { moduleId, deletedAt: null } },
    select: { id: true, documentId: true, text: true, title: true },
  });
  const byId = new Map(sections.map((s) => [s.id, s]));
  const out: CheckedSource[] = [];
  for (const source of sources) {
    const section = byId.get(source.section_id);
    if (!section || !quoteSupported(source.quote, `${section.title}\n${section.text}`)) continue;
    if (out.some((o) => o.sectionId === section.id)) continue;
    out.push({ sectionId: section.id, documentId: section.documentId, quote: source.quote });
  }
  return out;
}

/** One researcher: its own context with only its topic, searching, reading, keeping, reporting. */
export async function runResearcher(
  ctx: AiContext,
  ledger: RunLedger,
  input: {
    taskId: string;
    moduleId: string;
    brief: ResearchBrief;
    topic: ResearchTopic;
    web: WebTools;
    /** Pages already kept by other researchers of the run, by normalized URL. */
    keptElsewhere: Map<string, string>;
  },
  hooks: ResearcherHooks,
): Promise<ResearcherResult> {
  const read = new Map<string, ReadPage>();
  let reads = 0;
  const settings = ctx.settings.get().web;

  const sectionsOf = async (documentId: string) =>
    (
      await ctx.db.section.findMany({
        where: { documentId },
        orderBy: { position: "asc" },
        select: { id: true, title: true },
      })
    ).map((s) => ({ section_id: s.id, title: s.title }));

  const tools = {
    web_search: tool({
      description:
        "Searches the web. Returns pages with title, address, a snippet and the site's trust level.",
      inputSchema: z.object({ query: z.string().min(2) }),
      execute: async ({ query }) => {
        await hooks.activity("search", query);
        try {
          const results = await input.web.search(query, 8);
          const rows = results
            .map((r) => ({ ...r, trust: judgeSource(r.url, settings) }))
            .filter((r) => r.trust !== "blocked")
            .map((r) => ({
              url: r.url,
              title: r.title,
              site: siteOf(r.url),
              trust: r.trust,
              snippet: r.content.slice(0, 300),
            }));
          return rows.length ? rows : "Nothing found. Try other words.";
        } catch (error) {
          return `Search failed: ${error instanceof Error ? error.message : String(error)}`;
        }
      },
    }),
    read_page: tool({
      description: "Reads a web page as text. Judge it with judge_page afterwards.",
      inputSchema: z.object({ url: z.string().min(4) }),
      execute: async ({ url }) => {
        const key = normalUrl(url);
        const elsewhere = input.keptElsewhere.get(key);
        if (elsewhere) {
          return {
            note: "Another researcher already kept this page. Cite its sections; no need to judge it again.",
            document_id: elsewhere,
            sections: await sectionsOf(elsewhere),
          };
        }
        if (reads >= MAX_READS) return `You read ${MAX_READS} pages. Call report now.`;
        if (judgeSource(url, settings) === "blocked")
          return "This site is blocked by the learner. Pick another.";
        reads++;
        await hooks.activity("read", url, url);
        try {
          const page = await input.web.read(url);
          read.set(key, page);
          await hooks.activity("read", page.title, page.url);
          await hooks.read();
          return {
            url: page.url,
            title: page.title,
            site: siteOf(page.url),
            trust: judgeSource(page.url, settings),
            text:
              page.markdown.length > PAGE_CHARS ? `${page.markdown.slice(0, PAGE_CHARS)} …` : page.markdown,
          };
        } catch (error) {
          return `Could not read the page: ${error instanceof Error ? error.message : String(error)}`;
        }
      },
    }),
    judge_page: tool({
      description:
        "Keeps or rejects a page you read, with a short reason. Keeping saves it to the module and returns its sections (section_id, title) to cite.",
      inputSchema: z.object({
        url: z.string(),
        keep: z.boolean(),
        reason: z.string().min(2).describe("Why, in a few words (e.g. 'official docs', 'listicle')"),
      }),
      execute: async ({ url, keep, reason }) => {
        const page = read.get(normalUrl(url));
        if (!page) return "Read the page with read_page first.";
        const trust = judgeSource(page.url, settings);
        await hooks.activity("judge", page.title, page.url);
        if (!keep || trust === "blocked") {
          await hooks.judged({
            url: page.url,
            title: page.title,
            kept: false,
            trust: null,
            reason: reason.slice(0, 200),
            documentId: null,
          });
          return "Rejected.";
        }
        try {
          const { document } = await saveWebPage(ctx, { moduleId: input.moduleId, url: page.url, page });
          input.keptElsewhere.set(normalUrl(page.url), document.id);
          input.keptElsewhere.set(normalUrl(url), document.id);
          await hooks.judged({
            url: page.url,
            title: document.title,
            kept: true,
            trust: document.trust,
            reason: reason.slice(0, 200),
            documentId: document.id,
          });
          return { kept: true, document_id: document.id, sections: await sectionsOf(document.id) };
        } catch (error) {
          if (error instanceof WebError) return `Could not keep the page: ${error.message}`;
          throw error;
        }
      },
    }),
    report: tool({
      description: "Finishes the research of this topic with your structured result.",
      inputSchema: z.object({
        summary: z.string().optional(),
        subtopics: z.array(z.string()),
        concepts: z.array(
          z.object({
            name: z.string(),
            definition: z.string(),
            sources: z.array(z.object({ section_id: z.string(), quote: z.string() })),
          }),
        ),
      }),
    }),
  };

  const result = await ledger.generate(input.taskId, {
    system: [RESEARCHER_PROMPT, language(ctx)].join("\n\n"),
    prompt: [
      briefLines(input.brief),
      `Your topic: ${input.topic.title}`,
      `Questions:\n${input.topic.questions.map((q) => `- ${q}`).join("\n") || "- (cover the topic)"}`,
      `Out of scope for you:\n${input.topic.outOfScope.map((q) => `- ${q}`).join("\n") || "- (nothing named)"}`,
    ].join("\n\n"),
    tools,
    stopWhen: [stepCountIs(MAX_STEPS), hasToolCall("report")],
    maxOutputTokens: 6000,
  });
  await hooks.activity("report", null);
  const call = result.steps
    .flatMap((s) => s.toolCalls)
    .reverse()
    .find((c) => c.toolName === "report");
  const report = reportSchema.parse(call?.input ?? { subtopics: [], concepts: [] });
  const concepts: ResearcherResult["concepts"] = [];
  for (const c of report.concepts) {
    const sources = await checkSources(ctx, input.moduleId, c.sources);
    if (sources.length) concepts.push({ name: c.name, definition: c.definition, sources });
  }
  return { summary: report.summary ?? "", subtopics: report.subtopics, concepts };
}

// ---------- Outline ----------

export const OUTLINE_PROMPT = `You are the lead researcher of Sokra, a learning app. Your researchers each studied one topic of a module and reported candidate concepts. Merge their results into the module's outline: chapters in learning order (usually one per topic), each with a one or two sentence summary and the concepts it teaches. Give every concept to exactly one chapter (where it is first needed) and merge duplicates under one name. Leave out what is out of scope by the brief, and list it under dropped with the reason. Use the concept names exactly as reported.

Answer with JSON only:
{"chapters":[{"title":"…","summary":"…","concepts":["…"]}],"dropped":[{"name":"…","reason":"…"}]}`;

const outlineSchema = z.object({
  chapters: z
    .array(
      z.object({ title: capped(120), summary: capped(600).default(""), concepts: atMost(capped(120), 40) }),
    )
    .min(1)
    .transform((c) => c.slice(0, 14)),
  dropped: atMost(z.object({ name: capped(120), reason: capped(300) }), 100),
});
export type ResearchOutline = z.infer<typeof outlineSchema>;

export async function mergeOutline(
  ctx: AiContext,
  ledger: RunLedger,
  taskId: string,
  brief: ResearchBrief,
  results: { topic: string; result: ResearcherResult }[],
) {
  const reported = results
    .map(
      (r) =>
        `## ${r.topic}\n${r.result.summary}\nSubtopics: ${r.result.subtopics.join("; ")}\nConcepts:\n${r.result.concepts
          .map((c) => `- ${c.name}: ${c.definition} (${c.sources.length} sources)`)
          .join("\n")}`,
    )
    .join("\n\n");
  const result = await ledger.generate(taskId, {
    system: [OUTLINE_PROMPT, language(ctx)].join("\n\n"),
    prompt: `${briefLines(brief)}\n\nResearch results:\n\n${reported}`,
    maxOutputTokens: 8000,
  });
  return parseJson(outlineSchema, result.text);
}

// ---------- Concepts ----------

export const WRITER_PROMPT = `You write the concepts of one chapter of a study module for Sokra, a learning app. Use only the sources given: each candidate concept comes with quotes from saved web pages and an excerpt of the cited section. Do not add facts the sources do not support.

For each concept give:
- "name": the usual name, short.
- "shortDefinition": one context-free sentence.
- "definitionInContext": two or three sentences at the module's depth, as the chapter uses it.
- "relations": prerequisite / is_a / related links to other concepts of the module, by name.
- "sources": the section_id and the supporting quote (word for word) for every claim, from the candidates' sources only.

Answer with JSON only:
{"concepts":[{"name":"…","shortDefinition":"…","definitionInContext":"…","relations":[{"type":"prerequisite","target":"…"}],"sources":[{"section_id":"…","quote":"…"}]}]}`;

const writtenSchema = z.object({
  concepts: atMost(
    z.object({
      name: capped(120),
      shortDefinition: capped(400),
      definitionInContext: capped(1500).default(""),
      relations: atMost(
        z.object({ type: z.enum(["prerequisite", "is_a", "related"]), target: capped(120) }),
        10,
      ),
      sources: atMost(z.object({ section_id: z.string(), quote: capped(600) }), 6),
    }),
    40,
  ),
});

export interface WrittenConcept {
  name: string;
  shortDefinition: string;
  definitionInContext: string;
  relations: { type: "prerequisite" | "is_a" | "related"; target: string }[];
  sources: CheckedSource[];
}

async function excerpts(ctx: AiContext, sectionIds: string[]) {
  const sections = await ctx.db.section.findMany({
    where: { id: { in: [...new Set(sectionIds)] } },
    select: { id: true, title: true, text: true, document: { select: { title: true, site: true } } },
  });
  return sections
    .map(
      (s) =>
        `[${s.id}] ${s.document.title} (${s.document.site ?? ""}) › ${s.title}\n${s.text.slice(0, EXCERPT_CHARS)}`,
    )
    .join("\n\n");
}

export async function writeChapter(
  ctx: AiContext,
  ledger: RunLedger,
  input: {
    taskId: string;
    moduleId: string;
    brief: ResearchBrief;
    chapter: { title: string; summary: string };
    candidates: ResearcherResult["concepts"];
    allNames: string[];
  },
): Promise<WrittenConcept[]> {
  const candidates = input.candidates
    .map(
      (c) =>
        `- ${c.name}: ${c.definition}\n${c.sources.map((s) => `  source [${s.sectionId}]: "${s.quote}"`).join("\n")}`,
    )
    .join("\n");
  const result = await ledger.generate(input.taskId, {
    system: [WRITER_PROMPT, language(ctx)].join("\n\n"),
    prompt: [
      briefLines(input.brief),
      `Chapter: ${input.chapter.title}\n${input.chapter.summary}`,
      `Other concepts of the module: ${input.allNames.join("; ")}`,
      `Candidate concepts:\n${candidates}`,
      `Cited sections:\n${await excerpts(
        ctx,
        input.candidates.flatMap((c) => c.sources.map((s) => s.sectionId)),
      )}`,
    ].join("\n\n"),
    maxOutputTokens: 8000,
  });
  const written = parseJson(writtenSchema, result.text).concepts;
  const out: WrittenConcept[] = [];
  for (const c of written) {
    const sources = await checkSources(ctx, input.moduleId, c.sources);
    out.push({ ...c, sources });
  }
  return out;
}

// ---------- Check ----------

export const VERIFIER_PROMPT = `You check the concepts of one chapter of a study module for Sokra, a learning app, against their sources. For each concept, compare the definitions with the quoted sources and the cited section excerpts:
- "ok": every claim is supported.
- "rewrite": something is not supported; give corrected definitions that say only what the sources support.
- "drop": the sources do not support the concept at all.

Answer with JSON only:
{"verdicts":[{"name":"…","verdict":"ok","shortDefinition":null,"definitionInContext":null,"reason":null}]}`;

const verdictSchema = z.object({
  verdicts: atMost(
    z.object({
      name: capped(120),
      verdict: z.enum(["ok", "rewrite", "drop"]),
      shortDefinition: capped(400).nullish(),
      definitionInContext: capped(1500).nullish(),
      reason: capped(300).nullish(),
    }),
    60,
  ),
});

export async function verifyChapter(
  ctx: AiContext,
  ledger: RunLedger,
  input: { taskId: string; chapter: string; concepts: WrittenConcept[] },
) {
  if (input.concepts.length === 0) return [];
  const listed = input.concepts
    .map(
      (c) =>
        `- ${c.name}\n  short: ${c.shortDefinition}\n  in context: ${c.definitionInContext}\n${c.sources
          .map((s) => `  source [${s.sectionId}]: "${s.quote}"`)
          .join("\n")}`,
    )
    .join("\n");
  const result = await ledger.generate(input.taskId, {
    system: [VERIFIER_PROMPT, language(ctx)].join("\n\n"),
    prompt: `Chapter: ${input.chapter}\n\nConcepts:\n${listed}\n\nCited sections:\n${await excerpts(
      ctx,
      input.concepts.flatMap((c) => c.sources.map((s) => s.sectionId)),
    )}`,
    maxOutputTokens: 6000,
  });
  return parseJson(verdictSchema, result.text).verdicts;
}
