import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { AppSidebar } from "@/components/AppSidebar.tsx";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar.tsx";
import { MaterialView } from "@/views/material/MaterialView.tsx";
import { ModulesView } from "@/views/modules/ModulesView.tsx";
import { ModuleView } from "@/views/modules/ModuleView.tsx";
import { SessionsView } from "@/views/sessions/SessionsView.tsx";
import { SessionView } from "@/views/sessions/SessionView.tsx";
import { SettingsView } from "@/views/settings/SettingsView.tsx";
import { ConceptsView, EditCardsView, FlashcardsView, HubView } from "@/views/shells.tsx";

const rootRoute = createRootRoute({
  component: () => (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <Outlet />
      </SidebarInset>
    </SidebarProvider>
  ),
});

const parent = { getParentRoute: () => rootRoute };

/** One route per view in docs/mockups (see flow.html for how they connect). */
const routeTree = rootRoute.addChildren([
  createRoute({ ...parent, path: "/", component: HubView }),
  createRoute({ ...parent, path: "/modules", component: ModulesView }),
  createRoute({ ...parent, path: "/modules/$moduleId", component: ModuleView }),
  createRoute({ ...parent, path: "/sessions", component: SessionsView }),
  createRoute({ ...parent, path: "/sessions/$sessionId", component: SessionView }),
  createRoute({ ...parent, path: "/flashcards", component: FlashcardsView }),
  createRoute({ ...parent, path: "/flashcards/edit", component: EditCardsView }),
  createRoute({ ...parent, path: "/concepts", component: ConceptsView }),
  createRoute({ ...parent, path: "/material", component: MaterialView }),
  createRoute({ ...parent, path: "/settings", component: SettingsView }),
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
