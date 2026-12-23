import { IconLayoutList, IconUsers, IconClipboardList, IconCertificate } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";

export type TabId = "settings" | "staff" | "assignments" | "qualifications";

interface MobileTabBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  /** Tabs that still need setup; drawn highlighted unless they are the active tab. */
  highlightTabs?: TabId[];
  /** Tabs that need attention (e.g. roster cannot be covered); red dot, wins over highlightTabs. */
  warningTabs?: TabId[];
}

interface Tab {
  id: TabId;
  labelKey: string;
  icon: typeof IconLayoutList;
}

const tabs: Tab[] = [
  // Assignments is the screen the app opens on, so it comes first (at the start side).
  { id: "assignments", labelKey: "assignments", icon: IconClipboardList },
  { id: "settings", labelKey: "posts", icon: IconLayoutList },
  { id: "staff", labelKey: "staff", icon: IconUsers },
  { id: "qualifications", labelKey: "qualifications", icon: IconCertificate },
];

// Four tabs share the width equally, except that one is never narrower than its label: on a narrow phone
// the long English ones ("Assignments", "Qualifications") take a little from the short ones.
const itemClass = "flex-1 min-w-fit flex flex-col items-center justify-center min-h-[56px] py-2 px-0.5 transition-colors";
const labelClass = "text-[11px] leading-4 mt-1 max-w-full truncate whitespace-nowrap";

/** The phone's bottom bar: the four tabs. The assistant is not one of them; its strip (AssistantPeek) sits on the bar. */
export function MobileTabBar({ activeTab, onTabChange, highlightTabs = [], warningTabs = [] }: MobileTabBarProps) {
  const { t } = useTranslation();
  const renderTab = ({ id, labelKey, icon: Icon }: Tab) => {
    const isActive = activeTab === id;
    const isWarning = !isActive && warningTabs.includes(id);
    const isHighlighted = isWarning || (!isActive && highlightTabs.includes(id));
    return (
      <button
        key={id}
        onClick={() => onTabChange(id)}
        data-needs-setup={isHighlighted ? "true" : undefined}
        className={`${itemClass} ${isActive ? "text-primary" : "text-muted-foreground"}`}
      >
        <span className="relative inline-flex">
          <Icon size={22} stroke={isActive ? 2.5 : 1.5} />
          {isHighlighted && (
            <span
              data-testid={`tab-dot-${id}`}
              data-kind={isWarning ? "warning" : "setup"}
              aria-hidden="true"
              className={`absolute -top-0.5 -end-1.5 h-2 w-2 rounded-full ring-2 ring-background ${isWarning ? "bg-red-500" : "bg-amber-500"}`}
            />
          )}
        </span>
        <span className={`${labelClass} ${isActive ? "font-semibold" : ""}`}>
          {t(labelKey)}
        </span>
        {isHighlighted && <span className="sr-only">{isWarning ? t("tabNeedsAttention") : t("tabNeedsSetup")}</span>}
      </button>
    );
  };
  return (
    // no border at the top: the assistant's strip joins the bar
    <nav className="flex-none bg-background" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      <div className="flex">
        {tabs.map(renderTab)}
      </div>
    </nav>
  );
}
