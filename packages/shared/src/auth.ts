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
