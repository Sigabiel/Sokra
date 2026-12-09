import { Link } from "@tanstack/react-router";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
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

export const HubView = () => <Shell view="hub" milestone="M9" />;
export const ModulesView = () => <Shell view="modules" milestone="M4" />;
export const ModuleView = () => <Shell view="module" milestone="M4" />;
export const SessionView = () => <Shell view="session" milestone="M6" />;
export const MaterialView = () => <Shell view="material" milestone="M5" />;
export const EditCardsView = () => <Shell view="editCards" milestone="M9" />;
export const ConceptsView = () => <Shell view="concepts" />;

export function FlashcardsView() {
  const t = useT();
  return (
    <Page
      title={t("view.flashcards.title")}
      description={t("view.flashcards.description")}
      actions={
        <Button asChild variant="outline">
          <Link to="/flashcards/edit">{t("view.flashcards.edit")}</Link>
        </Button>
      }
    >
      <Placeholder>{t("placeholder.milestone", { milestone: "M9" })}</Placeholder>
    </Page>
  );
}
