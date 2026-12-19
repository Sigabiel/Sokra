import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

/** The table `prisma migrate` keeps; same layout, so both tools see the same history. */
const MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    TEXT PRIMARY KEY NOT NULL,
    "checksum"              TEXT NOT NULL,
    "finished_at"           DATETIME,
    "migration_name"        TEXT NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        DATETIME,
    "started_at"            DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count"   INTEGER UNSIGNED NOT NULL DEFAULT 0
)`;

/**
 * Applies pending migrations from `migrationsDir` (Prisma's `<timestamp>_<name>/migration.sql`
 * folders) to the SQLite database at `dbFile`, the way `prisma migrate deploy` does: in name order,
 * each in a transaction, recorded in `_prisma_migrations` with the SHA-256 of its SQL.
 *
 * Foreign keys are switched off around each migration, as the Prisma CLI does. SQLite ignores
 * `PRAGMA foreign_keys` inside a transaction, so the pragma in a migration's own SQL does nothing
 * here; with keys on, the `DROP TABLE` of a table rebuild would delete every row first and fire
 * `ON DELETE SET NULL` in the tables that point at it (this unlinked documents and sessions from
 * their modules). Before the commit, `foreign_key_check` makes sure the migration left no broken
 * reference behind.
 *
 * The Docker image uses this instead of the Prisma CLI, which would bring a schema engine, a dev
 * server and TypeScript into the runtime image. Authoring migrations stays with `prisma migrate dev`.
 * Returns the names of the migrations it applied.
 */
export function applyMigrations(dbFile: string, migrationsDir: string): string[] {
  const db = new Database(dbFile);
  try {
    db.exec(MIGRATIONS_TABLE);
    const rows = db
      .prepare(
        'SELECT "migration_name" AS name, "finished_at" AS finished, "rolled_back_at" AS rolledBack FROM "_prisma_migrations"',
      )
      .all() as { name: string; finished: unknown; rolledBack: unknown }[];
    const failed = rows.find((r) => r.finished == null && r.rolledBack == null);
    if (failed) throw new Error(`Migration ${failed.name} failed earlier; resolve it before starting Sokra.`);
    const done = new Set(rows.filter((r) => r.finished != null).map((r) => r.name));

    const pending = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(migrationsDir, d.name, "migration.sql")))
      .map((d) => d.name)
      .sort()
      .filter((name) => !done.has(name));

    const record = db.prepare(
      'INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "started_at", "applied_steps_count") VALUES (?, ?, ?, ?, ?, 1)',
    );
    db.pragma("foreign_keys = OFF");
    try {
      for (const name of pending) {
        const sql = readFileSync(join(migrationsDir, name, "migration.sql"), "utf8");
        const checksum = createHash("sha256").update(sql).digest("hex");
        const started = Date.now();
        db.transaction(() => {
          db.exec(sql);
          const broken = db.pragma("foreign_key_check") as { table: string; parent: string }[];
          if (broken.length) {
            const first = broken[0];
            throw new Error(
              `Migration ${name} leaves ${broken.length} broken references (${first?.table} -> ${first?.parent}).`,
            );
          }
          record.run(randomUUID(), checksum, Date.now(), name, started);
        })();
      }
    } finally {
      db.pragma("foreign_keys = ON");
    }
    return pending;
  } finally {
    db.close();
  }
}
