import type { LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { BackButton } from "@/components/BackButton.tsx";
import { cn } from "@/lib/utils.ts";

/**
 * Top bar of a pushed view on phones (docs/mockups/Mobile.html): back arrow, the title with an optional
 * second line, and at most two icon buttons on the right. Sticks to the top while the content scrolls.
 */
export function AppBar({
  back,
  title,
  subtitle,
  actions,
  className,
  children,
}: {
  /** Where the back arrow leads when there is no history to go back to. Without it there is no arrow. */
  back?: LinkProps["to"];
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Icon buttons on the right. */
  actions?: ReactNode;
  className?: string;
  /** Extra rows under the bar (tabs, a segmented control), part of the sticky header. */
  children?: ReactNode;
}) {
  return (
    <header className={cn("sticky top-0 z-20 -mx-4 bg-background px-4 md:hidden", className)}>
      <div className="flex min-h-14 items-center gap-1">
        {back && <BackButton fallback={back} className="-ml-3" />}
        <div className="flex min-w-0 flex-1 flex-col">
          {title && <h1 className="truncate text-[17px] leading-6 font-semibold">{title}</h1>}
          {subtitle && <p className="truncate type-small text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="-mr-2 flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

/** Round 44 px icon button for the app bar. */
export const appBarIcon = "size-11 rounded-full text-foreground [&_svg]:size-[22px]";
