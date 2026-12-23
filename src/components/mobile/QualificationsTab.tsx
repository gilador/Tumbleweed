import { useTranslation } from "react-i18next";
import { useBackToClose } from "../../hooks/useBackToClose";
import { QualificationsContent, useQualificationPages } from "../qualifications/QualificationsContent";
import { QualificationsInfo } from "../qualifications/QualificationsInfo";

/**
 * The phone's Qualifications tab: the team's list, or in its place the page of the one whose row was
 * pressed. The title and the add field stay put and the list scrolls. Leaving the tab unmounts it, so it
 * always opens on the list.
 */
export function QualificationsTab() {
  const { t } = useTranslation();
  const pages = useQualificationPages();

  // The phone's back button leaves the page; on the list it does what it does on the other tabs.
  useBackToClose(!!pages.current, pages.backToList);

  return (
    <div
      data-testid="qualifications-tab"
      // no padding at the bottom: the list scrolls down to the tab bar
      className="flex h-full flex-col gap-4 overflow-y-auto px-4 pt-4"
      onKeyDown={(e) => {
        // Esc leaves the page's action, then the page
        if (e.key !== "Escape" || !pages.escape()) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <QualificationsContent
        pages={pages}
        tab
        header={
          <div className="flex min-h-[44px] flex-none items-center gap-1">
            <h1 className="text-lg font-bold">{t("qualifications")}</h1>
            <QualificationsInfo />
          </div>
        }
      />
    </div>
  );
}
