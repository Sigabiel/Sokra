import { randomInt, timingSafeEqual } from "node:crypto";
import type { RegisterInput, RegistrationContext, SetupInput } from "@sokra/shared";
import { getCurrentAdapter } from "better-auth";
import { APIError } from "better-auth/api";
import { uuidv7 } from "uuidv7";
import { z } from "zod";
import { type AuthService, MIN_PASSWORD_LENGTH, type RegistrationHooks } from "./auth.ts";
import { CODE_ALPHABET } from "./store.ts";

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
    const part = () =>
      Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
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

/** Name of the cookie that carries an invite code through a single sign-on round trip. */
export const INVITE_COOKIE = "sokra.invite";

export class RegistrationError extends Error {
  constructor(
    readonly code: string,
    readonly status: 400 | 403 | 409 = 403,
  ) {
    super(code);
  }
}

const contextSchema = z.object({
  kind: z.enum(["setup", "register"]),
  code: z.string().max(64),
  name: z.string().trim().min(1).max(100),
  email: z.email().max(254),
});

export const passwordSchema = z.string().min(MIN_PASSWORD_LENGTH).max(256);

/**
 * How accounts come into being. The same rules hold for every way in (password, passkey, single
 * sign-on):
 * - Setup (online, while the local user cannot sign in): needs the setup code from the server log;
 *   the local user gets name, email and a way to sign in, and becomes the first admin.
 * - Registration: closed, by invite code (one use counted per account), or open.
 */
export class Registrations implements RegistrationHooks {
  service!: AuthService;
  setup?: SetupCode;

  constructor(
    private readonly publicUrl: URL | null,
    private readonly localUserId: string,
  ) {}

  async setupRequired(): Promise<boolean> {
    return !!this.publicUrl && !(await this.service.canSignIn(this.localUserId));
  }

  private async emailFree(email: string, except?: string) {
    const ctx = await this.service.context();
    const found = await ctx.internalAdapter.findUserByEmail(email);
    if (found && found.user.id !== except) throw new RegistrationError("email_taken", 409);
  }

  /**
   * Checks a setup or registration before any account changes. Returns the ID the new sign-in
   * method will belong to: the local user for the setup, a fresh ID for a registration.
   */
  async check(context: RegistrationContext): Promise<string> {
    if (!this.publicUrl) throw new RegistrationError("not_online", 409);
    const email = context.email.toLowerCase();
    if (context.kind === "setup") {
      if (!this.setup || !(await this.setupRequired())) throw new RegistrationError("setup_done", 409);
      if (!this.setup.check(context.code)) throw new RegistrationError("invalid_code");
      await this.emailFree(email, this.localUserId);
      return this.localUserId;
    }
    const mode = this.service.store.registration;
    if (mode === "closed") throw new RegistrationError("registration_closed");
    if (mode === "invite" && !this.service.store.usable(context.code))
      throw new RegistrationError("invalid_invite");
    await this.emailFree(email);
    return uuidv7();
  }

  /** After the sign-in method is verified: the account itself (setup: update; registration: create). */
  async complete(context: RegistrationContext, userId: string) {
    const ctx = await this.service.context();
    const email = context.email.toLowerCase();
    if (context.kind === "setup") {
      if (!(await this.setupRequired())) throw new RegistrationError("setup_done", 409);
      await ctx.internalAdapter.updateUser(userId, { name: context.name, email });
      return;
    }
    const store = this.service.store;
    if (store.registration === "invite" && !store.use(context.code, context.name))
      throw new RegistrationError("invalid_invite");
    await this.emailFree(email);
    // getCurrentAdapter: this runs inside the passkey registration's transaction (see methods()).
    await (await getCurrentAdapter(ctx.adapter)).create({
      model: "user",
      data: {
        id: userId,
        name: context.name,
        email,
        emailVerified: false,
        role: "user",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      forceAllowId: true,
    });
  }

  /** Setup or registration with a password: checks, account, credential. The caller signs in. */
  async withPassword(kind: "setup" | "register", input: SetupInput | RegisterInput) {
    if (!this.service.store.passwordEnabled) throw new RegistrationError("password_disabled");
    const context: RegistrationContext = { kind, code: input.code, name: input.name, email: input.email };
    const userId = await this.check(context);
    await this.complete(context, userId);
    const ctx = await this.service.context();
    await ctx.internalAdapter.linkAccount({
      userId,
      providerId: "credential",
      accountId: userId,
      password: await ctx.password.hash(input.password),
    });
    return { userId, email: input.email.toLowerCase() };
  }

  // ---------- Better Auth hooks ----------

  private parse(context: string | null | undefined): RegistrationContext {
    try {
      return contextSchema.parse(JSON.parse(context ?? ""));
    } catch {
      throw new APIError("BAD_REQUEST", { message: "invalid_input", code: "invalid_input" });
    }
  }

  private asApiError(error: unknown): never {
    if (error instanceof RegistrationError)
      throw new APIError(error.status === 409 ? "CONFLICT" : "FORBIDDEN", {
        message: error.code,
        code: error.code,
      });
    throw error;
  }

  async passkeyUser(raw: string | null | undefined) {
    const context = this.parse(raw);
    try {
      const id = await this.check(context);
      return { id, name: context.email.toLowerCase(), displayName: context.name };
    } catch (error) {
      this.asApiError(error);
    }
  }

  async passkeyRegistered(raw: string | null | undefined, userId: string) {
    try {
      await this.complete(this.parse(raw), userId);
      return userId;
    } catch (error) {
      this.asApiError(error);
    }
  }

  oauthSignUp(request: Request | undefined, user: { name?: string; email?: string }): string | null {
    if (!this.publicUrl) return "not_online";
    const store = this.service.store;
    if (store.registration === "open") return null;
    if (store.registration === "closed") return "registration_closed";
    const code = request?.headers
      .get("cookie")
      ?.split(";")
      .map((c) => c.trim().split("="))
      .find(([name]) => name === INVITE_COOKIE)?.[1];
    if (!code || !store.use(decodeURIComponent(code), user.name || user.email || ""))
      return "invite_required";
    return null;
  }
}
