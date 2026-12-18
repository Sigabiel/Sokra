import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";
import { AUTH_STATE_KEY, useAuthState } from "@/views/auth/AuthGate.tsx";
import { Section } from "./Section.tsx";
import { LinkedAccountsCard, PasskeysCard, SessionsCard } from "./SignInMethods.tsx";

/** Name, and online also email, password and sign-out (docs/mockups/Settings.html, Account). */
export function AccountSection() {
  const t = useT();
  const queryClient = useQueryClient();
  const state = useAuthState();
  const user = state.data?.user;
  const online = state.data?.mode === "online";

  const [name, setName] = useState("");
  useEffect(() => setName(user?.name ?? ""), [user?.name]);
  const saveName = useMutation({
    mutationFn: () => api.updateAccount({ name: name.trim() }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: AUTH_STATE_KEY }),
  });
  const signOut = useMutation({
    mutationFn: api.signOut,
    onSettled: () => queryClient.resetQueries(),
  });

  if (!user) return null;
  const submitName = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) saveName.mutate();
  };

  return (
    <Section
      id="account"
      title={t("settings.account.title")}
      description={online ? t("settings.account.descriptionOnline") : t("settings.account.descriptionLocal")}
      actions={
        online && (
          <Button variant="outline" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
            {t("settings.account.signOut")}
          </Button>
        )
      }
    >
      <Card className="py-4 shadow-none">
        <CardContent>
          <form className="flex flex-wrap items-end gap-4" onSubmit={submitName}>
            <div className="flex w-full flex-col gap-1.5 md:w-72">
              <Label htmlFor="account-name">{t("auth.name")}</Label>
              <Input
                id="account-name"
                value={name}
                maxLength={100}
                placeholder={t("settings.account.namePlaceholder")}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              disabled={saveName.isPending || name.trim() === user.name}
            >
              {t("common.save")}
            </Button>
            {user.email && (
              <div className="flex flex-col gap-1.5">
                <span className="type-label text-muted-foreground">{t("auth.email")}</span>
                <span className="leading-9">{user.email}</span>
              </div>
            )}
            {user.role === "admin" && (
              <span className="type-label rounded-sm bg-accent px-2 py-1 text-accent-foreground">
                {t("settings.account.admin")}
              </span>
            )}
          </form>
        </CardContent>
      </Card>
      {online && (
        <>
          <PasskeysCard />
          {user.hasPassword ? (
            <PasswordCard minLength={state.data?.minPasswordLength ?? 12} />
          ) : (
            <p className="type-small text-muted-foreground">{t("settings.account.noPassword")}</p>
          )}
          <LinkedAccountsCard />
          <SessionsCard />
        </>
      )}
    </Section>
  );
}

function PasswordCard({ minLength }: { minLength: number }) {
  const t = useT();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const change = useMutation({
    mutationFn: () => api.changePassword(current, next),
    onSuccess: () => {
      setCurrent("");
      setNext("");
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change.mutate();
  };
  const wrong =
    change.error instanceof ApiError &&
    (change.error.code === "INVALID_PASSWORD" || change.error.status === 400);
  return (
    <Card className="py-4 shadow-none">
      <CardContent className="flex flex-col gap-3">
        <h3 className="type-heading">{t("settings.account.password")}</h3>
        <form className="flex flex-wrap items-end gap-4" onSubmit={submit}>
          <div className="flex w-full flex-col gap-1.5 md:w-64">
            <Label htmlFor="password-current">{t("settings.account.currentPassword")}</Label>
            <Input
              id="password-current"
              type="password"
              autoComplete="current-password"
              required
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div className="flex w-full flex-col gap-1.5 md:w-64">
            <Label htmlFor="password-new">{t("settings.account.newPassword")}</Label>
            <Input
              id="password-new"
              type="password"
              autoComplete="new-password"
              required
              minLength={minLength}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" disabled={change.isPending}>
            {t("settings.account.changePassword")}
          </Button>
        </form>
        <p className="type-small text-muted-foreground" role="status">
          {change.isSuccess
            ? t("settings.account.passwordChanged")
            : change.isError
              ? t(wrong ? "settings.account.passwordWrong" : "auth.error.generic")
              : t("auth.passwordHint", { count: minLength })}
        </p>
      </CardContent>
    </Card>
  );
}
