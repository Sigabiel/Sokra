import type { IncomingMessage } from "node:http";
import { type AccountDto, API_PREFIX, type AuthState } from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { adminRoutes } from "./admin.ts";
import { type AuthService, CLIENT_IP_HEADER, LOCAL_EMAIL, MIN_PASSWORD_LENGTH } from "./auth.ts";
import { INVITE_COOKIE, passwordSchema, RegistrationError, type Registrations } from "./registration.ts";

/**
 * Who may use the server, and whose workspace a request goes to.
 *
 * - Local mode (no public address): no sign-in; every request belongs to the local user. The host
 *   guard keeps the server to this device.
 * - Online mode (public address set): every request needs a session from Better Auth, except health,
 *   the sign-in state and the sign-in and registration endpoints themselves.
 */
export interface Access {
  /** Accounts and sessions; null only in tests that run a single workspace without accounts. */
  service: AuthService | null;
  registrations?: Registrations;
  publicUrl: URL | null;
  localUserId: string;
  workspaces: { get(userId: string): Promise<{ api: Hono }>; remove?(userId: string): Promise<void> };
}

/** The user a request belongs to, or null when nobody is signed in. */
export async function currentUser(
  access: Access,
  headers: Headers,
): Promise<{ id: string; role: string } | null> {
  if (!access.publicUrl) return { id: access.localUserId, role: "admin" };
  if (!access.service) return null;
  const session = await access.service.auth.api.getSession({ headers });
  if (!session) return null;
  return { id: session.user.id, role: (session.user as { role?: string }).role ?? "user" };
}

/**
 * The client's address, for rate limits: from the socket, or behind a trusted reverse proxy from
 * the last entry of X-Forwarded-For (the one the proxy added).
 */
export function clientIp(c: Context, trustProxy: boolean): string | null {
  if (trustProxy) {
    const forwarded = c.req.header("x-forwarded-for");
    const last = forwarded?.split(",").at(-1)?.trim();
    if (last) return last;
  }
  return (c.env as { incoming?: IncomingMessage } | undefined)?.incoming?.socket.remoteAddress ?? null;
}

/** The request with the client address header set by us (never trusted from the client). */
export function withClientIp(request: Request, ip: string | null, url = request.url, body?: string): Request {
  const headers = new Headers(request.headers);
  headers.delete(CLIENT_IP_HEADER);
  if (ip) headers.set(CLIENT_IP_HEADER, ip);
  if (body !== undefined) headers.set("content-type", "application/json");
  return new Request(url, {
    method: body !== undefined ? "POST" : request.method,
    headers,
    body: body ?? (request.method === "GET" || request.method === "HEAD" ? undefined : request.body),
    // Node's fetch needs this to pass a request body stream on.
    duplex: "half",
  } as RequestInit);
}

const setupSchema = z.object({
  code: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  password: passwordSchema,
});

const accountSchema = z.object({ name: z.string().trim().min(1).max(100) });

export async function accountOf(service: AuthService | null, userId: string): Promise<AccountDto> {
  if (!service) return { id: userId, name: "", email: null, role: "admin", hasPassword: false };
  const ctx = await service.context();
  const user = await ctx.internalAdapter.findUserById(userId);
  if (!user) throw new Error(`User ${userId} not found`);
  return {
    id: user.id,
    name: user.name,
    email: user.email === LOCAL_EMAIL ? null : user.email,
    role: (user as { role?: string }).role === "admin" ? "admin" : "user",
    hasPassword: (await service.methods(userId)).password,
  };
}

function registrationError(c: Context, error: unknown) {
  if (error instanceof RegistrationError) return c.json({ error: error.code }, error.status);
  throw error;
}

/**
 * Sign-in state, the account of the current user, setup and registration, admin routes, and Better
 * Auth's own endpoints under /api/auth (sign in and out, passwords, passkeys, single sign-on).
 */
export function accountRoutes(access: Access, ipOf: (c: Context) => string | null) {
  const { publicUrl } = access;
  const service = () => access.service;

  /** Signs in through Better Auth, so the session cookie is set as for any sign-in. */
  const signIn = (c: Context, email: string, password: string) =>
    (service() as AuthService).auth.handler(
      withClientIp(
        c.req.raw,
        ipOf(c),
        new URL(`${API_PREFIX}/auth/sign-in/email`, c.req.url).toString(),
        JSON.stringify({ email, password, rememberMe: true }),
      ),
    );

  /** Refuses to remove the last way a user can sign in. */
  const keepOneMethod = async (c: Context) => {
    const s = service();
    const user = await currentUser(access, c.req.raw.headers);
    if (!s || !user) return c.json({ error: "unauthorized" }, 401);
    const m = await s.methods(user.id);
    const total = (m.password && s.store.passwordEnabled ? 1 : 0) + m.passkeys + m.providers.length;
    if (total <= 1) return c.json({ error: "last_sign_in_method" }, 409);
    return null;
  };

  const forward = async (c: Context): Promise<Response> => {
    const s = service();
    // No sign-in without a public address: nothing to sign in to.
    if (!s || !publicUrl) return c.json({ error: "not_found" }, 404);
    return await s.auth.handler(withClientIp(c.req.raw, ipOf(c)));
  };

  return (
    new Hono()
      .get("/auth-state", async (c) => {
        const s = service();
        const user = await currentUser(access, c.req.raw.headers);
        return c.json<AuthState>({
          mode: publicUrl ? "online" : "local",
          publicUrl: publicUrl?.origin ?? null,
          user: user ? await accountOf(s, user.id) : null,
          setupRequired: (await access.registrations?.setupRequired()) ?? false,
          minPasswordLength: MIN_PASSWORD_LENGTH,
          registration: s?.store.registration ?? "closed",
          passwordEnabled: s?.store.passwordEnabled ?? true,
          providers: s?.store.providers().map((p) => ({ id: p.id, label: p.label })) ?? [],
        });
      })
      .patch("/account", async (c) => {
        const s = service();
        const user = await currentUser(access, c.req.raw.headers);
        if (!user || !s) return c.json({ error: "unauthorized" }, 401);
        const parsed = accountSchema.safeParse(await c.req.json().catch(() => null));
        if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
        const ctx = await s.context();
        await ctx.internalAdapter.updateUser(user.id, { name: parsed.data.name });
        return c.json(await accountOf(s, user.id));
      })
      .post("/account/setup", async (c) => {
        const registrations = access.registrations;
        if (!registrations) return c.json({ error: "setup_done" }, 409);
        const parsed = setupSchema.safeParse(await c.req.json().catch(() => null));
        if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
        try {
          const { email } = await registrations.withPassword("setup", parsed.data);
          return signIn(c, email, parsed.data.password);
        } catch (error) {
          return registrationError(c, error);
        }
      })
      .post("/account/register", async (c) => {
        const registrations = access.registrations;
        if (!registrations) return c.json({ error: "registration_closed" }, 403);
        const parsed = setupSchema
          .extend({ code: z.string().max(64) })
          .safeParse(await c.req.json().catch(() => null));
        if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
        try {
          const { email } = await registrations.withPassword("register", parsed.data);
          return signIn(c, email, parsed.data.password);
        } catch (error) {
          return registrationError(c, error);
        }
      })
      // Before single sign-on creates an account: check the invite code and carry it through the
      // provider's round trip in a short-lived cookie (see Registrations.oauthSignUp).
      .post("/account/invite", async (c) => {
        const s = service();
        if (!s || !publicUrl) return c.json({ error: "not_online" }, 409);
        const parsed = z.object({ code: z.string().max(64) }).safeParse(await c.req.json().catch(() => null));
        if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
        const mode = s.store.registration;
        if (mode === "closed") return c.json({ error: "registration_closed" }, 403);
        if (mode === "invite" && !s.store.usable(parsed.data.code))
          return c.json({ error: "invalid_invite" }, 403);
        const secure = publicUrl.protocol === "https:" ? "; Secure" : "";
        const code = encodeURIComponent(parsed.data.code.trim().toUpperCase());
        c.header(
          "set-cookie",
          `${INVITE_COOKIE}=${code}; Path=${API_PREFIX}/auth; Max-Age=900; HttpOnly; SameSite=Lax${secure}`,
        );
        return c.body(null, 204);
      })
      .route("/admin", adminRoutes(access))
      .post("/auth/passkey/delete-passkey", async (c) => (await keepOneMethod(c)) ?? forward(c))
      .post("/auth/unlink-account", async (c) => (await keepOneMethod(c)) ?? forward(c))
      .on(["GET", "POST"], ["/auth/*"], forward)
  );
}
