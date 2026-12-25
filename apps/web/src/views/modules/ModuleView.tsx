import type { ModuleDetail } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { ChevronRight, MoreVertical } from "lucide-react";
import { useState } from "react";
import { AppBar, appBarIcon } from "@/components/AppBar.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { ApiError, api } from "@/lib/api.ts";
import { ModuleLectures } from "@/views/lectures/ModuleLectures.tsx";
import { MaterialBrowser, SearchField, SearchResults } from "@/views/material/MaterialView.tsx";
import { useResearchRuns } from "@/views/research/parts.tsx";
import { ExtractionPanel } from "./ExtractionPanel.tsx";
import { ModuleGuide } from "./ModuleGuide.tsx";
import { ModuleSettingsDialog, PasteOutlineDialog } from "./ModuleSettingsDialog.tsx";
import { type GoalFilter, OutlineEditor } from "./OutlineEditor.tsx";
import { SectionLinksPanel } from "./SectionLinksPanel.tsx";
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

/** The app bar's second line on phones: lecturer and days until the exam. */
function useShortExamLine(module: ModuleDetail) {
  const t = useT();
  const exam = useExamFormat();
  const parts: string[] = [];
  if (module.lecturer) parts.push(module.lecturer);
  if (module.examDate) {
    const days = exam.daysUntil(module.examDate);
    parts.push(days >= 0 ? t("module.examIn", { days }) : t("module.examPassed"));
  }
  return parts.join(" · ");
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
    <aside
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 max-md:hidden"
      aria-labelledby="keep-title"
    >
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
      className="scrollbar-none max-w-full self-start overflow-x-auto rounded-md bg-muted p-0.5 max-md:chip-row max-md:w-auto max-md:max-w-none max-md:self-stretch max-md:rounded-none max-md:bg-transparent max-md:py-0"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option}
          value={option}
          className="shrink-0 px-2.5 type-small data-[state=on]:bg-card data-[state=on]:shadow-sm max-md:chip! max-md:shadow-none!"
        >
          {option === "all" ? t("outline.filterAll") : t(`goal.${option}.label` as MessageKey)}{" "}
          <span className="max-md:text-muted-foreground">
            {option === "all" ? termCount(module.goals) : module.goals[option]}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function ModuleContent({ module, review }: { module: ModuleDetail; review: boolean }) {
  const t = useT();
  const [filter, setFilter] = useState<GoalFilter>(
    review && module.goals.unassigned > 0 ? "unassigned" : "all",
  );
  const [tab, setTab] = useState("structure");
  const [settings, setSettings] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [query, setQuery] = useState("");
  const empty = module.outline.length === 0;
  const isMobile = useIsMobile();
  const examLine = useShortExamLine(module);
  const subtitle = module.kind === "research" ? t("module.research") : examLine;

  const tabs = (
    <TabsList
      variant="line"
      className="scrollbar-none w-full justify-start overflow-x-auto border-b pb-1 max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:px-2"
    >
      <TabsTrigger value="structure" className="flex-none px-3">
        {t("module.tab.structure")}
      </TabsTrigger>
      <TabsTrigger value="material" className="flex-none px-3">
        {t("module.tab.material")}
      </TabsTrigger>
    </TabsList>
  );

  return (
    <Tabs
      value={tab}
      onValueChange={setTab}
      className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 pb-8 md:gap-6 md:px-10 md:py-8"
    >
      {isMobile ? (
        <AppBar
          back="/modules"
          title={module.name}
          subtitle={subtitle}
          actions={
            <Button
              variant="ghost"
              size="icon"
              className={appBarIcon}
              aria-label={t("module.settings.open")}
              onClick={() => setSettings(true)}
            >
              <MoreVertical aria-hidden />
            </Button>
          }
        >
          {tabs}
        </AppBar>
      ) : (
        <header className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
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
            <h1 className="flex flex-wrap items-center gap-x-3 text-[28px] leading-[34px] font-semibold md:type-title">
              {module.name}
              {module.archivedAt && <Badge variant="secondary">{t("module.archivedBadge")}</Badge>}
            </h1>
            {module.kind === "research" ? (
              <ResearchLine moduleId={module.id} />
            ) : (
              <ExamLine module={module} />
            )}
          </div>
          <Button variant="outline" onClick={() => setSettings(true)}>
            {t("module.settings.open")}
          </Button>
        </header>
      )}
      {module.unlocking && !empty && <ModuleLectures module={module} />}
      {/* The guide walks through material and concept extraction; research did both already. */}
      {module.kind !== "research" && (
        <ModuleGuide
          module={module}
          onPaste={() => {
            setTab("structure");
            setPasting(true);
          }}
          onShowMaterial={() => setTab("material")}
          onShowProposals={() => {
            setTab("structure");
            setFilter(module.goals.unassigned > 0 ? "unassigned" : "all");
            document.getElementById("module-outline")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
      )}
      {!isMobile && tabs}
      <TabsContent value="structure" id="module-outline" className="scroll-mt-4">
        {empty ? (
          <div className="flex max-w-2xl flex-col gap-4">
            <Placeholder>{t("outline.empty")}</Placeholder>
            <OutlineEditor module={module} filter="all" onPaste={() => setPasting(true)} />
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[1fr_18rem]">
            <div className="flex min-w-0 flex-col gap-4">
              <p className="max-w-prose text-muted-foreground max-md:hidden">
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
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
          <p className="max-w-prose text-muted-foreground">{t("module.material.intro")}</p>
          <SearchField value={query} onChange={setQuery} />
        </div>
        {query.trim().length > 1 ? (
          <SearchResults query={query} moduleId={module.id} />
        ) : (
          <>
            <SectionLinksPanel module={module} />
            <MaterialBrowser moduleId={module.id} />
          </>
        )}
      </TabsContent>

      {settings && <ModuleSettingsDialog module={module} onClose={() => setSettings(false)} />}
      {pasting && <PasteOutlineDialog moduleId={module.id} onClose={() => setPasting(false)} />}
    </Tabs>
  );
}

export function ModuleView() {
  const t = useT();
  const { moduleId } = useParams({ from: "/modules/$moduleId" });
  const { review } = useSearch({ from: "/modules/$moduleId" });
  const module = useQuery({
    queryKey: ["module", moduleId],
    queryFn: () => api.module(moduleId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });

  if (module.data)
    return <ModuleContent key={module.data.id} module={module.data} review={review === "proposals"} />;
  const notFound = module.error instanceof ApiError && module.error.status === 404;
  return (
    <Page title={t("view.module.title")} description={t("view.module.description")} back="/modules">
      {notFound && <Placeholder>{t("view.module.notFound")}</Placeholder>}
    </Page>
  );
}
