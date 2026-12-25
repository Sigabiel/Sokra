import type {
  ConceptDetail,
  DocumentDetail,
  DocumentSummary,
  ModuleDetail,
  SearchHit,
  WebPageText,
  WebStatus,
} from "@sokra/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { ensureSearchIndex } from "../ingest/search.ts";
import { testContext } from "../test/context.ts";
import { htmlTitle, htmlToMarkdown } from "./html.ts";
import { checkPublicUrl, isPrivateAddress } from "./reader.ts";
import { splitMarkdown } from "./split.ts";
import { cleanDomains, judgeSource } from "./trust.ts";

const PAGE = `<!doctype html><html><head><title>Storage drivers | Docker Docs</title><script>track()</script></head>
<body><nav><a href="/">Home</a> <a href="/get-started">Get started</a></nav>
<main><h1>Storage drivers</h1>
<p>Docker uses storage drivers to store <strong>image layers</strong>, and to store data in the writable layer of a container.</p>
<h2>Images and layers</h2>
<p>A Docker image is built up from a series of layers. Each layer represents an instruction in the image&rsquo;s Dockerfile. Each layer except the very last one is read-only. ${"Layers are stacked on top of each other. ".repeat(14)}</p>
<pre><code>FROM ubuntu:24.04
COPY . /app</code></pre>
<h2>Container and layers</h2>
<p>The major difference between a container and an image is the top writable layer. ${"All writes to the container are stored in this writable layer. ".repeat(12)}</p>
<ul><li>Copy-on-write</li><li>Shared base layers</li></ul>
</main><footer>© Docker</footer></body></html>`;

describe("reading HTML", () => {
  it("keeps the main content as Markdown and drops navigation, scripts and footers", () => {
    const md = htmlToMarkdown(PAGE);
    expect(htmlTitle(PAGE)).toBe("Storage drivers");
    expect(md).toContain("# Storage drivers");
    expect(md).toContain("## Images and layers");
    expect(md).toContain("**image layers**");
    expect(md).toContain("image’s Dockerfile");
    expect(md).toContain("```\nFROM ubuntu:24.04\nCOPY . /app\n```");
    expect(md).toContain("- Copy-on-write");
    expect(md).not.toMatch(/track\(\)|Get started|© Docker/);
  });

  it("splits at headings, joining short parts and keeping code blocks whole", () => {
    const parts = splitMarkdown(htmlToMarkdown(PAGE), "Storage drivers");
    expect(parts.map((p) => p.title)).toEqual(["Storage drivers", "Container and layers"]);
    expect(parts[0]?.text).toContain("## Images and layers");
    const long = splitMarkdown(
      `# A\n\n${"word ".repeat(400)}\n\n`.repeat(1) + `${"para ".repeat(300)}\n\n`.repeat(8),
      "T",
    );
    expect(long.every((p) => p.text.length <= 6000)).toBe(true);
    expect(long.length).toBeGreaterThan(1);
  });
});

describe("judging sources", () => {
  const none = { allow: [], block: [] };
  it("knows official docs, standards, universities and reference works", () => {
    expect(judgeSource("https://docs.docker.com/storage/", none)).toBe("primary");
    expect(judgeSource("https://www.rfc-editor.org/rfc/rfc4632", none)).toBe("primary");
    expect(judgeSource("https://cs.stanford.edu/people/x", none)).toBe("primary");
    expect(judgeSource("https://en.wikipedia.org/wiki/Cgroups", none)).toBe("reference");
    expect(judgeSource("https://plato.stanford.edu/entries/logic/", none)).toBe("reference");
    expect(judgeSource("https://devopscube.top/linux", none)).toBe("unrated");
  });
  it("covers the humanities, sciences and universities of many countries", () => {
    const cases: [string, "primary" | "reference" | "unrated"][] = [
      ["https://iep.utm.edu/reflective-equilibrium/", "reference"],
      ["https://www.britannica.com/topic/ethics-philosophy", "reference"],
      ["https://philpapers.org/browse/epistemology", "reference"],
      ["https://www.spektrum.de/lexikon/philosophie/ambiguitaet/96", "reference"],
      ["https://www.dwds.de/wb/Ambiguit%C3%A4t", "reference"],
      ["https://www.duden.de/rechtschreibung/Ambiguitaet", "reference"],
      ["https://de.wikipedia.org/wiki/Gedankenexperiment", "reference"],
      ["https://www.deutschlandfunk.de/philosophie-100.html", "reference"],
      ["https://www.philosophie.uni-muenchen.de/lehreinheiten/index.html", "primary"],
      ["https://www.uni-due.de/philosophie/", "primary"],
      ["https://tu-dresden.de/gsw/phil", "primary"],
      ["https://www.ox.ac.uk/research", "primary"],
      ["https://www.univie.ac.at/philosophie/", "primary"],
      ["https://philosophie.ethz.ch/", "primary"],
      ["https://www.mpg.de/forschung", "primary"],
      ["https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1/", "primary"],
      ["https://arxiv.org/abs/2401.00001", "primary"],
      ["https://doi.org/10.1000/182", "primary"],
      ["https://www.claus-beisbart.de/texte", "unrated"],
      // Not a university just because "uni" appears somewhere in the name.
      ["https://community-forum.example.com/x", "unrated"],
      ["https://unicorn-tips.com/x", "unrated"],
    ];
    for (const [url, trust] of cases) expect([url, judgeSource(url, none)]).toEqual([url, trust]);
  });
  it("follows the learner's allowed and blocked sites", () => {
    const web = { allow: ["wiki.mycompany.com"], block: ["medium.com"] };
    expect(judgeSource("https://wiki.mycompany.com/x", web)).toBe("primary");
    expect(judgeSource("https://blog.medium.com/x", web)).toBe("blocked");
    expect(cleanDomains(["https://www.Medium.com/foo", "a.org, b.org", "nonsense"])).toEqual([
      "medium.com",
      "a.org",
      "b.org",
    ]);
  });
});

describe("fetching only public addresses", () => {
  const resolve = (async (host: string) =>
    host === "intranet.example"
      ? [{ address: "10.0.0.5", family: 4 }]
      : [{ address: "93.184.216.34", family: 4 }]) as never;
  it("refuses local, private and non-web addresses", async () => {
    expect(isPrivateAddress("192.168.1.10")).toBe(true);
    expect(isPrivateAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
    for (const url of [
      "http://localhost:4000/api",
      "http://127.0.0.1/",
      "http://[::1]/",
      "file:///etc/passwd",
      "https://intranet.example/",
      "https://user:pw@example.org/",
    ])
      await expect(checkPublicUrl(url, resolve)).rejects.toThrow();
    expect((await checkPublicUrl("https://example.org/a#b", resolve)).href).toBe("https://example.org/a");
  });
});

describe("web pages as material and concept sources", () => {
  let ctx: ReturnType<typeof testContext>;
  let app: ReturnType<typeof createApp>;
  let mod: ModuleDetail;
  const requests: string[] = [];
  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const json = async <T>(res: Response) => (await res.json()) as T;

  beforeAll(async () => {
    ctx = testContext();
    await ensureSearchIndex(ctx.db);
    // Public test addresses only: the reader resolves hosts, so use IP literals of a documentation range.
    ctx.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      requests.push(`${init?.method ?? "GET"} ${url}`);
      if (url.startsWith("https://ollama.com/api/web_fetch"))
        return Response.json({
          title: "Namespaces",
          content: `# Namespaces\n\n${"A namespace wraps a global resource. ".repeat(10)}`,
        });
      if (url === "http://93.184.216.34/moved")
        return new Response(null, { status: 301, headers: { location: "/storage" } });
      if (url === "http://93.184.216.34/storage")
        return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
      return new Response("nope", { status: 404 });
    }) as typeof fetch;
    app = createApp(ctx, new IngestQueue(ctx));
    mod = await json<ModuleDetail>(
      await send("POST", "/modules", {
        name: "DevOps foundations",
        outline: "1 Images\n2 Container and layers",
      }),
    );
  });
  afterAll(() => ctx.db.$disconnect());

  it("saves a page directly, following redirects, as indexed parts linked to the outline", async () => {
    const res = await send("POST", "/documents/web", { moduleId: mod.id, url: "http://93.184.216.34/moved" });
    expect(res.status).toBe(201);
    const doc = await json<DocumentDetail>(res);
    expect(doc).toMatchObject({
      kind: "web",
      status: "ready",
      url: "http://93.184.216.34/storage",
      site: "93.184.216.34",
      trust: "unrated",
      pageCount: 2,
    });
    const detail = await json<DocumentDetail>(await send("GET", `/documents/${doc.id}`));
    expect(detail.sections.map((s) => s.title)).toEqual(["Storage drivers", "Container and layers"]);
    expect(detail.linkedSections).toBe(1);

    const part = await json<WebPageText>(await send("GET", `/documents/${doc.id}/text/2`));
    expect(part).toMatchObject({ page: 2, pageCount: 2, title: "Container and layers" });
    expect(part.text).toContain("top writable layer");
    const hits = await json<SearchHit[]>(await send("GET", `/search?q=writable`));
    expect(hits[0]?.documentId).toBe(doc.id);
    // Saved once per module.
    expect(
      (await send("POST", "/documents/web", { moduleId: mod.id, url: "http://93.184.216.34/storage" }))
        .status,
    ).toBe(200);
  });

  it("fetches a saved page again and keeps the IDs of parts that stay", async () => {
    const [doc] = await json<DocumentSummary[]>(await send("GET", `/documents?moduleId=${mod.id}`));
    const before = await json<DocumentDetail>(await send("GET", `/documents/${doc?.id}`));
    requests.length = 0;
    expect((await send("POST", `/documents/${doc?.id}/refetch`)).status).toBe(204);
    expect(requests).toEqual(["GET http://93.184.216.34/storage"]);
    await vi.waitFor(async () => {
      const after = await json<DocumentDetail>(await send("GET", `/documents/${doc?.id}`));
      expect(after.status).toBe("ready");
      expect(after.sections.map((s) => s.id)).toEqual(before.sections.map((s) => s.id));
      expect(Date.parse(after.fetchedAt ?? "")).toBeGreaterThan(Date.parse(before.fetchedAt ?? ""));
    });
  });

  it("refuses local addresses and blocked sites", async () => {
    const local = await send("POST", "/documents/web", {
      moduleId: mod.id,
      url: "http://127.0.0.1:4000/api/settings",
    });
    expect(local.status).toBe(400);
    expect(await local.json()).toEqual({ error: "not_allowed" });
    await send("PUT", "/settings/web", { block: ["93.184.216.34"] });
    expect(
      (await send("POST", "/documents/web", { moduleId: mod.id, url: "http://93.184.216.34/other" })).status,
    ).toBe(403);
    await send("PUT", "/settings/web", { block: [] });
  });

  it("adds a web page as a concept's source and cites the part about it", async () => {
    const concept = await ctx.db.concept.create({
      data: { name: "Writable layer", aliases: [], shortDefinition: "", lang: "en", deviceId: ctx.deviceId },
    });
    await ctx.db.conceptContext.create({
      data: { conceptId: concept.id, moduleId: mod.id, definitionInContext: "x", deviceId: ctx.deviceId },
    });
    const res = await send("POST", `/concepts/${concept.id}/sources`, {
      moduleId: mod.id,
      url: "http://93.184.216.34/storage",
    });
    expect(res.status).toBe(200);
    const detail = await json<ConceptDetail>(res);
    const source = detail.contexts[0]?.sources[0];
    expect(source).toMatchObject({ title: "Container and layers", site: "93.184.216.34", trust: "unrated" });
    expect(source?.excerpt).toMatch(/^The major difference/);

    const removed = await json<ConceptDetail>(
      await send("DELETE", `/concepts/${concept.id}/sources/${source?.sectionId}?moduleId=${mod.id}`),
    );
    expect(removed.contexts[0]?.sources).toEqual([]);
  });

  it("reads pages through Ollama when an Ollama Cloud key is set, and reports search as available", async () => {
    expect((await json<WebStatus>(await send("GET", "/settings/web"))).search).toBeNull();
    ctx.settings.setKey("ollama-cloud", "test-key");
    const status = await json<WebStatus>(await send("GET", "/settings/web"));
    expect(status).toMatchObject({ search: "ollama", reader: "ollama" });
    const res = await send("POST", "/documents/web", {
      moduleId: mod.id,
      url: "https://man7.org/linux/man-pages/man7/namespaces.7.html",
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ title: "Namespaces", trust: "primary", site: "man7.org" });
    expect(requests.at(-1)).toBe("POST https://ollama.com/api/web_fetch");
    ctx.settings.setKey("ollama-cloud", null);
  });
});

describe("stripInlineHtml", () => {
  it("drops footnote markers and tags a reader left in Markdown, but not code", async () => {
    const { stripInlineHtml } = await import("./html.ts");
    expect(stripInlineHtml("A rule.<sup>[1]</sup> See <em>this</em>.<br>Next `<sup>[2]</sup>` stays.")).toBe(
      "A rule. See this.\nNext `<sup>[2]</sup>` stays.",
    );
  });
});
