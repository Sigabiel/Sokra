import { createAnthropic } from "@ai-sdk/anthropic";
import { expect, it } from "vitest";
import { testContext } from "../test/context.ts";
import { generateFor } from "./run.ts";

it.each([
  ["claude-opus-5-6", 8000, "adaptive"],
  ["claude-sonnet-5-6", 8000, "adaptive"],
  ["claude-haiku-5-5", 4000, "disabled"],
])("%s is asked to think as little as it allows", async (model, maxTokens, thinking) => {
  const ctx = testContext();
  ctx.settings.update((s) => {
    s.models.chat = `anthropic:${model}`;
  });
  let sent: { max_tokens?: number; thinking?: { type: string } } = {};
  const fetchFn: typeof fetch = async (_url, init) => {
    sent = JSON.parse(String(init?.body));
    return Response.json({
      id: "m",
      type: "message",
      role: "assistant",
      model,
      content: [{ type: "text", text: "OK" }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  };
  ctx.model = () => createAnthropic({ apiKey: "test", fetch: fetchFn })(model);
  const { text } = await generateFor(ctx, "chat", "chat", { prompt: "Hi", maxOutputTokens: 4000 });
  expect(text).toBe("OK");
  expect(sent.max_tokens).toBe(maxTokens);
  expect(sent.thinking?.type).toBe(thinking);
  await ctx.db.$disconnect();
});
