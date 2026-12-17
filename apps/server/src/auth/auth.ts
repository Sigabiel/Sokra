import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { passkey } from "@better-auth/passkey";
import { betterAuth, getCurrentAdapter } from "better-auth";
import { getSessionFromCtx } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { admin } from "better-auth/plugins/admin";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import Database from "better-sqlite3";
import { uuidv7 } from "uuidv7";
import { AuthStore } from "./store.ts";

/** Header the server sets to the client's address before Better Auth sees a request (rate limits). */
export const CLIENT_IP_HEADER = "x-sokra-client-ip";

/** Minimum password length, also checked by the web app before it sends a password. */
export const MIN_PASSWORD_LENGTH = 12;

/** Email of the local user until it gets a real one in the setup. Never reaches a mail server. */
export const LOCAL_EMAIL = "local@sokra.invalid";

export interface AuthSettings {
  dataDir: string;
  /** Public address; null when Sokra runs on this device only. */
  publicUrl: URL | null;
}

/**
 * How accounts come into being, decided by Sokra rather than Better Auth: the setup of the local
 * user, and registration by invite code or open registration (see registration.ts).
 */
export interface RegistrationHooks {
  /** Passkey-first registration: whom the new passkey belongs to. Throws if not allowed. */
  passkeyUser(context: string | null | undefined): Promise<{ id: string; name: string; displayName: string }>;
  /** After the passkey is verified: create or update the account; returns its ID. */
  passkeyRegistered(context: string | null | undefined, userId: string): Promise<string>;
  /** Before single sign-on creates an account: an error code if it may not. */
  oauthSignUp(request: Request | undefined, user: { name?: string; email?: string }): string | null;
}

/**
 * The secret that signs session cookies: `BETTER_AUTH_SECRET`, else a random one created on first
 * start in the data folder (readable only by the user).
 */
function authSecret(dataDir: string): string {
  if (process.env.BETTER_AUTH_SECRET) return process.env.BETTER_AUTH_SECRET;
  const file = join(dataDir, "auth-secret");
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  const secret = randomBytes(32).toString("base64url");
  writeFileSync(file, `${secret}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return secret;
}

function authOptions(
  { dataDir, publicUrl }: AuthSettings,
  database: Database.Database,
  store: AuthStore,
  hooks: RegistrationHooks,
) {
  return {
    appName: "Sokra",
    database,
    // Without a public address nobody signs in (see access.ts); the URL only has to be valid.
    baseURL: publicUrl?.origin ?? "http://localhost",
    basePath: "/api/auth",
    secret: authSecret(dataDir),
    trustedOrigins: publicUrl ? [publicUrl.origin] : [],
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: store.passwordEnabled,
      // Accounts are created by Sokra's own registration (registration.ts), never by Better Auth's.
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: 256,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60 * 24,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    account: {
      // Single sign-on never attaches itself to an existing account by email: linking happens only
      // when the signed-in user links it in Settings.
      // Never link by matching email on sign-in; a signed-in user may link any account on purpose,
      // also one with another address (their work Authentik vs. their Sokra email).
      accountLinking: { enabled: true, disableImplicitLinking: true, allowDifferentEmails: true },
    },
    user: {
      validateUserInfo: (
        data: { source: { action: string; method: string }; user: { name?: unknown; email?: unknown } },
        ctx: { request?: Request },
      ) => {
        if (data.source.action !== "create-user" || data.source.method !== "oauth") return;
        const error = hooks.oauthSignUp(ctx?.request, {
          name: typeof data.user.name === "string" ? data.user.name : undefined,
          email: typeof data.user.email === "string" ? data.user.email : undefined,
        });
        return error ? { error } : undefined;
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
        "/reset-password": { window: 60, max: 5 },
      },
    },
    advanced: {
      cookiePrefix: "sokra",
      database: { generateId: () => uuidv7() },
      // Set by the server from the socket or, behind a trusted proxy, from X-Forwarded-For.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    plugins: [
      admin({ defaultRole: "user", adminRoles: ["admin"] }),
      passkey({
        rpName: "Sokra",
        rpID: publicUrl?.hostname ?? "localhost",
        origin: publicUrl?.origin ?? null,
        authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
        registration: {
          // Signed in: the passkey is added to the account. Signed out: only for the setup or a
          // registration, which the context describes and the hooks check.
          requireSession: false,
          resolveUser: ({ context }) => hooks.passkeyUser(context),
          // A signed-in user adds a passkey to their own account; only a new account runs the hooks.
          afterVerification: async ({ ctx, context, user }) =>
            (await getSessionFromCtx(ctx))
              ? undefined
              : { userId: await hooks.passkeyRegistered(context, user.id) },
        },
      }),
      genericOAuth({
        config: store.providers().map((p) => ({
          providerId: p.id,
          discoveryUrl: `${p.issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`,
          clientId: p.clientId,
          clientSecret: p.clientSecret,
          scopes: ["openid", "email", "profile"],
          pkce: true,
        })),
      }),
    ],
  } satisfies Parameters<typeof betterAuth>[0];
}

function createBetterAuth(...args: Parameters<typeof authOptions>) {
  return betterAuth(authOptions(...args));
}

export type SokraAuth = ReturnType<typeof createBetterAuth>;

/**
 * Accounts, sessions and sign-in, in their own database (`auth.db`) next to the workspaces. Better
 * Auth's configuration is fixed when it is created, so a change to the sign-in settings (single
 * sign-on providers, password on or off) builds a new instance on the same database: `rebuild()`.
 */
export class AuthService {
  readonly database: Database.Database;
  readonly store: AuthStore;
  auth!: SokraAuth;

  private constructor(
    private readonly settings: AuthSettings,
    private readonly hooks: RegistrationHooks,
  ) {
    this.database = new Database(join(settings.dataDir, "auth.db"));
    this.store = new AuthStore(this.database);
  }

  /** Opens auth.db, creates or updates its tables, and creates the local user's account. */
  static async open(settings: AuthSettings, localUserId: string, hooks: RegistrationHooks) {
    const service = new AuthService(settings, hooks);
    service.rebuild();
    const { runMigrations } = await getMigrations(service.auth.options);
    await runMigrations();
    const ctx = await service.auth.$context;
    if (!(await ctx.internalAdapter.findUserById(localUserId))) {
      await ctx.adapter.create({
        model: "user",
        data: {
          id: localUserId,
          name: "",
          email: LOCAL_EMAIL,
          emailVerified: false,
          role: "admin",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        forceAllowId: true,
      });
    }
    return service;
  }

  rebuild() {
    this.auth = createBetterAuth(this.settings, this.database, this.store, this.hooks);
  }

  context() {
    return this.auth.$context;
  }

  /** How a user can sign in: password, passkeys, single sign-on providers. */
  async methods(userId: string): Promise<{ password: boolean; passkeys: number; providers: string[] }> {
    const ctx = await this.context();
    const accounts = await ctx.internalAdapter.findAccounts(userId);
    // Inside a Better Auth transaction (passkey registration) only its own adapter may query:
    // SQLite has one connection, and another query would wait for it forever.
    const passkeys = await (await getCurrentAdapter(ctx.adapter)).count({
      model: "passkey",
      where: [{ field: "userId", value: userId }],
    });
    return {
      password: accounts.some((a) => a.providerId === "credential" && !!a.password),
      passkeys,
      providers: accounts.filter((a) => a.providerId !== "credential").map((a) => a.providerId),
    };
  }

  /** Whether the user can sign in at all. */
  async canSignIn(userId: string): Promise<boolean> {
    const m = await this.methods(userId);
    return m.password || m.passkeys > 0 || m.providers.length > 0;
  }
}
