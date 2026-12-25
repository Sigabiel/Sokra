import { join } from "node:path";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";

export type VectorKind = "section" | "concept";

export interface VectorItem {
  kind: VectorKind;
  refId: string;
  chunk: number;
  /** Module of a section; "" for concepts, which span modules. */
  moduleId: string;
  /** Offset of the chunk in the section text, for snippets. */
  start: number;
  hash: string;
}

export interface VectorHit {
  kind: VectorKind;
  refId: string;
  chunk: number;
  start: number;
  /** Cosine similarity, -1…1. */
  similarity: number;
}

/**
 * Vectors for semantic search, in `<data>/vectors.db` with sqlite-vec. A file of its own: it holds
 * only derived data (delete it and it is rebuilt), and Prisma never sees the vec0 tables. Vectors of
 * another model or size are dropped on open.
 */
export class VectorStore {
  readonly db: Database.Database;

  constructor(
    dataDirOrPath: string,
    readonly model: string,
    readonly dims: number,
  ) {
    const path = dataDirOrPath === ":memory:" ? dataDirOrPath : join(dataDirOrPath, "vectors.db");
    this.db = new Database(path);
    sqliteVec.load(this.db);
    this.db.pragma("journal_mode = WAL");
    this.db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    const stored = this.db.prepare("SELECT value FROM meta WHERE key = 'model'").get() as
      | { value: string }
      | undefined;
    const current = `${model}@${dims}`;
    if (stored?.value !== current) {
      this.db.exec("DROP TABLE IF EXISTS items; DROP TABLE IF EXISTS vec_items;");
      this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('model', ?)").run(current);
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY,
        kind TEXT NOT NULL,
        ref_id TEXT NOT NULL,
        chunk INTEGER NOT NULL,
        module_id TEXT NOT NULL,
        start INTEGER NOT NULL,
        hash TEXT NOT NULL,
        UNIQUE (kind, ref_id, chunk)
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS vec_items USING vec0(
        module_id TEXT PARTITION KEY,
        kind TEXT,
        embedding FLOAT[${dims}] distance_metric=cosine
      );
    `);
  }

  /** Hashes of what is stored, by `kind:refId:chunk`, to find what changed. */
  hashes(): Map<string, { id: number; hash: string; moduleId: string }> {
    const rows = this.db.prepare("SELECT id, kind, ref_id, chunk, hash, module_id FROM items").all() as {
      id: number;
      kind: string;
      ref_id: string;
      chunk: number;
      hash: string;
      module_id: string;
    }[];
    return new Map(
      rows.map((r) => [
        `${r.kind}:${r.ref_id}:${r.chunk}`,
        { id: r.id, hash: r.hash, moduleId: r.module_id },
      ]),
    );
  }

  count(): number {
    return (this.db.prepare("SELECT count(*) AS n FROM items").get() as { n: number }).n;
  }

  put(item: VectorItem, vector: Float32Array) {
    this.db.transaction(() => {
      const old = this.db
        .prepare("SELECT id FROM items WHERE kind = ? AND ref_id = ? AND chunk = ?")
        .get(item.kind, item.refId, item.chunk) as { id: number } | undefined;
      if (old) this.remove([old.id]);
      const { lastInsertRowid } = this.db
        .prepare("INSERT INTO items (kind, ref_id, chunk, module_id, start, hash) VALUES (?, ?, ?, ?, ?, ?)")
        .run(item.kind, item.refId, item.chunk, item.moduleId, item.start, item.hash);
      this.db
        .prepare("INSERT INTO vec_items (rowid, module_id, kind, embedding) VALUES (?, ?, ?, ?)")
        .run(BigInt(lastInsertRowid), item.moduleId, item.kind, vector);
    })();
  }

  remove(ids: number[]) {
    const items = this.db.prepare("DELETE FROM items WHERE id = ?");
    const vectors = this.db.prepare("DELETE FROM vec_items WHERE rowid = ?");
    this.db.transaction(() => {
      for (const id of ids) {
        items.run(id);
        vectors.run(BigInt(id));
      }
    })();
  }

  /** Nearest items of one kind, optionally within one module. */
  nearest(vector: Float32Array, kind: VectorKind, k: number, moduleId?: string): VectorHit[] {
    const rows = (
      moduleId === undefined
        ? this.db
            .prepare(
              "SELECT rowid, distance FROM vec_items WHERE embedding MATCH ? AND k = ? AND kind = ? ORDER BY distance",
            )
            .all(vector, k, kind)
        : this.db
            .prepare(
              "SELECT rowid, distance FROM vec_items WHERE embedding MATCH ? AND k = ? AND kind = ? AND module_id = ? ORDER BY distance",
            )
            .all(vector, k, kind, moduleId)
    ) as { rowid: number; distance: number }[];
    const item = this.db.prepare("SELECT kind, ref_id, chunk, start FROM items WHERE id = ?");
    return rows.flatMap((r) => {
      const i = item.get(r.rowid) as
        | { kind: VectorKind; ref_id: string; chunk: number; start: number }
        | undefined;
      return i
        ? [{ kind: i.kind, refId: i.ref_id, chunk: i.chunk, start: i.start, similarity: 1 - r.distance }]
        : [];
    });
  }

  /** The stored vector of an item (for concept-to-concept neighbours). */
  vectorOf(kind: VectorKind, refId: string): Float32Array | null {
    const row = this.db
      .prepare(
        "SELECT v.embedding AS e FROM items i JOIN vec_items v ON v.rowid = i.id WHERE i.kind = ? AND i.ref_id = ? AND i.chunk = 0",
      )
      .get(kind, refId) as { e: Buffer } | undefined;
    return row ? new Float32Array(row.e.buffer, row.e.byteOffset, row.e.byteLength / 4) : null;
  }

  close() {
    this.db.close();
  }
}
