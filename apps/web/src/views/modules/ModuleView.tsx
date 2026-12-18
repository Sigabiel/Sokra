import type { ModuleDetail } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SidebarTrigger } from "@/components/ui/sidebar.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { ApiError, api } from "@/lib/api.ts";
import { MaterialBrowser, SearchField, SearchResults } from "@/views/material/MaterialView.tsx";
import { useResearchRuns } from "@/views/research/parts.tsx";
import { ExtractionPanel } from "./ExtractionPanel.tsx";
import { ModuleSettingsDialog, PasteOutlineDialog } from "./ModuleSettingsDialog.tsx";
import { type GoalFilter, OutlineEditor } from "./OutlineEditor.tsx";
import { GOALS, GoalDot, termCount, useExamFormat } from "./shared.tsx";

function ExamLine({ module }: { module: ModuleDetail }) {
  const t = useT();
  const exam = useExamFormat();
  const parts: string[] = [];
  if (module.lecturer) parts.push(module.lecturer);
  if (module.examDate) {
    const days = exam.daysUntil(module.examDate);
    parts.push(t("module.exam", { date: exam.long(module.examDate) }));
    parts.push(days >= 0 ? t("module.examIn", { days }) : t("module.examPassed"));
  } else {
    parts.push(t("module.noExam"));
  }
  return <p className="text-muted-foreground">{parts.join(" · ")}</p>;
}

const useResearchRun = (moduleId: string) => useResearchRuns().data?.find((r) => r.moduleId === moduleId);

/** Research modules: where their research run is, and a link to it. */
function ResearchLine({ moduleId }: { moduleId: string }) {
  const t = useT();
  const run = useResearchRun(moduleId);
  if (!run) return <p className="text-muted-foreground">{t("module.research")}</p>;
  return (
    <p className="text-muted-foreground">
      {t("module.research")} ·{" "}
      {run.appliedAt && <>{t("module.research.sources", { count: run.sourcesKept })} · </>}
      <Link
        to="/research/$runId"
        params={{ runId: run.id }}
        className="text-primary underline-offset-4 hover:underline"
        data-testid="module-research-link"
      >
        {run.status !== "done"
          ? t("module.research.progress", { value: run.progress })
          : run.appliedAt
            ? t("module.research.plan")
            : t("module.research.review")}
      </Link>
    </p>
  );
}

/** In place of concept extraction: the module was built by research, and the plan stays as accepted. */
function ResearchPanel({ moduleId }: { moduleId: string }) {
  const t = useT();
  const run = useResearchRun(moduleId);
  return (
    <aside className="flex flex-col gap-2 rounded-lg border bg-card p-4" data-testid="research-panel">
      <h2 className="type-heading">{t("module.research.panel.title")}</h2>
      <p className="type-small text-muted-foreground">
        {t("module.research.panel.text", { count: run?.sourcesKept ?? 0 })}
      </p>
      {run && (
        <Link
          to="/research/$runId"
          params={{ runId: run.id }}
          className="type-small text-primary underline-offset-4 hover:underline"
        >
          {t("module.research.panel.link")}
        </Link>
      )}
    </aside>
  );
}

/** "What you keep": counts per learning goal and what each one means for this module. */
function KeepPanel({ module }: { module: ModuleDetail }) {
  const t = useT();
  const exam = useExamFormat();
  const rows = [...GOALS, "unassigned" as const];
  return (
    <aside className="flex flex-col gap-3 rounded-lg border bg-card p-4" aria-labelledby="keep-title">
      <h2 id="keep-title" className="type-heading">
        {t("module.keep.title")}
      </h2>
      <ul className="flex flex-col">
        {rows.map((goal) => (
          <li key={goal} className="flex items-center gap-2 border-b py-2 last:border-b-0">
            <GoalDot goal={goal} />
            <span className="flex-1">{t(`goal.${goal}.label` as MessageKey)}</span>
            <span className="type-mono">{module.goals[goal]}</span>
          </li>
        ))}
      </ul>
      <p className="type-small text-muted-foreground">
        {module.examDate
          ? t("module.keep.explain", { date: exam.long(module.examDate) })
          : t("module.keep.explainNoExam")}
      </p>
    </aside>
  );
}

function GoalFilterBar({
  module,
  value,
  onChange,
}: {
  module: ModuleDetail;
  value: GoalFilter;
  onChange: (filter: GoalFilter) => void;
}) {
  const t = useT();
  const options: GoalFilter[] = [
    "all",
    ...GOALS,
    ...(module.goals.unassigned > 0 ? ["unassigned" as const] : []),
  ];
  return (
    <ToggleGroup
      type="single"
      size="sm"
      value={value}
      onValueChange={(v) => v && onChange(v as GoalFilter)}
      aria-label={t("outline.filter")}
      className="self-start rounded-md bg-muted p-0.5"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option}
          value={option}
          className="px-2.5 type-small data-[state=on]:bg-card data-[state=on]:shadow-sm"
        >
          {option === "all" ? t("outline.filterAll") : t(`goal.${option}.label` as MessageKey)}{" "}
          {option === "all" ? termCount(module.goals) : module.goals[option]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function ModuleContent({ module }: { module: ModuleDetail }) {
  const t = useT();
  const [filter, setFilter] = useState<GoalFilter>("all");
  const [settings, setSettings] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [query, setQuery] = useState("");
  const empty = module.outline.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-10 py-8">
      <header className="flex items-start gap-3">
        <SidebarTrigger className="-ml-2 mt-0.5 md:hidden" />
        <div className="flex flex-1 flex-col gap-1">
          <nav
            aria-label={t("module.breadcrumb")}
            className="flex items-center gap-1 type-small text-muted-foreground"
          >
            <Link to="/modules" className="underline-offset-4 hover:underline">
              {t("nav.modules")}
            </Link>
            {module.semester && (
              <>
                <ChevronRight aria-hidden className="size-3" />
                <span>{module.semester}</span>
              </>
            )}
          </nav>
          <h1 className="flex items-center gap-3 type-title">
            {module.name}
            {module.archivedAt && <Badge variant="secondary">{t("module.archivedBadge")}</Badge>}
          </h1>
          {module.kind === "research" ? <ResearchLine moduleId={module.id} /> : <ExamLine module={module} />}
        </div>
        <Button variant="outline" onClick={() => setSettings(true)}>
          {t("module.settings.open")}
        </Button>
      </header>

      <Tabs defaultValue="structure" className="gap-6">
        <TabsList variant="line" className="w-full justify-start border-b pb-1">
          <TabsTrigger value="structure" className="flex-none px-3">
            {t("module.tab.structure")}
          </TabsTrigger>
          <TabsTrigger value="material" className="flex-none px-3">
            {t("module.tab.material")}
          </TabsTrigger>
          {(["sessions", "cards"] as const).map((tab) => (
            <TabsTrigger key={tab} value={tab} disabled className="flex-none px-3">
              {t(`module.tab.${tab}` as MessageKey)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="structure">
          {empty ? (
            <div className="flex max-w-2xl flex-col gap-4">
              <Placeholder>{t("outline.empty")}</Placeholder>
              <OutlineEditor module={module} filter="all" onPaste={() => setPasting(true)} />
            </div>
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-[1fr_18rem]">
              <div className="flex min-w-0 flex-col gap-4">
                <p className="max-w-prose text-muted-foreground">
                  {t(module.kind === "research" ? "outline.introResearch" : "outline.intro")}
                </p>
                <GoalFilterBar module={module} value={filter} onChange={setFilter} />
                <OutlineEditor module={module} filter={filter} onPaste={() => setPasting(true)} />
              </div>
              <div className="flex flex-col gap-4">
                <KeepPanel module={module} />
                {module.kind === "research" ? (
                  <ResearchPanel moduleId={module.id} />
                ) : (
                  <ExtractionPanel module={module} />
                )}
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value="material" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <p className="max-w-prose text-muted-foreground">{t("module.material.intro")}</p>
            <SearchField value={query} onChange={setQuery} />
          </div>
          {query.trim().length > 1 ? (
            <SearchResults query={query} moduleId={module.id} />
          ) : (
            <MaterialBrowser moduleId={module.id} />
          )}
        </TabsContent>
      </Tabs>

      {settings && <ModuleSettingsDialog module={module} onClose={() => setSettings(false)} />}
      {pasting && <PasteOutlineDialog moduleId={module.id} onClose={() => setPasting(false)} />}
    </div>
  );
}

export function ModuleView() {
  const t = useT();
  const { moduleId } = useParams({ from: "/modules/$moduleId" });
  const module = useQuery({
    queryKey: ["module", moduleId],
    queryFn: () => api.module(moduleId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });

  if (module.data) return <ModuleContent module={module.data} />;
  const notFound = module.error instanceof ApiError && module.error.status === 404;
  return (
    <Page title={t("view.module.title")} description={t("view.module.description")}>
      {notFound && <Placeholder>{t("view.module.notFound")}</Placeholder>}
    </Page>
  );
}
