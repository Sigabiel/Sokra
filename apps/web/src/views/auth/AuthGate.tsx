import type { AuthState, RegistrationContext } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import type * as React from "react";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { ApiError, api, SIGNED_OUT_EVENT } from "@/lib/api.ts";
import { AuthClientError, authClient, unwrap } from "@/lib/auth-client.ts";
import logo from "../../../../../docs/design-system/logo/sokra-mark.svg";

export const AUTH_STATE_KEY = ["auth-state"] as const;

/** The sign-in state; shared by the gate and the settings. */
export function useAuthState() {
  return useQuery({ queryKey: AUTH_STATE_KEY, queryFn: api.authState, staleTime: Number.POSITIVE_INFINITY });
}

/** Search parameters the gate reads once: setup code, invite code, reset token, sign-on error. */
function param(name: string) {
  return new URLSearchParams(window.location.search).get(name) ?? "";
}

function dropParams() {
  window.history.replaceState(null, "", window.location.pathname);
}

type Screen = "signIn" | "register";

/**
 * Shows the app once someone may use it. In local mode that is always; online, sign-in (or the
 * one-time setup, a registration, a password reset) comes first. If the server cannot be reached the
 * app shows anyway, so its status line can say so. See docs/mockups/Login.html.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const state = useAuthState();
  const [screen, setScreen] = useState<Screen>(() => (param("invite") ? "register" : "signIn"));
  const [resetToken, setResetToken] = useState(() => param("reset"));

  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: AUTH_STATE_KEY });
    window.addEventListener(SIGNED_OUT_EVENT, refresh);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, refresh);
  }, [queryClient]);

  if (state.isPending) return null;
  const data = state.data;
  if (!data || data.mode === "local") return children;
  if (resetToken)
    return (
      <ResetScreen
        state={data}
        token={resetToken}
        onDone={() => {
          dropParams();
          setResetToken("");
        }}
      />
    );
  if (data.user) return children;
  if (data.setupRequired) return <SetupScreen state={data} />;
  return screen === "register" && data.registration !== "closed" ? (
    <RegisterScreen state={data} onSignIn={() => setScreen("signIn")} />
  ) : (
    <SignInScreen state={data} onRegister={() => setScreen("register")} />
  );
}

function hostOf(state: AuthState) {
  return state.publicUrl ? new URL(state.publicUrl).host : "";
}

/** Centered card with the wordmark, as in docs/mockups/Login.html. */
function AuthCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6 max-md:items-start max-md:px-6 max-md:pt-[max(3rem,env(safe-area-inset-top))]">
      {/* Phones: one column on the page, without the card frame. */}
      <div className="flex w-full max-w-md flex-col gap-6 rounded-2xl border bg-card p-8 shadow-sm max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none">
        <div className="flex items-center gap-3">
          <img src={logo} alt="" className="h-7" />
          <span className="type-title">Sokra</span>
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="type-title">{title}</h1>
          <p className="type-small text-muted-foreground">{subtitle}</p>
        </div>
        {children}
        {footer && <div className="type-small text-center text-muted-foreground">{footer}</div>}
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

function Divider() {
  const t = useT();
  return (
    <div className="type-small flex items-center gap-3 text-muted-foreground before:flex-1 before:border-t after:flex-1 after:border-t">
      {t("auth.or")}
    </div>
  );
}

const ERRORS: Record<string, MessageKey> = {
  invalid_code: "auth.error.code",
  email_taken: "auth.error.emailTaken",
  invalid_input: "auth.error.input",
  invalid_invite: "auth.error.invite",
  invite_required: "auth.error.inviteRequired",
  registration_closed: "auth.error.registrationClosed",
  setup_done: "auth.error.setupDone",
  password_disabled: "auth.error.passwordDisabled",
  INVALID_EMAIL_OR_PASSWORD: "auth.error.credentials",
  INVALID_TOKEN: "auth.error.resetToken",
  BANNED_USER: "auth.error.disabled",
  banned: "auth.error.disabled",
  PASSKEY_NOT_FOUND: "auth.error.passkeyUnknown",
  last_sign_in_method: "settings.account.lastMethod",
  account_already_linked_to_different_user: "settings.linked.otherUser",
  last_admin: "settings.users.lastAdmin",
  not_yourself: "settings.users.notYourself",
  keep_a_way_in: "settings.signIn.keepAWayIn",
  discovery_failed: "settings.signIn.discoveryFailed",
  invalid_id: "settings.signIn.invalidId",
};

/** Message for a failed sign-in, registration or setup, from the error code. */
export function errorKey(error: unknown): MessageKey {
  const known = error instanceof ApiError || error instanceof AuthClientError;
  const code = known ? error.code : undefined;
  const status = known ? error.status : 0;
  if (code && ERRORS[code]) return ERRORS[code];
  if (status === 429) return "auth.error.tooMany";
  if (error instanceof DOMException || code === "AUTH_CANCELLED" || code === "ERROR_CEREMONY_ABORTED")
    return "auth.error.passkeyCancelled";
  if (!status) return "auth.error.network";
  return status === 401 ? "auth.error.credentials" : "auth.error.generic";
}

export function ErrorLine({ error }: { error: unknown }) {
  const t = useT();
  if (!error) return null;
  return (
    <p role="alert" className="type-small text-destructive">
      {t(errorKey(error))}
    </p>
  );
}

/** Everything cached so far was fetched without a session: start fresh. */
function useSignedIn() {
  const queryClient = useQueryClient();
  return () => queryClient.resetQueries();
}

/** Starts single sign-on with a provider: the browser leaves for the provider and comes back. */
async function signInWith(providerId: string) {
  unwrap(
    await authClient.signIn.social({
      provider: providerId,
      callbackURL: "/",
      errorCallbackURL: "/",
      newUserCallbackURL: "/",
    }),
  );
}

function ProviderButtons({ state, before }: { state: AuthState; before?: () => Promise<void> }) {
  const t = useT();
  const go = useMutation({
    mutationFn: async (id: string) => {
      await before?.();
      await signInWith(id);
    },
  });
  if (!state.providers.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {state.providers.map((p) => (
        <Button
          key={p.id}
          type="button"
          variant="outline"
          size="lg"
          disabled={go.isPending}
          onClick={() => go.mutate(p.id)}
        >
          {t("auth.continueWith", { provider: p.label })}
        </Button>
      ))}
      <ErrorLine error={go.error} />
    </div>
  );
}

function SignInScreen({ state, onRegister }: { state: AuthState; onRegister: () => void }) {
  const t = useT();
  const signedIn = useSignedIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // A failed single sign-on comes back with ?error=<code>.
  const [returned] = useState(() => {
    const code = param("error");
    if (code) dropParams();
    return code ? new AuthClientError(code, 403) : null;
  });
  const signIn = useMutation({ mutationFn: () => api.signIn(email.trim(), password), onSuccess: signedIn });
  const passkey = useMutation({
    mutationFn: async () => unwrap(await authClient.signIn.passkey()),
    onSuccess: signedIn,
  });

  // Conditional UI: the browser offers saved passkeys right in the email field's autofill.
  // biome-ignore lint/correctness/useExhaustiveDependencies: start the autofill request once
  useEffect(() => {
    let active = true;
    void (async () => {
      if (!(await PublicKeyCredential.isConditionalMediationAvailable?.())) return;
      const result = await authClient.signIn.passkey({ autoFill: true });
      if (active && !result.error) signedIn();
    })().catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate();
  };
  return (
    <AuthCard
      title={t("auth.signIn.title")}
      subtitle={hostOf(state)}
      footer={
        state.registration !== "closed" && (
          <>
            {t("auth.signIn.noAccount")}{" "}
            <button type="button" className="text-primary underline" onClick={onRegister}>
              {t(state.registration === "invite" ? "auth.signIn.registerInvite" : "auth.signIn.register")}
            </button>
          </>
        )
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Field
          label={t("auth.email")}
          type="email"
          autoComplete="username webauthn"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {state.passwordEnabled && (
          <>
            <Field
              label={t("auth.password")}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <ErrorLine error={signIn.error ?? returned} />
            <Button type="submit" size="lg" disabled={signIn.isPending}>
              {t("auth.signIn.submit")}
            </Button>
          </>
        )}
      </form>
      <Divider />
      <div className="flex flex-col gap-2">
        <Button variant="outline" size="lg" disabled={passkey.isPending} onClick={() => passkey.mutate()}>
          <KeyRound />
          {t("auth.signIn.passkey")}
        </Button>
        <ErrorLine error={passkey.error ?? (state.passwordEnabled ? null : returned)} />
      </div>
      <ProviderButtons state={state} />
      {state.passwordEnabled && (
        <p className="type-small text-center text-muted-foreground">{t("auth.signIn.forgot")}</p>
      )}
    </AuthCard>
  );
}

/**
 * Name, email and a code (setup code or invite), then a way to sign in: passkey (first choice),
 * password, or single sign-on. Shared by the setup and the registration.
 */
function AccountForm({
  state,
  kind,
  initialCode,
  submitPasskey,
  submitPassword,
}: {
  state: AuthState;
  kind: RegistrationContext["kind"];
  initialCode: string;
  submitPasskey: MessageKey;
  submitPassword: MessageKey;
}) {
  const t = useT();
  const signedIn = useSignedIn();
  const needsCode = kind === "setup" || state.registration === "invite";
  const [form, setForm] = useState({ code: initialCode, name: "", email: "", password: "" });
  const [withPassword, setWithPassword] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const context = (): RegistrationContext => ({
    kind,
    code: form.code.trim(),
    name: form.name.trim(),
    email: form.email.trim(),
  });

  const create = useMutation({
    mutationFn: async () => {
      if (withPassword) {
        const input = { ...context(), password: form.password };
        await (kind === "setup" ? api.setup(input) : api.register(input));
      } else {
        unwrap(
          await authClient.passkey.addPasskey({
            name: t("auth.passkey.firstName"),
            context: JSON.stringify(context()),
            createSession: true,
          }),
        );
      }
    },
    onSuccess: () => {
      dropParams();
      return signedIn();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };

  return (
    <>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {needsCode && (
          <Field
            label={t(kind === "setup" ? "auth.setup.code" : "auth.register.code")}
            hint={t(kind === "setup" ? "auth.setup.codeHint" : "auth.register.codeHint")}
            required
            autoComplete="off"
            className="font-mono tracking-widest uppercase"
            value={form.code}
            onChange={set("code")}
          />
        )}
        <Field label={t("auth.name")} required autoComplete="name" value={form.name} onChange={set("name")} />
        <Field
          label={t("auth.email")}
          type="email"
          required
          autoComplete="username"
          value={form.email}
          onChange={set("email")}
        />
        {withPassword && (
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
        )}
        <ErrorLine error={create.error} />
        <Button type="submit" size="lg" disabled={create.isPending}>
          {!withPassword && <KeyRound />}
          {t(withPassword ? submitPassword : submitPasskey)}
        </Button>
        {state.passwordEnabled && (
          <Button type="button" variant="outline" size="lg" onClick={() => setWithPassword((p) => !p)}>
            {t(withPassword ? "auth.usePasskey" : "auth.usePassword")}
          </Button>
        )}
      </form>
      {kind === "register" && state.providers.length > 0 && (
        <>
          <Divider />
          <ProviderButtons
            state={state}
            before={async () => {
              // The account is created when the provider sends the user back; the code travels in a cookie.
              await api.holdInvite(form.code.trim());
            }}
          />
        </>
      )}
    </>
  );
}

function SetupScreen({ state }: { state: AuthState }) {
  const t = useT();
  return (
    <AuthCard title={t("auth.setup.title")} subtitle={t("auth.setup.description", { host: hostOf(state) })}>
      <AccountForm
        state={state}
        kind="setup"
        initialCode={param("setup")}
        submitPasskey="auth.setup.submitPasskey"
        submitPassword="auth.setup.submit"
      />
    </AuthCard>
  );
}

function RegisterScreen({ state, onSignIn }: { state: AuthState; onSignIn: () => void }) {
  const t = useT();
  return (
    <AuthCard
      title={t("auth.register.title")}
      subtitle={t(state.registration === "invite" ? "auth.register.byInvite" : "auth.register.open")}
      footer={
        <>
          {t("auth.register.haveAccount")}{" "}
          <button type="button" className="text-primary underline" onClick={onSignIn}>
            {t("auth.signIn.title")}
          </button>
        </>
      }
    >
      <AccountForm
        state={state}
        kind="register"
        initialCode={param("invite")}
        submitPasskey="auth.register.submitPasskey"
        submitPassword="auth.register.submit"
      />
    </AuthCard>
  );
}

function ResetScreen({ state, token, onDone }: { state: AuthState; token: string; onDone: () => void }) {
  const t = useT();
  const [password, setPassword] = useState("");
  const reset = useMutation({ mutationFn: () => api.resetPassword(token, password) });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    reset.mutate();
  };
  if (reset.isSuccess)
    return (
      <AuthCard title={t("auth.reset.title")} subtitle={t("auth.reset.done")}>
        <Button size="lg" onClick={onDone}>
          {t("auth.signIn.title")}
        </Button>
      </AuthCard>
    );
  return (
    <AuthCard title={t("auth.reset.title")} subtitle={hostOf(state)}>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Field
          label={t("settings.account.newPassword")}
          hint={t("auth.passwordHint", { count: state.minPasswordLength })}
          type="password"
          required
          minLength={state.minPasswordLength}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <ErrorLine error={reset.error} />
        <Button type="submit" size="lg" disabled={reset.isPending}>
          {t("auth.reset.submit")}
        </Button>
      </form>
    </AuthCard>
  );
}
