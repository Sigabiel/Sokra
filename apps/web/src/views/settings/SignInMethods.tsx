import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useIntl } from "react-intl";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { AuthClientError, authClient, unwrap } from "@/lib/auth-client.ts";
import { AUTH_STATE_KEY, ErrorLine, useAuthState } from "@/views/auth/AuthGate.tsx";
import { ConfirmDialog } from "@/views/flashcards/ConfirmDialog.tsx";

const PASSKEYS_KEY = ["auth", "passkeys"] as const;
const ACCOUNTS_KEY = ["auth", "accounts"] as const;
const SESSIONS_KEY = ["auth", "sessions"] as const;

function useDate() {
  const intl = useIntl();
  return (value: Date | string) =>
    intl.formatDate(value, { month: "short", day: "numeric", year: "numeric" });
}

/** Passkeys of the signed-in user: add, rename, remove (online only). */
export function PasskeysCard() {
  const t = useT();
  const date = useDate();
  const queryClient = useQueryClient();
  const passkeys = useQuery({
    queryKey: PASSKEYS_KEY,
    queryFn: async () => unwrap(await authClient.passkey.listUserPasskeys()),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: PASSKEYS_KEY });
    void queryClient.invalidateQueries({ queryKey: AUTH_STATE_KEY });
  };
  const add = useMutation({
    mutationFn: async () =>
      unwrap(await authClient.passkey.addPasskey({ name: t("settings.passkeys.defaultName") })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => unwrap(await authClient.passkey.deletePasskey({ id })),
    onSuccess: refresh,
  });
  const rename = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) =>
      unwrap(await authClient.passkey.updatePasskey({ id, name })),
    onSuccess: refresh,
  });
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const submitRename = (event: FormEvent) => {
    event.preventDefault();
    if (editing?.name.trim())
      rename.mutate({ id: editing.id, name: editing.name.trim() }, { onSuccess: () => setEditing(null) });
  };
  const list = passkeys.data ?? [];

  return (
    <Card className="py-4 shadow-none">
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h3 className="type-heading flex-1">{t("settings.passkeys.title")}</h3>
          <Button variant="outline" onClick={() => add.mutate()} disabled={add.isPending}>
            {t("settings.passkeys.add")}
          </Button>
        </div>
        {list.length === 0 ? (
          <p className="type-small text-muted-foreground">{t("settings.passkeys.empty")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("settings.passkeys.name")}</TableHead>
                <TableHead>{t("settings.passkeys.added")}</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    {editing?.id === p.id ? (
                      <form className="flex gap-2" onSubmit={submitRename}>
                        <Input
                          aria-label={t("settings.passkeys.name")}
                          className="h-8 w-56"
                          autoFocus
                          maxLength={60}
                          value={editing.name}
                          onChange={(e) => setEditing({ id: p.id, name: e.target.value })}
                        />
                        <Button size="sm" type="submit" disabled={rename.isPending}>
                          {t("common.save")}
                        </Button>
                        <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>
                          {t("common.cancel")}
                        </Button>
                      </form>
                    ) : (
                      (p.name ?? t("settings.passkeys.defaultName"))
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{date(p.createdAt)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditing({ id: p.id, name: p.name ?? "" })}
                    >
                      {t("settings.passkeys.rename")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(p.id)}>
                      {t("settings.passkeys.remove")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <ErrorLine error={add.error ?? remove.error ?? rename.error} />
        <ConfirmDialog
          open={removing !== null}
          onOpenChange={(open) => !open && setRemoving(null)}
          title={t("settings.passkeys.removeTitle")}
          body={t("settings.passkeys.removeBody")}
          action={t("settings.passkeys.remove")}
          onConfirm={() => removing && remove.mutate(removing)}
        />
      </CardContent>
    </Card>
  );
}

/** Single sign-on accounts linked to the signed-in user (online, when an admin added providers). */
export function LinkedAccountsCard() {
  const t = useT();
  const state = useAuthState();
  const queryClient = useQueryClient();
  const providers = state.data?.providers ?? [];
  const accounts = useQuery({
    queryKey: ACCOUNTS_KEY,
    queryFn: async () => unwrap(await authClient.listAccounts()),
    enabled: providers.length > 0,
  });
  const link = useMutation({
    mutationFn: async (provider: string) =>
      unwrap(
        await authClient.linkSocial({
          provider,
          callbackURL: "/settings#account",
          errorCallbackURL: "/settings#account",
        }),
      ),
  });
  // A failed link comes back with ?error=<code>.
  const [returned] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("error");
    if (code) window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
    return code ? new AuthClientError(code, 403) : null;
  });
  const unlink = useMutation({
    mutationFn: async (accountId: string) => unwrap(await authClient.unlinkAccount({ accountId })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY }),
  });
  if (!providers.length) return null;
  const linked = new Map((accounts.data ?? []).map((a) => [a.providerId, a.id]));

  return (
    <Card className="py-4 shadow-none">
      <CardContent className="flex flex-col gap-3">
        <h3 className="type-heading">{t("settings.linked.title")}</h3>
        <ul className="flex flex-col divide-y">
          {providers.map((p) => (
            <li key={p.id} className="flex items-center gap-4 py-2">
              <span className="flex-1">{p.label}</span>
              <span className="type-small text-muted-foreground">
                {linked.has(p.id) ? t("settings.linked.linked") : t("settings.linked.notLinked")}
              </span>
              {linked.has(p.id) ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => unlink.mutate(linked.get(p.id) ?? "")}
                  disabled={unlink.isPending}
                >
                  {t("settings.linked.unlink")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => link.mutate(p.id)}
                  disabled={link.isPending}
                >
                  {t("settings.linked.link")}
                </Button>
              )}
            </li>
          ))}
        </ul>
        <ErrorLine error={link.error ?? unlink.error ?? returned} />
      </CardContent>
    </Card>
  );
}

/** "Chrome on macOS" from a user agent; good enough to tell one's own devices apart. */
export function describeAgent(agent: string | null | undefined): string {
  if (!agent) return "";
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Firefox\//.test(agent)
      ? "Firefox"
      : /Chrome\//.test(agent)
        ? "Chrome"
        : /Safari\//.test(agent)
          ? "Safari"
          : "";
  const os = /Android/.test(agent)
    ? "Android"
    : /iPhone|iPad/.test(agent)
      ? "iOS"
      : /Mac OS X/.test(agent)
        ? "macOS"
        : /Windows/.test(agent)
          ? "Windows"
          : /Linux/.test(agent)
            ? "Linux"
            : "";
  return [browser, os].filter(Boolean).join(" · ");
}

/** Where the signed-in user is signed in; sign out one device or all others. */
export function SessionsCard() {
  const t = useT();
  const intl = useIntl();
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: SESSIONS_KEY,
    queryFn: async () => {
      const [list, current] = await Promise.all([authClient.listSessions(), authClient.getSession()]);
      return { list: unwrap(list), current: unwrap(current)?.session.token ?? null };
    },
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: SESSIONS_KEY });
  const revoke = useMutation({
    mutationFn: async (token: string) => unwrap(await authClient.revokeSession({ token })),
    onSuccess: refresh,
  });
  const revokeOthers = useMutation({
    mutationFn: async () => unwrap(await authClient.revokeOtherSessions()),
    onSuccess: refresh,
  });
  const data = sessions.data;
  if (!data) return null;
  const list = [...data.list].sort((a, b) =>
    a.token === data.current
      ? -1
      : b.token === data.current
        ? 1
        : +new Date(b.updatedAt) - +new Date(a.updatedAt),
  );

  return (
    <Card className="py-4 shadow-none">
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h3 className="type-heading flex-1">{t("settings.sessions.title")}</h3>
          <Button
            variant="outline"
            onClick={() => revokeOthers.mutate()}
            disabled={revokeOthers.isPending || list.length < 2}
          >
            {t("settings.sessions.signOutOthers")}
          </Button>
        </div>
        <ul className="flex flex-col divide-y">
          {list.map((s) => (
            <li key={s.id} className="flex items-center gap-4 py-2">
              <span className="flex-1">
                {describeAgent(s.userAgent) || t("settings.sessions.unknownDevice")}
                {s.token === data.current && (
                  <span className="text-muted-foreground"> · {t("settings.sessions.thisDevice")}</span>
                )}
              </span>
              <span className="type-small text-muted-foreground">
                {intl.formatDate(s.updatedAt, { dateStyle: "medium", timeStyle: "short" })}
              </span>
              {s.token !== data.current && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => revoke.mutate(s.token)}
                  disabled={revoke.isPending}
                >
                  {t("settings.account.signOut")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
