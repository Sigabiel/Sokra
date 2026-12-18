/**
 * Who is using Sokra. Without a public address Sokra runs in "local" mode: no sign-in, every request
 * belongs to the local user. With one it runs "online" and everyone signs in.
 */
export type AccessMode = "local" | "online";

export interface AccountDto {
  id: string;
  name: string;
  /** Null for the local user until the setup gives it an address. */
  email: string | null;
  role: "admin" | "user";
  /** Whether a password is set, so the account page offers "change" rather than "set". */
  hasPassword: boolean;
}

export interface AuthState {
  mode: AccessMode;
  /** The public address in online mode, for display ("sokra.example.org"). */
  publicUrl: string | null;
  /** The signed-in user; in local mode always the local user. Null when nobody is signed in. */
  user: AccountDto | null;
  /** Online, and nobody can sign in yet: the setup must give the local user a password first. */
  setupRequired: boolean;
  minPasswordLength: number;
  /** Who may create an account (online). */
  registration: RegistrationMode;
  /** Whether email and password sign-in is offered; passkeys always are. */
  passwordEnabled: boolean;
  /** Single sign-on providers for the sign-in buttons. */
  providers: { id: string; label: string }[];
}

/** invite: only with a code from an admin; open: anyone who reaches the address; closed: nobody new. */
export type RegistrationMode = "invite" | "open" | "closed";

/** What a passkey or single sign-on registration carries to the server (Better Auth "context"). */
export interface RegistrationContext {
  kind: "setup" | "register";
  /** Setup code (setup) or invite code (register, when registration is by invite). */
  code: string;
  name: string;
  email: string;
}

/** Create an account with a password (registration open, or with an invite code). */
export interface RegisterInput {
  code: string;
  name: string;
  email: string;
  password: string;
}

export interface InviteDto {
  code: string;
  note: string;
  maxUses: number;
  uses: number;
  /** Names of the people who used it, comma-separated. */
  usedBy: string;
  expiresAt: string;
  createdAt: string;
  status: "active" | "used" | "expired" | "revoked";
}

export interface InviteInput {
  note: string;
  maxUses: number;
  /** Days until the code expires. */
  days: number;
}

export interface AdminUserDto {
  id: string;
  name: string;
  email: string | null;
  role: "admin" | "user";
  disabled: boolean;
  /** "password", "passkey", or the id of a single sign-on provider. */
  methods: string[];
  lastActiveAt: string | null;
  createdAt: string;
}

export interface AdminUserUpdate {
  role?: "admin" | "user";
  disabled?: boolean;
}

/** A link that lets a user set a new password; valid for a day, once. */
export interface ResetLink {
  url: string;
  expiresAt: string;
}

export interface SignInSettings {
  registration: RegistrationMode;
  passwordEnabled: boolean;
  providers: OidcProviderDto[];
}

export interface OidcProviderDto {
  /** Lower-case slug, part of the redirect URL. */
  id: string;
  label: string;
  issuer: string;
  clientId: string;
}

/** clientSecret may be empty when editing: the stored one stays. */
export interface OidcProviderInput extends OidcProviderDto {
  clientSecret: string;
}

/** Turns the local user into the first admin who signs in with a password. */
export interface SetupInput {
  /** One-time code from the server log; it proves the person runs this server. */
  code: string;
  name: string;
  email: string;
  password: string;
}

export interface AccountUpdate {
  name: string;
}

export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}
