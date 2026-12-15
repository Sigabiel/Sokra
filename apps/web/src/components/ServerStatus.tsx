import type { InstallKind } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleArrowUp } from "lucide-react";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";

/** How to update, per install kind; a dev checkout pulls with git. */
const UPDATE_COMMAND: Record<InstallKind, string> = {
  script: "sokra update",
  docker: "docker pull",
  dev: "git pull",
};

/** Shown when a newer GitHub release exists: version, link to its release notes, command to update. */
function UpdateNotice() {
  const t = useT();
  const updates = useQuery({
    queryKey: ["updates"],
    queryFn: api.updates,
    staleTime: 60 * 60_000,
    refetchInterval: 60 * 60_000,
    retry: false,
  });
  const status = updates.data;
  if (!status?.available || !status.latest) return null;
  return (
    <div
      className="mt-2 flex flex-col gap-1 rounded-md border bg-accent/40 px-2.5 py-2"
      data-testid="update-notice"
    >
      <span className="flex items-center gap-1.5 font-medium">
        <CircleArrowUp aria-hidden className="size-3.5" />
        {t("status.updateAvailable", { version: status.latest })}
      </span>
      <span className="text-muted-foreground">
        {t("status.updateHow")}{" "}
        <code className="type-mono whitespace-nowrap">{UPDATE_COMMAND[status.install]}</code>
      </span>
      {status.url && (
        <a
          className="text-primary underline-offset-2 hover:underline"
          href={status.url}
          rel="noreferrer"
          target="_blank"
        >
          {t("status.updateNotes")}
        </a>
      )}
    </div>
  );
}

/** Sidebar footer: whether the local server answers, and that nothing leaves the device. */
export function ServerStatus() {
  const t = useT();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: api.health,
    refetchInterval: 30_000,
    retry: false,
  });

  const label = health.isPending
    ? t("status.checking")
    : health.isSuccess
      ? t("status.serverOk")
      : t("status.serverDown");

  return (
    <div className="flex flex-col gap-0.5 border-t px-2.5 pt-2.5 type-small">
      <span className="flex items-center gap-2" data-testid="server-status">
        <span
          aria-hidden
          className={cn(
            "size-2 rounded-full",
            health.isPending && "bg-line-strong",
            health.isSuccess && "bg-rate-good",
            health.isError && "bg-rate-again",
          )}
        />
        {label}
      </span>
      <span className="text-muted-foreground">{t("status.storage")}</span>
      <UpdateNotice />
    </div>
  );
}
