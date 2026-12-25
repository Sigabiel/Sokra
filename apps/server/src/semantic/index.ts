import { createHash } from "node:crypto";
import type { SemanticStatus } from "@sokra/shared";
import type { AiContext } from "../ai/run.ts";
import type { Embedder } from "./embedder.ts";
import type { VectorHit, VectorItem, VectorKind, VectorStore } from "./vectors.ts";

const LIVE = { deletedAt: null } as const;
/** Characters per chunk: a slide fits in one, a long script page becomes two or three. */
const CHUNK = 1200;
const BATCH = 8;

interface Passage extends VectorItem {
  text: string;
}

/** Splits text into chunks of about `size` characters, at paragraph or sentence ends where possible. */
export function chunkText(text: string, size = CHUNK): { start: number; text: string }[] {
  const chunks: { start: number; text: string }[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + size);
    if (end < text.length) {
      const window = text.slice(start + size / 2, end);
      const cut = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf(". "), window.lastIndexOf("\n"));
      if (cut >= 0) end = start + size / 2 + cut + 1;
    }
    const piece = text.slice(start, end).trim();
    if (piece) chunks.push({ start, text: piece });
    start = end;
  }
  return chunks;
}

const hashOf = (text: string) => createHash("sha1").update(text).digest("hex");

/**
 * Keeps the vector store in step with the material and the concepts. Indexing is a reconcile: it
 * compares what should be embedded (by text hash) with what is stored, embeds what is missing or
 * changed and drops the rest, so it needs no hooks into every change; `schedule()` runs it soon.
 * Runs in the background, one batch at a time, and never blocks a request.
 */
export class SemanticIndex {
  private state: SemanticStatus["model"] = "off";
  private progress: number | null = null;
  private error: string | null = null;
  private pending = 0;
  private running: Promise<void> | null = null;
  private again = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly ctx: AiContext,
    private readonly embedder: Embedder,
    private readonly store: VectorStore,
  ) {}

  get enabled() {
    return this.ctx.settings.get().semantic.enabled;
  }

  /** Ready to answer queries: enabled, model loaded, and something indexed. */
  get ready() {
    return this.enabled && this.state === "ready";
  }

  status(): SemanticStatus {
    return {
      enabled: this.enabled,
      model: this.enabled ? this.state : "off",
      progress: this.progress,
      indexed: this.store.count(),
      pending: this.pending,
      error: this.error,
    };
  }

  /** On start: load the model if semantic search is on, then catch up. */
  start() {
    if (this.enabled) void this.prepare();
  }

  enable() {
    this.ctx.settings.update((s) => {
      s.semantic.enabled = true;
    });
    void this.prepare();
  }

  disable() {
    this.ctx.settings.update((s) => {
      s.semantic.enabled = false;
    });
  }

  private async prepare() {
    if (this.state === "ready" || this.state === "downloading" || this.state === "loading") return;
    this.state = "loading";
    this.error = null;
    try {
      await this.embedder.load((fraction) => {
        // Progress events only come while downloading; from disk the model just loads.
        this.state = "downloading";
        this.progress = fraction;
      });
      this.state = "ready";
      this.progress = null;
      this.schedule(0);
    } catch (error) {
      this.state = "error";
      this.progress = null;
      this.error = error instanceof Error ? error.message : String(error);
    }
  }

  /** Re-index soon (debounced), e.g. after a document was indexed or concepts changed. */
  schedule(delay = 1500) {
    if (!this.ready) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.sync();
    }, delay);
    this.timer.unref?.();
  }

  /** Brings the store up to date; a call while running makes it run once more afterwards. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.reconcile();
        } while (this.again);
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error);
      } finally {
        this.running = null;
        this.pending = 0;
      }
    })();
    return this.running;
  }

  private async reconcile() {
    if (!this.ready) return;
    const passages = await this.passages();
    const stored = this.store.hashes();
    const wanted = new Set<string>();
    const todo: Passage[] = [];
    for (const p of passages) {
      const key = `${p.kind}:${p.refId}:${p.chunk}`;
      wanted.add(key);
      const old = stored.get(key);
      // A document moved to another module keeps its text but changes its partition.
      if (old?.hash !== p.hash || old.moduleId !== p.moduleId) todo.push(p);
    }
    this.store.remove([...stored].filter(([key]) => !wanted.has(key)).map(([, v]) => v.id));
    this.pending = todo.length;
    for (let i = 0; i < todo.length; i += BATCH) {
      if (!this.ready) return;
      const batch = todo.slice(i, i + BATCH);
      const vectors = await this.embedder.embed(
        batch.map((p) => p.text),
        "document",
      );
      batch.forEach((p, j) => {
        const v = vectors[j];
        if (v) this.store.put(p, v);
      });
      this.pending = Math.max(0, todo.length - i - batch.length);
    }
  }

  /** Everything that should have a vector: content sections of ready documents, and live concepts. */
  private async passages(): Promise<Passage[]> {
    const { db } = this.ctx;
    const sections = await db.section.findMany({
      where: { role: "content", text: { not: "" }, document: { ...LIVE, status: "ready" } },
      select: { id: true, title: true, text: true, document: { select: { moduleId: true } } },
    });
    const result: Passage[] = [];
    for (const s of sections) {
      for (const [chunk, piece] of chunkText(s.text).entries()) {
        const text = `${s.title}\n${piece.text}`;
        result.push({
          kind: "section",
          refId: s.id,
          chunk,
          moduleId: s.document.moduleId ?? "",
          start: piece.start,
          hash: hashOf(text),
          text,
        });
      }
    }
    const concepts = await db.concept.findMany({
      where: { ...LIVE, mergedIntoId: null },
      select: {
        id: true,
        name: true,
        aliases: true,
        shortDefinition: true,
        contexts: { where: LIVE, select: { definitionInContext: true }, take: 3 },
      },
    });
    for (const c of concepts) {
      const aliases = Array.isArray(c.aliases) ? (c.aliases as string[]) : [];
      const text = [
        aliases.length ? `${c.name} (${aliases.join(", ")})` : c.name,
        c.shortDefinition,
        ...c.contexts.map((x) => x.definitionInContext),
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, CHUNK * 2);
      result.push({
        kind: "concept",
        refId: c.id,
        chunk: 0,
        moduleId: "",
        start: 0,
        hash: hashOf(text),
        text,
      });
    }
    return result;
  }

  /** Nearest passages to a query; empty when semantic search is off or not ready. */
  async search(query: string, kind: VectorKind, k: number, moduleId?: string): Promise<VectorHit[]> {
    if (!this.ready || !query.trim()) return [];
    const [vector] = await this.embedder.embed([query], "query");
    return vector ? this.store.nearest(vector, kind, k, moduleId) : [];
  }

  /** Concepts closest in meaning to a concept (its own vector as the query). */
  similarConcepts(conceptId: string, k: number): VectorHit[] {
    if (!this.ready) return [];
    const vector = this.store.vectorOf("concept", conceptId);
    if (!vector) return [];
    return this.store.nearest(vector, "concept", k + 1).filter((h) => h.refId !== conceptId);
  }
}
