import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { uuidv7 } from "uuidv7";
import { databaseUrl } from "./config.ts";
import { PrismaClient } from "./generated/prisma/client.ts";

export type Db = PrismaClient;

/** Everything a request handler needs to read and write data on this device. */
export interface DataContext {
  db: Db;
  /** Written to every source row (sync rule: updatedAt, deletedAt, deviceId). */
  deviceId: string;
  /** The data folder: database, blobs, page images, settings. */
  dataDir: string;
}

/**
 * This device's ID, created once and stored in the data folder. It is local information and never
 * synced; it tells later sync which device wrote a row.
 */
export function loadDeviceId(dataDir: string): string {
  const file = join(dataDir, "device.json");
  if (existsSync(file)) {
    const { deviceId } = JSON.parse(readFileSync(file, "utf8")) as { deviceId: string };
    return deviceId;
  }
  mkdirSync(dataDir, { recursive: true });
  const deviceId = uuidv7();
  writeFileSync(file, `${JSON.stringify({ deviceId }, null, 2)}\n`);
  return deviceId;
}

/**
 * Opens the learning database in `dataDir`: a user's workspace folder (see workspaces.ts), or any
 * folder in tests. Migrations are applied before, by `openWorkspace` or `scripts/db.ts deploy`.
 */
export function openData(dataDir: string, deviceId = loadDeviceId(dataDir)): DataContext {
  const adapter = new PrismaBetterSqlite3({ url: databaseUrl(dataDir) });
  return { db: new PrismaClient({ adapter }), deviceId, dataDir };
}
