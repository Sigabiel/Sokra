import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { uuidv7 } from "uuidv7";
import { applyMigrations } from "./migrate.ts";

/**
 * Every user has a workspace: a folder of their own with their learning database, material, page
 * images, vectors, settings and API keys. Nothing in it is shared with other users, so every query
 * stays inside one user's data by construction, and moving a user's progress to another Sokra later
 * means moving one folder.
 *
 *   <data>/users/<userId>/   sokra.db, blobs/, pages/, vectors.db, settings.json, secrets.json
 *   <data>/                  auth.db (accounts and sessions), instance.json, device.json, config.json,
 *                            price-catalog.json, models/ (the shared embedding model)
 */
export const MIGRATIONS_DIR = resolve(import.meta.dirname, "../prisma/migrations");

export function workspaceDir(dataDir: string, userId: string): string {
  return join(dataDir, "users", userId);
}

/** The user IDs that have a workspace folder. */
export function workspaceIds(dataDir: string): string[] {
  const root = join(dataDir, "users");
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

/** Facts about this Sokra installation, created on first start. */
interface InstanceFile {
  /** The user that exists from the start. Without a public address every request is theirs. */
  localUserId: string;
}

/** Files of the single-user layout before workspaces (Sokra 0.1), moved into the local user's folder. */
const LEGACY_FILES = [
  "sokra.db",
  "sokra.db-wal",
  "sokra.db-shm",
  "sokra.db-journal",
  "vectors.db",
  "vectors.db-wal",
  "vectors.db-shm",
  "blobs",
  "pages",
  "settings.json",
  "secrets.json",
];

/**
 * The ID of the local user, created on first start. Learning data from before workspaces moves into
 * that user's folder, so it keeps belonging to whoever used this Sokra so far.
 */
export function localUserId(dataDir: string): string {
  const file = join(dataDir, "instance.json");
  let instance: InstanceFile;
  if (existsSync(file)) {
    instance = JSON.parse(readFileSync(file, "utf8")) as InstanceFile;
  } else {
    mkdirSync(dataDir, { recursive: true });
    instance = { localUserId: uuidv7() };
    writeFileSync(file, `${JSON.stringify(instance, null, 2)}\n`);
  }
  const dir = workspaceDir(dataDir, instance.localUserId);
  mkdirSync(dir, { recursive: true });
  for (const name of LEGACY_FILES) {
    const from = join(dataDir, name);
    const to = join(dir, name);
    if (existsSync(from) && !existsSync(to)) renameSync(from, to);
  }
  return instance.localUserId;
}

/** Creates or updates a workspace's database to the current schema. */
export function migrateWorkspace(dataDir: string, userId: string): string[] {
  const dir = workspaceDir(dataDir, userId);
  mkdirSync(dir, { recursive: true });
  return applyMigrations(join(dir, "sokra.db"), MIGRATIONS_DIR);
}
