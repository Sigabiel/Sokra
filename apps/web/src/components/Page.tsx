import type { LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { BackButton } from "@/components/BackButton.tsx";
import { cn } from "@/lib/utils.ts";

/**
 * Common frame of every view: title, one-line description, optional actions, content.
 * On phones the title is large and left-aligned, actions wrap below it at full width, and a view
 * reached from another one (`back`) gets a back arrow above the title.
 */
export function Page({
  title,
  description,
  actions,
  back,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Where the back arrow leads on phones when there is no history to go back to. */
  back?: LinkProps["to"];
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-3 pb-8 md:gap-8 md:px-10 md:py-8",
        className,
      )}
    >
      <header className="flex flex-col gap-3 md:flex-row md:items-start">
        {back && <BackButton fallback={back} className="-mb-2 -ml-3 md:hidden" />}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-[28px] leading-[34px] font-semibold md:type-title">{title}</h1>
          {description && <p className="type-small text-muted-foreground md:type-body">{description}</p>}
        </div>
        {actions && <PageActions>{actions}</PageActions>}
      </header>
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
