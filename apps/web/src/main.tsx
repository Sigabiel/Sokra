import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/source-serif-4/400.css";
import "@fontsource/source-serif-4/500.css";
import "./styles/app.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { TooltipProvider } from "@/components/ui/tooltip.tsx";
import { DemoBar } from "@/demo/DemoBar.tsx";
import { DEMO } from "@/demo/flag.ts";
import { LocaleProvider } from "@/i18n/LocaleProvider.tsx";
import { registerServiceWorker } from "@/lib/pwa.ts";
import { startTheme } from "@/lib/theme.ts";
import { router } from "./router.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("#root missing in index.html");

startTheme();

const queryClient = new QueryClient();
// Spelled out instead of DEMO, so the normal build never even sees the demo.
if (import.meta.env.MODE === "demo") (await import("./demo/install.ts")).installDemo();
else registerServiceWorker();

createRoot(root).render(
  <StrictMode>
    <LocaleProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          {DEMO && <DemoBar />}
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </LocaleProvider>
  </StrictMode>,
);
