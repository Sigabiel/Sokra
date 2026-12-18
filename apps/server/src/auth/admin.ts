import { randomBytes } from "node:crypto";
import type { AdminUserDto, InviteDto, ResetLink, SignInSettings } from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { Access } from "./access.ts";
import { currentUser } from "./access.ts";
import { type AuthService, LOCAL_EMAIL } from "./auth.ts";

type AdminEnv = { Variables: { adminId: string; service: AuthService } };

const userUpdate = z.object({ role: z.enum(["admin", "user"]).optional(), disabled: z.boolean().optional() });
const inviteInput = z.object({
  note: z.string().trim().max(100),
  maxUses: z.number().int().min(1).max(100),
  days: z.number().int().min(1).max(365),
});
const signInInput = z.object({
  registration: z.enum(["invite", "open", "closed"]).optional(),
  passwordEnabled: z.boolean().optional(),
});
const providerInput = z.object({
  label: z.string().trim().min(1).max(40),
  issuer: z.url().max(300),
  clientId: z.string().trim().min(1).max(300),
  clientSecret: z.string().max(1000),
});

interface UserRow {
  id: string;
  name: string;
  email: string;
  role?: string | null;
  banned?: boolean | null;
  createdAt: Date;
}

/**
 * What admins manage in Settings (docs/mockups/Settings.html, Users and invites, Sign-in): users,
 * invite codes, who may register, and single sign-on providers. Every route needs an admin.
 */
export function adminRoutes(access: Access) {
  /** Admins who can still sign in (not disabled). */
  const activeAdmins = async (service: AuthService) => {
    const ctx = await service.context();
    const users = (await ctx.adapter.findMany({ model: "user" })) as UserRow[];
    return users.filter((u) => u.role === "admin" && !u.banned).map((u) => u.id);
  };

  const json = async <T extends z.ZodType>(c: Context, schema: T) => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    return parsed.success ? (parsed.data as z.infer<T>) : null;
  };

  return (
    new Hono<AdminEnv>()
      .use(async (c, next) => {
        const user = await currentUser(access, c.req.raw.headers);
        if (!user) return c.json({ error: "unauthorized" }, 401);
        if (user.role !== "admin" || !access.service) return c.json({ error: "forbidden" }, 403);
        c.set("adminId", user.id);
        c.set("service", access.service);
        await next();
      })

      // ---------- Users ----------
      .get("/users", async (c) => {
        const service = c.get("service");
        const ctx = await service.context();
        const users = (await ctx.adapter.findMany({ model: "user" })) as UserRow[];
        const sessions = (await ctx.adapter.findMany({ model: "session" })) as {
          userId: string;
          updatedAt: Date;
        }[];
        const result: AdminUserDto[] = [];
        for (const u of users) {
          const m = await service.methods(u.id);
          const last = sessions
            .filter((s) => s.userId === u.id)
            .reduce<Date | null>((max, s) => (!max || s.updatedAt > max ? s.updatedAt : max), null);
          result.push({
            id: u.id,
            name: u.name,
            email: u.email === LOCAL_EMAIL ? null : u.email,
            role: u.role === "admin" ? "admin" : "user",
            disabled: !!u.banned,
            methods: [
              ...(m.password ? ["password"] : []),
              ...(m.passkeys ? ["passkey"] : []),
              ...m.providers,
            ],
            lastActiveAt: last ? new Date(last).toISOString() : null,
            createdAt: new Date(u.createdAt).toISOString(),
          });
        }
        result.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return c.json(result);
      })
      .patch("/users/:id", async (c) => {
        const service = c.get("service");
        const id = c.req.param("id");
        const body = await json(c, userUpdate);
        if (!body) return c.json({ error: "invalid_input" }, 400);
        if (id === c.get("adminId")) return c.json({ error: "not_yourself" }, 409);
        const ctx = await service.context();
        const user = (await ctx.internalAdapter.findUserById(id)) as UserRow | null;
        if (!user) return c.json({ error: "not_found" }, 404);
        const losesAdmin = user.role === "admin" && (body.role === "user" || body.disabled === true);
        if (losesAdmin && (await activeAdmins(service)).length <= 1)
          return c.json({ error: "last_admin" }, 409);
        await ctx.internalAdapter.updateUser(id, {
          ...(body.role ? { role: body.role } : {}),
          ...(body.disabled !== undefined ? { banned: body.disabled, banReason: null } : {}),
        });
        if (body.disabled) await ctx.internalAdapter.deleteUserSessions(id);
        return c.body(null, 204);
      })
      .delete("/users/:id", async (c) => {
        const service = c.get("service");
        const id = c.req.param("id");
        if (id === c.get("adminId")) return c.json({ error: "not_yourself" }, 409);
        const ctx = await service.context();
        const user = (await ctx.internalAdapter.findUserById(id)) as UserRow | null;
        if (!user) return c.json({ error: "not_found" }, 404);
        if (user.role === "admin" && (await activeAdmins(service)).length <= 1)
          return c.json({ error: "last_admin" }, 409);
        await ctx.internalAdapter.deleteUserSessions(id);
        await ctx.adapter.deleteMany({ model: "passkey", where: [{ field: "userId", value: id }] });
        await ctx.internalAdapter.deleteAccounts(id);
        await ctx.internalAdapter.deleteUser(id);
        await access.workspaces.remove?.(id);
        return c.body(null, 204);
      })
      .post("/users/:id/reset-link", async (c) => {
        const service = c.get("service");
        const id = c.req.param("id");
        if (!access.publicUrl) return c.json({ error: "not_online" }, 409);
        const ctx = await service.context();
        if (!(await ctx.internalAdapter.findUserById(id))) return c.json({ error: "not_found" }, 404);
        // The token Better Auth's /reset-password accepts; it also sets a password for accounts that
        // had none (passkey or single sign-on only).
        const token = randomBytes(24).toString("base64url");
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await ctx.internalAdapter.createVerificationValue({
          identifier: `reset-password:${token}`,
          value: id,
          expiresAt,
        });
        return c.json<ResetLink>({
          url: new URL(`/?reset=${token}`, access.publicUrl).toString(),
          expiresAt: expiresAt.toISOString(),
        });
      })

      // ---------- Invite codes ----------
      .get("/invites", (c) => c.json<InviteDto[]>(c.get("service").store.invites()))
      .post("/invites", async (c) => {
        const body = await json(c, inviteInput);
        if (!body) return c.json({ error: "invalid_input" }, 400);
        const invite = c.get("service").store.createInvite({
          note: body.note,
          maxUses: body.maxUses,
          expiresAt: new Date(Date.now() + body.days * 24 * 60 * 60 * 1000),
          createdBy: c.get("adminId"),
        });
        return c.json(invite, 201);
      })
      .delete("/invites/:code", (c) => {
        const ok = c.get("service").store.revokeInvite(c.req.param("code"));
        return ok ? c.body(null, 204) : c.json({ error: "not_found" }, 404);
      })

      // ---------- Sign-in settings ----------
      .get("/sign-in", (c) => {
        const store = c.get("service").store;
        return c.json<SignInSettings>({
          registration: store.registration,
          passwordEnabled: store.passwordEnabled,
          providers: store.providers().map(({ clientSecret: _, ...p }) => p),
        });
      })
      .put("/sign-in", async (c) => {
        const service = c.get("service");
        const body = await json(c, signInInput);
        if (!body) return c.json({ error: "invalid_input" }, 400);
        if (body.passwordEnabled === false) {
          // Whoever turns passwords off must keep a way in.
          const m = await service.methods(c.get("adminId"));
          if (!m.passkeys && !m.providers.length) return c.json({ error: "keep_a_way_in" }, 409);
        }
        if (body.registration) service.store.registration = body.registration;
        if (body.passwordEnabled !== undefined) service.store.passwordEnabled = body.passwordEnabled;
        service.rebuild();
        return c.body(null, 204);
      })
      .put("/providers/:id", async (c) => {
        const service = c.get("service");
        const id = c.req.param("id");
        if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) return c.json({ error: "invalid_id" }, 400);
        const body = await json(c, providerInput);
        if (!body) return c.json({ error: "invalid_input" }, 400);
        const exists = service.store.providers().some((p) => p.id === id);
        if (!exists && !body.clientSecret) return c.json({ error: "invalid_input" }, 400);
        const issuer = body.issuer.replace(/\/+$/, "");
        if (!(await discoverable(issuer))) return c.json({ error: "discovery_failed" }, 400);
        service.store.saveProvider({
          id,
          label: body.label,
          issuer,
          clientId: body.clientId,
          clientSecret: body.clientSecret,
        });
        service.rebuild();
        return c.body(null, 204);
      })
      .delete("/providers/:id", (c) => {
        const service = c.get("service");
        if (!service.store.deleteProvider(c.req.param("id"))) return c.json({ error: "not_found" }, 404);
        service.rebuild();
        return c.body(null, 204);
      })
  );
}

/** Whether the issuer publishes an OpenID configuration with the endpoints sign-in needs. */
async function discoverable(issuer: string): Promise<boolean> {
  try {
    const res = await fetch(`${issuer}/.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return false;
    const config = (await res.json()) as { authorization_endpoint?: string; token_endpoint?: string };
    return !!config.authorization_endpoint && !!config.token_endpoint;
  } catch {
    return false;
  }
}
