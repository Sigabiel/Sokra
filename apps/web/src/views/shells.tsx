import { Page, Placeholder } from "@/components/Page.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";

/**
 * Empty shells for the views from docs/mockups. Each one names the milestone of
 * docs/implementation-plan.md in which it gets real content.
 */
function Shell({ view, milestone }: { view: string; milestone?: string }) {
  const t = useT();
  return (
    <Page
      title={t(`view.${view}.title` as MessageKey)}
      description={t(`view.${view}.description` as MessageKey)}
    >
      <Placeholder>
        {milestone ? t("placeholder.milestone", { milestone }) : t("placeholder.later")}
      </Placeholder>
    </Page>
  );
}

export const ConceptsView = () => <Shell view="concepts" />;
