import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveHost, trustsProxy } from "./config.ts";

const publicUrl = new URL("https://sokra.example.org");
let dataDir: string;
const write = (config: object) => writeFileSync(join(dataDir, "config.json"), JSON.stringify(config));

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "sokra-config-"));
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

describe("resolveHost", () => {
  it("listens on this device only by default, with a public address too", () => {
    expect(resolveHost(dataDir, null, {})).toBe("127.0.0.1");
    expect(resolveHost(dataDir, publicUrl, {})).toBe("127.0.0.1");
  });

  it("opens the configured host only when sign-in is on", () => {
    write({ host: "0.0.0.0" });
    expect(resolveHost(dataDir, publicUrl, {})).toBe("0.0.0.0");
    expect(resolveHost(dataDir, null, {})).toBe("127.0.0.1");
  });

  it("lets SOKRA_HOST win, without a public address too (Docker)", () => {
    write({ host: "192.168.1.12" });
    expect(resolveHost(dataDir, publicUrl, { SOKRA_HOST: "0.0.0.0" })).toBe("0.0.0.0");
    expect(resolveHost(dataDir, null, { SOKRA_HOST: "0.0.0.0" })).toBe("0.0.0.0");
  });

  it("rejects a host that is not an IP address", () => {
    write({ host: "sokra.example.org" });
    expect(() => resolveHost(dataDir, publicUrl, {})).toThrow(/not an IP address/);
  });
});

describe("trustsProxy", () => {
  it("reads the config file, and SOKRA_TRUST_PROXY wins in both directions", () => {
    expect(trustsProxy(dataDir, {})).toBe(false);
    expect(trustsProxy(dataDir, { SOKRA_TRUST_PROXY: "1" })).toBe(true);
    write({ trustProxy: true });
    expect(trustsProxy(dataDir, {})).toBe(true);
    expect(trustsProxy(dataDir, { SOKRA_TRUST_PROXY: "0" })).toBe(false);
  });
});
