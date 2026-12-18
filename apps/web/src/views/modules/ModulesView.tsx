import type { ModuleSummary } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import { appBarIcon } from "@/components/AppBar.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table.tsx";
import { chipTabsList, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { NewModulePanel } from "./NewModulePanel.tsx";
import { GOALS, termCount, useExamFormat } from "./shared.tsx";

function ModuleCard({ module }: { module: ModuleSummary }) {
  const t = useT();
  const exam = useExamFormat();
  const terms = termCount(module.goals);
  return (
    <Link
      to="/modules/$moduleId"
      params={{ moduleId: module.id }}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-ring/50 focus-visible:outline-2 focus-visible:outline-ring"
      data-testid="module-card"
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className="type-heading">{module.name}</span>
        {module.examDate && (
          <span className="shrink-0 type-small text-muted-foreground">
            {t("modules.examOn", { date: exam.short(module.examDate) })}
          </span>
        )}
      </span>
      <span className="type-small text-muted-foreground">
        {[module.lecturer, t("modules.size", { chapters: module.chapterCount, terms })]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <span className="mt-auto flex flex-wrap gap-x-3 gap-y-1 type-small text-muted-foreground">
        {GOALS.map((goal) => (
          <span key={goal}>
            <strong className="font-medium text-foreground">{module.goals[goal]}</strong>{" "}
            {t(`goal.${goal}.short` as MessageKey)}
          </span>
        ))}
        {module.goals.unassigned > 0 && (
          <span>
            <strong className="font-medium text-foreground">{module.goals.unassigned}</strong>{" "}
            {t("goal.unassigned.short")}
          </span>
        )}
      </span>
    </Link>
  );
}

/** Active modules grouped by semester, newest semester name first; modules without one last. */
function ActiveModules({ modules }: { modules: ModuleSummary[] }) {
  const t = useT();
  const groups = new Map<string, ModuleSummary[]>();
  for (const module of modules) {
    const key = module.semester ?? "";
    groups.set(key, [...(groups.get(key) ?? []), module]);
  }
  const keys = [...groups.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : b.localeCompare(a)));
  if (modules.length === 0) return <Placeholder>{t("modules.noActive")}</Placeholder>;
  return (
    <div className="flex flex-col gap-8">
      {keys.map((key) => (
        <section key={key} className="flex flex-col gap-3">
          <h2 className="type-heading">{key || t("modules.noSemester")}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] gap-3">
            {groups.get(key)?.map((m) => (
              <ModuleCard key={m.id} module={m} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function ArchivedModules({ modules }: { modules: ModuleSummary[] }) {
  const t = useT();
  if (modules.length === 0) return <Placeholder>{t("modules.noArchived")}</Placeholder>;
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4 type-label">{t("modules.table.module")}</TableHead>
            <TableHead className="type-label max-md:hidden">{t("modules.table.semester")}</TableHead>
            <TableHead className="type-label max-md:hidden">{t("modules.table.longTerm")}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {modules.map((m) => (
            <TableRow key={m.id}>
              <TableCell className="pl-4">{m.name}</TableCell>
              <TableCell className="text-muted-foreground max-md:hidden">{m.semester ?? "–"}</TableCell>
              <TableCell className="max-md:hidden">
                {t("modules.table.keptOf", { kept: m.goals.long_term, total: termCount(m.goals) })}
              </TableCell>
              <TableCell className="pr-4 text-right">
                <Link
                  to="/modules/$moduleId"
                  params={{ moduleId: m.id }}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {t("modules.open")}
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function ModulesView() {
  const t = useT();
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const [creating, setCreating] = useState(false);
  const all = modules.data ?? [];
  const active = all.filter((m) => !m.archivedAt);
  const archived = all.filter((m) => m.archivedAt);

  return (
    <Page
      title={t("view.modules.title")}
      description={
        modules.isSuccess
          ? t("modules.summary", { total: all.length, active: active.length })
          : t("view.modules.description")
      }
      mobileActions={
        !creating && (
          <Button
            variant="ghost"
            size="icon"
            className={appBarIcon}
            aria-label={t("modules.new")}
            onClick={() => setCreating(true)}
          >
            <Plus className="text-primary" aria-hidden />
          </Button>
        )
      }
      actions={
        !creating && (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            {t("modules.new")}
          </Button>
        )
      }
    >
      <div className="grid items-start gap-6 md:gap-8 lg:grid-cols-[1fr_auto]">
        {modules.isSuccess && all.length === 0 && !creating ? (
          <Placeholder>
            <p className="mb-4">{t("modules.empty")}</p>
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              {t("modules.new")}
            </Button>
          </Placeholder>
        ) : (
          <Tabs defaultValue="active" className="gap-6">
            <TabsList
              variant="line"
              className={cn(
                "scrollbar-none w-full justify-start overflow-x-auto border-b pb-1",
                chipTabsList,
              )}
            >
              <TabsTrigger value="active" className="flex-none px-3">
                {t("modules.tab.active", { count: active.length })}
              </TabsTrigger>
              <TabsTrigger value="archived" className="flex-none px-3">
                {t("modules.tab.archived", { count: archived.length })}
              </TabsTrigger>
              <TabsTrigger value="all" className="flex-none px-3">
                {t("modules.tab.all")}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="active">
              <ActiveModules modules={active} />
            </TabsContent>
            <TabsContent value="archived">
              <ArchivedModules modules={archived} />
            </TabsContent>
            <TabsContent value="all" className="flex flex-col gap-8">
              <ActiveModules modules={active} />
              {archived.length > 0 && (
                <section className="flex flex-col gap-3">
                  <h2 className="type-heading">{t("modules.archived")}</h2>
                  <ArchivedModules modules={archived} />
                </section>
              )}
              <p className="type-small text-muted-foreground">{t("modules.archiveNote")}</p>
            </TabsContent>
          </Tabs>
        )}
        {creating && (
          <div className="max-lg:order-first">
            <NewModulePanel onCancel={() => setCreating(false)} />
          </div>
        )}
      </div>
    </Page>
  );
}
