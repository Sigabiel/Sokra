import type { ProgressDto } from "@sokra/shared";
import { Hono } from "hono";
import type { AiContext } from "../ai/run.ts";
import { progress } from "../progress/store.ts";

export function progressRoutes(ctx: AiContext) {
  return new Hono().get("/", async (c) =>
    c.json<ProgressDto>(await progress(ctx, ctx.settings.get().streak.dailyGoal)),
  );
}
