import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
});
