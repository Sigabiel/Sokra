import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { applyMigrations } from "./migrate.ts";

const MIGRATIONS = resolve(import.meta.dirname, "../prisma/migrations");

describe("applyMigrations", () => {
  it("applies every migration once and records it like prisma migrate", () => {
    const file = join(mkdtempSync(join(tmpdir(), "sokra-migrate-")), "sokra.db");
    const applied = applyMigrations(file, MIGRATIONS);
    expect(applied.length).toBeGreaterThan(5);
    expect(applyMigrations(file, MIGRATIONS)).toEqual([]);

    const db = new Database(file, { readonly: true });
    const rows = db
      .prepare(
        'SELECT migration_name, checksum, finished_at FROM "_prisma_migrations" ORDER BY migration_name',
      )
      .all() as {
      migration_name: string;
      checksum: string;
      finished_at: number;
    }[];
    expect(rows.map((r) => r.migration_name)).toEqual(applied);
    expect(rows[0]?.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'Module'").get()).toBeTruthy();
    db.close();
  });

  it("applies only what is new, and rolls back a migration that fails", () => {
    const dir = mkdtempSync(join(tmpdir(), "sokra-migrations-"));
    const add = (name: string, sql: string) => {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, "migration.sql"), sql);
    };
    const file = join(dir, "test.db");
    add("1_a", "CREATE TABLE a (id INTEGER);");
    expect(applyMigrations(file, dir)).toEqual(["1_a"]);
    add("2_b", "CREATE TABLE b (id INTEGER); INSERT INTO nope VALUES (1);");
    expect(() => applyMigrations(file, dir)).toThrow();
    const db = new Database(file, { readonly: true });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'b'").get()).toBeUndefined();
    db.close();
  });

  it("rebuilds a table without clearing the rows that point at it", () => {
    const dir = mkdtempSync(join(tmpdir(), "sokra-migrations-"));
    const add = (name: string, sql: string) => {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, "migration.sql"), sql);
    };
    const file = join(dir, "test.db");
    add(
      "1_a",
      `CREATE TABLE parent (id TEXT PRIMARY KEY);
       CREATE TABLE child (id TEXT PRIMARY KEY, parentId TEXT REFERENCES parent (id) ON DELETE SET NULL);
       INSERT INTO parent VALUES ('p');
       INSERT INTO child VALUES ('c', 'p');`,
    );
    // What `prisma migrate dev` writes when a column is added to a table others point at.
    add(
      "2_b",
      `PRAGMA defer_foreign_keys=ON;
       PRAGMA foreign_keys=OFF;
       CREATE TABLE new_parent (id TEXT PRIMARY KEY, extra TEXT);
       INSERT INTO new_parent (id) SELECT id FROM parent;
       DROP TABLE parent;
       ALTER TABLE new_parent RENAME TO parent;
       PRAGMA foreign_keys=ON;
       PRAGMA defer_foreign_keys=OFF;`,
    );
    expect(applyMigrations(file, dir)).toEqual(["1_a", "2_b"]);
    const db = new Database(file, { readonly: true });
    expect(db.prepare("SELECT parentId FROM child").get()).toEqual({ parentId: "p" });
    db.close();

    add("3_c", "INSERT INTO child VALUES ('d', 'missing');");
    expect(() => applyMigrations(file, dir)).toThrow(/broken references/);
  });

  it("keeps outline, session, card and section links through the research module rebuilds", () => {
    // Applies every migration up to the research modules, adds linked rows, then the rest: the rebuilds of
    // Module, Session, ModuleOutlineNode, ModuleTerm and ConceptContext must not clear what points at them.
    const dir = mkdtempSync(join(tmpdir(), "sokra-migrations-"));
    const before = join(dir, "before");
    mkdirSync(before);
    for (const name of readdirSync(MIGRATIONS).filter((n) => /^\d/.test(n) && n < "20261218"))
      cpSync(join(MIGRATIONS, name), join(before, name), { recursive: true });
    const file = join(dir, "test.db");
    applyMigrations(file, before);
    const db = new Database(file);
    const now = Date.now();
    db.exec(`
      INSERT INTO "Module" (id, name, updatedAt, deviceId) VALUES ('m', 'M', ${now}, 'd');
      INSERT INTO "ModuleOutlineNode" (id, moduleId, position, title, updatedAt, deviceId) VALUES ('p', 'm', 1, 'P', ${now}, 'd');
      INSERT INTO "ModuleOutlineNode" (id, moduleId, parentId, position, title, updatedAt, deviceId) VALUES ('c', 'm', 'p', 1, 'C', ${now}, 'd');
      INSERT INTO "Session" (id, moduleId, outlineNodeId, title, updatedAt, deviceId) VALUES ('se', 'm', 'c', 'T', ${now}, 'd');
      INSERT INTO "Message" (id, sessionId, role, text, updatedAt, deviceId) VALUES ('msg', 'se', 'user', 'hi', ${now}, 'd');
      INSERT INTO "Concept" (id, name, lang, updatedAt, deviceId) VALUES ('co', 'X', 'en', ${now}, 'd');
      INSERT INTO "ConceptContext" (id, conceptId, moduleId, definitionInContext, updatedAt, deviceId) VALUES ('cc', 'co', 'm', 'x', ${now}, 'd');
      INSERT INTO "Card" (id, moduleId, sessionId, conceptContextId, front, back, lang, updatedAt, deviceId) VALUES ('card', 'm', 'se', 'cc', 'f', 'b', 'en', ${now}, 'd');
    `);
    db.close();
    applyMigrations(file, MIGRATIONS);
    const after = new Database(file, { readonly: true });
    expect(after.prepare("SELECT parentId FROM ModuleOutlineNode WHERE id = 'c'").get()).toEqual({
      parentId: "p",
    });
    expect(after.prepare("SELECT moduleId, outlineNodeId FROM Session").get()).toEqual({
      moduleId: "m",
      outlineNodeId: "c",
    });
    expect(after.prepare("SELECT moduleId, sessionId, conceptContextId FROM Card").get()).toEqual({
      moduleId: "m",
      sessionId: "se",
      conceptContextId: "cc",
    });
    expect(after.prepare("SELECT COUNT(*) AS n FROM Message").get()).toEqual({ n: 1 });
    after.close();
  });

  it("restores module links that an earlier table rebuild cleared", () => {
    const dir = mkdtempSync(join(tmpdir(), "sokra-relink-"));
    const file = join(dir, "sokra.db");
    applyMigrations(file, MIGRATIONS);
    const db = new Database(file);
    db.exec(`
      INSERT INTO Module (id, name, updatedAt, deviceId) VALUES ('m', 'Graphics', 0, 'x');
      INSERT INTO ModuleOutlineNode (id, moduleId, title, position, updatedAt, deviceId) VALUES ('n', 'm', 'Ch 1', 0, 0, 'x');
      INSERT INTO Blob (hash, size, mimeType) VALUES ('h', 1, 'application/pdf');
      INSERT INTO Document (id, moduleId, title, blobHash, updatedAt, deviceId) VALUES
        ('linked', NULL, 'Linked', 'h', 0, 'x'), ('loose', NULL, 'Loose', 'h', 0, 'x');
      INSERT INTO Section (id, documentId, title, text, position, pageStart, pageEnd, outlineNodeId)
        VALUES ('s', 'linked', 'Intro', '', 0, 1, 2, 'n');
      INSERT INTO Session (id, moduleId, outlineNodeId, title, updatedAt, deviceId) VALUES ('se', NULL, 'n', 'S', 0, 'x');
    `);
    const relink = readFileSync(join(MIGRATIONS, "20261219120000_relink_modules", "migration.sql"), "utf8");
    db.exec(relink);
    expect(db.prepare("SELECT id, moduleId FROM Document ORDER BY id").all()).toEqual([
      { id: "linked", moduleId: "m" },
      { id: "loose", moduleId: null },
    ]);
    expect(db.prepare("SELECT moduleId FROM Session").get()).toEqual({ moduleId: "m" });
    db.close();
  });

  it("switches unlocking on for material modules and keeps what was learned in rotation", () => {
    const dir = mkdtempSync(join(tmpdir(), "sokra-unlocking-"));
    const before = join(dir, "before");
    mkdirSync(before);
    for (const name of readdirSync(MIGRATIONS).filter((n) => /^\d/.test(n) && n < "20261227100000"))
      cpSync(join(MIGRATIONS, name), join(before, name), { recursive: true });
    const file = join(dir, "test.db");
    applyMigrations(file, before);
    const db = new Database(file);
    const now = Date.now();
    db.exec(`
      INSERT INTO "Module" (id, name, kind, unlocking, updatedAt, deviceId) VALUES
        ('m', 'Uni', 'material', false, ${now}, 'd'), ('r', 'Research, all at once', 'research', false, ${now}, 'd');
      INSERT INTO "ModuleOutlineNode" (id, moduleId, position, title, updatedAt, deviceId) VALUES
        ('n', 'm', 1, 'N', ${now}, 'd'), ('rn', 'r', 1, 'N', ${now}, 'd');
      INSERT INTO "Session" (id, moduleId, title, updatedAt, deviceId) VALUES ('s', 'm', 'S', ${now}, 'd');
    `);
    const add = (id: string, node: string, module: string, state: string, session: string | null) => {
      db.prepare(
        `INSERT INTO "Concept" (id, name, lang, updatedAt, deviceId) VALUES (?, ?, 'en', ${now}, 'd')`,
      ).run(id, id);
      db.prepare(
        `INSERT INTO "ModuleTerm" (id, outlineNodeId, label, conceptId, state, position, updatedAt, deviceId) VALUES (?, ?, ?, ?, ?, 1, ${now}, 'd')`,
      ).run(id, node, id, id, state);
      db.prepare(
        `INSERT INTO "Card" (id, moduleId, conceptId, sessionId, status, front, back, lang, updatedAt, deviceId) VALUES (?, ?, ?, ?, ?, 'f', 'b', 'en', ${now}, 'd')`,
      ).run(id, module, id, session, state === "known" ? "suspended" : "active");
    };
    add("new", "n", "m", "in_rotation", null);
    add("reviewed", "n", "m", "in_rotation", null);
    add("studied", "n", "m", "in_rotation", "s");
    add("known", "n", "m", "known", null);
    add("research", "rn", "r", "in_rotation", null);
    db.exec(`
      INSERT INTO "ReviewEvent" (id, cardId, rating, deviceId) VALUES ('e', 'reviewed', 'good', 'd');
      INSERT INTO "Card" (id, moduleId, front, back, lang, updatedAt, deviceId) VALUES ('free', 'm', 'f', 'b', 'en', ${now}, 'd');
    `);
    db.close();
    expect(applyMigrations(file, MIGRATIONS)).toContain("20261227100000_material_unlocking");
    const after = new Database(file, { readonly: true });
    const pairs = (sql: string) => Object.fromEntries(after.prepare(sql).raw().all() as [string, unknown][]);
    expect(pairs('SELECT id, state FROM "ModuleTerm"')).toEqual({
      new: "not_covered",
      reviewed: "in_rotation",
      studied: "in_rotation",
      known: "known",
      research: "in_rotation",
    });
    expect(pairs('SELECT id, status FROM "Card"')).toEqual({
      new: "suspended",
      reviewed: "active",
      studied: "active",
      known: "suspended",
      research: "active",
      free: "active",
    });
    expect(pairs('SELECT id, unlocking FROM "Module"')).toEqual({ m: 1, r: 0 });
    after.close();
  });
});
