import type { ModuleDetail, OutlineNodeDto } from "@sokra/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { GitBranch, MessageSquare, Play, Plus } from "lucide-react";
import { useState } from "react";
import { useIntl } from "react-intl";
import { Combobox } from "@/components/Combobox.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";

const WHOLE = "whole";

/** Chapters with their numbers, for choosing what to learn. */
export function numberedChapters(nodes: OutlineNodeDto[], prefix = ""): { id: string; label: string }[] {
  return nodes.flatMap((node, i) => {
    const number = prefix ? `${prefix}.${i + 1}` : String(i + 1);
    return [{ id: node.id, label: `${number} ${node.title}` }, ...numberedChapters(node.children, number)];
  });
}

/** Starts a session on a module chapter and opens it. */
export function useStartSession() {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (v: { moduleId: string; outlineNodeId: string | null }) => api.createSession(v),
    onSuccess: (session) => navigate({ to: "/sessions/$sessionId", params: { sessionId: session.id } }),
  });
}

function NewSession({ bare = false }: { bare?: boolean }) {
  const t = useT();
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const active = modules.data?.filter((m) => !m.archivedAt) ?? [];
  const [moduleId, setModuleId] = useState<string | null>(null);
  const chosen = moduleId ?? active[0]?.id ?? null;
  const module = useQuery({
    queryKey: ["module", chosen],
    queryFn: () => api.module(chosen ?? ""),
    enabled: Boolean(chosen),
  });
  const [chapter, setChapter] = useState(WHOLE);
  const start = useStartSession();
  const chapters = module.data ? numberedChapters((module.data as ModuleDetail).outline) : [];

  if (modules.data && active.length === 0) return <Placeholder>{t("sessions.noModules")}</Placeholder>;
  return (
    <section
      className={cn("flex flex-col gap-4", !bare && "rounded-lg border bg-card p-4 md:p-5")}
      aria-labelledby={bare ? undefined : "new-session"}
    >
      {!bare && (
        <h2 id="new-session" className="type-heading">
          {t("sessions.new")}
        </h2>
      )}
      <div className="flex flex-col gap-4 md:flex-row md:flex-wrap md:items-end">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="session-module">{t("sessions.module")}</Label>
          <Select
            value={chosen ?? undefined}
            onValueChange={(v) => {
              setModuleId(v);
              setChapter(WHOLE);
            }}
          >
            <SelectTrigger id="session-module" className="w-full max-md:h-11 md:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {active.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="session-chapter">{t("sessions.chapter")}</Label>
          <Combobox
            id="session-chapter"
            value={chapter}
            onChange={setChapter}
            options={[
              { value: WHOLE, label: t("sessions.wholeModule") },
              ...chapters.map((c) => ({ value: c.id, label: c.label })),
            ]}
            searchPlaceholder={t("combobox.searchChapter")}
            className="w-full md:w-80"
          />
        </div>
        <Button
          className="max-md:h-11"
          disabled={!chosen || start.isPending}
          onClick={() =>
            chosen && start.mutate({ moduleId: chosen, outlineNodeId: chapter === WHOLE ? null : chapter })
          }
        >
          <Play aria-hidden />
          {t("sessions.start")}
        </Button>
      </div>
    </section>
  );
}

/** Phones: "New session" opens module and chapter in a bottom sheet. */
function NewSessionSheet() {
  const t = useT();
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button>
          <Plus aria-hidden />
          {t("sessions.new")}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="px-4">
        <SheetHeader className="px-0 pb-0">
          <SheetTitle className="type-heading">{t("sessions.new")}</SheetTitle>
        </SheetHeader>
        <NewSession bare />
      </SheetContent>
    </Sheet>
  );
}

export function SessionsView() {
  const t = useT();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.sessions() });
  const intl = useIntl();
  const isMobile = useIsMobile();
  return (
    <Page title={t("view.session.title")} description={t("view.session.description")}>
      {isMobile ? <NewSessionSheet /> : <NewSession />}
      <section className="flex flex-col gap-2" aria-labelledby="recent-sessions">
        <h2
          id="recent-sessions"
          className="type-heading max-md:type-label max-md:text-muted-foreground max-md:uppercase"
        >
          {t("sessions.recent")}
        </h2>
        {sessions.data?.length === 0 && <p className="text-muted-foreground">{t("sessions.none")}</p>}
        <ul className="bleed! flex flex-col divide-y rounded-lg border bg-card max-md:bg-transparent">
          {sessions.data?.map((s) => (
            <li key={s.id} data-testid="session-row">
              <Link
                to="/sessions/$sessionId"
                params={{ sessionId: s.id }}
                className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-muted/50 md:gap-4"
              >
                <span className="grid shrink-0 place-items-center text-muted-foreground max-md:size-9 max-md:rounded-md max-md:bg-muted">
                  {s.forkedFromId ? (
                    <GitBranch aria-label={t("session.fork.badge")} className="size-4" />
                  ) : (
                    <MessageSquare aria-hidden className="size-4" />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{s.chapterLabel ?? s.title}</span>
                  <span className="truncate type-small text-muted-foreground">{s.moduleName}</span>
                </span>
                <span className="type-small text-muted-foreground max-md:hidden">
                  {t("sessions.messages", { count: s.messageCount })}
                </span>
                <span className="shrink-0 text-right type-small text-muted-foreground md:w-40">
                  {isMobile
                    ? intl.formatDate(s.updatedAt, { month: "short", day: "numeric" })
                    : intl.formatDate(s.updatedAt, { dateStyle: "medium", timeStyle: "short" })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </Page>
  );
}
