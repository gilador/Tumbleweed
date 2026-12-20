/**
 * PROTOTYPE (layout variants A/B/C): the compact render of the availability map.
 *
 * The map takes only the space its content needs: fixed-size cells (at most 72 x 32 px) hugging
 * the inline start, the quick actions shown directly in the title row, and real buttons for the
 * cells, the post labels and the hour headers. The editing logic is shared with the classic render
 * through `useAvailabilityEditing`.
 */
import { Button } from "@/components/elements/button";
import { colors } from "@/constants/colors";
import React from "react";
import { useTranslation } from "react-i18next";
import { IconCheck, IconX } from "@tabler/icons-react";
import { DayTabStrip } from "./DayTabStrip";
import { getRosterColor } from "./RosterSwitcher";
import { AvailabilityCopyBar } from "./AvailabilityCopyBar";
import { getDisplayTime } from "../service/weeklyScheduleUtils";
import { getTodayISO } from "../service/dayLabelUtils";
import { AvailabilityEditingInput, useAvailabilityEditing } from "./useAvailabilityEditing";
import { BulkAvailabilityConfirmDialog } from "./BulkAvailabilityConfirmDialog";

/** Column template: post names, then one fixed-range column per shift. */
export const COMPACT_POST_COLUMN = "minmax(4.5rem, max-content)";
export const COMPACT_HOUR_COLUMN = "minmax(2.75rem, 4.5rem)";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background";

const QUICK_ACTION_CLASS =
  "h-7 px-3 text-xs rounded-control bg-background border-border text-foreground shadow-none hover:bg-accent";

interface AvailabilityHeatmapCompactProps extends AvailabilityEditingInput {
  className?: string;
  /** Short viewport: a close button at the inline-end of the title row (clears the selection). */
  onClose?: () => void;
  /** Short viewport: 72px bottom padding on the scroll container (clears the floating solve button). */
  floatingClearance?: boolean;
}

export function AvailabilityHeatmapCompact({
  className = "",
  onClose,
  floatingClearance = false,
  ...input
}: AvailabilityHeatmapCompactProps) {
  const { t } = useTranslation();
  const { posts } = input;
  const {
    state,
    activeRoster,
    startDate,
    isWeekly,
    activeStaffIds,
    totalStaff,
    activeCount,
    selectedDay,
    setSelectedDay,
    daySlice,
    displayHours,
    dayIndicators,
    countAvailable,
    toggleAvailabilityCell,
    togglePostRowAvailability,
    toggleHourColumnAvailability,
    pendingBulk,
    requestBulk,
    confirmBulk,
    cancelBulk,
    toggleDayAvailability,
    handleCopyAvailability,
  } = useAvailabilityEditing(input);

  const rosterBadge = state.rosters.length > 1 && activeRoster.name && (
    <span className="text-xs font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded inline-flex items-center gap-1.5">
      <span
        className="inline-block w-2 h-2 rounded-full flex-shrink-0"
        style={{
          backgroundColor: getRosterColor(
            state.rosters.findIndex((r) => r.id === state.activeRosterId)
          ),
        }}
      />
      {activeRoster.name}
    </span>
  );

  // Short viewport: the title row gets a close button at its inline-end.
  const withClose = (titleRow: React.ReactNode) =>
    onClose ? (
      <div className="flex items-start gap-2 flex-none">
        {titleRow}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("close")}
          title={t("close")}
          data-testid="availability-close"
          className="w-8 h-8 flex-none inline-flex items-center justify-center rounded-control border border-border bg-background hover:bg-accent"
        >
          <IconX size={18} />
        </button>
      </div>
    ) : (
      titleRow
    );

  const boxClass = `w-full flex-auto min-h-0 flex flex-col gap-3 border border-border rounded-lg p-4 overflow-hidden ${className}`;

  // Nobody selected: the layouts normally show their own one-line hint instead of this view.
  if (activeCount === 0) {
    return (
      <div data-testid="availability-heatmap" data-compact="true" className={boxClass}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 flex-none">
          <h3 className="text-lg font-semibold flex items-center gap-2 whitespace-nowrap">
            {t("availability")}
            {rosterBadge}
          </h3>
          <span className="text-sm text-muted-foreground">{t("pickTeammate")}</span>
        </div>
      </div>
    );
  }

  const isSingle = activeCount === 1;
  const singleStaff = isSingle
    ? input.userShiftData.find((u) => u.user.id === activeStaffIds[0])?.user
    : null;
  const hourLabel = (value: string) => (isWeekly ? getDisplayTime(value) : value);

  return (
    <div data-testid="availability-heatmap" data-compact="true" className={boxClass}>
      {/* Title row: title at the start, quick actions at the end (they wrap under the title when narrow). */}
      {withClose(
      <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 ${onClose ? "flex-1 min-w-0" : "flex-none"}`}>
        <h3 className="text-lg font-semibold flex items-center gap-2 whitespace-nowrap">
          {isSingle && singleStaff
            ? t("userAvailability", { name: singleStaff.name })
            : t("availabilityCountHeader", {
                count: activeCount,
                total: totalStaff,
              })}
          {rosterBadge}
          {!isSingle && (
            <span className="text-xs font-semibold bg-primary-soft text-primary px-2 py-0.5 rounded-full tabular-nums">
              {activeCount} / {totalStaff}
            </span>
          )}
        </h3>
        <div data-testid="availability-quick-actions" className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" className={QUICK_ACTION_CLASS} onClick={() => requestBulk("available")}>
            {t("allAvailable")}
          </Button>
          <Button type="button" variant="outline" className={QUICK_ACTION_CLASS} onClick={() => requestBulk("unavailable")}>
            {t("allUnavailable")}
          </Button>
          {isWeekly && (
            <>
              <Button type="button" variant="outline" className={QUICK_ACTION_CLASS} onClick={() => requestBulk("weekdays")}>
                {t("weekdaysOnly")}
              </Button>
              <Button type="button" variant="outline" className={QUICK_ACTION_CLASS} onClick={() => requestBulk("weekends")}>
                {t("weekendsOnly")}
              </Button>
            </>
          )}
        </div>
      </div>
      )}

      {/* Weekly: the day strip on its own row, then the copy bar and the all-day buttons. */}
      {isWeekly && (
        <div className="flex flex-col items-start gap-2 flex-none min-w-0">
          <DayTabStrip
            startDate={startDate || getTodayISO()}
            selectedDay={selectedDay}
            onDayChange={setSelectedDay}
            dayIndicators={dayIndicators}
            className="max-w-full"
          />
          <div className="flex flex-wrap items-center gap-2">
            <AvailabilityCopyBar
              startDate={startDate || getTodayISO()}
              sourceDayIndex={selectedDay}
              onCopy={handleCopyAvailability}
            />
            <div className="flex gap-1">
              <Button
                type="button"
                onClick={() => toggleDayAvailability(selectedDay, true)}
                variant="outline"
                className="h-7 text-[11px] px-3 rounded-control bg-background border-border hover:bg-accent"
              >
                {t("allDayAvailable")}
              </Button>
              <Button
                type="button"
                onClick={() => toggleDayAvailability(selectedDay, false)}
                variant="outline"
                className="h-7 text-[11px] px-3 rounded-control bg-background border-border hover:bg-accent"
              >
                {t("allDayUnavailable")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Grid area: the only part that scrolls (both axes). Cells never stretch; the grid hugs the start. */}
      <div data-testid="availability-grid-scroll" className={`flex-initial min-h-0 min-w-0 overflow-auto${floatingClearance ? " pb-[72px]" : ""}`}>
        <div
          data-testid="availability-grid"
          className="grid gap-1 min-w-min"
          style={{
            gridTemplateColumns: `${COMPACT_POST_COLUMN} repeat(${displayHours.length}, ${COMPACT_HOUR_COLUMN})`,
            justifyContent: "start",
          }}
        >
          {/* Header row */}
          <div className="h-7 flex items-center ps-1 text-xs font-medium text-muted-foreground">
            {t("post")}
          </div>
          {displayHours.map((hour, localIndex) => {
            const flatIndex = daySlice.start + localIndex;
            const label = hourLabel(hour.value);
            const toggleLabel = `${t("toggleHourColumnAvailability")} ${label}`;
            return (
              <button
                key={hour.id}
                type="button"
                data-testid="availability-hour-header"
                onClick={() => toggleHourColumnAvailability(flatIndex)}
                title={toggleLabel}
                aria-label={toggleLabel}
                className={`h-7 w-full rounded-md text-xs font-medium text-muted-foreground tabular-nums text-center transition-colors hover:bg-accent hover:text-foreground ${FOCUS_RING}`}
              >
                <span dir="ltr">{label}</span>
              </button>
            );
          })}

          {/* Data rows */}
          {posts.map((post, postIndex) => {
            const toggleLabel = `${t("togglePostAvailability")} ${post.value}`;
            return (
              <React.Fragment key={post.id}>
                <button
                  type="button"
                  data-testid="availability-post-label"
                  onClick={() => togglePostRowAvailability(postIndex)}
                  title={toggleLabel}
                  aria-label={toggleLabel}
                  className={`h-8 min-w-0 max-w-[10rem] rounded-md px-1 text-sm font-medium text-start truncate transition-colors hover:bg-accent ${FOCUS_RING}`}
                >
                  {post.value}
                </button>
                {displayHours.map((hour, localIndex) => {
                  const flatIndex = daySlice.start + localIndex;
                  const nAvail = countAvailable(postIndex, flatIndex);
                  const allAvail = nAvail === activeCount;
                  const where = `${post.value}, ${hourLabel(hour.value)}`;
                  return (
                    <button
                      key={`${post.id}-${hour.id}`}
                      type="button"
                      data-testid="availability-cell"
                      data-available={allAvail ? "all" : nAvail === 0 ? "none" : "some"}
                      aria-pressed={isSingle ? allAvail : undefined}
                      aria-label={
                        isSingle
                          ? `${where}: ${allAvail ? t("available") : t("unavailable")}`
                          : `${where}: ${nAvail}/${activeCount}`
                      }
                      onClick={() => toggleAvailabilityCell(postIndex, flatIndex)}
                      className={`h-8 w-full flex items-center justify-center rounded-md transition-colors ${FOCUS_RING} ${
                        allAvail
                          ? `${colors.available.default} ${colors.available.hover}`
                          : nAvail === 0
                          ? `${colors.unavailable.default} ${colors.unavailable.hover}`
                          : "bg-primary-soft text-primary border border-primary hover:bg-primary-soft/70"
                      }`}
                    >
                      {isSingle ? (
                        allAvail ? (
                          <IconCheck className="w-3.5 h-3.5 text-background" stroke={3} />
                        ) : (
                          <IconX className="w-3.5 h-3.5 text-destructive" stroke={3} />
                        )
                      ) : (
                        <span className="text-[11px] font-semibold tabular-nums" dir="ltr">
                          {nAvail}/{activeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {!isSingle && (
        <div data-testid="availability-legend" className="flex flex-none items-center gap-3 whitespace-nowrap text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className={`inline-block w-3 h-3 rounded ${colors.available.default}`} />
            {t("legendFull")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded bg-primary-soft border border-primary" />
            {t("legendPartial")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className={`inline-block w-3 h-3 rounded ${colors.unavailable.default}`} />
            {t("legendEmpty")}
          </span>
        </div>
      )}
      <BulkAvailabilityConfirmDialog
        action={pendingBulk}
        count={activeCount}
        onCancel={cancelBulk}
        onConfirm={confirmBulk}
      />
    </div>
  );
}
