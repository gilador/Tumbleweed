/**
 * PROTOTYPE (layout variants A/B/C): the compact render of the availability map.
 *
 * The map takes only the space its content needs: fixed-size cells (at most 72 x 32 px) hugging
 * the inline start, the quick actions shown directly in its heading row, and real buttons for the
 * cells, the post labels and the hour headers. The editing logic is shared with the classic render
 * through `useAvailabilityEditing`.
 *
 * It is the pane of the selected people: their name, then two headed parts, "qualifications" and
 * "availability". A post they cannot fill (a required qualification is missing) is dimmed and locked.
 */
import { Button } from "@/components/elements/button";
import { colors } from "@/constants/colors";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { IconCheck, IconLock, IconX } from "@tabler/icons-react";
import type { Post } from "../models";
import { shiftState } from "../stores/shiftStore";
import { selectedStaffIdState, useMultiSelectValue } from "../stores/selectionStore";
import { useQualificationNames } from "../hooks/useQualifications";
import { PERSON_PART_HEADING, PersonQualificationsPart } from "./qualifications/PersonQualificationsPart";
import { lockedPostNeeds, withoutLockedPosts } from "./qualifications/personLockedPosts";
import { getActiveStaffIds } from "./availabilityHeatmapHelpers";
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

const LOCKED_CELL_CLASS =
  "h-8 w-full rounded-md border border-border bg-[repeating-linear-gradient(135deg,hsl(var(--muted)/0.5)_0_4px,hsl(var(--border))_4px_5px)]";

interface AvailabilityHeatmapCompactProps extends AvailabilityEditingInput {
  posts: Post[];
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
  const { nameOf, inOrder } = useQualificationNames();
  const { activeRosterId } = useRecoilValue(shiftState);
  const { multiSelected, multiSelectKind } = useMultiSelectValue();
  const activeStaffIds = getActiveStaffIds(multiSelected, multiSelectKind, useRecoilValue(selectedStaffIdState));
  const people = input.userShiftData.map((u) => u.user).filter((u) => activeStaffIds.includes(u.id));
  const needs = lockedPostNeeds(posts, people);
  const isLocked = needs.map((ids) => ids.length > 0);
  // the editor's rows are the open posts only; its row index is the place among them
  const openPosts = posts.filter((_, i) => !isLocked[i]);
  const allLocked = posts.length > 0 && openPosts.length === 0;
  const {
    state,
    activeRoster,
    startDate,
    isWeekly,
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
  } = useAvailabilityEditing(withoutLockedPosts(input, activeRosterId, isLocked));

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

  // The weekly pane has two more rows of controls: tighter gaps leave the grid its room.
  const gapClass = isWeekly ? "gap-2" : "gap-3";
  const boxClass = `w-full flex-auto min-h-0 flex flex-col ${gapClass} border border-border rounded-lg p-4 overflow-hidden ${className}`;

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
      {/* Title row: who is selected, and the close button at its end. */}
      <div className="flex flex-none items-center gap-2">
        <h3 className="flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap text-lg font-semibold">
          <span data-testid="person-pane-title" dir="auto" className="truncate">
            {isSingle && singleStaff ? singleStaff.name : t("nSelected", { count: activeCount })}
          </span>
          {rosterBadge}
          {!isSingle && (
            <span className="text-xs font-semibold bg-primary-soft text-primary px-2 py-0.5 rounded-full tabular-nums" dir="ltr">
              {activeCount} / {totalStaff}
            </span>
          )}
        </h3>
        {onClose && (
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
        )}
      </div>

      {/* Both parts. They scroll together only in a pane too short for the grid's minimum height
          (the side and bottom padding is room for the buttons' shadows and focus rings). */}
      <div className={`-mx-2 -mb-2 flex min-h-0 flex-auto flex-col overflow-y-auto px-2 pb-2 ${gapClass}`}>
      <PersonQualificationsPart userIds={activeStaffIds} />

      {/* The availability part's heading, with the quick actions beside it (they wrap when narrow). */}
      <div className={`flex flex-none flex-wrap items-center gap-1.5 border-t border-border ${isWeekly ? "pt-2" : "pt-3.5"}`}>
        <h4 className={PERSON_PART_HEADING}>{t("availability")}</h4>
        <div data-testid="availability-quick-actions" className="flex flex-wrap items-center gap-1.5">
          <Button type="button" variant="outline" className={QUICK_ACTION_CLASS} disabled={allLocked} onClick={() => requestBulk("available")}>
            {t("allAvailable")}
          </Button>
          <Button type="button" variant="outline" className={QUICK_ACTION_CLASS} disabled={allLocked} onClick={() => requestBulk("unavailable")}>
            {t("allUnavailable")}
          </Button>
          {isWeekly && (
            <>
              <Button type="button" variant="outline" className={QUICK_ACTION_CLASS} disabled={allLocked} onClick={() => requestBulk("weekdays")}>
                {t("weekdaysOnly")}
              </Button>
              <Button type="button" variant="outline" className={QUICK_ACTION_CLASS} disabled={allLocked} onClick={() => requestBulk("weekends")}>
                {t("weekendsOnly")}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Weekly: the day strip on its own row, then the copy bar and the all-day buttons. */}
      {isWeekly && (
        <div className="flex flex-col items-start gap-2 flex-none min-w-0">
          <DayTabStrip
            startDate={startDate || getTodayISO()}
            selectedDay={selectedDay}
            onDayChange={setSelectedDay}
            dayIndicators={allLocked ? undefined : dayIndicators}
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
                disabled={allLocked}
                onClick={() => toggleDayAvailability(selectedDay, true)}
                variant="outline"
                className="h-7 text-[11px] px-3 rounded-control bg-background border-border hover:bg-accent"
              >
                {t("allDayAvailable")}
              </Button>
              <Button
                type="button"
                disabled={allLocked}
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

      {/* Grid area: scrolls on both axes, and keeps its header and two posts in view. Cells never
          stretch; the grid hugs the start. */}
      <div
        data-testid="availability-grid-scroll"
        className={`flex-initial min-h-0 min-w-0 overflow-auto${floatingClearance ? " pb-[72px]" : ""}`}
        style={{ minHeight: 28 + 36 * Math.min(posts.length, 2) + (floatingClearance ? 72 : 0) }}
      >
        <div
          data-testid="availability-grid"
          className="grid gap-1 min-w-min"
          style={{
            gridTemplateColumns: `${COMPACT_POST_COLUMN} repeat(${displayHours.length}, ${COMPACT_HOUR_COLUMN})`,
            justifyContent: "start",
          }}
        >
          {/* Header row */}
          <div className="h-7 min-w-[6.5rem] flex items-center ps-1 text-[13px] font-bold text-foreground">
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
                disabled={allLocked}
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
          {posts.map((post, i) => {
            if (isLocked[i]) {
              const needsText = t("postNeeds", { name: inOrder(needs[i]).map(nameOf).join(", ") });
              return (
                <Fragment key={post.id}>
                  <div
                    data-testid="availability-post-locked"
                    title={`${post.value} · ${needsText}`}
                    className="flex h-8 min-w-0 max-w-[18rem] items-center gap-2 ps-1 pe-2.5 text-sm font-medium text-foreground/70"
                  >
                    {/* Narrow column: the needs text gives way first, then the name; the lock never does. */}
                    <span className="min-w-0 max-w-[10rem] truncate">{post.value}</span>
                    <span className="inline-flex min-w-3 shrink-[9999] items-center gap-[3px] text-[11px] font-normal text-muted-foreground">
                      <IconLock size={12} aria-hidden="true" className="flex-none" />
                      <span className="truncate">{needsText}</span>
                    </span>
                  </div>
                  {displayHours.map((hour) => (
                    <div
                      key={`${post.id}-${hour.id}`}
                      data-testid="availability-cell-locked"
                      aria-hidden="true"
                      className={LOCKED_CELL_CLASS}
                    />
                  ))}
                </Fragment>
              );
            }
            const postIndex = openPosts.indexOf(post);
            const toggleLabel = `${t("togglePostAvailability")} ${post.value}`;
            return (
              <Fragment key={post.id}>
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
              </Fragment>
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
      </div>
      <BulkAvailabilityConfirmDialog
        action={pendingBulk}
        count={activeCount}
        onCancel={cancelBulk}
        onConfirm={confirmBulk}
      />
    </div>
  );
}
