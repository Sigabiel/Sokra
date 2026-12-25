import {
  type ApiError,
  type Budget,
  type LanguageSettings,
  MODEL_PURPOSES,
  type ModelChoices,
  type ModelOption,
  type ModelSpec,
  PROVIDER_IDS,
  type ProviderStatus,
  type StreakSettings,
  type UsageSummary,
  type WebStatus,
} from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { tokenPrice } from "../ai/prices.ts";
import {
  isLocalProvider,
  isProviderId,
  listModels,
  ProviderError,
  parseSpec,
  providerStatus,
} from "../ai/providers.ts";
import { type AiContext, testModel } from "../ai/run.ts";
import { summarizeUsage } from "../ai/usage.ts";
import { ollamaKey } from "../web/ollama.ts";
import { cleanDomains } from "../web/trust.ts";

const providerUpdate = z.object({
  apiKey: z.string().trim().min(1).max(500).nullable().optional(),
  baseURL: z
    .url({ protocol: /^https?$/ })
    .nullable()
    .optional(),
});

const modelUpdate = z.object({
  purpose: z.enum(MODEL_PURPOSES),
  spec: z.string().min(3).max(200).nullable(),
});

const webUpdate = z.object({
  allow: z.array(z.string().max(300)).max(200).optional(),
  block: z.array(z.string().max(300)).max(200).optional(),
});

const locale = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/);
const languageUpdate = z.object({
  app: locale.optional(),
  agent: z.union([z.enum(["app", "material"]), locale]).optional(),
});
const streakUpdate = z.object({
  dailyGoal: z.number().int().min(1).max(500).optional(),
  show: z.boolean().optional(),
  animations: z.boolean().optional(),
});
const budgetUpdate = z.object({
  monthlyLimitUsd: z.number().positive().max(100_000).nullable(),
  warnAtPercent: z.number().int().min(1).max(100),
});

function fail(c: Context, error: unknown) {
  if (error instanceof ProviderError) {
    if (error.code === "list_failed") {
      return c.json<ApiError & { message: string }>({ error: error.code, message: error.message }, 502);
    }
    return c.json<ApiError>({ error: error.code }, 400);
  }
  if (error instanceof z.ZodError) return c.json<ApiError>({ error: "invalid_request" }, 400);
  // Model call failed at the provider (bad key, unknown model, rate limit, network).
  const message = error instanceof Error ? error.message : String(error);
  return c.json<ApiError & { message: string }>(
    { error: "provider_error", message: message.slice(0, 300) },
    502,
  );
}

export function settingsRoutes(ctx: AiContext) {
  const { settings } = ctx;
  return new Hono()
    .get("/providers", (c) =>
      c.json<ProviderStatus[]>(PROVIDER_IDS.map((id) => providerStatus(settings, id))),
    )
    .put("/providers/:id", async (c) => {
      const id = c.req.param("id");
      if (!isProviderId(id)) return c.json<ApiError>({ error: "unknown_provider" }, 404);
      try {
        const body = providerUpdate.parse(await c.req.json());
        if (body.apiKey !== undefined) settings.setKey(id, body.apiKey);
        if (body.baseURL !== undefined) {
          settings.update((s) => {
            s.providers[id] = { ...s.providers[id], baseURL: body.baseURL ?? undefined };
          });
        }
        return c.json<ProviderStatus>(providerStatus(settings, id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/providers/:id/models", async (c) => {
      const id = c.req.param("id");
      if (!isProviderId(id)) return c.json<ApiError>({ error: "unknown_provider" }, 404);
      try {
        const kind = c.req.query("kind") === "live" ? "live" : "text";
        const [models] = await Promise.all([listModels(settings, id, kind), ctx.prices.refresh()]);
        return c.json<ModelOption[]>(
          models.map((m) => ({
            ...m,
            // Models on this computer cost nothing; voice is priced per minute, not per token.
            price: kind === "text" && !isLocalProvider(settings, id) ? tokenPrice(m.spec, ctx.prices) : null,
          })),
        );
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/models", (c) => c.json<ModelChoices>(settings.get().models))
    .put("/models", async (c) => {
      try {
        const { purpose, spec } = modelUpdate.parse(await c.req.json());
        if (spec) parseSpec(spec);
        const updated = settings.update((s) => {
          s.models[purpose] = spec as ModelSpec | null;
        });
        return c.json<ModelChoices>(updated.models);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/models/:purpose/test", async (c) => {
      const purpose = c.req.param("purpose");
      if (purpose !== "chat" && purpose !== "agent" && purpose !== "vision") {
        return c.json<ApiError>({ error: "not_testable" }, 400);
      }
      try {
        return c.json(await testModel(ctx, purpose));
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/language", (c) => c.json<LanguageSettings>(settings.get().language))
    .put("/language", async (c) => {
      try {
        const change = languageUpdate.parse(await c.req.json());
        return c.json<LanguageSettings>(
          settings.update((s) => (s.language = { ...s.language, ...change })).language,
        );
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/streak", (c) => c.json<StreakSettings>(settings.get().streak))
    .put("/streak", async (c) => {
      try {
        const change = streakUpdate.parse(await c.req.json());
        return c.json<StreakSettings>(settings.update((s) => (s.streak = { ...s.streak, ...change })).streak);
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/web", (c) => c.json<WebStatus>(webStatus(ctx)))
    .put("/web", async (c) => {
      try {
        const change = webUpdate.parse(await c.req.json());
        settings.update((s) => {
          if (change.allow) s.web.allow = cleanDomains(change.allow);
          if (change.block) s.web.block = cleanDomains(change.block);
        });
        return c.json<WebStatus>(webStatus(ctx));
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/budget", (c) => c.json<Budget>(settings.get().budget))
    .put("/budget", async (c) => {
      try {
        const budget = budgetUpdate.parse(await c.req.json());
        return c.json<Budget>(settings.update((s) => (s.budget = budget)).budget);
      } catch (error) {
        return fail(c, error);
      }
    });
}

export function usageRoutes(ctx: AiContext) {
  return new Hono().get("/", async (c) => {
    const q = c.req.query("range");
    const range = q === "month" || q === "all" ? q : "week";
    const summary = await summarizeUsage(ctx, range);
    const fetched = ctx.prices.fetchedAt();
    return c.json<UsageSummary>(fetched ? { ...summary, pricesChecked: fetched.slice(0, 10) } : summary);
  });
}

function webStatus(ctx: AiContext): WebStatus {
  const key = Boolean(ollamaKey(ctx));
  return { ...ctx.settings.get().web, search: key ? "ollama" : null, reader: key ? "ollama" : "direct" };
}
