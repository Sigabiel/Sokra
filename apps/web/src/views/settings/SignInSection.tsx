import type { OidcProviderDto, OidcProviderInput, RegistrationMode } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group.tsx";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { AUTH_STATE_KEY, ErrorLine, useAuthState } from "@/views/auth/AuthGate.tsx";
import { ConfirmDialog } from "@/views/flashcards/ConfirmDialog.tsx";
import { Section } from "./Section.tsx";

const SIGN_IN_KEY = ["admin", "sign-in"] as const;

const MODES: { value: RegistrationMode; label: MessageKey; body: MessageKey }[] = [
  { value: "invite", label: "settings.signIn.mode.invite", body: "settings.signIn.mode.inviteBody" },
  { value: "open", label: "settings.signIn.mode.open", body: "settings.signIn.mode.openBody" },
  { value: "closed", label: "settings.signIn.mode.closed", body: "settings.signIn.mode.closedBody" },
];

/** Who may create an account and how people sign in, for admins of an online Sokra. */
export function SignInSection() {
  const t = useT();
  const state = useAuthState();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: SIGN_IN_KEY, queryFn: api.admin.signIn });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: SIGN_IN_KEY });
    void queryClient.invalidateQueries({ queryKey: AUTH_STATE_KEY });
  };
  const update = useMutation({ mutationFn: api.admin.updateSignIn, onSuccess: refresh });
  const id = useId();
  const data = settings.data;
  const publicUrl = state.data?.publicUrl ?? "";

  return (
    <Section id="signin" title={t("settings.signIn.title")} description={t("settings.signIn.description")}>
      <Card className="py-4 shadow-none">
        <CardContent className="flex flex-col gap-1">
          <span className="type-label text-muted-foreground">{t("settings.signIn.address")}</span>
          <span className="type-mono">{publicUrl}</span>
          <p className="type-small text-muted-foreground">{t("settings.signIn.addressNote")}</p>
        </CardContent>
      </Card>
      {data && (
        <>
          <Card className="py-4 shadow-none">
            <CardContent className="flex flex-col gap-3">
              <h3 className="type-heading">{t("settings.signIn.newAccounts")}</h3>
              <RadioGroup
                className="grid grid-cols-1 gap-3 md:grid-cols-3"
                value={data.registration}
                onValueChange={(value) => update.mutate({ registration: value as RegistrationMode })}
              >
                {MODES.map((mode) => (
                  <Label
                    key={mode.value}
                    htmlFor={`${id}-${mode.value}`}
                    className="flex cursor-pointer items-start gap-3 rounded-md border p-3 font-normal has-data-[state=checked]:border-primary"
                  >
                    <RadioGroupItem id={`${id}-${mode.value}`} value={mode.value} className="mt-0.5" />
                    <span className="flex flex-col gap-1">
                      <span className="font-medium">{t(mode.label)}</span>
                      <span className="type-small text-muted-foreground">{t(mode.body)}</span>
                    </span>
                  </Label>
                ))}
              </RadioGroup>
            </CardContent>
          </Card>
          <Card className="py-4 shadow-none">
            <CardContent className="flex flex-col gap-3">
              <h3 className="type-heading">{t("settings.signIn.methods")}</h3>
              <div className="flex items-center gap-3">
                <Checkbox id={`${id}-passkey`} checked disabled />
                <Label htmlFor={`${id}-passkey`} className="flex-1 font-normal">
                  {t("settings.users.method.passkey")}
                </Label>
                <span className="type-small text-muted-foreground">{t("settings.signIn.alwaysOn")}</span>
              </div>
              <div className="flex items-center gap-3">
                <Checkbox
                  id={`${id}-password`}
                  checked={data.passwordEnabled}
                  onCheckedChange={(checked) => update.mutate({ passwordEnabled: checked === true })}
                />
                <Label htmlFor={`${id}-password`} className="flex-1 font-normal">
                  {t("settings.signIn.password")}
                </Label>
                <span className="type-small text-muted-foreground">
                  {t("auth.passwordHint", { count: state.data?.minPasswordLength ?? 12 })}
                </span>
              </div>
              <ErrorLine error={update.error} />
            </CardContent>
          </Card>
          <ProvidersCard providers={data.providers} publicUrl={publicUrl} onChange={refresh} />
        </>
      )}
    </Section>
  );
}

function ProvidersCard({
  providers,
  publicUrl,
  onChange,
}: {
  providers: OidcProviderDto[];
  publicUrl: string;
  onChange: () => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState<OidcProviderDto | "new" | null>(null);
  const [deleting, setDeleting] = useState<OidcProviderDto | null>(null);
  const remove = useMutation({ mutationFn: api.admin.deleteProvider, onSuccess: onChange });

  return (
    <Card className="py-4 shadow-none">
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-1 flex-col gap-1">
            <h3 className="type-heading">{t("settings.signIn.oidc")}</h3>
            <p className="type-small text-muted-foreground">{t("settings.signIn.oidcDescription")}</p>
          </div>
          {editing === null && (
            <Button variant="outline" onClick={() => setEditing("new")}>
              {t("settings.signIn.addProvider")}
            </Button>
          )}
        </div>
        {providers.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("settings.signIn.provider")}</TableHead>
                <TableHead>{t("settings.signIn.issuer")}</TableHead>
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {providers.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{p.label}</TableCell>
                  <TableCell className="type-mono text-muted-foreground">{p.issuer}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>
                      {t("settings.signIn.edit")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeleting(p)}>
                      {t("settings.signIn.remove")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {editing !== null && (
          <ProviderForm
            key={editing === "new" ? "new" : editing.id}
            provider={editing === "new" ? null : editing}
            publicUrl={publicUrl}
            onDone={() => {
              setEditing(null);
              onChange();
            }}
            onCancel={() => setEditing(null)}
          />
        )}
        <ErrorLine error={remove.error} />
        <ConfirmDialog
          open={deleting !== null}
          onOpenChange={(open) => !open && setDeleting(null)}
          title={t("settings.signIn.removeTitle", { provider: deleting?.label ?? "" })}
          body={t("settings.signIn.removeBody")}
          action={t("settings.signIn.remove")}
          onConfirm={() => deleting && remove.mutate(deleting.id)}
        />
      </CardContent>
    </Card>
  );
}

/** "Authentik" → "authentik": the id in the redirect URL, fixed once the provider is saved. */
function slug(label: string) {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

function ProviderForm({
  provider,
  publicUrl,
  onDone,
  onCancel,
}: {
  provider: OidcProviderDto | null;
  publicUrl: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const id = useId();
  const [form, setForm] = useState<OidcProviderInput>({
    id: provider?.id ?? "",
    label: provider?.label ?? "",
    issuer: provider?.issuer ?? "",
    clientId: provider?.clientId ?? "",
    clientSecret: "",
  });
  const providerId = provider?.id ?? (slug(form.label) || "provider");
  const redirect = `${publicUrl}/api/auth/callback/${providerId}`;
  const [copied, setCopied] = useState(false);
  const save = useMutation({
    mutationFn: () => api.admin.saveProvider({ ...form, id: providerId, label: form.label.trim() }),
    onSuccess: onDone,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  const field = (key: keyof OidcProviderInput) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
  });

  return (
    <form className="flex flex-col gap-4 rounded-md border p-4" onSubmit={submit}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-label`}>{t("settings.signIn.label")}</Label>
          <Input id={`${id}-label`} required maxLength={40} placeholder="Authentik" {...field("label")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-issuer`}>{t("settings.signIn.issuer")}</Label>
          <Input
            id={`${id}-issuer`}
            type="url"
            required
            placeholder="https://auth.example.org/application/o/sokra/"
            {...field("issuer")}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-client`}>{t("settings.signIn.clientId")}</Label>
          <Input id={`${id}-client`} required autoComplete="off" {...field("clientId")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-secret`}>{t("settings.signIn.clientSecret")}</Label>
          <Input
            id={`${id}-secret`}
            type="password"
            autoComplete="new-password"
            required={!provider}
            placeholder={provider ? t("settings.signIn.secretKept") : undefined}
            {...field("clientSecret")}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="type-label text-muted-foreground">{t("settings.signIn.redirect")}</span>
        <div className="flex gap-2">
          <Input readOnly value={redirect} className="type-mono" aria-label={t("settings.signIn.redirect")} />
          <Button
            type="button"
            variant="outline"
            onClick={() => void navigator.clipboard?.writeText(redirect).then(() => setCopied(true))}
          >
            {copied ? t("settings.invites.copied") : t("settings.invites.copy")}
          </Button>
        </div>
        <p className="type-small text-muted-foreground">{t("settings.signIn.redirectNote")}</p>
      </div>
      <ErrorLine error={save.error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {t("settings.signIn.saveProvider")}
        </Button>
      </div>
    </form>
  );
}
