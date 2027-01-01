import type { ModelSpec, UsageGroup, UsageRange, UsageSummary } from "@sokra/shared";
import type { DataContext } from "../db.ts";
import type { UsagePurpose } from "../generated/prisma/enums.ts";
import type { SettingsStore } from "../settings/store.ts";
import type { PriceCatalog } from "./catalog.ts";
import { estimateCost, PRICES_CHECKED, type UsageAmounts } from "./prices.ts";
import { isLocalProvider, parseSpec } from "./providers.ts";

/** Writes one model call to the usage log, with its estimated cost. Every model call goes through here. */
export async function recordUsage(
  { db, deviceId, sessionId }: DataContext & { sessionId?: string },
  store: SettingsStore,
  catalog: PriceCatalog,
  entry: { spec: ModelSpec; purpose: UsagePurpose } & UsageAmounts,
) {
  const { provider, model } = parseSpec(entry.spec);
  const costUsd = estimateCost(entry.spec, entry, isLocalProvider(store, provider), catalog);
  await db.usageLog.create({
    data: {
      provider,
      model,
      purpose: entry.purpose,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      audioSeconds: entry.audioSeconds,
      costUsd,
      sessionId: sessionId ?? null,
      deviceId,
    },
  });
  return costUsd;
}

const GROUP: Record<UsagePurpose, UsageGroup> = {
  voice: "voice",
  ingestion: "ingestion",
  chat: "text",
  agent: "text",
  cards: "text",
  visual: "text",
  research: "text",
};

/** Local calendar day, YYYY-MM-DD. */
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function rangeStart(range: UsageRange, now: Date): Date | null {
  if (range === "all") return null;
  if (range === "month") return new Date(now.getFullYear(), now.getMonth(), 1);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
}

export async function summarizeUsage(
  { db }: DataContext,
  range: UsageRange,
  now = new Date(),
): Promise<UsageSummary> {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const start = rangeStart(range, now);
  const since = start && start < monthStart ? start : monthStart;
  const rows = await db.usageLog.findMany({
    where: { at: { gte: start === null ? undefined : since } },
    orderBy: { at: "asc" },
  });

  const empty = () => ({ costUsd: 0, inputTokens: 0, outputTokens: 0, audioSeconds: 0 });
  const groups: UsageSummary["groups"] = { voice: empty(), text: empty(), ingestion: empty() };
  const days = new Map<string, UsageSummary["perDay"][number]>();
  const models = new Map<string, UsageSummary["byModel"][number]>();
  let totalUsd = 0;
  let monthUsd = 0;

  const first = start ?? rows[0]?.at ?? now;
  for (
    let d = new Date(first.getFullYear(), first.getMonth(), first.getDate());
    d <= now;
    d.setDate(d.getDate() + 1)
  ) {
    days.set(dayKey(d), { date: dayKey(d), voice: 0, text: 0, ingestion: 0 });
  }

  for (const row of rows) {
    const cost = row.costUsd ?? 0;
    if (row.at >= monthStart) monthUsd += cost;
    if (start && row.at < start) continue;

    const group = groups[GROUP[row.purpose]];
    group.costUsd += cost;
    group.inputTokens += row.inputTokens;
    group.outputTokens += row.outputTokens;
    group.audioSeconds += row.audioSeconds;
    totalUsd += cost;

    const day = days.get(dayKey(row.at));
    if (day) day[GROUP[row.purpose]] += cost;

    const key = `${row.provider}:${row.model}`;
    const m = models.get(key) ?? {
      provider: row.provider,
      model: row.model,
      purposes: [],
      inputTokens: 0,
      outputTokens: 0,
      audioSeconds: 0,
      costUsd: 0,
    };
    if (!m.purposes.includes(row.purpose)) m.purposes.push(row.purpose);
    m.inputTokens += row.inputTokens;
    m.outputTokens += row.outputTokens;
    m.audioSeconds += row.audioSeconds;
    m.costUsd = row.costUsd === null || m.costUsd === null ? null : m.costUsd + row.costUsd;
    models.set(key, m);
  }

  return {
    range,
    from: dayKey(first),
    pricesChecked: PRICES_CHECKED,
    totalUsd,
    monthUsd,
    groups,
    perDay: [...days.values()],
    byModel: [...models.values()].sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0)),
  };
}
