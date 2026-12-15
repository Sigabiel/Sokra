import { describe, expect, it, vi } from "vitest";
import { compareVersions, installKind, UpdateChecker } from "./updates.ts";

const release = (tag: string) =>
  vi.fn(async () =>
    Response.json({ tag_name: tag, html_url: `https://github.com/Sigabiel/Sokra/releases/tag/${tag}` }),
  );

describe("compareVersions", () => {
  it("compares numerically, part by part", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("v1.2.0", "1.2.0")).toBe(0);
    expect(compareVersions("1.2", "1.2.1")).toBeLessThan(0);
  });
});

describe("installKind", () => {
  it("is dev unless the launcher or the image says otherwise", () => {
    expect(installKind({})).toBe("dev");
    expect(installKind({ SOKRA_INSTALL: "docker" })).toBe("docker");
    expect(installKind({ SOKRA_INSTALL: "x" })).toBe("dev");
  });
});

describe("UpdateChecker", () => {
  it("reports a newer release with its notes", async () => {
    const status = await new UpdateChecker("0.1.0", "script", true, release("v0.2.0")).status();
    expect(status).toEqual({
      current: "0.1.0",
      latest: "0.2.0",
      available: true,
      url: "https://github.com/Sigabiel/Sokra/releases/tag/v0.2.0",
      install: "script",
    });
  });

  it("reports nothing when the running version is the latest", async () => {
    expect((await new UpdateChecker("0.2.0", "docker", true, release("v0.2.0")).status()).available).toBe(
      false,
    );
  });

  it("asks GitHub at most every six hours", async () => {
    const fetchFn = release("v0.2.0");
    const checker = new UpdateChecker("0.1.0", "script", true, fetchFn);
    await checker.status();
    await checker.status();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("does not ask when disabled, and survives errors", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("offline");
    });
    expect((await new UpdateChecker("0.1.0", "dev", false, fetchFn).status()).latest).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
    expect((await new UpdateChecker("0.1.0", "script", true, fetchFn).status()).available).toBe(false);
  });
});
