import { randomInt } from "node:crypto";
import type { InviteDto, OidcProviderDto, RegistrationMode } from "@sokra/shared";
import type Database from "better-sqlite3";

/**
 * Sokra's own sign-in settings, next to Better Auth's tables in auth.db: who may create an account,
 * invite codes, and the single sign-on providers. Plain SQL with tables prefixed `sokra_`, which
 * Better Auth's migrations leave alone.
 */
export class AuthStore {
  constructor(private readonly db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sokra_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sokra_invite (
        code TEXT PRIMARY KEY,
        note TEXT NOT NULL DEFAULT '',
        max_uses INTEGER NOT NULL,
        uses INTEGER NOT NULL DEFAULT 0,
        used_by TEXT NOT NULL DEFAULT '',
        expires_at INTEGER NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sokra_oidc_provider (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        issuer TEXT NOT NULL,
        client_id TEXT NOT NULL,
        client_secret TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
  }

  private setting(key: string): string | undefined {
    const row = this.db.prepare("SELECT value FROM sokra_setting WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    return row?.value;
  }

  private setSetting(key: string, value: string) {
    this.db
      .prepare(
        "INSERT INTO sokra_setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, value);
  }

  /** Who may create an account. Invite codes by default. */
  get registration(): RegistrationMode {
    const value = this.setting("registration");
    return value === "open" || value === "closed" ? value : "invite";
  }

  set registration(mode: RegistrationMode) {
    this.setSetting("registration", mode);
  }

  /** Whether email and password sign-in is offered. On by default; passkeys are always on. */
  get passwordEnabled(): boolean {
    return this.setting("passwordEnabled") !== "false";
  }

  set passwordEnabled(enabled: boolean) {
    this.setSetting("passwordEnabled", String(enabled));
  }

  // ---------- Invite codes ----------

  createInvite(input: { note: string; maxUses: number; expiresAt: Date; createdBy: string }): InviteDto {
    const part = () =>
      Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    const code = `${part()}-${part()}-${part()}`;
    this.db
      .prepare(
        "INSERT INTO sokra_invite (code, note, max_uses, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(code, input.note, input.maxUses, input.expiresAt.getTime(), input.createdBy, Date.now());
    return this.invite(code) as InviteDto;
  }

  invites(): InviteDto[] {
    const rows = this.db.prepare("SELECT * FROM sokra_invite ORDER BY created_at DESC").all() as InviteRow[];
    return rows.map(toInvite);
  }

  invite(code: string): InviteDto | null {
    const row = this.db.prepare("SELECT * FROM sokra_invite WHERE code = ?").get(normalizeCode(code)) as
      | InviteRow
      | undefined;
    return row ? toInvite(row) : null;
  }

  /** Whether the code can still create an account. */
  usable(code: string): boolean {
    return this.invite(code)?.status === "active";
  }

  /** Counts one use; false if the code was used up, expired or revoked in the meantime. */
  use(code: string, userName: string): boolean {
    const result = this.db
      .prepare(
        `UPDATE sokra_invite SET uses = uses + 1,
           used_by = CASE WHEN used_by = '' THEN ? ELSE used_by || ', ' || ? END
         WHERE code = ? AND revoked = 0 AND uses < max_uses AND expires_at > ?`,
      )
      .run(userName, userName, normalizeCode(code), Date.now());
    return result.changes === 1;
  }

  revokeInvite(code: string): boolean {
    return (
      this.db.prepare("UPDATE sokra_invite SET revoked = 1 WHERE code = ?").run(normalizeCode(code))
        .changes === 1
    );
  }

  // ---------- Single sign-on (OIDC) ----------

  providers(): (OidcProviderDto & { clientSecret: string })[] {
    const rows = this.db
      .prepare("SELECT * FROM sokra_oidc_provider ORDER BY created_at")
      .all() as ProviderRow[];
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      issuer: r.issuer,
      clientId: r.client_id,
      clientSecret: r.client_secret,
    }));
  }

  saveProvider(p: OidcProviderDto & { clientSecret?: string }) {
    const existing = this.providers().find((x) => x.id === p.id);
    const secret = p.clientSecret || existing?.clientSecret;
    if (!secret) throw new Error("client secret missing");
    this.db
      .prepare(
        `INSERT INTO sokra_oidc_provider (id, label, issuer, client_id, client_secret, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET label = excluded.label, issuer = excluded.issuer,
           client_id = excluded.client_id, client_secret = excluded.client_secret`,
      )
      .run(p.id, p.label, p.issuer, p.clientId, secret, Date.now());
  }

  deleteProvider(id: string): boolean {
    return this.db.prepare("DELETE FROM sokra_oidc_provider WHERE id = ?").run(id).changes === 1;
  }
}

/** No 0/O or 1/I, so codes read out loud or typed from paper work. */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

interface InviteRow {
  code: string;
  note: string;
  max_uses: number;
  uses: number;
  used_by: string;
  expires_at: number;
  revoked: number;
  created_by: string;
  created_at: number;
}

interface ProviderRow {
  id: string;
  label: string;
  issuer: string;
  client_id: string;
  client_secret: string;
  created_at: number;
}

function toInvite(r: InviteRow): InviteDto {
  const status: InviteDto["status"] = r.revoked
    ? "revoked"
    : r.uses >= r.max_uses
      ? "used"
      : r.expires_at <= Date.now()
        ? "expired"
        : "active";
  return {
    code: r.code,
    note: r.note,
    maxUses: r.max_uses,
    uses: r.uses,
    usedBy: r.used_by,
    expiresAt: new Date(r.expires_at).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
    status,
  };
}
