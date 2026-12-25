import { existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import type { PriceCatalog } from "./ai/catalog.ts";
import { type AiContext, aiContext } from "./ai/run.ts";
import { workspaceApi } from "./app.ts";
import { syncDefinitionCards } from "./cards/definitions.ts";
import { ConceptExtractor } from "./concepts/extract.ts";
import { openData } from "./db.ts";
import { IngestQueue } from "./ingest/queue.ts";
import { ensureSearchIndex } from "./ingest/search.ts";
import { migrateWorkspace, workspaceDir, workspaceIds } from "./layout.ts";
import { Reminders } from "./push/reminders.ts";
import { PushStore } from "./push/store.ts";
import { ResearchRunner } from "./research/runner.ts";
import type { Embedder } from "./semantic/embedder.ts";
import { SemanticIndex } from "./semantic/index.ts";
import { VectorStore } from "./semantic/vectors.ts";
import { SettingsStore } from "./settings/store.ts";

export { localUserId } from "./layout.ts";

/** What all workspaces share: one device ID, one price list, one embedding model in memory. */
export interface Shared {
  dataDir: string;
  deviceId: string;
  prices: PriceCatalog;
  embedder?: Embedder;
}

export interface Workspace {
  userId: string;
  ctx: AiContext;
  queue: IngestQueue;
  research: ResearchRunner;
  /** The user's reminder notifications, checked once a minute. */
  reminders: Reminders;
  /** The user's API (modules, material, sessions, cards, settings, …) under /api. */
  api: Hono;
}

/** Opens a user's workspace: migrates its database, then starts its ingest queue and semantic index. */
export async function openWorkspace(shared: Shared, userId: string): Promise<Workspace> {
  const applied = migrateWorkspace(shared.dataDir, userId);
  if (applied.length) console.log(`Workspace ${userId}: applied ${applied.length} migration(s)`);
  const dir = workspaceDir(shared.dataDir, userId);
  const ctx = aiContext(openData(dir, shared.deviceId), new SettingsStore(dir), shared.prices);
  await ensureSearchIndex(ctx.db);
  if (shared.embedder) {
    const embedder = shared.embedder;
    ctx.semantic = new SemanticIndex(ctx, embedder, new VectorStore(dir, embedder.model, embedder.dims));
    ctx.semantic.start();
  }
  // Concepts chosen before definition cards existed get theirs.
  await syncDefinitionCards(ctx);
  const queue = new IngestQueue(ctx);
  await queue.resume();
  const reminders = new Reminders(ctx, { store: new PushStore(dir, shared.dataDir) });
  reminders.start();
  // Research runs that were going when the server stopped continue from their last finished step.
  const research = new ResearchRunner(ctx);
  await research.resume();
  return {
    userId,
    ctx,
    queue,
    reminders,
    research,
    api: workspaceApi(ctx, queue, new ConceptExtractor(ctx), reminders, research),
  };
}

/** Open workspaces by user ID; each opens once, on first use. */
export class Workspaces {
  private readonly open = new Map<string, Promise<Workspace>>();

  constructor(private readonly shared: Shared) {}

  get(userId: string): Promise<Workspace> {
    let workspace = this.open.get(userId);
    if (!workspace) {
      workspace = openWorkspace(this.shared, userId);
      this.open.set(userId, workspace);
      workspace.catch(() => this.open.delete(userId));
    }
    return workspace;
  }

  /**
   * Takes a deleted user's workspace out of use. The folder moves to `<data>/deleted/` rather than
   * being erased, so a mistaken deletion can still be undone by hand.
   */
  async remove(userId: string) {
    const open = this.open.get(userId);
    this.open.delete(userId);
    if (open) {
      const workspace = await open.catch(() => null);
      workspace?.reminders.stop();
      await workspace?.ctx.db.$disconnect();
    }
    const dir = workspaceDir(this.shared.dataDir, userId);
    if (!existsSync(dir)) return;
    const trash = join(this.shared.dataDir, "deleted");
    mkdirSync(trash, { recursive: true });
    renameSync(dir, join(trash, `${userId}-${Date.now()}`));
  }

  /** Opens every workspace that exists, so their queued work (ingestion) resumes after a restart. */
  async openAll() {
    await Promise.all(workspaceIds(this.shared.dataDir).map((id) => this.get(id)));
  }
}
