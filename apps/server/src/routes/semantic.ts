import type { SemanticStatus } from "@sokra/shared";
import { Hono } from "hono";
import type { AiContext } from "../ai/run.ts";

const OFF: SemanticStatus = {
  enabled: false,
  model: "off",
  progress: null,
  indexed: 0,
  pending: 0,
  error: null,
};

/** Settings for local embeddings: status, and turning semantic search on (downloads the model) or off. */
export function semanticRoutes(ctx: AiContext) {
  return new Hono()
    .get("/", (c) => c.json<SemanticStatus>(ctx.semantic?.status() ?? OFF))
    .post("/enable", (c) => {
      ctx.semantic?.enable();
      return c.json<SemanticStatus>(ctx.semantic?.status() ?? OFF, 202);
    })
    .post("/disable", (c) => {
      ctx.semantic?.disable();
      return c.json<SemanticStatus>(ctx.semantic?.status() ?? OFF);
    });
}
