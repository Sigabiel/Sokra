import type { ReactNode } from "react";
import { SidebarTrigger } from "@/components/ui/sidebar.tsx";

/** Common frame of every view: title, one-line description, optional actions, content. */
export function Page({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-10 py-8">
      <header className="flex items-start gap-3">
        <SidebarTrigger className="-ml-2 mt-0.5 md:hidden" />
        <div className="flex flex-1 flex-col gap-1">
          <h1 className="type-title">{title}</h1>
          <p className="text-muted-foreground">{description}</p>
        </div>
        {actions}
      </header>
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
