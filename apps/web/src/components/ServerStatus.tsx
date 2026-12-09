import { useQuery } from "@tanstack/react-query";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";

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
    </div>
  );
}
