import { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { RosterSwitcher } from "./RosterSwitcher";

interface ScheduleSectionHeaderProps {
  postsCount: number;
  shiftsPerDay: number;
  shiftDuration: number;
  scheduleMode: "24h" | "7d";
  weeklyView: boolean;
  onWeeklyViewChange: (next: boolean) => void;
  endSlot?: ReactNode;
  /**
   * Layout prototype: "inline" puts endSlot right after the header items (wrapping when narrow)
   * instead of pushing it to the far end.
   */
  endSlotPlacement?: "end" | "inline";
  /**
   * Short viewport: no stats line, and the header's own box disappears (display: contents) so its
   * items join the roster toolbar row they are placed in and wrap with it.
   */
  compact?: boolean;
  /**
   * Current layouts: the roster's tools (share, shift settings). When set, the roster switcher and
   * these form one group right after the title (before the stats) instead of the switcher after them.
   */
  tools?: ReactNode;
  /**
   * Desktop: `false` drops the roster switcher (and the `roster-tools` group) from this line; the
   * rosters are tabs under it (RosterTabs). Default `true`.
   */
  rosterPicker?: boolean;
}

export function ScheduleSectionHeader({
  postsCount,
  shiftsPerDay,
  shiftDuration,
  scheduleMode,
  weeklyView,
  onWeeklyViewChange,
  endSlot,
  endSlotPlacement = "end",
  compact = false,
  tools,
  rosterPicker = true,
}: ScheduleSectionHeaderProps) {
  const { t } = useTranslation();
  const endSlotNode = endSlot ? (
    <div className={`${endSlotPlacement === "inline" ? "" : "ms-auto "}flex items-center min-w-0`}>{endSlot}</div>
  ) : null;
  return (
    <div
      className={
        compact
          ? "contents"
          : endSlotPlacement === "inline"
          ? "flex items-center gap-x-3 gap-y-2 flex-none flex-wrap min-h-7"
          : "flex items-baseline gap-3 flex-none flex-nowrap"
      }
    >
      {/* compact: the roster switcher beside it already names the roster; the title stays for screen readers */}
      <h2 className={compact ? "sr-only" : "text-base font-bold m-0"}>{t("schedule")}</h2>
      {rosterPicker && tools !== undefined && (
        <div data-testid="roster-tools" className="flex items-center gap-1 flex-none">
          <RosterSwitcher />
          {tools}
        </div>
      )}
      {!compact && (
        <ScheduleStats
          postsCount={postsCount}
          shiftsPerDay={shiftsPerDay}
          shiftDuration={shiftDuration}
        />
      )}
      {rosterPicker && tools === undefined && <RosterSwitcher />}
      {scheduleMode === "7d" && (
        <ScheduleViewToggle weeklyView={weeklyView} onWeeklyViewChange={onWeeklyViewChange} />
      )}
      {endSlotNode}
    </div>
  );
}

/**
 * The daily/weekly toggle of a weekly roster. Rendered by the header (legacy, short) and, on
 * desktop, in the roster tabs row's end slot.
 */
export function ScheduleViewToggle({
  weeklyView,
  onWeeklyViewChange,
}: {
  weeklyView: boolean;
  onWeeklyViewChange: (next: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex rounded-control border border-border overflow-hidden">
      <button
        type="button"
        onClick={() => onWeeklyViewChange(false)}
        className={`px-3 py-1 text-xs font-medium transition-colors ${
          !weeklyView ? "bg-muted" : "hover:bg-accent"
        }`}
      >
        {t("dailyView")}
      </button>
      <button
        type="button"
        onClick={() => onWeeklyViewChange(true)}
        className={`px-3 py-1 text-xs font-medium transition-colors ${
          weeklyView ? "bg-muted" : "hover:bg-accent"
        }`}
      >
        {t("weeklyView")}
      </button>
    </div>
  );
}

/** The roster numbers: positions, shifts per day, average shift length. */
export function ScheduleStats({
  postsCount,
  shiftsPerDay,
  shiftDuration,
  className,
}: {
  postsCount: number;
  shiftsPerDay: number;
  shiftDuration: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const safeDuration = isNaN(shiftDuration) ? 0 : shiftDuration;
  return (
    <span
      data-testid="schedule-stats"
      className={`text-xs text-muted-foreground inline-flex items-center gap-1.5 tabular-nums${className ? ` ${className}` : ""}`}
      dir="ltr"
    >
      <span>
        <b className="text-foreground font-semibold me-1">{postsCount}</b>{" "}
        {t("positionsLabel")}
      </span>
      <span className="text-border-strong">·</span>
      <span>
        <b className="text-foreground font-semibold me-1">{shiftsPerDay}</b>{" "}
        {t("shiftsPerDayLabel")}
      </span>
      <span className="text-border-strong">·</span>
      <span>
        <b className="text-foreground font-semibold me-1">{safeDuration.toFixed(1)}</b>{" "}
        {t("avgShiftDurationLabel")}
      </span>
    </span>
  );
}
