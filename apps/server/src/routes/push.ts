import type { ApiError, PushConfig } from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AiContext } from "../ai/run.ts";
import type { Reminders } from "../push/reminders.ts";

const endpoint = z.url({ protocol: /^https$/ }).max(2000);
const subscribeInput = z.object({
  subscription: z.object({
    endpoint,
    keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
  }),
  timeZone: z.string().min(1).max(100),
});
const endpointInput = z.object({ endpoint });
const timeInput = z.object({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) });

/** Reminder notifications: the VAPID key and settings, subscribing devices, a test notification. */
export function pushRoutes(ctx: AiContext, reminders: Reminders) {
  const invalid = (c: Context) => c.json<ApiError>({ error: "invalid_request" }, 400);
  return new Hono()
    .get("/", (c) => c.json<PushConfig>(reminders.config()))
    .put("/time", async (c) => {
      const body = timeInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return invalid(c);
      ctx.settings.update((s) => {
        s.reminders.time = body.data.time;
      });
      return c.json<PushConfig>(reminders.config());
    })
    .post("/subscriptions", async (c) => {
      const body = subscribeInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return invalid(c);
      reminders.store.subscribe(body.data.subscription, body.data.timeZone);
      return c.json<PushConfig>(reminders.config(), 201);
    })
    .post("/subscriptions/remove", async (c) => {
      const body = endpointInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return invalid(c);
      reminders.store.unsubscribe(body.data.endpoint);
      return c.json<PushConfig>(reminders.config());
    })
    .post("/test", async (c) => {
      const body = endpointInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return invalid(c);
      return (await reminders.test(body.data.endpoint))
        ? c.json({ ok: true })
        : c.json<ApiError>({ error: "push_failed" }, 502);
    });
}
