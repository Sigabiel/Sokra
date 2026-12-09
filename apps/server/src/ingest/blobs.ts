import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { blobDir } from "../config.ts";

/** Uploaded files, stored once by content hash (sha256) under <data>/blobs/ab/abcdef…. */
export function blobPath(dataDir: string, hash: string) {
  return join(blobDir(dataDir), hash.slice(0, 2), hash);
}

export function writeBlob(dataDir: string, bytes: Uint8Array): string {
  const hash = createHash("sha256").update(bytes).digest("hex");
  const file = blobPath(dataDir, hash);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, bytes);
    renameSync(`${file}.tmp`, file);
  }
  return hash;
}

export function readBlob(dataDir: string, hash: string): Uint8Array {
  return new Uint8Array(readFileSync(blobPath(dataDir, hash)));
}

/** Page images are derived and can be re-rendered, so they live outside the blob store. */
export function pageImagePath(dataDir: string, documentId: string, page: number) {
  return join(dataDir, "pages", documentId, `${page}.png`);
}
