import { useQuery } from "@tanstack/react-query";
import { Link, useMatchRoute } from "@tanstack/react-router";
import {
  BookOpenText,
  Ellipsis,
  Layers,
  type LucideIcon,
  MessageSquareText,
  SquareStack,
} from "lucide-react";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";

interface Tab {
  to: string;
  label: MessageKey;
  icon: LucideIcon;
  exact?: boolean;
  /** Other paths that belong to this tab (views reached from More). */
  also?: string[];
}

const TABS: Tab[] = [
  { to: "/", label: "nav.tab.hub", icon: BookOpenText, exact: true },
  { to: "/modules", label: "nav.modules", icon: Layers, also: ["/research/$runId"] },
  { to: "/sessions", label: "nav.sessions", icon: MessageSquareText },
  { to: "/flashcards", label: "nav.tab.flashcards", icon: SquareStack },
  {
    to: "/more",
    label: "nav.more",
    icon: Ellipsis,
    also: ["/concepts", "/material", "/progress", "/settings"],
  },
];

/** Views that take the whole screen on a phone and show no tab bar. */
const FOCUS_ROUTES = ["/sessions/$sessionId", "/flashcards/review"] as const;

/**
 * Bottom navigation on phones (below 768 px), replacing the sidebar: Hub, Modules, Sessions,
 * Flashcards and More. Hidden in focus views. See docs/mockups/Mobile.html.
 */
export function MobileTabBar() {
  const t = useT();
  const matchRoute = useMatchRoute();
  const cards = useQuery({ queryKey: ["cards", "overview"], queryFn: api.cardOverview });
  if (FOCUS_ROUTES.some((to) => matchRoute({ to }))) return null;
  const due = cards.data?.due ?? 0;

  return (
    <nav
      data-tabbar
      aria-label={t("nav.tabs")}
      className="pb-safe fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-card md:hidden"
    >
      {TABS.map((tab) => {
        const active = [tab.to, ...(tab.also ?? [])].some((to) =>
          Boolean(matchRoute({ to, fuzzy: !tab.exact })),
        );
        const Icon = tab.icon;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] leading-[14px] font-medium",
              active ? "text-primary" : "text-muted-foreground",
            )}
          >
            <Icon className="size-6" strokeWidth={active ? 2 : 1.6} aria-hidden />
            <span className="max-w-full truncate px-1">{t(tab.label)}</span>
            {tab.to === "/flashcards" && due > 0 && (
              <span className="absolute top-1 left-[calc(50%+6px)] min-w-[18px] rounded-full bg-primary px-1.5 text-center font-mono text-[11px] leading-[18px] font-semibold text-primary-foreground tabular-nums">
                {due}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
