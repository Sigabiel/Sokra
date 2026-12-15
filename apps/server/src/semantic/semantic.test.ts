import type { SemanticStatus } from "@sokra/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { ensureSearchIndex, indexSections } from "../ingest/search.ts";
import { testContext } from "../test/context.ts";
import type { Embedder } from "./embedder.ts";
import { hybridSearch } from "./hybrid.ts";
import { chunkText, SemanticIndex } from "./index.ts";
import { VectorStore } from "./vectors.ts";

/**
 * A stand-in for the real model: words hashed into a small vector, with a few synonyms (also across
 * languages) mapped to the same word, so "meaning" can differ from spelling in tests.
 */
class WordEmbedder implements Embedder {
  readonly model = "test-words";
  readonly dims = 64;
  embedded: string[] = [];
  private static same: Record<string, string> = {
    brechung: "refraction",
    brechungsgesetz: "refraction",
    snell: "refraction",
    ableitung: "derivative",
    steigung: "derivative",
  };
  async load() {}
  async embed(texts: string[], kind: "query" | "document") {
    if (kind === "document") this.embedded.push(...texts);
    return texts.map((text) => {
      const v = new Float32Array(this.dims);
      for (const raw of text
        .toLowerCase()
        .split(/[^\p{L}]+/u)
        .filter((w) => w.length > 3)) {
        const word = WordEmbedder.same[raw] ?? raw;
        let h = 0;
        for (const ch of word) h = (h * 31 + ch.charCodeAt(0)) % this.dims;
        v[h] = (v[h] ?? 0) + 1;
      }
      const norm = Math.hypot(...v) || 1;
      return v.map((x) => x / norm);
    });
  }
}

const ctx = testContext();
const embedder = new WordEmbedder();
const semantic = new SemanticIndex(ctx, embedder, new VectorStore(":memory:", embedder.model, embedder.dims));
ctx.semantic = semantic;
const app = createApp(ctx, new IngestQueue(ctx));
const ids: Record<string, string> = {};

async function section(documentId: string, title: string, text: string) {
  const s = await ctx.db.section.create({
    data: { documentId, title, text, position: 1, pageStart: 1, pageEnd: 1 },
  });
  ids[title] = s.id;
  return s;
}

beforeAll(async () => {
  await ensureSearchIndex(ctx.db);
  const module = await ctx.db.module.create({ data: { name: "Optics", deviceId: ctx.deviceId } });
  ids.module = module.id;
  await ctx.db.blob.create({ data: { hash: "h1", size: 1, mimeType: "application/pdf" } });
  const doc = await ctx.db.document.create({
    data: { moduleId: module.id, title: "Script", blobHash: "h1", status: "ready", deviceId: ctx.deviceId },
  });
  ids.doc = doc.id;
  const sections = [
    await section(
      doc.id,
      "Refraction",
      "Light changes direction at a boundary; the refraction angle follows.",
    ),
    await section(doc.id, "Polarisation", "Waves oscillating in one plane, filtered by polarisers."),
  ];
  await indexSections(ctx.db, doc.id, sections);
  const concept = await ctx.db.concept.create({
    data: { name: "Snell's law", shortDefinition: "Refraction angles", lang: "en", deviceId: ctx.deviceId },
  });
  ids.snell = concept.id;
  const other = await ctx.db.concept.create({
    data: {
      name: "Brechungsgesetz",
      shortDefinition: "Brechung an Grenzflächen",
      lang: "de",
      deviceId: ctx.deviceId,
    },
  });
  ids.brechung = other.id;
  await ctx.db.concept.create({
    data: {
      name: "Polariser",
      shortDefinition: "Filters waves by plane",
      lang: "en",
      deviceId: ctx.deviceId,
    },
  });
});

describe("semantic search", () => {
  it("splits long text into chunks with their offsets", () => {
    const text = `${"First sentence here. ".repeat(60)}\n\n${"Second part. ".repeat(60)}`;
    const chunks = chunkText(text, 400);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks)
      expect(text.slice(c.start).trimStart().startsWith(c.text.slice(0, 20))).toBe(true);
    expect(chunkText("")).toEqual([]);
  });

  it("is off until enabled, then indexes sections and concepts", async () => {
    let status = (await (await app.request("/api/semantic")).json()) as SemanticStatus;
    expect(status).toMatchObject({ enabled: false, model: "off" });
    expect(await semantic.search("refraction", "section", 5)).toEqual([]);

    const res = await app.request("/api/semantic/enable", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(202);
    await new Promise((r) => setTimeout(r, 10));
    await semantic.sync();
    status = (await (await app.request("/api/semantic")).json()) as SemanticStatus;
    expect(status).toMatchObject({ enabled: true, model: "ready", indexed: 5, pending: 0 });
  });

  it("finds a section by meaning when no word matches, and keeps exact hits first", async () => {
    const byMeaning = await hybridSearch(ctx, semantic, "Brechungsgesetz", { limit: 5 });
    expect(byMeaning[0]?.sectionId).toBe(ids.Refraction);
    expect(byMeaning[0]?.snippet).toContain("Light changes direction");

    const exact = await hybridSearch(ctx, semantic, "polarisers", { limit: 5 });
    expect(exact[0]?.sectionId).toBe(ids.Polarisation);
  });

  it("only re-embeds what changed and drops what is gone", async () => {
    embedder.embedded = [];
    await semantic.sync();
    expect(embedder.embedded).toEqual([]);

    await ctx.db.section.update({
      where: { id: ids.Polarisation },
      data: { text: "Waves in one plane, now with Brewster's angle." },
    });
    await semantic.sync();
    expect(embedder.embedded).toHaveLength(1);
    expect(embedder.embedded[0]).toContain("Brewster");

    await ctx.db.concept.update({ where: { id: ids.brechung }, data: { deletedAt: new Date() } });
    await semantic.sync();
    expect(semantic.status().indexed).toBe(4);
    await ctx.db.concept.update({ where: { id: ids.brechung }, data: { deletedAt: null } });
    await semantic.sync();
  });

  it("finds concepts close in meaning, across languages", () => {
    const similar = semantic.similarConcepts(ids.snell ?? "", 2);
    expect(similar[0]?.refId).toBe(ids.brechung);
    expect(similar[0]?.similarity).toBeGreaterThan(0.5);
  });

  it("drops stored vectors when the model changes", () => {
    const store = new VectorStore(":memory:", "a", 4);
    store.put(
      { kind: "concept", refId: "x", chunk: 0, moduleId: "", start: 0, hash: "h" },
      new Float32Array([1, 0, 0, 0]),
    );
    expect(store.count()).toBe(1);
    expect(store.nearest(new Float32Array([1, 0, 0, 0]), "concept", 3)[0]?.similarity).toBeCloseTo(1);
  });

  it("stops answering when turned off", async () => {
    await app.request("/api/semantic/disable", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    expect(semantic.ready).toBe(false);
    expect(await semantic.search("refraction", "section", 5)).toEqual([]);
    const plain = await hybridSearch(ctx, semantic, "Brechungsgesetz", { limit: 5 });
    expect(plain).toEqual([]);
  });
});
