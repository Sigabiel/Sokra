import { passkeyClient } from "@better-auth/passkey/client";
import { API_PREFIX } from "@sokra/shared";
import { createAuthClient } from "better-auth/client";

/**
 * Better Auth's browser client, for what needs the browser itself: passkeys (WebAuthn) and the
 * redirects of single sign-on. Plain requests go through `api` (lib/api.ts).
 */
export const authClient = createAuthClient({
  baseURL: window.location.origin,
  basePath: `${API_PREFIX}/auth`,
  plugins: [passkeyClient()],
});

/** Better Auth's client answers `{ data, error }`; this turns an error into a thrown one. */
export class AuthClientError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

export function unwrap<T>(result: {
  data: T | null;
  error: { code?: string; message?: string; status: number } | null;
}): T {
  const error = result.error as { code?: string; message?: string; error?: string; status: number } | null;
  // Better Auth answers `code`; Sokra's own guards in front of it answer `error`.
  if (error) throw new AuthClientError(error.code ?? error.error ?? error.message ?? "unknown", error.status);
  return result.data as T;
}
