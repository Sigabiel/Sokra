import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AdminUserDto, AuthState, InviteDto, ModuleSummary, ResetLink } from "@sokra/shared";
import { describe, expect, it } from "vitest";
import { PriceCatalog } from "../ai/catalog.ts";
import { createServer } from "../app.ts";
import { localUserId, workspaceDir } from "../layout.ts";
import { Workspaces } from "../workspaces.ts";
import type { Access } from "./access.ts";
import { AuthService } from "./auth.ts";
import { Registrations, SetupCode } from "./registration.ts";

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
  const registrations = new Registrations(publicUrl, localUser);
  const service = await AuthService.open({ dataDir, publicUrl }, localUser, registrations);
  registrations.service = service;
  const auth = service.auth;
  const prices = new PriceCatalog(dataDir, () => Promise.reject(new Error("offline in tests")));
  const workspaces = new Workspaces({ dataDir, deviceId: "test-device", prices });
  const codes: string[] = [];
  const access: Access = { service, registrations, publicUrl, localUserId: localUser, workspaces };
  if (publicUrl)
    registrations.setup = new SetupCode(publicUrl, (line) => {
      const code = /setup code (\S+);/.exec(line)?.[1];
      if (code) codes.push(code);
    });
  const app = createServer(access, { trustProxy: true });
  clients++;
  return { app, auth, service, registrations, dataDir, localUser, code: () => codes.at(-1) ?? "" };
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
});

/** Online server with Ben set up as admin; returns helpers to act as him and to register others. */
async function withAdmin() {
  const env = await server(PUBLIC);
  const setup = await env.app.request("/api/account/setup", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({
      code: env.code(),
      name: "Ben",
      email: "ben@example.org",
      password: "correct horse battery",
    }),
  });
  const ben = { ...JSON_HEADERS, cookie: cookieOf(setup) };
  const as =
    (headers: Record<string, string>) =>
    (path: string, method = "GET", body?: unknown) =>
      env.app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const register = (input: { code?: string; name: string; email: string; password?: string }) =>
    env.app.request("/api/account/register", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ code: "", password: "another long password", ...input }),
    });
  return { ...env, ben, asBen: as(ben), as, register };
}

const cookieOf = (res: Response) => res.headers.get("set-cookie")?.split(";")[0] ?? "";

describe("registration", () => {
  it("needs a valid invite code by default, and counts its uses", async () => {
    const { asBen, register } = await withAdmin();
    expect((await register({ name: "Lena", email: "lena@example.org" })).status).toBe(403);

    const invite = (await (
      await asBen("/api/admin/invites", "POST", { note: "Lena", maxUses: 1, days: 7 })
    ).json()) as InviteDto;
    expect(invite.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const res = await register({ code: invite.code.toLowerCase(), name: "Lena", email: "lena@example.org" });
    expect(res.status).toBe(200);
    expect(cookieOf(res)).toMatch(/session_token/);

    const again = await register({ code: invite.code, name: "Mallory", email: "mallory@example.org" });
    expect(again.status).toBe(403);
    const invites = (await (await asBen("/api/admin/invites")).json()) as InviteDto[];
    expect(invites[0]).toMatchObject({ uses: 1, usedBy: "Lena", status: "used" });
  });

  it("follows the registration mode: open, then closed", async () => {
    const { asBen, register } = await withAdmin();
    expect((await asBen("/api/admin/sign-in", "PUT", { registration: "open" })).status).toBe(204);
    expect((await register({ name: "Lena", email: "lena@example.org" })).status).toBe(200);
    expect((await register({ name: "Lena 2", email: "LENA@example.org" })).status).toBe(409);
    await asBen("/api/admin/sign-in", "PUT", { registration: "closed" });
    expect((await register({ name: "Jonas", email: "jonas@example.org" })).status).toBe(403);
  });

  it("keeps every user's data in their own workspace", async () => {
    const { app, ben, asBen, register } = await withAdmin();
    await asBen("/api/admin/sign-in", "PUT", { registration: "open" });
    const lena = {
      ...JSON_HEADERS,
      cookie: cookieOf(await register({ name: "Lena", email: "lena@example.org" })),
    };

    expect(
      (await app.request("/api/modules", { ...createModule("Ben's module"), headers: ben })).status,
    ).toBe(201);
    const lenaModules = (await (
      await app.request("/api/modules", { headers: lena })
    ).json()) as ModuleSummary[];
    expect(lenaModules.map((m) => m.name)).not.toContain("Ben's module");
    const benModules = (await (
      await app.request("/api/modules", { headers: ben })
    ).json()) as ModuleSummary[];
    expect(benModules.map((m) => m.name)).toContain("Ben's module");
  });
});

describe("admin", () => {
  it("is for admins only", async () => {
    const { as, asBen, register } = await withAdmin();
    await asBen("/api/admin/sign-in", "PUT", { registration: "open" });
    const lena = as({
      ...JSON_HEADERS,
      cookie: cookieOf(await register({ name: "Lena", email: "lena@example.org" })),
    });
    expect((await lena("/api/admin/users")).status).toBe(403);
    const users = (await (await asBen("/api/admin/users")).json()) as AdminUserDto[];
    expect(users.map((u) => [u.name, u.role, u.methods])).toEqual([
      ["Ben", "admin", ["password"]],
      ["Lena", "user", ["password"]],
    ]);
  });

  it("never leaves Sokra without an admin, and never acts on oneself", async () => {
    const { asBen, localUser } = await withAdmin();
    expect((await asBen(`/api/admin/users/${localUser}`, "PATCH", { role: "user" })).status).toBe(409);
    expect((await asBen(`/api/admin/users/${localUser}`, "DELETE")).status).toBe(409);
    expect((await asBen("/api/admin/sign-in", "PUT", { passwordEnabled: false })).status).toBe(409);
  });

  it("disables, deletes and resets users", async () => {
    const { app, as, asBen, register, dataDir } = await withAdmin();
    await asBen("/api/admin/sign-in", "PUT", { registration: "open" });
    const res = await register({ name: "Lena", email: "lena@example.org" });
    const lena = as({ ...JSON_HEADERS, cookie: cookieOf(res) });
    const users = (await (await asBen("/api/admin/users")).json()) as AdminUserDto[];
    const lenaId = users.find((u) => u.name === "Lena")?.id ?? "";
    expect((await lena("/api/modules")).status).toBe(200);
    expect(existsSync(workspaceDir(dataDir, lenaId))).toBe(true);

    // Reset link: sets a new password, which then works.
    const link = (await (await asBen(`/api/admin/users/${lenaId}/reset-link`, "POST")).json()) as ResetLink;
    const token = new URL(link.url).searchParams.get("reset");
    const reset = await app.request("/api/auth/reset-password", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ token, newPassword: "a brand new password" }),
    });
    expect(reset.status).toBe(200);
    const signIn = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ email: "lena@example.org", password: "a brand new password" }),
    });
    expect(signIn.status).toBe(200);
    const lenaAgain = as({ ...JSON_HEADERS, cookie: cookieOf(signIn) });

    // Disabled: signed out everywhere.
    expect((await asBen(`/api/admin/users/${lenaId}`, "PATCH", { disabled: true })).status).toBe(204);
    expect((await lenaAgain("/api/modules")).status).toBe(401);
    expect((await lena("/api/modules")).status).toBe(401);

    // Deleted: account gone, workspace moved aside.
    expect((await asBen(`/api/admin/users/${lenaId}`, "DELETE")).status).toBe(204);
    expect(existsSync(workspaceDir(dataDir, lenaId))).toBe(false);
    const after = (await (await asBen("/api/admin/users")).json()) as AdminUserDto[];
    expect(after.map((u) => u.name)).toEqual(["Ben"]);
  });

  it("checks single sign-on providers before saving them", async () => {
    const { asBen } = await withAdmin();
    const provider = { label: "Test", issuer: "http://127.0.0.1:9/", clientId: "sokra", clientSecret: "s" };
    expect((await asBen("/api/admin/providers/Bad Id", "PUT", provider)).status).toBe(400);
    const res = await asBen("/api/admin/providers/test", "PUT", provider);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "discovery_failed" });
  });
});

describe("registration rules for passkeys and single sign-on", () => {
  it("lets a passkey set up the local user only with the setup code", async () => {
    const { registrations, code, localUser } = await server(PUBLIC);
    const context = (c: string) =>
      JSON.stringify({ kind: "setup", code: c, name: "Ben", email: "ben@example.org" });
    await expect(registrations.passkeyUser(context("AAAA-AAAA"))).rejects.toThrow();
    await expect(registrations.passkeyUser(context(code()))).resolves.toMatchObject({ id: localUser });
  });

  it("lets single sign-on create accounts only as registration allows", async () => {
    const { registrations, service } = await withAdmin();
    const request = (cookie?: string) =>
      new Request("https://sokra.example.org/api/auth/oauth2/callback/test", {
        headers: cookie ? { cookie } : {},
      });
    expect(registrations.oauthSignUp(request(), { name: "Lena" })).toBe("invite_required");
    const invite = service.store.createInvite({
      note: "",
      maxUses: 1,
      expiresAt: new Date(Date.now() + 60_000),
      createdBy: "x",
    });
    expect(registrations.oauthSignUp(request(`sokra.invite=${invite.code}`), { name: "Lena" })).toBeNull();
    expect(registrations.oauthSignUp(request(`sokra.invite=${invite.code}`), { name: "Mallory" })).toBe(
      "invite_required",
    );
    service.store.registration = "open";
    expect(registrations.oauthSignUp(request(), { name: "Jonas" })).toBeNull();
    service.store.registration = "closed";
    expect(registrations.oauthSignUp(request(), { name: "Jonas" })).toBe("registration_closed");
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
