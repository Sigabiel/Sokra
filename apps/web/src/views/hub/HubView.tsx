import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Play, Upload } from "lucide-react";
import { useIntl } from "react-intl";
import { AppNotice } from "@/components/AppNotice.tsx";
import { StreakPill } from "@/components/streak/StreakWidgets.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { ModuleCardTile, ProposalList, StatTiles } from "@/views/flashcards/Overview.tsx";
import { StreakCard } from "./StreakCard.tsx";
import { WeekCard } from "./WeekCard.tsx";

/** The Learning Hub: what is due today, proposals to look at, and where the learner left off. */
export function HubView() {
  const t = useT();
  const intl = useIntl();
  const isMobile = useIsMobile();
  const overview = useQuery({ queryKey: ["cards", "overview"], queryFn: api.cardOverview });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.sessions() });
  const data = overview.data;
  const last = sessions.data?.[0];
  const recent = sessions.data?.slice(0, 5) ?? [];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 pt-2 pb-8 md:gap-6 md:px-10 md:py-8">
      {/* Phones: streak and upload in a small bar above the title. */}
      <div className="-mr-2 flex items-center justify-end gap-1 md:hidden">
        <StreakPill />
        <Button asChild variant="ghost" size="icon" className="size-11 rounded-full">
          <Link to="/material" aria-label={t("hub.upload")}>
            <Upload className="size-5" aria-hidden />
          </Link>
        </Button>
      </div>
      <header className="flex flex-col gap-4 md:flex-row md:items-start md:gap-3">
        <div className="flex flex-1 flex-col gap-1">
          <span className="type-small text-muted-foreground">
            {intl.formatDate(new Date(), { weekday: "long", month: "long", day: "numeric" })}
          </span>
          <h1 className="text-[30px] leading-9 font-semibold md:type-title">
            {data ? t("hub.greeting", { count: data.due }) : t("view.hub.title")}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="max-md:hidden">
            <StreakPill />
          </span>
          <Button asChild variant="outline" className="max-md:hidden">
            <Link to="/material">
              <Upload aria-hidden />
              {t("hub.upload")}
            </Link>
          </Button>
          <Button asChild className="max-md:h-11 max-md:flex-1">
            <Link to="/flashcards/review">
              <Play aria-hidden />
              {t("overview.startReview")}
            </Link>
          </Button>
        </div>
      </header>

      {/* Phones have no sidebar: the offer to install or turn on reminders sits here instead. */}
      {isMobile && <AppNotice />}

      <StreakCard />

      {data && <StatTiles overview={data} phoneTwo />}

      <WeekCard />

      {last && (
        <section
          className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-4 md:flex-row md:items-center md:gap-5 md:px-6 md:py-5"
          aria-labelledby="continue-learning"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span id="continue-learning" className="type-label text-muted-foreground">
              {t("hub.continue")}
            </span>
            <span className="type-heading truncate">{last.chapterLabel ?? last.title}</span>
            <span className="type-small text-muted-foreground">
              {[last.moduleName, intl.formatDate(last.updatedAt, { dateStyle: "medium", timeStyle: "short" })]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
          <Button asChild variant="outline" className="max-md:h-11">
            <Link to="/sessions/$sessionId" params={{ sessionId: last.id }}>
              {t("hub.continueButton")}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </section>
      )}

      {data && data.modules.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="hub-modules">
          <div className="flex items-baseline justify-between">
            <h2 id="hub-modules" className="type-heading">
              {t("hub.modules")}
            </h2>
            <Link to="/modules" className="type-small text-primary underline">
              {t("hub.allModules")}
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {data.modules.slice(0, 6).map((m) => (
              <ModuleCardTile key={m.moduleId} stats={m} />
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-2">
        {data && (
          <section
            className="flex flex-col gap-2 rounded-lg border bg-card px-4 py-4 md:px-5"
            aria-labelledby="hub-review"
          >
            <h2 id="hub-review" className="type-heading border-b pb-2">
              {t("overview.toReview")}
            </h2>
            <ProposalList overview={data} />
          </section>
        )}
        <section
          className="flex flex-col gap-2 rounded-lg border bg-card px-4 py-4 md:px-5"
          aria-labelledby="hub-sessions"
        >
          <h2 id="hub-sessions" className="type-heading border-b pb-2">
            {t("hub.recentSessions")}
          </h2>
          {sessions.isSuccess && recent.length === 0 && (
            <p className="text-muted-foreground">{t("sessions.none")}</p>
          )}
          <ul className="flex flex-col divide-y">
            {recent.map((s) => (
              <li key={s.id}>
                <Link
                  to="/sessions/$sessionId"
                  params={{ sessionId: s.id }}
                  className="flex items-center gap-3 py-2.5 hover:underline"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{s.chapterLabel ?? s.title}</span>
                    <span className="truncate type-small text-muted-foreground">{s.moduleName}</span>
                  </span>
                  <span className="type-small text-muted-foreground">
                    {intl.formatDate(s.updatedAt, { dateStyle: "medium" })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
