import { forwardRef } from "react";
import { IconLayoutList, IconUsers, IconClipboardList, IconAi } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { TwinkleExtraStars } from "@/chat/TwinkleSparkles";

export type TabId = "settings" | "staff" | "assignments";

interface MobileTabBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  /** Tabs that still need setup; drawn highlighted unless they are the active tab. */
  highlightTabs?: TabId[];
  /** Tabs that need attention (e.g. roster cannot be covered); red dot, wins over highlightTabs. */
  warningTabs?: TabId[];
  /** Opens the assignment assistant drawer; the item is shown only when this is passed. */
  onOpenAssistant?: () => void;
  /** Whether the assistant drawer is open (for aria-expanded). */
  assistantOpen?: boolean;
}

const tabs: { id: TabId; labelKey: string; icon: typeof IconLayoutList }[] = [
  // Assignments is the screen the app opens on, so it comes first (at the start side).
  { id: "assignments", labelKey: "assignments", icon: IconClipboardList },
  { id: "settings", labelKey: "posts", icon: IconLayoutList },
  { id: "staff", labelKey: "staff", icon: IconUsers },
];

// Shared by the tabs and the assistant item so the bar reads as one row; four items fit at 320px.
const itemClass = "flex-1 min-w-0 flex flex-col items-center justify-center min-h-[56px] py-2 px-0.5 transition-colors";
const labelClass = "text-xs mt-1 max-w-full truncate whitespace-nowrap";

export const MobileTabBar = forwardRef<HTMLButtonElement, MobileTabBarProps>(function MobileTabBar(
  { activeTab, onTabChange, highlightTabs = [], warningTabs = [], onOpenAssistant, assistantOpen = false },
  assistantRef
) {
  const { t } = useTranslation();
  return (
    <nav className="flex-none border-t border-border bg-background" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      <div className="flex">
        {tabs.map(({ id, labelKey, icon: Icon }) => {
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
        })}
        {/* An action, not a tab: opens the assistant drawer over the current screen and is never active. */}
        {onOpenAssistant && (
          <button
            ref={assistantRef}
            type="button"
            onClick={onOpenAssistant}
            aria-label={t("chat.open")}
            title={t("chat.open")}
            aria-haspopup="dialog"
            aria-expanded={assistantOpen}
            data-testid="tab-assistant"
            className={`${itemClass} text-foreground`}
          >
            {/* The one AI entry point: full-strength ink, and the letters carry a tight bluish glow, so it reads apart from the plain tabs. */}
            <span className="relative inline-flex" data-testid="tab-assistant-icon">
              {/* The letters "AI", with two small stars that twinkle over them. The glow is on the letters only
                  (two small blurs that hug their shape), so it is drawn once and the twinkling stars never redraw it. */}
              <IconAi
                size={22}
                stroke={2}
                className="[filter:drop-shadow(0_0_1.5px_rgb(96_165_250_/_0.95))_drop-shadow(0_0_3.5px_rgb(59_130_246_/_0.6))]"
              />
              <TwinkleExtraStars size={22} />
            </span>
            <span className={labelClass} aria-hidden="true">
              {t("chat.tabLabel")}
            </span>
          </button>
        )}
      </div>
    </nav>
  );
});
