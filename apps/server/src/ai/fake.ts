/**
 * Fake mode for development and end-to-end tests without keys: `SOKRA_FAKE_AI=1` swaps every model
 * for a scripted one and web search and page reading for made-up pages, so the research interview and
 * a whole research run work offline and the same way every time. Never on by default. Tests use the
 * same fakes through `withFakes`. See docs/architecture.md, "Fake mode".
 *
 * The scripted model recognises the research prompts by a phrase each of them contains, and lectures
 * (teach a concept, ask a check question, propose unlocking it with evidence and an improved
 * definition card, answer /deepen), and compacting a session; anything else (a study session, a card proposal) gets a short
 * note that this is the fake model.
 */
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4GenerateResult,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
} from "@ai-sdk/provider";
import type { ModelSpec } from "@sokra/shared";
import type { WebTools } from "../web/tools.ts";
import type { AiContext } from "./run.ts";

export const FAKE_SPEC: ModelSpec = "openai-compatible:sokra-fake";

export function fakeMode(): boolean {
  return process.env.SOKRA_FAKE_AI === "1";
}

/** Milliseconds each fake model call and web request takes, so progress can be watched. */
function fakeDelay(): number {
  const ms = Number(process.env.SOKRA_FAKE_DELAY_MS ?? 600);
  return Number.isFinite(ms) && ms >= 0 ? ms : 600;
}

export function withFakes(ctx: AiContext, delayMs = fakeDelay()): AiContext {
  const model = fakeModel(delayMs);
  return { ...ctx, model: () => model, web: fakeWeb(delayMs), fallbackModel: FAKE_SPEC };
}

const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

// ---------- Web ----------

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "page";
const unslug = (s: string) => s.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** The three made-up concepts a page about `subject` explains. */
export function fakeConcepts(subject: string): string[] {
  const s = unslug(slug(subject));
  return [`${s} fundamentals`, `${s} workflow`, `${s} pitfalls`];
}

/** The sentence a fake page says about a concept; quotes copy it. */
export const fakeClaim = (concept: string, subject: string) =>
  `${concept} is a key idea of ${unslug(slug(subject)).toLowerCase()}`;

const SITES = [
  { host: "docs.example.edu", name: "Example University course" },
  { host: "handbook.example.org", name: "The Example Handbook" },
  { host: "top10-listicles.example.com", name: "10 things you MUST know" },
];

/**
 * Humanities topics (philosophy, ethics, epistemology, logic) get pages from sites no trust list
 * knows, as real humanities searches do: a seminar handouts site, an essay blog and a lexicon the
 * researcher judges credible, plus a listicle. Searches for "… pitfalls" find only the listicle, so
 * those concepts stay under-sourced even after the source hunt.
 */
export const HUMANITIES = /\b(philosoph|ethic|epistem|logic)/i;
const HUMANITIES_SITES = [
  { host: "philo-seminar.example.net", name: "Seminar handouts" },
  { host: "thinkers.example.org", name: "Thinkers blog" },
  { host: "lexicon.example.info", name: "Philosophy lexicon" },
  { host: "top10-listicles.example.com", name: "10 things you MUST know" },
];
/** The fake researcher judges pages of this site credible (an edited lexicon). */
export const CREDIBLE_HOST = "lexicon.example.info";

function sitesFor(query: string) {
  if (!HUMANITIES.test(query)) return SITES;
  if (/pitfall/i.test(query)) return HUMANITIES_SITES.filter((s) => s.host.includes("listicle"));
  return HUMANITIES_SITES;
}

/** "Ethics workflow" → "Ethics": a page found for a concept is about its subject. */
const subjectOf = (s: string) => s.replace(/ (fundamentals|workflow|pitfalls)$/i, "");

export function fakeWeb(delayMs = 0): WebTools {
  return {
    ready: () => true,
    async search(query) {
      await sleep(delayMs);
      return sitesFor(query).map((site) => ({
        url: `https://${site.host}/${slug(query)}`,
        title: `${unslug(slug(query))} · ${site.name}`,
        content: `What ${query} is and how it works.`,
      }));
    },
    async read(url) {
      await sleep(delayMs);
      const u = new URL(url);
      const named = unslug(u.pathname.replace(/^\//, "") || "page");
      const subject = subjectOf(named);
      const site = [...SITES, ...HUMANITIES_SITES].find((s) => s.host === u.hostname)?.name ?? u.hostname;
      // A page found for one concept ("Ethics workflow") explains only that concept.
      const concepts = fakeConcepts(subject).filter((c) => named === subject || c === named);
      const sections = concepts.map(
        (concept) =>
          `## ${concept}\n\n${fakeClaim(concept, subject)}. ${"This made-up section stands in for a real page in fake mode: it explains the idea step by step, names the parts involved, and shows where it is used in practice. ".repeat(4)}`,
      );
      return {
        url: u.href,
        title: `${subject} · ${site}`,
        markdown: `# ${subject}\n\n${"An introduction to the subject, written for the fake mode of Sokra. ".repeat(10)}\n\n${sections.join("\n\n")}`,
      };
    },
  };
}

// ---------- Model ----------

type Reply = { text?: string; calls?: { name: string; input: unknown }[] };

const usage = {
  inputTokens: { total: 1200, noCache: 1200, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 300, text: 300, reasoning: 0 },
};

let callCounter = 0;

function toContent(reply: Reply): LanguageModelV4Content[] {
  const content: LanguageModelV4Content[] = [];
  if (reply.text) content.push({ type: "text", text: reply.text });
  for (const call of reply.calls ?? [])
    content.push({
      type: "tool-call",
      toolCallId: `fake-${++callCounter}`,
      toolName: call.name,
      input: JSON.stringify(call.input),
    });
  return content;
}

export function fakeModel(delayMs = 0): LanguageModelV4 {
  const generate = async (options: LanguageModelV4CallOptions): Promise<LanguageModelV4GenerateResult> => {
    await sleep(delayMs);
    const reply = script(options);
    const content = toContent(reply);
    const calls = content.some((c) => c.type === "tool-call");
    return {
      content,
      finishReason: { unified: calls ? "tool-calls" : "stop", raw: calls ? "tool_use" : "stop" },
      usage,
      warnings: [],
    };
  };
  return {
    specificationVersion: "v4",
    provider: "sokra-fake",
    modelId: "sokra-fake",
    supportedUrls: {},
    doGenerate: generate,
    async doStream(options) {
      const result = await generate(options);
      const chunks: LanguageModelV4StreamPart[] = [{ type: "stream-start", warnings: [] }];
      for (const c of result.content) {
        if (c.type === "text") {
          chunks.push({ type: "text-start", id: "t" });
          // Word by word, as real models stream.
          for (const delta of c.text.split(/(?<=\s)(?=\S)/))
            chunks.push({ type: "text-delta", id: "t", delta });
          chunks.push({ type: "text-end", id: "t" });
        } else if (c.type === "tool-call") chunks.push(c);
      }
      chunks.push({ type: "finish", finishReason: result.finishReason, usage });
      return {
        stream: new ReadableStream({
          async start(controller) {
            for (const chunk of chunks) {
              if (chunk.type === "text-delta") await sleep(Math.min(delayMs, 15));
              controller.enqueue(chunk);
            }
            controller.close();
          },
        }),
      };
    },
  };
}

const systemOf = (prompt: LanguageModelV4Prompt) =>
  prompt
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n");

const textOf = (m: LanguageModelV4Prompt[number]) =>
  typeof m.content === "string"
    ? m.content
    : m.content.map((p) => ("text" in p && typeof p.text === "string" ? p.text : "")).join("");

/** Tool results of the conversation so far, newest last. */
function toolResults(prompt: LanguageModelV4Prompt): { name: string; value: unknown }[] {
  const out: { name: string; value: unknown }[] = [];
  for (const m of prompt) {
    if (m.role !== "tool") continue;
    for (const part of m.content) {
      if (part.type !== "tool-result") continue;
      const value = "value" in part.output ? part.output.value : null;
      out.push({ name: part.toolName, value: typeof value === "string" ? tryJson(value) : value });
    }
  }
  return out;
}

const tryJson = (s: string) => {
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return s;
  }
};

function script(options: LanguageModelV4CallOptions): Reply {
  const system = systemOf(options.prompt);
  const user = options.prompt.filter((m) => m.role === "user").map(textOf);
  const last = options.prompt.at(-1);
  if (system.includes("research interviewer")) return interview(system, user, last?.role === "tool");
  if (system.includes("Split the brief below into")) return planReply(user.join("\n"));
  if (system.includes("You are a researcher for Sokra")) return researcher(options.prompt, user.join("\n"));
  if (system.includes("You hunt for sources for Sokra")) return hunter(options.prompt, user.join("\n"));
  if (system.includes("Merge their results into the module's outline")) return outlineReply(user.join("\n"));
  if (system.includes("You write the concepts of one chapter")) return writerReply(user.join("\n"));
  if (system.includes("You check the concepts of one chapter")) return verifierReply(user.join("\n"));
  if (user.some((u) => u.includes("You condense a tutoring session"))) return compactReply(user.join("\n"));
  if (system.includes("This is /deepen")) return deepenReply(system);
  if (system.includes("This is a side question (/btw)"))
    return { text: "Short answer from the fake model: yes, and the lecture goes on where it was." };
  if (system.includes("This session is a lecture") || system.includes("This is a short repeat lecture"))
    return lectureReply(system, options.prompt, user);
  return { text: "This is Sokra's fake model (SOKRA_FAKE_AI=1). It only scripts the research flow." };
}

function briefOf(system: string): { topic?: string } {
  const match = /Research brief so far \(JSON\):\n(\{.*\})/.exec(system);
  return match ? ((tryJson(match[1] ?? "") as { topic?: string }) ?? {}) : {};
}

function interview(system: string, user: string[], afterTools: boolean): Reply {
  const turn = user.length;
  const said = (user.at(-1) ?? "").toLowerCase();
  const topic = briefOf(system).topic || "the topic";
  if (turn <= 1) {
    if (afterTools)
      return {
        text: `Thanks. What you already know goes into the module as concepts without cards, so we skip it. How deep should ${topic} go?`,
      };
    const known = ["git", "bash", "linux", "python", "http"]
      .filter((k) => said.includes(k))
      .map((k) => (k === "http" ? "HTTP" : k[0]?.toUpperCase() + k.slice(1)));
    return {
      calls: [
        {
          name: "update_brief",
          input: {
            topic,
            goal: (user.at(-1) ?? "").slice(0, 200) || `Understand ${topic}`,
            known,
          },
        },
        { name: "offer_choices", input: { kind: "depth", options: [] } },
      ],
    };
  }
  if (turn === 2) {
    if (afterTools)
      return { text: "I suggest starting with the foundations and giving the rest their own modules." };
    const depth = /formal|spec/.test(said)
      ? "formal"
      : /overview|überblick|ueberblick/.test(said)
        ? "overview"
        : "working";
    return {
      calls: [
        { name: "update_brief", input: { depth } },
        {
          name: "push_back",
          input: {
            message: `With everything in it, ${topic} becomes about 20 chapters, and the advanced parts make little sense before the foundations sit well.`,
          },
        },
        {
          name: "offer_choices",
          input: {
            kind: "scope",
            options: [
              {
                label: `Start with ${topic} foundations`,
                note: "Core ideas, tools, everyday workflows. About 4 chapters.",
                recommended: true,
              },
              { label: "Keep everything in one module", note: "About 20 chapters." },
              { label: "Narrow it differently", note: "Tell me what matters most to you." },
            ],
          },
        },
      ],
    };
  }
  if (afterTools)
    return {
      text: 'Good. The brief next to the chat is complete. Check it, edit it if you like, then "Start research" begins the research in the background.',
    };
  return {
    calls: [
      {
        name: "update_brief",
        input: {
          topic: /foundation|grundlag/.test(said) ? `${topic} foundations` : topic,
          inScope: ["Core ideas", "Tools and setup", "Everyday workflows", "Troubleshooting"],
          later: [`${topic} in depth`, `${topic} at scale`],
          chapters: { min: 4, max: 5 },
        },
      },
    ],
  };
}

function planReply(prompt: string): Reply {
  const inScope = /In scope: (.*)/.exec(prompt)?.[1] ?? "Basics";
  const topics = inScope
    .split(";")
    .map((t) => t.trim())
    .filter((t) => t && !t.startsWith("("))
    .slice(0, 4);
  return {
    text: JSON.stringify({
      topics: (topics.length ? topics : ["Basics"]).map((title) => ({
        title,
        questions: [`What is ${title.toLowerCase()} about?`],
        outOfScope: [],
      })),
    }),
  };
}

function researcher(prompt: LanguageModelV4Prompt, task: string): Reply {
  const topic = /Your topic: (.*)/.exec(task)?.[1] ?? "Basics";
  const results = toolResults(prompt);
  const last = results.at(-1)?.name;
  if (!last) return { calls: [{ name: "web_search", input: { query: topic } }] };
  const step = readAndJudge(results);
  if (step) return step;
  // Judged: report the concepts, each cited from every kept page that explains it. Humanities pages
  // are unrated: only the fundamentals are cited from all three sites; the rest from one site only,
  // so they need the source hunter.
  const kept = keptPages(results);
  const humanities = HUMANITIES.test(task);
  const concepts = fakeConcepts(topic).map((name, i) => ({
    name,
    definition: `${fakeClaim(name, topic)}.`,
    sources: (humanities && i > 0 ? kept.slice(0, 1) : kept).flatMap((k) =>
      k.sections
        .filter((s) => s.title === name)
        .map((s) => ({ section_id: s.section_id, quote: fakeClaim(name, topic) })),
    ),
  }));
  return {
    calls: [
      {
        name: "report",
        input: { summary: `What the sources say about ${topic}.`, subtopics: [topic], concepts },
      },
    ],
  };
}

/** Reads every search hit, then judges what it read (the listicle rejected). Null once judged. */
function readAndJudge(results: { name: string; value: unknown }[]): Reply | null {
  const last = results.at(-1)?.name;
  if (last === "web_search") {
    const urls = results
      .filter((r) => r.name === "web_search" && Array.isArray(r.value))
      .flatMap((r) => (r.value as { url: string }[]).map((h) => h.url));
    return { calls: [...new Set(urls)].map((url) => ({ name: "read_page", input: { url } })) };
  }
  if (last === "read_page") {
    const reads = results.filter((r) => r.name === "read_page").map((r) => r.value as { url?: string });
    return {
      calls: reads
        .filter((r) => r.url)
        .map((r) => {
          const farm = (r.url ?? "").includes("listicle");
          const credible = (r.url ?? "").includes(CREDIBLE_HOST);
          return {
            name: "judge_page",
            input: {
              url: r.url,
              keep: !farm,
              reason: farm ? "listicle without primary sources" : "course notes",
              ...(credible && { credible: true, credibility: "Edited by philosophy lecturers" }),
            },
          };
        }),
    };
  }
  return null;
}

const keptPages = (results: { name: string; value: unknown }[]) =>
  results
    .filter((r) => r.name === "judge_page" && typeof r.value === "object" && r.value !== null)
    .map((r) => r.value as { sections: { section_id: string; title: string }[] });

/**
 * The source hunter: searches each concept on its own (or the chapter, when it has none), reads and
 * judges the hits, and reports sources for the concepts it found pages for.
 */
function hunter(prompt: LanguageModelV4Prompt, task: string): Reply {
  const chapter = /Chapter: (.*)/.exec(task)?.[1] ?? "Basics";
  const targets = [...(task.split("Concepts that need sources:\n")[1] ?? "").matchAll(/^- (.+?): /gm)].map(
    (m) => m[1] ?? "",
  );
  const results = toolResults(prompt);
  if (results.length === 0)
    return {
      calls: (targets.length ? targets : [chapter]).map((query) => ({
        name: "web_search",
        input: { query },
      })),
    };
  const step = readAndJudge(results);
  if (step) return step;
  const kept = keptPages(results);
  const names = targets.length ? targets : fakeConcepts(chapter);
  const concepts = names
    .map((name) => {
      const subject = subjectOf(name) === name ? chapter : subjectOf(name);
      return {
        name,
        definition: `${fakeClaim(name, subject)}.`,
        sources: kept.flatMap((k) =>
          k.sections
            .filter((s) => s.title === name)
            .map((s) => ({ section_id: s.section_id, quote: fakeClaim(name, subject) })),
        ),
      };
    })
    .filter((c) => c.sources.length > 0);
  return { calls: [{ name: "report", input: { subtopics: [chapter], concepts } }] };
}

/**
 * Chapters as the researchers' topics, candidates by id. Humanities outlines behave like real models
 * do: the second concept of a chapter comes back renamed instead of by id, the third is forgotten,
 * and an extra chapter gets no concepts at all.
 */
function outlineReply(prompt: string): Reply {
  const humanities = HUMANITIES.test(prompt);
  const chapters = prompt
    .split(/^## /m)
    .slice(1)
    .flatMap((block, index) => {
      const title = block.split("\n")[0]?.trim() ?? "Chapter";
      const candidates = [...block.matchAll(/^- \[(c\d+)\] (.+?): /gm)].map((m) => ({
        id: m[1] ?? "",
        name: m[2] ?? "",
      }));
      const concepts = humanities
        ? candidates.slice(0, 2).map((c, i) => (i === 0 ? c.id : `${c.name.toUpperCase()} (Überblick)`))
        : candidates.map((c) => c.id);
      const chapter = { title, summary: `What ${title.toLowerCase()} covers.`, concepts };
      return humanities && index === 0
        ? [
            chapter,
            {
              title: `${title} in practice`,
              summary: `How ${title.toLowerCase()} is applied.`,
              concepts: [],
            },
          ]
        : [chapter];
    });
  return { text: JSON.stringify({ chapters, dropped: [] }) };
}

function writerReply(prompt: string): Reply {
  const block = prompt.split("Candidate concepts:\n")[1]?.split("\n\nCited sections:")[0] ?? "";
  const concepts: { name: string; definition: string; sources: { section_id: string; quote: string }[] }[] =
    [];
  for (const line of block.split("\n")) {
    const concept = /^- (.+?): (.*)$/.exec(line);
    if (concept) concepts.push({ name: concept[1] ?? "", definition: concept[2] ?? "", sources: [] });
    const source = /^ {2}source \[(.+?)\]: "(.*)"$/.exec(line);
    if (source) concepts.at(-1)?.sources.push({ section_id: source[1] ?? "", quote: source[2] ?? "" });
  }
  return {
    text: JSON.stringify({
      concepts: concepts.map((c, i) => ({
        name: c.name,
        shortDefinition: c.definition,
        definitionInContext: `${c.definition} The sources show where it is used in practice.`,
        relations: i > 0 ? [{ type: "prerequisite", target: concepts[i - 1]?.name }] : [],
        sources: c.sources,
      })),
    }),
  };
}

function verifierReply(prompt: string): Reply {
  const names = [...prompt.matchAll(/^- (.+)$/gm)].map((m) => m[1] ?? "");
  return {
    text: JSON.stringify({ verdicts: names.map((name) => ({ name, verdict: "ok" })) }),
  };
}

function compactReply(prompt: string): Reply {
  const asked = [...prompt.matchAll(/^Learner: (.+)$/gm)].map((m) => (m[1] ?? "").slice(0, 120));
  return {
    text: JSON.stringify({
      understood: asked.slice(0, 1).map((a) => `What you asked first: ${a}`),
      shaky: ["Why it works the same way at every scale"],
      open: asked.at(-1) ?? null,
      notes: "Written by the fake model.",
    }),
  };
}

// ---------- Lectures ----------

interface FakeConcept {
  termId: string;
  name: string;
  state: string;
  card: string | null;
}

function lectureConcepts(system: string): FakeConcept[] {
  const block = system.split("Concepts of this chapter, as [term id]")[1] ?? "";
  const out: FakeConcept[] = [];
  for (const line of block.split("\n")) {
    const concept = /^- \[(.+?)\] (.+?) \((not covered yet|in rotation|known[^)]*)\)/.exec(line);
    if (concept)
      out.push({ termId: concept[1] ?? "", name: concept[2] ?? "", state: concept[3] ?? "", card: null });
    const card = /^ {2}definition card: "(.*)"$/.exec(line);
    const last = out.at(-1);
    if (card && last) last.card = card[1] ?? null;
  }
  return out;
}

const assistantTexts = (prompt: LanguageModelV4Prompt) =>
  prompt.filter((m) => m.role === "assistant").map(textOf);

function lectureReply(system: string, prompt: LanguageModelV4Prompt, user: string[]): Reply {
  const concepts = lectureConcepts(system);
  const current = concepts.find((c) => c.state === "not covered yet");
  const last = prompt.at(-1);
  const results = toolResults(prompt);
  const said = user.at(-1) ?? "";
  if (last?.role === "tool") {
    const tool = results.at(-1)?.name;
    if (tool === "propose_unlock")
      return {
        text: `Exactly, that is the core of ${current?.name ?? "it"}. Add it to your rotation below, then tell me when you are ready for the next concept.`,
      };
    return { text: teach(current) };
  }
  if (!current)
    return {
      text: "Every concept of this chapter is covered or known. Review your cards today, and start the next chapter tomorrow.",
    };
  if (said.includes("?"))
    return {
      text: `Good question, and it goes beyond the depth of this module. In short: ${current.name} works the same way at every scale. For the details, other explanations and more examples, try /deepen.`,
    };
  const asked = assistantTexts(prompt).some((t) => t.includes(`Quick check on ${current.name}`));
  const words = said.trim().split(/\s+/).filter(Boolean).length;
  if (asked && words >= 3)
    return {
      calls: [
        {
          name: "propose_unlock",
          input: {
            term_id: current.termId,
            evidence: `You explained that ${said
              .trim()
              .replace(/[.!]+$/, "")
              .slice(0, 160)}.`,
            ...(current.card
              ? { definition_back: `${current.card.replace(/\.$/, "")}, and it shows up in everyday work.` }
              : {}),
          },
        },
      ],
    };
  const section = /^- \[(.+?)\] .+ \(.+, p\. \d+\)$/m.exec(
    system.split("Material of this chapter")[1]?.split("\n\n")[0] ?? "",
  )?.[1];
  if (section && !asked) return { calls: [{ name: "show_source", input: { section_id: section } }] };
  return { text: teach(current) };
}

function teach(concept: FakeConcept | undefined): string {
  if (!concept) return "Every concept of this chapter is covered.";
  return `${concept.name}: ${concept.card ?? "the idea this part of the chapter is about"}. It matters because the rest of the chapter builds on it.\n\nQuick check on ${concept.name}: in your own words, what does it do, and where would you use it?`;
}

function deepenReply(system: string): Reply {
  const current = lectureConcepts(system).find((c) => c.state === "not covered yet");
  const name = current?.name ?? "this concept";
  return {
    text: `**Underneath.** ${name} rests on one mechanism that the module only names.\n\n**Analogy.** It is like a pair of glasses that shows only some rooms of a building: the rooms still exist.\n\n**Example.** Try it on a small case first, then on a real project.\n\n**Contrast.** A related idea solves a different problem; mixing them up is the usual mistake.`,
  };
}
