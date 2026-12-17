import { randomInt, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import {
  type AccountDto,
  type AccountUpdate,
  API_PREFIX,
  type AuthState,
  type SetupInput,
} from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { CLIENT_IP_HEADER, canSignIn, LOCAL_EMAIL, MIN_PASSWORD_LENGTH, type SokraAuth } from "./auth.ts";

/**
 * Who may use the server, and whose workspace a request goes to.
 *
 * - Local mode (no public address): no sign-in; every request belongs to the local user. The host
 *   guard keeps the server to this device.
 * - Online mode (public address set): every request needs a session from Better Auth, except health,
 *   the sign-in state and the sign-in endpoints themselves.
 */
export interface Access {
  /** Accounts and sessions; null only in tests that run a single workspace without accounts. */
  auth: SokraAuth | null;
  publicUrl: URL | null;
  localUserId: string;
  workspaces: { get(userId: string): Promise<{ api: Hono }> };
  /** The one-time code that guards the setup in online mode. */
  setup?: SetupCode;
}

/** The user a request belongs to, or null when nobody is signed in. */
export async function currentUser(access: Access, headers: Headers): Promise<{ id: string } | null> {
  if (!access.publicUrl) return { id: access.localUserId };
  if (!access.auth) return null;
  const session = await access.auth.api.getSession({ headers });
  return session ? { id: session.user.id } : null;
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
function withClientIp(request: Request, ip: string | null, url = request.url, body?: string): Request {
  const headers = new Headers(request.headers);
  headers.delete(CLIENT_IP_HEADER);
  if (ip) headers.set(CLIENT_IP_HEADER, ip);
  return new Request(url, {
    method: request.method,
    headers,
    body: body ?? (request.method === "GET" || request.method === "HEAD" ? undefined : request.body),
    // Node's fetch needs this to pass a request body stream on.
    duplex: "half",
  } as RequestInit);
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * A one-time code for the setup in online mode. Whoever reaches the public address first could
 * otherwise claim the local user and all its learning data; the code is only in the server log, so
 * the setup proves the person runs this server. A new code replaces it after 10 wrong tries.
 */
export class SetupCode {
  private code = "";
  private failures = 0;

  constructor(
    private readonly publicUrl: URL,
    private readonly log: (line: string) => void = console.log,
  ) {
    this.renew();
  }

  private renew() {
    const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    this.code = `${part()}-${part()}`;
    this.failures = 0;
    this.log(`Set up sign-in for Sokra: ${new URL(`/?setup=${this.code}`, this.publicUrl)}`);
    this.log(`  (setup code ${this.code}; only valid until someone signs in)`);
  }

  check(input: string): boolean {
    const a = Buffer.from(input.trim().toUpperCase());
    const b = Buffer.from(this.code);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
    if (++this.failures >= 10) this.renew();
    return false;
  }
}

const setupSchema = z.object({
  code: z.string().min(1).max(32),
  name: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(256),
});

const accountSchema = z.object({ name: z.string().trim().min(1).max(100) });

async function accountOf(auth: SokraAuth | null, userId: string): Promise<AccountDto> {
  if (!auth) return { id: userId, name: "", email: null, role: "admin", hasPassword: false };
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.findUserById(userId);
  if (!user) throw new Error(`User ${userId} not found`);
  return {
    id: user.id,
    name: user.name,
    email: user.email === LOCAL_EMAIL ? null : user.email,
    role: (user as { role?: string }).role === "admin" ? "admin" : "user",
    hasPassword: await canSignIn(auth, userId),
  };
}

/**
 * Sign-in state, the account of the current user, the setup, and Better Auth's own endpoints under
 * /api/auth (sign in, sign out, change password). These work without a session.
 */
export function accountRoutes(access: Access, ipOf: (c: Context) => string | null) {
  const { auth, publicUrl, localUserId } = access;

  const setupRequired = async () => !!publicUrl && !!auth && !(await canSignIn(auth, localUserId));

  return new Hono()
    .get("/auth-state", async (c) => {
      const user = await currentUser(access, c.req.raw.headers);
      return c.json<AuthState>({
        mode: publicUrl ? "online" : "local",
        publicUrl: publicUrl?.origin ?? null,
        user: user ? await accountOf(auth, user.id) : null,
        setupRequired: await setupRequired(),
        minPasswordLength: MIN_PASSWORD_LENGTH,
      });
    })
    .patch("/account", async (c) => {
      const user = await currentUser(access, c.req.raw.headers);
      if (!user || !auth) return c.json({ error: "unauthorized" }, 401);
      const parsed = accountSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
      const body: AccountUpdate = parsed.data;
      const ctx = await auth.$context;
      await ctx.internalAdapter.updateUser(user.id, { name: body.name });
      return c.json(await accountOf(auth, user.id));
    })
    .post("/account/setup", async (c) => {
      if (!auth || !publicUrl || !access.setup || !(await setupRequired()))
        return c.json({ error: "setup_done" }, 409);
      const parsed = setupSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
      const input: SetupInput = parsed.data;
      if (!access.setup.check(input.code)) return c.json({ error: "invalid_code" }, 403);

      const ctx = await auth.$context;
      const email = input.email.toLowerCase();
      const taken = await ctx.internalAdapter.findUserByEmail(email);
      if (taken && taken.user.id !== localUserId) return c.json({ error: "email_taken" }, 409);
      await ctx.internalAdapter.updateUser(localUserId, { name: input.name, email });
      await ctx.internalAdapter.linkAccount({
        userId: localUserId,
        providerId: "credential",
        accountId: localUserId,
        password: await ctx.password.hash(input.password),
      });
      // Sign in right away, through Better Auth so the session cookie is set as for any sign-in.
      return auth.handler(
        withClientIp(
          c.req.raw,
          ipOf(c),
          new URL(`${API_PREFIX}/auth/sign-in/email`, c.req.url).toString(),
          JSON.stringify({ email, password: input.password, rememberMe: true }),
        ),
      );
    })
    .on(["GET", "POST"], ["/auth/*"], async (c): Promise<Response> => {
      // No sign-in without a public address: nothing to sign in to.
      if (!auth || !publicUrl) return c.json({ error: "not_found" }, 404);
      return await auth.handler(withClientIp(c.req.raw, ipOf(c)));
    });
}
