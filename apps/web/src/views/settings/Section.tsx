import type { ReactNode } from "react";

/** A titled block of the Settings page; `id` is the anchor the section nav jumps to. */
export function Section({
  id,
  title,
  description,
  actions,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex min-w-0 scroll-mt-8 flex-col gap-4">
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:gap-4">
        <div className="flex flex-1 flex-col gap-1">
          <h2 id={`${id}-title`} className="type-title max-md:sr-only">
            {title}
          </h2>
          {description && <p className="type-small text-muted-foreground md:type-body">{description}</p>}
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}
