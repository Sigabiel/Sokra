import { describe, expect, it } from "vitest";
import { fillInTurn } from "./SessionDetails.tsx";

describe("fillInTurn", () => {
  const parts = { material: 100, state: 0, talk: 50, rules: 20 };

  it("fills one part after the other", () => {
    expect(fillInTurn(parts, 0)).toEqual({ material: 0, state: 0, talk: 0, rules: 0 });
    expect(fillInTurn(parts, 120)).toEqual({ material: 100, state: 0, talk: 20, rules: 0 });
    expect(fillInTurn(parts, 170)).toEqual(parts);
  });
});
