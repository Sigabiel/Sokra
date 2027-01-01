import { describe, expect, it } from "vitest";
import { parseCommand } from "./ChatPanel.tsx";

describe("parseCommand", () => {
  it("reads a known command and its text", () => {
    expect(parseCommand("/btw what is nabla?")).toEqual({ command: "btw", rest: "what is nabla?" });
    expect(parseCommand("/compact")).toEqual({ command: "compact", rest: "" });
    expect(parseCommand("/fork")).toEqual({ command: "fork", rest: "" });
    expect(parseCommand("  /BTW\nmulti\nline ")).toEqual({ command: "btw", rest: "multi\nline" });
  });

  it("treats anything else as a normal message", () => {
    expect(parseCommand("/unknown thing")).toBeNull();
    expect(parseCommand("a /btw in the middle")).toBeNull();
    expect(parseCommand("/btwx")).toBeNull();
  });
});
