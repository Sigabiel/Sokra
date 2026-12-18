import type { LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AppBar } from "@/components/AppBar.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { cn } from "@/lib/utils.ts";

/**
 * Common frame of every view: title, one-line description, optional actions, content.
 * On phones a view reached from another one (`back`) gets a compact app bar with the back arrow, the
 * title and `mobileActions`; a tab's root view keeps the large title with `mobileActions` above it.
 * `actions` wrap below the title at full width there, unless `mobileActions` replace them.
 */
export function Page({
  title,
  description,
  actions,
  mobileActions,
  back,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Icon buttons in the phone's app bar. When set, `actions` are hidden on phones. */
  mobileActions?: ReactNode;
  /** Where the back arrow leads on phones when there is no history to go back to. */
  back?: LinkProps["to"];
  className?: string;
  children?: ReactNode;
}) {
  const isMobile = useIsMobile();
  const showActions = actions && !(isMobile && mobileActions);
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pb-8 md:gap-8 md:px-10 md:py-8",
        !(isMobile && back) && "pt-3",
        className,
      )}
    >
      {isMobile && back ? (
        <>
          <AppBar back={back} title={title} actions={mobileActions} className="-mb-3" />
          {description && <p className="type-small text-muted-foreground">{description}</p>}
          {showActions && <PageActions>{actions}</PageActions>}
        </>
      ) : (
        <header className="flex flex-col gap-3 md:flex-row md:items-start">
          {isMobile && mobileActions && (
            <div className="-mr-2 -mb-2 flex justify-end gap-1">{mobileActions}</div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="text-[30px] leading-9 font-semibold md:type-title">{title}</h1>
            {description && <p className="type-small text-muted-foreground md:type-body">{description}</p>}
          </div>
          {showActions && <PageActions>{actions}</PageActions>}
        </header>
      )}
      {children}
    </div>
  );
}

/** A view's buttons: in a row next to the title, on phones at full width below it. */
export function PageActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 max-md:[&>*]:min-h-11 max-md:[&>*]:flex-1">
      {children}
    </div>
  );
}

/** Stand-in for a view whose content is built in a later milestone. */
export function Placeholder({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line-strong/60 px-6 py-12 text-center text-muted-foreground">
      {children}
    </div>
  );
}
