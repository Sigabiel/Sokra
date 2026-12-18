import { type LinkProps, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";

/**
 * Back arrow of a pushed view on phones (renders nothing on wider screens). Goes back in history when there is a step inside the app,
 * otherwise to `fallback` (for example when the view was opened from a link or a notification).
 */
export function BackButton({ fallback, className }: { fallback: LinkProps["to"]; className?: string }) {
  const t = useT();
  const router = useRouter();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();
  // Wider screens navigate with the sidebar and breadcrumbs.
  if (!useIsMobile()) return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("size-11 shrink-0 rounded-full", className)}
      aria-label={t("nav.back")}
      onClick={() => (canGoBack ? router.history.back() : void navigate({ to: fallback }))}
    >
      <ChevronLeft className="size-6" aria-hidden />
    </Button>
  );
}
