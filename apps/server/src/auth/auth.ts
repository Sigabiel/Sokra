import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { admin } from "better-auth/plugins/admin";
import Database from "better-sqlite3";
import { uuidv7 } from "uuidv7";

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

function authOptions({ dataDir, publicUrl }: AuthSettings) {
  return {
    appName: "Sokra",
    database: new Database(join(dataDir, "auth.db")),
    // Without a public address nobody signs in (see access.ts); the URL only has to be valid.
    baseURL: publicUrl?.origin ?? "http://localhost",
    basePath: "/api/auth",
    secret: authSecret(dataDir),
    trustedOrigins: publicUrl ? [publicUrl.origin] : [],
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      // Accounts are created by the setup (and later by invitation), never by open sign-up yet.
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: 256,
      revokeSessionsOnPasswordReset: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
      },
    },
    advanced: {
      cookiePrefix: "sokra",
      database: { generateId: () => uuidv7() },
      // Set by the server from the socket or, behind a trusted proxy, from X-Forwarded-For.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    plugins: [admin({ defaultRole: "user", adminRoles: ["admin"] })],
  } satisfies Parameters<typeof betterAuth>[0];
}

function createBetterAuth(settings: AuthSettings) {
  return betterAuth(authOptions(settings));
}

export type SokraAuth = ReturnType<typeof createBetterAuth>;

/**
 * Accounts, sessions and sign-in, in their own database (`auth.db`) next to the workspaces. Creates
 * or updates its tables, and the local user's account, on start.
 */
export async function openAuth(settings: AuthSettings, localUserId: string): Promise<SokraAuth> {
  const auth = createBetterAuth(settings);
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
  const ctx = await auth.$context;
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
  return auth;
}

/** Whether the user can sign in at all: a password (passkeys and single sign-on come later). */
export async function canSignIn(auth: SokraAuth, userId: string): Promise<boolean> {
  const ctx = await auth.$context;
  const accounts = await ctx.internalAdapter.findAccounts(userId);
  return accounts.some((a) => a.providerId === "credential" && a.password);
}
