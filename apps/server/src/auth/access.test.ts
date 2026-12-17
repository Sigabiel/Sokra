import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuthState, ModuleSummary } from "@sokra/shared";
import { describe, expect, it } from "vitest";
import { PriceCatalog } from "../ai/catalog.ts";
import { createServer } from "../app.ts";
import { localUserId, workspaceDir } from "../layout.ts";
import { Workspaces } from "../workspaces.ts";
import { type Access, SetupCode } from "./access.ts";
import { openAuth } from "./auth.ts";

const PUBLIC = new URL("https://sokra.example.org");
let clients = 0;
/** Sign-in rate limits count per client address and per process: every test is its own client. */
const JSON_HEADERS = {
  "content-type": "application/json",
  host: PUBLIC.host,
  origin: PUBLIC.origin,
  get "x-forwarded-for"() {
    return `203.0.113.${clients}`;
  },
};

/** A whole server on a fresh data folder, local or online, as index.ts builds it. */
async function server(publicUrl: URL | null) {
  const dataDir = mkdtempSync(join(tmpdir(), "sokra-access-"));
  const localUser = localUserId(dataDir);
  const auth = await openAuth({ dataDir, publicUrl }, localUser);
  const prices = new PriceCatalog(dataDir, () => Promise.reject(new Error("offline in tests")));
  const workspaces = new Workspaces({ dataDir, deviceId: "test-device", prices });
  const codes: string[] = [];
  const access: Access = { auth, publicUrl, localUserId: localUser, workspaces };
  if (publicUrl)
    access.setup = new SetupCode(publicUrl, (line) => {
      const code = /setup code (\S+);/.exec(line)?.[1];
      if (code) codes.push(code);
    });
  const app = createServer(access, { trustProxy: true });
  clients++;
  return { app, auth, dataDir, localUser, code: () => codes.at(-1) ?? "" };
}

const createModule = (name: string) => ({
  method: "POST",
  headers: JSON_HEADERS,
  body: JSON.stringify({ name, semester: null, examDate: null }),
});

describe("local mode", () => {
  it("needs no sign-in and uses the local user's workspace", async () => {
    const { app, localUser } = await server(null);
    const state = (await (await app.request("/api/auth-state")).json()) as AuthState;
    expect(state).toMatchObject({
      mode: "local",
      setupRequired: false,
      user: { id: localUser, role: "admin" },
    });
    expect((await app.request("/api/modules")).status).toBe(200);
  });

  it("offers no sign-in endpoints", async () => {
    const { app } = await server(null);
    const res = await app.request("/api/auth/sign-in/email", createModule("x"));
    expect(res.status).toBe(403); // foreign host: the local server only answers localhost
    const local = await app.request("/api/auth/get-session");
    expect(local.status).toBe(404);
  });

  it("renames the local user", async () => {
    const { app } = await server(null);
    const res = await app.request("/api/account", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Ben" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: "Ben", email: null });
  });
});

describe("online mode", () => {
  it("asks for sign-in and accepts the public host", async () => {
    const { app } = await server(PUBLIC);
    expect((await app.request("/api/modules", { headers: { host: PUBLIC.host } })).status).toBe(401);
    expect((await app.request("/api/modules", { headers: { host: "evil.example" } })).status).toBe(403);
    const state = (await (
      await app.request("/api/auth-state", { headers: { host: PUBLIC.host } })
    ).json()) as AuthState;
    expect(state).toMatchObject({
      mode: "online",
      publicUrl: PUBLIC.origin,
      user: null,
      setupRequired: true,
    });
  });

  it("sets up the local user as admin with the code from the log, then signs in", async () => {
    const { app, code, localUser } = await server(PUBLIC);
    const input = { code: code(), name: "Ben", email: "Ben@Example.org", password: "correct horse battery" };

    const wrong = await app.request("/api/account/setup", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ ...input, code: "AAAA-AAAA" }),
    });
    expect(wrong.status).toBe(403);

    const res = await app.request("/api/account/setup", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify(input),
    });
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(cookie).toMatch(/^__Secure-sokra\.session_token=/);

    const headers = { ...JSON_HEADERS, cookie };
    const state = (await (await app.request("/api/auth-state", { headers })).json()) as AuthState;
    expect(state).toMatchObject({
      setupRequired: false,
      user: { id: localUser, name: "Ben", email: "ben@example.org", role: "admin", hasPassword: true },
    });
    expect((await app.request("/api/modules", { headers })).status).toBe(200);

    // The setup is over: a second attempt with the same code changes nothing.
    const again = await app.request("/api/account/setup", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ ...input, email: "mallory@example.org" }),
    });
    expect(again.status).toBe(409);
  });

  it("signs in with email and password and refuses a wrong password", async () => {
    const { app, code } = await server(PUBLIC);
    const password = "correct horse battery";
    await app.request("/api/account/setup", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ code: code(), name: "Ben", email: "ben@example.org", password }),
    });
    const signIn = (pw: string) =>
      app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ email: "ben@example.org", password: pw }),
      });
    expect((await signIn("wrong password here")).status).toBe(401);
    const ok = await signIn(password);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toContain("sokra.session_token");
  });

  it("keeps every user's data in their own workspace", async () => {
    const { app, auth, code } = await server(PUBLIC);
    const setup = await app.request("/api/account/setup", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({
        code: code(),
        name: "Ben",
        email: "ben@example.org",
        password: "correct horse battery",
      }),
    });
    const ben = { ...JSON_HEADERS, cookie: setup.headers.get("set-cookie")?.split(";")[0] ?? "" };

    // A second account, as invitations will create them later.
    const ctx = await auth.$context;
    const lena = await ctx.internalAdapter.createUser(
      {
        email: "lena@example.org",
        name: "Lena",
        emailVerified: false,
      },
      { method: "admin" },
    );
    await ctx.internalAdapter.linkAccount({
      userId: lena.id,
      providerId: "credential",
      accountId: lena.id,
      password: await ctx.password.hash("another long password"),
    });
    const signIn = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ email: "lena@example.org", password: "another long password" }),
    });
    expect(signIn.status, await signIn.clone().text()).toBe(200);
    const lenaHeaders = { ...JSON_HEADERS, cookie: signIn.headers.get("set-cookie")?.split(";")[0] ?? "" };

    expect(
      (await app.request("/api/modules", { ...createModule("Ben's module"), headers: ben })).status,
    ).toBe(201);
    const lenaModules = (await (
      await app.request("/api/modules", { headers: lenaHeaders })
    ).json()) as ModuleSummary[];
    expect(lenaModules.map((m) => m.name)).not.toContain("Ben's module");
    const benModules = (await (
      await app.request("/api/modules", { headers: ben })
    ).json()) as ModuleSummary[];
    expect(benModules.map((m) => m.name)).toContain("Ben's module");
  });
});

describe("local user", () => {
  it("takes over learning data from before workspaces", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "sokra-legacy-"));
    writeFileSync(join(dataDir, "sokra.db"), "old database");
    writeFileSync(join(dataDir, "secrets.json"), "{}");
    mkdirSync(join(dataDir, "blobs", "ab"), { recursive: true });
    const id = localUserId(dataDir);
    const dir = workspaceDir(dataDir, id);
    expect(existsSync(join(dir, "sokra.db"))).toBe(true);
    expect(existsSync(join(dir, "secrets.json"))).toBe(true);
    expect(existsSync(join(dir, "blobs", "ab"))).toBe(true);
    expect(existsSync(join(dataDir, "sokra.db"))).toBe(false);
    expect(localUserId(dataDir)).toBe(id);
  });
});
