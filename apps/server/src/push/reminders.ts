import type { PushConfig, PushMessage, PushSubscriptionJson } from "@sokra/shared";
import { sendNotification, WebPushError } from "web-push";
import type { AiContext } from "../ai/run.ts";
import { overview } from "../cards/store.ts";
import { streak } from "../streak/store.ts";
import { reviewReminder, streakReminder, testMessage } from "./messages.ts";
import { type PushDevice, PushStore } from "./store.ts";

/**
 * Decides what today's reminder says, or null to stay quiet. Sources are asked in order and the first
 * message wins, so a device gets at most one reminder a day. A streak reminder ("keep your streak")
 * plugs in here as another source.
 */
export type ReminderSource = (ctx: AiContext, locale: string) => Promise<PushMessage | null>;

/** A running streak whose daily goal is not reached yet: how many cards keep it. */
export const streakAtRisk: ReminderSource = async (ctx, locale) => {
  const s = await streak(ctx, ctx.settings.get().streak.dailyGoal);
  if (s.current === 0 || s.goal.state !== "open") return null;
  return streakReminder(locale, s.current, Math.max(1, s.goal.target - s.goal.reviews));
};

/** Cards due today, if there are any. */
export const dueCards: ReminderSource = async (ctx, locale) => {
  const { due } = await overview(ctx);
  return due > 0 ? reviewReminder(locale, due) : null;
};

export type PushSender = (subscription: PushSubscriptionJson, message: PushMessage) => Promise<void>;

/** The VAPID subject push services may use to reach the operator; Apple requires one. */
const SUBJECT = process.env.SOKRA_VAPID_SUBJECT ?? "https://github.com/Sigabiel/Sokra";

/** Sends through the browser's push service (FCM, Mozilla, Apple), signed with our VAPID keys. */
export function webPushSender(store: PushStore): PushSender {
  return async (subscription, message) => {
    const vapid = store.vapid();
    await sendNotification(subscription, JSON.stringify(message), {
      vapidDetails: { subject: SUBJECT, ...vapid },
      // A reminder that arrives the next day is noise: drop it if the device stays offline.
      TTL: 12 * 60 * 60,
      urgency: "normal",
    });
  };
}

/** Year-month-day and minutes since midnight in the device's time zone. */
export function localTime(now: Date, timeZone: string): { date: string; minutes: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  } catch {
    return localTime(now, "UTC");
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

export function parseTime(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/**
 * Daily reminders over Web Push. Once a minute it looks at every subscribed device: when the device's
 * local time has passed the reminder time and it got no reminder today, it asks the sources what to
 * say: a streak at risk first, else the due cards. The server must be running at that time; a reminder missed while it was stopped comes when it
 * starts again on the same day.
 */
export class Reminders {
  readonly store: PushStore;
  private readonly send: PushSender;
  private readonly sources: ReminderSource[];
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly ctx: AiContext,
    options: { store?: PushStore; send?: PushSender; sources?: ReminderSource[] } = {},
  ) {
    this.store = options.store ?? new PushStore(ctx.dataDir);
    this.send = options.send ?? webPushSender(this.store);
    this.sources = options.sources ?? [streakAtRisk, dueCards];
  }

  start(intervalMs = 60_000) {
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
    void this.tick();
  }

  stop() {
    clearInterval(this.timer);
  }

  config(): PushConfig {
    return {
      publicKey: this.store.vapid().publicKey,
      time: this.ctx.settings.get().reminders.time,
      devices: this.store.devices().length,
    };
  }

  /** Checks every device once; returns how many reminders went out. */
  async tick(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const devices = this.store.devices();
      if (!devices.length) return 0;
      const settings = this.ctx.settings.get();
      const at = parseTime(settings.reminders.time);
      let sent = 0;
      let message: PushMessage | null | undefined;
      for (const device of devices) {
        const local = localTime(now, device.timeZone);
        if (local.minutes < at || device.lastReminder === local.date) continue;
        // Learning data is the same for every device: ask the sources once per tick.
        if (message === undefined) message = await this.compose(settings.language.app);
        this.store.markReminded(device.subscription.endpoint, local.date);
        if (message && (await this.deliver(device, message))) sent++;
      }
      return sent;
    } catch (error) {
      console.error("Reminders:", error);
      return 0;
    } finally {
      this.running = false;
    }
  }

  /** Sends a test notification to one device; false if the device is unknown or unreachable. */
  async test(endpoint: string): Promise<boolean> {
    const device = this.store.devices().find((d) => d.subscription.endpoint === endpoint);
    if (!device) return false;
    return this.deliver(device, testMessage(this.ctx.settings.get().language.app));
  }

  private async compose(locale: string): Promise<PushMessage | null> {
    for (const source of this.sources) {
      const message = await source(this.ctx, locale);
      if (message) return message;
    }
    return null;
  }

  private async deliver(device: PushDevice, message: PushMessage): Promise<boolean> {
    try {
      await this.send(device.subscription, message);
      return true;
    } catch (error) {
      // 404/410: the browser dropped the subscription (permission revoked, site data cleared).
      if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
        this.store.unsubscribe(device.subscription.endpoint);
      } else {
        console.error("Push failed:", error instanceof Error ? error.message : error);
      }
      return false;
    }
  }
}
