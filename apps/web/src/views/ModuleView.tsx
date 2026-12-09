import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { Page, Placeholder } from "@/components/Page.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";

export function ModuleView() {
  const t = useT();
  const { moduleId } = useParams({ from: "/modules/$moduleId" });
  const module = useQuery({
    queryKey: ["module", moduleId],
    queryFn: () => api.module(moduleId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });

  const notFound = module.error instanceof ApiError && module.error.status === 404;

  return (
    <Page title={module.data?.name ?? t("view.module.title")} description={t("view.module.description")}>
      <Placeholder>
        {notFound ? t("view.module.notFound") : t("placeholder.milestone", { milestone: "M4" })}
      </Placeholder>
    </Page>
  );
}
