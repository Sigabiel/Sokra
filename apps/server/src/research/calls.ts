import { generateText } from "ai";
import { type AiContext, withoutThinking } from "../ai/run.ts";
import { recordUsage } from "../ai/usage.ts";
import { researchModel } from "./brief.ts";

export class BudgetExceeded extends Error {
  constructor() {
    super("The research budget is used up");
  }
}

type Request = Omit<Parameters<typeof generateText>[0], "model">;

/**
 * Every model call of a research run goes through here: it is logged with purpose `research`, its
 * cost is added to the run and the agent's task, and no call starts once the budget is used up.
 */
export class RunLedger {
  private spent: number;

  constructor(
    private readonly ctx: AiContext,
    private readonly runId: string,
    private readonly budgetUsd: number,
    spentUsd: number,
    readonly signal: AbortSignal,
  ) {
    this.spent = spentUsd;
  }

  get exhausted() {
    return this.spent >= this.budgetUsd;
  }

  /** Share of the budget still left, 0–1. */
  get remainingShare() {
    return this.budgetUsd > 0 ? Math.max(0, 1 - this.spent / this.budgetUsd) : 0;
  }

  async generate(taskId: string | null, request: Request) {
    if (this.exhausted) throw new BudgetExceeded();
    this.signal.throwIfAborted();
    const spec = researchModel(this.ctx);
    const result = await generateText({
      ...request,
      ...withoutThinking(spec, request.maxOutputTokens),
      model: this.ctx.model(spec),
      abortSignal: this.signal,
    } as Parameters<typeof generateText>[0]);
    const inputTokens = result.totalUsage.inputTokens ?? 0;
    const outputTokens = result.totalUsage.outputTokens ?? 0;
    const cost =
      (await recordUsage(this.ctx, this.ctx.settings, this.ctx.prices, {
        spec,
        purpose: "research",
        inputTokens,
        outputTokens,
        audioSeconds: 0,
      })) ?? 0;
    this.spent += cost;
    await this.ctx.db.researchRun.update({
      where: { id: this.runId },
      data: {
        costUsd: { increment: cost },
        inputTokens: { increment: inputTokens },
        outputTokens: { increment: outputTokens },
      },
    });
    if (taskId)
      await this.ctx.db.researchTask.update({
        where: { id: taskId },
        data: { costUsd: { increment: cost } },
      });
    return result;
  }
}
