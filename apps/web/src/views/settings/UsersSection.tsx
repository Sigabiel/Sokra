import type { AdminUserDto, InviteDto, ResetLink } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useIntl } from "react-intl";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { ErrorLine, useAuthState } from "@/views/auth/AuthGate.tsx";
import { ConfirmDialog } from "@/views/flashcards/ConfirmDialog.tsx";
import { Section } from "./Section.tsx";

const USERS_KEY = ["admin", "users"] as const;
const INVITES_KEY = ["admin", "invites"] as const;

/** Users and invite codes, for admins of an online Sokra (docs/mockups/Settings.html, Users and invites). */
export function UsersSection() {
  const t = useT();
  const [inviting, setInviting] = useState(false);
  return (
    <Section
      id="users"
      title={t("settings.users.title")}
      description={t("settings.users.description")}
      actions={<Button onClick={() => setInviting(true)}>{t("settings.invites.create")}</Button>}
    >
      <UsersTable />
      <InvitesCard />
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </Section>
  );
}

function methodLabel(method: string, providers: { id: string; label: string }[], t: ReturnType<typeof useT>) {
  if (method === "password") return t("settings.users.method.password");
  if (method === "passkey") return t("settings.users.method.passkey");
  return providers.find((p) => p.id === method)?.label ?? method;
}

function UsersTable() {
  const t = useT();
  const intl = useIntl();
  const state = useAuthState();
  const me = state.data?.user?.id;
  const providers = state.data?.providers ?? [];
  const queryClient = useQueryClient();
  const users = useQuery({ queryKey: USERS_KEY, queryFn: api.admin.users });
  const refresh = () => queryClient.invalidateQueries({ queryKey: USERS_KEY });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; role?: "admin" | "user"; disabled?: boolean }) =>
      api.admin.updateUser(id, body),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: api.admin.deleteUser, onSuccess: refresh });
  const reset = useMutation({ mutationFn: api.admin.resetLink });
  const [deleting, setDeleting] = useState<AdminUserDto | null>(null);
  const [link, setLink] = useState<{ user: AdminUserDto; link: ResetLink } | null>(null);

  return (
    <Card className="py-2 shadow-none">
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("auth.name")}</TableHead>
              <TableHead>{t("settings.users.role")}</TableHead>
              <TableHead className="max-md:hidden">{t("settings.users.signsInWith")}</TableHead>
              <TableHead className="max-md:hidden">{t("settings.users.lastActive")}</TableHead>
              <TableHead className="w-0" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {(users.data ?? []).map((u) => (
              <TableRow key={u.id} className={u.disabled ? "text-muted-foreground" : undefined}>
                <TableCell>
                  <div className="flex flex-col">
                    <span>
                      {u.name}
                      {u.id === me && (
                        <span className="text-muted-foreground"> · {t("settings.users.you")}</span>
                      )}
                    </span>
                    <span className="type-small text-muted-foreground">{u.email}</span>
                  </div>
                </TableCell>
                <TableCell>
                  {u.disabled ? (
                    <Badge variant="outline">{t("settings.users.disabled")}</Badge>
                  ) : u.role === "admin" ? (
                    <Badge variant="secondary">{t("settings.account.admin")}</Badge>
                  ) : (
                    t("settings.users.member")
                  )}
                </TableCell>
                <TableCell className="max-md:hidden">
                  {u.methods.length
                    ? u.methods.map((m) => methodLabel(m, providers, t)).join(", ")
                    : t("settings.users.noMethod")}
                </TableCell>
                <TableCell className="text-muted-foreground max-md:hidden">
                  {u.lastActiveAt ? intl.formatDate(u.lastActiveAt, { dateStyle: "medium" }) : "–"}
                </TableCell>
                <TableCell className="text-right">
                  {u.id !== me && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t("settings.users.actions", { name: u.name })}
                        >
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() =>
                            reset.mutate(u.id, { onSuccess: (result) => setLink({ user: u, link: result }) })
                          }
                        >
                          {t("settings.users.resetLink")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() =>
                            update.mutate({ id: u.id, role: u.role === "admin" ? "user" : "admin" })
                          }
                        >
                          {t(u.role === "admin" ? "settings.users.makeMember" : "settings.users.makeAdmin")}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => update.mutate({ id: u.id, disabled: !u.disabled })}>
                          {t(u.disabled ? "settings.users.enable" : "settings.users.disable")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(u)}>
                          {t("settings.users.delete")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ErrorLine error={update.error ?? remove.error ?? reset.error} />
        <ConfirmDialog
          open={deleting !== null}
          onOpenChange={(open) => !open && setDeleting(null)}
          title={t("settings.users.deleteTitle", { name: deleting?.name ?? "" })}
          body={t("settings.users.deleteBody")}
          action={t("settings.users.delete")}
          onConfirm={() => deleting && remove.mutate(deleting.id)}
        />
        {link && (
          <CopyDialog
            title={t("settings.users.resetTitle", { name: link.user.name })}
            description={t("settings.users.resetBody", {
              date: intl.formatDate(link.link.expiresAt, { dateStyle: "medium", timeStyle: "short" }),
            })}
            value={link.link.url}
            onClose={() => setLink(null)}
          />
        )}
      </CardContent>
    </Card>
  );
}

const STATUS: Record<InviteDto["status"], MessageKey> = {
  active: "settings.invites.status.active",
  used: "settings.invites.status.used",
  expired: "settings.invites.status.expired",
  revoked: "settings.invites.status.revoked",
};

function inviteUrl(code: string) {
  return `${window.location.origin}/?invite=${code}`;
}

function InvitesCard() {
  const t = useT();
  const intl = useIntl();
  const queryClient = useQueryClient();
  const invites = useQuery({ queryKey: INVITES_KEY, queryFn: api.admin.invites });
  const revoke = useMutation({
    mutationFn: api.admin.revokeInvite,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: INVITES_KEY }),
  });
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (code: string) => {
    void navigator.clipboard?.writeText(inviteUrl(code)).then(() => setCopied(code));
  };
  const list = invites.data ?? [];

  return (
    <Card className="py-4 shadow-none">
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="type-heading">{t("settings.invites.title")}</h3>
          <p className="type-small text-muted-foreground">{t("settings.invites.description")}</p>
        </div>
        {list.length === 0 ? (
          <p className="type-small text-muted-foreground">{t("settings.invites.empty")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("settings.invites.code")}</TableHead>
                <TableHead>{t("settings.invites.note")}</TableHead>
                <TableHead>{t("settings.invites.used")}</TableHead>
                <TableHead>{t("settings.invites.validUntil")}</TableHead>
                <TableHead>{t("settings.invites.statusLabel")}</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((invite) => (
                <TableRow
                  key={invite.code}
                  className={invite.status === "active" ? undefined : "text-muted-foreground"}
                >
                  <TableCell className="type-mono">{invite.code}</TableCell>
                  <TableCell>{invite.note || "–"}</TableCell>
                  <TableCell>
                    {t("settings.invites.usedCount", { uses: invite.uses, max: invite.maxUses })}
                    {invite.usedBy && (
                      <span className="type-small block text-muted-foreground">{invite.usedBy}</span>
                    )}
                  </TableCell>
                  <TableCell>{intl.formatDate(invite.expiresAt, { dateStyle: "medium" })}</TableCell>
                  <TableCell>{t(STATUS[invite.status])}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {invite.status === "active" && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => copy(invite.code)}>
                          {copied === invite.code ? t("settings.invites.copied") : t("settings.invites.copy")}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => revoke.mutate(invite.code)}>
                          {t("settings.invites.revoke")}
                        </Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <ErrorLine error={revoke.error} />
      </CardContent>
    </Card>
  );
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ note: "", maxUses: "1", days: "14" });
  const create = useMutation({
    mutationFn: () =>
      api.admin.createInvite({
        note: form.note.trim(),
        maxUses: Number(form.maxUses),
        days: Number(form.days),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: INVITES_KEY }),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  if (create.data)
    return (
      <CopyDialog
        title={t("settings.invites.createdTitle")}
        description={t("settings.invites.createdBody", { code: create.data.code })}
        value={inviteUrl(create.data.code)}
        onClose={onClose}
      />
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{t("settings.invites.create")}</DialogTitle>
            <DialogDescription>{t("settings.invites.createBody")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="invite-note">{t("settings.invites.note")}</Label>
            <Input
              id="invite-note"
              maxLength={100}
              placeholder={t("settings.invites.notePlaceholder")}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </div>
          <div className="flex gap-4">
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="invite-uses">{t("settings.invites.maxUses")}</Label>
              <Input
                id="invite-uses"
                type="number"
                min={1}
                max={100}
                required
                value={form.maxUses}
                onChange={(e) => setForm({ ...form, maxUses: e.target.value })}
              />
            </div>
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="invite-days">{t("settings.invites.days")}</Label>
              <Input
                id="invite-days"
                type="number"
                min={1}
                max={365}
                required
                value={form.days}
                onChange={(e) => setForm({ ...form, days: e.target.value })}
              />
            </div>
          </div>
          <ErrorLine error={create.error} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {t("settings.invites.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Shows a link once, with a copy button: a new invite, or a password reset link. */
function CopyDialog({
  title,
  description,
  value,
  onClose,
}: {
  title: string;
  description: string;
  value: string;
  onClose: () => void;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input readOnly value={value} className="type-mono" onFocus={(e) => e.target.select()} />
          <Button
            variant="outline"
            onClick={() => void navigator.clipboard?.writeText(value).then(() => setCopied(true))}
          >
            {copied ? t("settings.invites.copied") : t("settings.invites.copy")}
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>{t("common.done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
