import { describe, expect, it } from "vitest";
import { webMarkdown } from "./sources.tsx";

describe("web text in the Markdown renderer", () => {
  it("keeps dollar signs as text outside code, and code as it is", () => {
    expect(webMarkdown("Costs $5 to $10.")).toBe("Costs \\$5 to \\$10.");
    expect(webMarkdown("A rule.<sup>[1]</sup> See <em>this</em>.")).toBe("A rule. See this.");
    expect(webMarkdown("Run `echo $HOME` then:\n```\nls /proc/$$/ns\n```")).toBe(
      "Run `echo $HOME` then:\n```\nls /proc/$$/ns\n```",
    );
  });
});
