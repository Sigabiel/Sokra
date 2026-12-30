import { CARD_FILTER_STATES, CARD_SORTS, type CardFilterState, type CardSort } from "@sokra/shared";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  useMatches,
} from "@tanstack/react-router";
import { AppSidebar } from "@/components/AppSidebar.tsx";
import { MobileTabBar } from "@/components/MobileTabBar.tsx";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar.tsx";
import { DEMO } from "@/demo/flag.ts";
import { AuthGate } from "@/views/auth/AuthGate.tsx";
import { ConceptsView } from "@/views/concepts/ConceptsView.tsx";
import { EditCardsView } from "@/views/flashcards/EditCardsView.tsx";
import { FlashcardsView } from "@/views/flashcards/FlashcardsView.tsx";
import { ReviewView } from "@/views/flashcards/ReviewView.tsx";
import { HubView } from "@/views/hub/HubView.tsx";
import {
  DOCUMENT_SORTS,
  DOCUMENT_STATES,
  DOCUMENT_TYPES,
  type MaterialFilters,
  SORT_DIRECTIONS,
} from "@/views/material/filter.ts";
import { MaterialView } from "@/views/material/MaterialView.tsx";
import { ModulesView } from "@/views/modules/ModulesView.tsx";
import { ModuleView } from "@/views/modules/ModuleView.tsx";
import { MoreView } from "@/views/more/MoreView.tsx";
import { ProgressView } from "@/views/progress/ProgressView.tsx";
import { RANGES, type Range } from "@/views/progress/stats.ts";
import { ResearchNotifier } from "@/views/research/ResearchNotifier.tsx";
import { ResearchView } from "@/views/research/ResearchView.tsx";
import { SessionsView } from "@/views/sessions/SessionsView.tsx";
import { SessionView } from "@/views/sessions/SessionView.tsx";
import { SettingsView } from "@/views/settings/SettingsView.tsx";

const rootRoute = createRootRoute({
  component: () => (
    <AuthGate>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset className="min-w-0 pb-(--tabbar-h)">
          <ViewFade />
        </SidebarInset>
        <MobileTabBar />
        <ResearchNotifier />
      </SidebarProvider>
    </AuthGate>
  ),
});

/** A short fade when the view changes. Search params (tabs, selection) stay in the same view and do not fade. */
function ViewFade() {
  const routeId = useMatches({ select: (matches) => matches.at(-1)?.routeId as string | undefined });
  return (
    <div key={routeId} className="flex min-h-0 min-w-0 flex-1 animate-fade-in flex-col">
      <Outlet />
    </div>
  );
}

const parent = { getParentRoute: () => rootRoute };

const optional = (value: unknown) => (typeof value === "string" && value ? value : undefined);
const oneOf = <T extends string>(values: readonly T[], value: unknown): T | undefined =>
  values.find((v) => v === value);

export interface ConceptsSearch {
  tab?: "graph" | "list" | "review";
  /** Selected concept (list detail, graph side panel) or match (review). */
  id?: string;
  q?: string;
  moduleId?: string;
}

export interface EditCardsSearch {
  sessionId?: string;
  moduleId?: string;
  conceptId?: string;
  state?: CardFilterState;
  sort?: CardSort;
  q?: string;
}

/** One route per view in docs/mockups (see flow.html for how they connect). */
const routeTree = rootRoute.addChildren([
  createRoute({ ...parent, path: "/", component: HubView }),
  createRoute({ ...parent, path: "/modules", component: ModulesView }),
  createRoute({
    ...parent,
    path: "/modules/$moduleId",
    component: ModuleView,
    // `review` opens the outline filtered to proposals without a learning goal.
    validateSearch: (s: Record<string, unknown>): { review?: "proposals" } => ({
      review: oneOf(["proposals"] as const, s.review),
    }),
  }),
  createRoute({ ...parent, path: "/research/$runId", component: ResearchView }),
  createRoute({ ...parent, path: "/sessions", component: SessionsView }),
  createRoute({
    ...parent,
    path: "/sessions/$sessionId",
    component: SessionView,
    // `ask` pre-fills the chat input, e.g. with a question about a card from the review.
    validateSearch: (s: Record<string, unknown>): { ask?: string } => ({ ask: optional(s.ask) }),
  }),
  createRoute({ ...parent, path: "/flashcards", component: FlashcardsView }),
  createRoute({
    ...parent,
    path: "/flashcards/edit",
    component: EditCardsView,
    validateSearch: (s: Record<string, unknown>): EditCardsSearch => ({
      sessionId: optional(s.sessionId),
      moduleId: optional(s.moduleId),
      conceptId: optional(s.conceptId),
      state: oneOf(CARD_FILTER_STATES, s.state),
      sort: oneOf(CARD_SORTS, s.sort),
      q: optional(s.q),
    }),
  }),
  createRoute({
    ...parent,
    path: "/flashcards/review",
    component: ReviewView,
    validateSearch: (s: Record<string, unknown>): { moduleId?: string } => ({
      moduleId: optional(s.moduleId),
    }),
  }),
  createRoute({
    ...parent,
    path: "/concepts",
    component: ConceptsView,
    validateSearch: (s: Record<string, unknown>): ConceptsSearch => ({
      tab: oneOf(["graph", "list", "review"] as const, s.tab),
      id: optional(s.id),
      q: optional(s.q),
      moduleId: optional(s.moduleId),
    }),
  }),
  createRoute({
    ...parent,
    path: "/material",
    component: MaterialView,
    validateSearch: (s: Record<string, unknown>): MaterialFilters => ({
      q: optional(s.q),
      type: oneOf(DOCUMENT_TYPES, s.type),
      moduleId: optional(s.moduleId),
      site: optional(s.site),
      state: oneOf(DOCUMENT_STATES, s.state),
      sort: oneOf(DOCUMENT_SORTS, s.sort),
      dir: oneOf(SORT_DIRECTIONS, s.dir),
      doc: optional(s.doc),
      page: Number.isInteger(s.page) && Number(s.page) > 1 ? Number(s.page) : undefined,
    }),
  }),
  createRoute({
    ...parent,
    path: "/progress",
    component: ProgressView,
    validateSearch: (s: Record<string, unknown>): { range?: Range; moduleId?: string } => ({
      // The router reads ?range=30 as a number.
      range: oneOf(RANGES, String(s.range)),
      moduleId: optional(s.moduleId),
    }),
  }),
  createRoute({ ...parent, path: "/settings", component: SettingsView }),
  // The More tab on phones (docs/mockups/Mobile.html).
  createRoute({ ...parent, path: "/more", component: MoreView }),
]);

export const router = createRouter({
  routeTree,
  // The demo is a folder of static files on any host: paths live behind the #.
  history: DEMO ? createHashHistory() : undefined,
  // Back returns to where a list was scrolled to; any other navigation starts at the top.
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
