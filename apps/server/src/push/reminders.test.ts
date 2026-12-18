import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PushConfig, PushMessage, PushSubscriptionJson } from "@sokra/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { WebPushError } from "web-push";
import type { AiContext } from "../ai/run.ts";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { testContext } from "../test/context.ts";
import { reviewReminder, streakReminder } from "./messages.ts";
import { localTime, type ReminderSource, Reminders } from "./reminders.ts";
import { PushStore } from "./store.ts";

const ctx: AiContext = testContext();
afterAll(() => ctx.db.$disconnect());

const subscription = (n: number): PushSubscriptionJson => ({
  endpoint: `https://push.example.org/send/${n}`,
  keys: { p256dh: "p256dh-key", auth: "auth-key" },
});

let sent: { endpoint: string; message: PushMessage }[];
let due: number;
const fakeDue: ReminderSource = async (_ctx, locale) => (due > 0 ? reviewReminder(locale, due) : null);

function reminders(store = new PushStore(mkdtempSync(join(tmpdir(), "sokra-push-")))) {
  return new Reminders(ctx, {
    store,
    sources: [fakeDue],
    send: async (sub, message) => {
      sent.push({ endpoint: sub.endpoint, message });
    },
  });
}

beforeEach(() => {
  sent = [];
  due = 3;
  ctx.settings.update((s) => {
    s.reminders.time = "18:00";
    s.language.app = "en";
  });
});

describe("local time", () => {
  it("is computed in the device's time zone", () => {
    const now = new Date("2026-12-17T17:30:00Z");
    expect(localTime(now, "Europe/Berlin")).toEqual({ date: "2026-12-17", minutes: 18 * 60 + 30 });
    expect(localTime(now, "Pacific/Auckland").date).toBe("2026-12-18");
    expect(localTime(now, "Not/AZone")).toEqual({ date: "2026-12-17", minutes: 17 * 60 + 30 });
  });
});

describe("daily reminder", () => {
  it("comes once a day after the reminder time, in the device's time zone", async () => {
    const r = reminders();
    r.store.subscribe(subscription(1), "Europe/Berlin");
    r.store.subscribe(subscription(2), "America/New_York");

    expect(await r.tick(new Date("2026-12-17T16:59:00Z"))).toBe(0); // 17:59 in Berlin
    expect(await r.tick(new Date("2026-12-17T17:00:00Z"))).toBe(1);
    expect(sent[0]?.endpoint).toBe(subscription(1).endpoint);
    expect(sent[0]?.message).toMatchObject({ body: "3 cards are due today. A few minutes keep them fresh." });
    expect(await r.tick(new Date("2026-12-17T20:00:00Z"))).toBe(0); // Berlin had today's
    expect(await r.tick(new Date("2026-12-17T23:05:00Z"))).toBe(1); // 18:05 in New York
    expect(await r.tick(new Date("2026-12-18T17:01:00Z"))).toBe(1); // next day in Berlin
  });

  it("stays quiet when nothing is due, and does not retry the same day", async () => {
    const r = reminders();
    r.store.subscribe(subscription(1), "UTC");
    due = 0;
    expect(await r.tick(new Date("2026-12-17T18:00:00Z"))).toBe(0);
    due = 2;
    expect(await r.tick(new Date("2026-12-17T19:00:00Z"))).toBe(0);
    expect(await r.tick(new Date("2026-12-18T18:00:00Z"))).toBe(1);
  });

  it("is written in the app language", async () => {
    ctx.settings.update((s) => {
      s.language.app = "de";
    });
    const r = reminders();
    r.store.subscribe(subscription(1), "UTC");
    due = 1;
    await r.tick(new Date("2026-12-17T18:00:00Z"));
    expect(sent[0]?.message).toMatchObject({ title: "Karten fällig", url: "/flashcards/review" });
    expect(sent[0]?.message.body).toMatch(/^1 Karte ist heute fällig/);
  });

  it("drops devices whose subscription the push service no longer knows", async () => {
    const store = new PushStore(mkdtempSync(join(tmpdir(), "sokra-push-")));
    const r = new Reminders(ctx, {
      store,
      sources: [fakeDue],
      send: async () => {
        throw new WebPushError("gone", 410, {}, "", "");
      },
    });
    store.subscribe(subscription(1), "UTC");
    expect(await r.tick(new Date("2026-12-17T18:00:00Z"))).toBe(0);
    expect(store.devices()).toEqual([]);
  });
});

describe("streak reminder", () => {
  it("names the streak and the cards left, in the app language", () => {
    expect(streakReminder("en", 12, 3)).toMatchObject({
      title: "Keep your 12-day streak",
      body: "3 more cards today reach your goal.",
    });
    expect(streakReminder("de", 1, 1).title).toBe("Halte deine Streak von 1 Tag");
  });
});

describe("push store", () => {
  it("creates one VAPID key pair for all workspaces and keeps the files private", () => {
    const data = mkdtempSync(join(tmpdir(), "sokra-push-"));
    const alice = new PushStore(join(data, "users", "alice"), data);
    const bob = new PushStore(join(data, "users", "bob"), data);
    const key = alice.vapid().publicKey;
    expect(key).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(bob.vapid().publicKey).toBe(key);
    expect(statSync(join(data, "vapid.json")).mode & 0o777).toBe(0o600);

    alice.subscribe(subscription(1), "UTC");
    expect(bob.devices()).toEqual([]);
    expect(statSync(join(data, "users", "alice", "push.json")).mode & 0o777).toBe(0o600);
  });
});

describe("push routes", () => {
  const json = (method: string, body: unknown) => ({
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  it("subscribes, changes the time, tests and unsubscribes a device", async () => {
    const r = reminders();
    const app = createApp(ctx, new IngestQueue(ctx), undefined, { reminders: r });
    const config = (await (await app.request("/api/push")).json()) as PushConfig;
    expect(config).toMatchObject({ time: "18:00", devices: 0 });
    expect(config.publicKey.length).toBeGreaterThan(80);

    const sub = subscription(7);
    let res = await app.request(
      "/api/push/subscriptions",
      json("POST", { subscription: sub, timeZone: "UTC" }),
    );
    expect(res.status).toBe(201);
    expect(((await res.json()) as PushConfig).devices).toBe(1);

    res = await app.request("/api/push/time", json("PUT", { time: "07:30" }));
    expect(((await res.json()) as PushConfig).time).toBe("07:30");
    expect((await app.request("/api/push/time", json("PUT", { time: "25:00" }))).status).toBe(400);

    res = await app.request("/api/push/test", json("POST", { endpoint: sub.endpoint }));
    expect(res.status).toBe(200);
    expect(sent[0]?.message.tag).toBe("sokra-test");
    res = await app.request("/api/push/test", json("POST", { endpoint: "https://push.example.org/other" }));
    expect(res.status).toBe(502);

    res = await app.request("/api/push/subscriptions/remove", json("POST", { endpoint: sub.endpoint }));
    expect(((await res.json()) as PushConfig).devices).toBe(0);
  });

  it("only accepts https endpoints", async () => {
    const app = createApp(ctx, new IngestQueue(ctx), undefined, { reminders: reminders() });
    const res = await app.request(
      "/api/push/subscriptions",
      json("POST", { subscription: { ...subscription(1), endpoint: "http://127.0.0.1/x" }, timeZone: "UTC" }),
    );
    expect(res.status).toBe(400);
  });
});
