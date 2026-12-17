import type { AuthState } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type * as React from "react";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { ApiError, api, SIGNED_OUT_EVENT } from "@/lib/api.ts";
import logo from "../../../../../docs/design-system/logo/sokra-mark.svg";

export const AUTH_STATE_KEY = ["auth-state"] as const;

/** The sign-in state; shared by the gate and the account settings. */
export function useAuthState() {
  return useQuery({ queryKey: AUTH_STATE_KEY, queryFn: api.authState, staleTime: Number.POSITIVE_INFINITY });
}

/**
 * Shows the app once someone may use it. In local mode that is always; online, sign-in (or the
 * one-time setup) comes first. If the server cannot be reached the app shows anyway, so its status
 * line can say so.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const state = useAuthState();

  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: AUTH_STATE_KEY });
    window.addEventListener(SIGNED_OUT_EVENT, refresh);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, refresh);
  }, [queryClient]);

  if (state.isPending) return null;
  const data = state.data;
  if (!data || data.mode === "local" || data.user) return children;
  return data.setupRequired ? <SetupScreen state={data} /> : <SignInScreen state={data} />;
}

function hostOf(state: AuthState) {
  return state.publicUrl ? new URL(state.publicUrl).host : "";
}

/** Centered card with the wordmark, as in docs/mockups/Login.html. */
function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-background p-6">
      <div className="flex w-full max-w-md flex-col gap-6 rounded-2xl border bg-card p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <img src={logo} alt="" className="h-7" />
          <span className="type-title">Sokra</span>
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="type-title">{title}</h1>
          <p className="type-small text-muted-foreground">{subtitle}</p>
        </div>
        {children}
      </div>
    </main>
  );
}

function Field({
  label,
  hint,
  ...input
}: { label: string; hint?: ReactNode } & React.ComponentProps<typeof Input>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...input} />
      {hint && <p className="type-small text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Message for a failed sign-in or setup, from the error code. */
function errorKey(error: unknown): MessageKey {
  if (!(error instanceof ApiError)) return "auth.error.network";
  if (error.status === 429) return "auth.error.tooMany";
  switch (error.code) {
    case "invalid_code":
      return "auth.error.code";
    case "email_taken":
      return "auth.error.emailTaken";
    case "invalid_input":
      return "auth.error.input";
    case "INVALID_EMAIL_OR_PASSWORD":
      return "auth.error.credentials";
    default:
      return error.status === 401 ? "auth.error.credentials" : "auth.error.generic";
  }
}

function useSignedIn() {
  const queryClient = useQueryClient();
  // Everything cached so far was fetched without a session: start fresh.
  return () => queryClient.resetQueries();
}

function SignInScreen({ state }: { state: AuthState }) {
  const t = useT();
  const signedIn = useSignedIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const signIn = useMutation({ mutationFn: () => api.signIn(email.trim(), password), onSuccess: signedIn });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate();
  };
  return (
    <AuthCard title={t("auth.signIn.title")} subtitle={hostOf(state)}>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Field
          label={t("auth.email")}
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label={t("auth.password")}
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {signIn.isError && (
          <p role="alert" className="type-small text-destructive">
            {t(errorKey(signIn.error))}
          </p>
        )}
        <Button type="submit" size="lg" disabled={signIn.isPending}>
          {t("auth.signIn.submit")}
        </Button>
      </form>
      <p className="type-small text-center text-muted-foreground">{t("auth.signIn.forgot")}</p>
    </AuthCard>
  );
}

function SetupScreen({ state }: { state: AuthState }) {
  const t = useT();
  const signedIn = useSignedIn();
  const [form, setForm] = useState(() => ({
    code: new URLSearchParams(window.location.search).get("setup") ?? "",
    name: "",
    email: "",
    password: "",
  }));
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const setup = useMutation({
    mutationFn: () => api.setup({ ...form, name: form.name.trim(), email: form.email.trim() }),
    onSuccess: () => {
      // Drop the code from the address bar.
      window.history.replaceState(null, "", window.location.pathname);
      return signedIn();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setup.mutate();
  };
  return (
    <AuthCard title={t("auth.setup.title")} subtitle={t("auth.setup.description", { host: hostOf(state) })}>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Field
          label={t("auth.setup.code")}
          hint={t("auth.setup.codeHint")}
          required
          autoComplete="off"
          className="font-mono tracking-widest uppercase"
          value={form.code}
          onChange={set("code")}
        />
        <Field label={t("auth.name")} required autoComplete="name" value={form.name} onChange={set("name")} />
        <Field
          label={t("auth.email")}
          type="email"
          required
          autoComplete="username"
          value={form.email}
          onChange={set("email")}
        />
        <Field
          label={t("auth.password")}
          hint={t("auth.passwordHint", { count: state.minPasswordLength })}
          type="password"
          required
          minLength={state.minPasswordLength}
          autoComplete="new-password"
          value={form.password}
          onChange={set("password")}
        />
        {setup.isError && (
          <p role="alert" className="type-small text-destructive">
            {t(errorKey(setup.error))}
          </p>
        )}
        <Button type="submit" size="lg" disabled={setup.isPending}>
          {t("auth.setup.submit")}
        </Button>
      </form>
    </AuthCard>
  );
}
