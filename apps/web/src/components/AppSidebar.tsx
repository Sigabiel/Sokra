import { useQuery } from "@tanstack/react-query";
import { Link, useMatchRoute } from "@tanstack/react-router";
import {
  BookOpenText,
  ChartColumn,
  FileText,
  Layers,
  type LucideIcon,
  MessageSquareText,
  Network,
  Settings,
  SquareStack,
} from "lucide-react";
import { AppNotice } from "@/components/AppNotice.tsx";
import { ServerStatus } from "@/components/ServerStatus.tsx";
import { SidebarStreak } from "@/components/streak/StreakWidgets.tsx";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { isActive, useResearchRuns } from "@/views/research/parts.tsx";
import logo from "../../../../docs/design-system/logo/sokra-mark.svg";

interface NavItem {
  to: string;
  label: MessageKey;
  icon: LucideIcon;
  /** Only the exact path counts as active (the hub would otherwise match every route). */
  exact?: boolean;
}

/** Same entries and order as the sidebar in docs/mockups. */
const MAIN_NAV: NavItem[] = [
  { to: "/", label: "nav.hub", icon: BookOpenText, exact: true },
  { to: "/modules", label: "nav.modules", icon: Layers },
  { to: "/sessions", label: "nav.sessions", icon: MessageSquareText },
  { to: "/flashcards", label: "nav.flashcards", icon: SquareStack },
  { to: "/concepts", label: "nav.concepts", icon: Network },
  { to: "/material", label: "nav.material", icon: FileText },
  { to: "/progress", label: "nav.progress", icon: ChartColumn },
];

function NavLink({ item }: { item: NavItem }) {
  const t = useT();
  const matchRoute = useMatchRoute();
  const isActive = Boolean(matchRoute({ to: item.to, fuzzy: !item.exact }));
  const Icon = item.icon;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={isActive}>
        <Link to={item.to} aria-current={isActive ? "page" : undefined} data-nav={item.to}>
          <Icon />
          <span>{t(item.label)}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** Active modules with their due cards, as in the mockup's "Modules · due" group. */
function ModuleList() {
  const t = useT();
  const matchRoute = useMatchRoute();
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const cards = useQuery({ queryKey: ["cards", "overview"], queryFn: api.cardOverview });
  const runs = useResearchRuns();
  // Research runs still going, or finished and not looked at yet, link to their progress instead.
  const research = (runs.data ?? []).filter((r) => isActive(r) || (r.status === "done" && !r.seen));
  const researching = new Set(research.map((r) => r.moduleId));
  const active = modules.data?.filter((m) => !m.archivedAt && !researching.has(m.id)) ?? [];

  if (modules.isSuccess && active.length === 0 && research.length === 0) {
    return <p className="px-2 type-small text-muted-foreground">{t("nav.noModules")}</p>;
  }
  return (
    <SidebarMenu>
      {active.map((module) => {
        const isActive = Boolean(matchRoute({ to: "/modules/$moduleId", params: { moduleId: module.id } }));
        return (
          <SidebarMenuItem key={module.id}>
            <SidebarMenuButton asChild isActive={isActive}>
              <Link
                to="/modules/$moduleId"
                params={{ moduleId: module.id }}
                aria-current={isActive ? "page" : undefined}
              >
                <span aria-hidden className="size-2 shrink-0 rounded-xs bg-concept" />
                <span className="flex-1 truncate">{module.name}</span>
                <DueCount count={cards.data?.modules.find((m) => m.moduleId === module.id)?.due ?? 0} />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
      {research.map((run) => {
        const isCurrent = Boolean(matchRoute({ to: "/research/$runId", params: { runId: run.id } }));
        const going = isActive(run);
        return (
          <SidebarMenuItem key={run.id}>
            <SidebarMenuButton asChild isActive={isCurrent}>
              <Link
                to="/research/$runId"
                params={{ runId: run.id }}
                aria-current={isCurrent ? "page" : undefined}
                data-testid="sidebar-research"
              >
                <span
                  aria-hidden
                  className={cn(
                    "size-2.5 shrink-0 rounded-full",
                    going ? "animate-spin border-2 border-accent border-t-primary" : "bg-rate-good",
                  )}
                />
                <span className="flex-1 truncate">{run.topic}</span>
                <span
                  className="type-small text-primary tabular-nums"
                  title={t("research.progress", { value: run.progress })}
                >
                  {going ? `${run.progress}%` : t("research.sidebar.ready")}
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

function DueCount({ count }: { count: number }) {
  const t = useT();
  if (count === 0) return null;
  return (
    <span className="type-small text-muted-foreground tabular-nums" title={t("overview.dueCount", { count })}>
      {count}
    </span>
  );
}

export function AppSidebar() {
  const t = useT();
  return (
    <Sidebar aria-label={t("nav.label")}>
      <SidebarHeader className="px-4 pt-5 pb-3">
        <Link to="/" className="flex items-center gap-2.5">
          <img src={logo} alt="" className="h-4" />
          <span className="type-heading">Sokra</span>
        </Link>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {MAIN_NAV.map((item) => (
                <NavLink key={item.to} item={item} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.modulesGroup")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <ModuleList />
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="pb-4">
        <AppNotice />
        <SidebarMenu>
          <SidebarStreak />
          <NavLink item={{ to: "/settings", label: "nav.settings", icon: Settings }} />
        </SidebarMenu>
        <ServerStatus />
      </SidebarFooter>
    </Sidebar>
  );
}
