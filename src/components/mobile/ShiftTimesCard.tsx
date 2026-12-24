import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { IconChevronDown } from "@tabler/icons-react";
import { shiftState, getActiveRosterFromState } from "../../stores/shiftStore";
import { UniqueString } from "../../models/index";
import type { ShiftLevel } from "../../service/shiftLevels";
import { TimeInput } from "../TimeInput";
import { useLevels } from "../../hooks/useLevels";
import { useQualificationGap } from "../../hooks/useQualificationGap";
import { useIntensityChange } from "../../hooks/useIntensityChange";
import { useBackToClose } from "../../hooks/useBackToClose";
import { useScheduleMode } from "../../hooks/useScheduleMode";
import { IntensityPanel, formatHours } from "../IntensityPanel";
import { useCollapsed } from "./useCollapsed";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../elements/dialog";
import { Button } from "../elements/button";

/** Open/closed flag of the roster screen's shift-times card ("1" = collapsed). */
export const SHIFT_TIMES_COLLAPSED_KEY = "tw-roster-shift-times-collapsed";
const BODY_ID = "roster-shift-times-body";

interface ShiftTimesCardProps {
  showToastWithAction: (
    message: string,
    actionLabel: string,
    onAction: () => void,
    duration?: number,
    onClose?: () => void
  ) => string;
  dismissToast: (id: string) => void;
}

/**
 * Collapsed one-line summary: mode · hours · shifts × length, e.g. "יומי · 08:00–18:00 · 2 × 5 שע׳".
 * On narrow phones the mode is dropped first (the screen header already shows it), and the rest
 * truncates with an ellipsis if it still does not fit.
 */
export function ShiftTimesSummary({
  scheduleMode,
  startTime,
  endTime,
  level,
}: {
  scheduleMode: "24h" | "7d";
  startTime: string;
  endTime: string;
  level: ShiftLevel | null;
}) {
  const { t } = useTranslation();
  return (
    <span
      data-testid="shift-times-summary"
      className="block min-w-0 flex-1 truncate text-sm font-normal text-muted-foreground"
    >
      <span data-testid="shift-times-summary-mode" className="hidden min-[420px]:inline">
        {scheduleMode === "7d" ? t("weeklyRoster") : t("singleDay")}
        {" · "}
      </span>
      <span dir="ltr">
        {startTime}–{endTime}
      </span>
      {level ? (
        <>
          {" · "}
          <span dir="ltr">
            {level.shifts} × {t("intensityHours", { hours: formatHours(level.duration) })}
          </span>
        </>
      ) : null}
    </span>
  );
}

/**
 * The roster screen's "shift times" card: the activity range (daily/weekly, operating hours, the
 * week's starting date) and the shift intensity, behind one collapsible header (collapsed by default).
 */
export function ShiftTimesCard({ showToastWithAction, dismissToast }: ShiftTimesCardProps) {
  const { t } = useTranslation();
  const recoilState = useRecoilValue(shiftState);
  const activeRoster = getActiveRosterFromState(recoilState);
  const posts: UniqueString[] = activeRoster.posts || [];
  const startTime = activeRoster.startTime || "08:00";
  const endTime = activeRoster.endTime || "18:00";
  const staffCount = recoilState.userShiftData?.length || 0;

  const { scheduleMode, startDate, switchTo7D, switchTo24H, updateStartDate } = useScheduleMode();
  const { levels, selectedLevel, currentLevel, setLevel: setLevelHook } = useLevels();
  const { levelGap } = useQualificationGap();

  const intensity = useIntensityChange({
    showToastWithAction,
    dismissToast,
    posts,
    startTime,
    endTime,
    scheduleMode,
    surface: "mobile",
    setLevel: setLevelHook,
    toastMessage: (n) => t("intensityChanged", { count: n }),
    undoLabel: t("undo"),
  });
  // Phone back button closes the shift-count confirmation instead of leaving the app.
  useBackToClose(intensity.confirmState.open, intensity.cancelConfirm);

  const [collapsed, toggle] = useCollapsed(SHIFT_TIMES_COLLAPSED_KEY, true);

  return (
    <div
      data-testid="shift-times-card"
      className={`rounded-lg border border-border ${collapsed ? "px-4 py-1" : "p-4 space-y-3"}`}
    >
      <h2 className="text-sm font-semibold">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={BODY_ID}
          onClick={toggle}
          className="flex w-full min-h-[44px] items-center gap-3 text-start"
        >
          <span className="flex-none">{t("shiftTimes")}</span>
          {collapsed ? (
            <ShiftTimesSummary
              scheduleMode={scheduleMode}
              startTime={startTime}
              endTime={endTime}
              level={currentLevel && (!currentLevel.feasible || levelGap(currentLevel)) ? currentLevel : selectedLevel}
            />
          ) : (
            <span className="flex-1" />
          )}
          <IconChevronDown
            size={18}
            aria-hidden="true"
            className={`flex-none text-muted-foreground transition-transform motion-reduce:transition-none ${
              collapsed ? "" : "rotate-180"
            }`}
          />
        </button>
      </h2>

      {!collapsed && (
        <div id={BODY_ID} className="divide-y divide-border">
          {/* Activity range: daily/weekly toggle, operating hours, and the week's starting date */}
          <section aria-labelledby="shift-times-range-title" className="space-y-3 pb-4">
            <h3 id="shift-times-range-title" className="text-xs font-semibold text-muted-foreground">
              {t("activityRange")}
            </h3>
            {/* one row: daily/weekly, and for a weekly roster the week's starting date after it */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div
                role="group"
                aria-label={t("scheduleMode")}
                className="flex flex-none rounded-control border border-border overflow-hidden"
              >
                <button
                  type="button"
                  aria-pressed={scheduleMode === "24h"}
                  onClick={() => { if (scheduleMode !== "24h") switchTo24H(); }}
                  className={`px-3 py-2 text-sm font-medium min-h-[44px] transition-colors ${
                    scheduleMode === "24h"
                      ? "bg-primary text-primary-foreground"
                      : "bg-background text-muted-foreground"
                  }`}
                >
                  {t("singleDay")}
                </button>
                <button
                  type="button"
                  aria-pressed={scheduleMode === "7d"}
                  onClick={() => { if (scheduleMode !== "7d") switchTo7D(); }}
                  className={`px-3 py-2 text-sm font-medium min-h-[44px] transition-colors ${
                    scheduleMode === "7d"
                      ? "bg-primary text-primary-foreground"
                      : "bg-background text-muted-foreground"
                  }`}
                >
                  {t("weeklyRoster")}
                </button>
              </div>
              {scheduleMode === "7d" && (
                <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
                  <span className="flex-none">{t("startingFrom")}</span>
                  <input
                    type="date"
                    value={startDate || ""}
                    onChange={(e) => updateStartDate(e.target.value)}
                    aria-label={t("startingDate")}
                    className="min-w-0 flex-1 px-2 border border-border rounded-md text-sm min-h-[44px] bg-background text-foreground"
                  />
                </label>
              )}
            </div>

            {/* one row: the labels sit beside the fields, not above them */}
            <div className="flex items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
                <span className="flex-none">{t("start")}</span>
                <span className="min-w-0 flex-1">
                  <TimeInput
                    label={t("start")}
                    value={startTime}
                    onChange={(time) => intensity.requestHoursChange(time, endTime)}
                  />
                </span>
              </label>
              <span aria-hidden className="text-muted-foreground icon-flip">→</span>
              <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
                <span className="flex-none">{t("end")}</span>
                <span className="min-w-0 flex-1">
                  <TimeInput
                    label={t("end")}
                    value={endTime}
                    onChange={(time) => intensity.requestHoursChange(startTime, time)}
                  />
                </span>
              </label>
            </div>
          </section>

          {/* Shift intensity (level chips) */}
          <section aria-labelledby="shift-times-intensity-title" className="space-y-3 pt-4">
            <h3 id="shift-times-intensity-title" className="text-xs font-semibold text-muted-foreground">
              {t("shiftIntensity")}
            </h3>
            <IntensityPanel
              levels={levels}
              selectedLevel={selectedLevel}
              currentLevel={currentLevel}
              qualificationGap={levelGap}
              postsCount={posts.length}
              staffCount={staffCount}
              onLevelChange={intensity.requestLevelChange}
              variant="mobile"
              hideTitle
            />
          </section>
        </div>
      )}

      {/* Confirm dialog for shift count change */}
      <Dialog
        open={intensity.confirmState.open}
        onOpenChange={(open) => {
          if (!open) intensity.cancelConfirm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("intensityConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("intensityConfirmBody", {
                count: intensity.confirmState.pending?.shifts ?? 0,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="sm:space-x-0 gap-2 mt-4">
            <Button variant="outline" onClick={intensity.cancelConfirm}>
              {t("intensityConfirmCancel")}
            </Button>
            <Button onClick={intensity.acceptConfirm}>
              {t("intensityConfirmAccept")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
