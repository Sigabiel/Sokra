import type { StreakDto } from "@sokra/shared";
import { Hono } from "hono";
import type { AiContext } from "../ai/run.ts";
import { streak } from "../streak/store.ts";

export function streakRoutes(ctx: AiContext) {
  return new Hono().get("/", async (c) =>
    c.json<StreakDto>(await streak(ctx, ctx.settings.get().streak.dailyGoal)),
  );
}
