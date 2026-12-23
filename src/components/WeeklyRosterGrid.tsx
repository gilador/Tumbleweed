import { Fragment, memo, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { Post, UniqueString, UserShiftData } from "../models";
import { generateBadges } from "../service/badgeUtils";
import {
  getDaySlice,
  getDisplayTime,
  getShiftsPerDay,
} from "../service/weeklyScheduleUtils";
import {
  getCompactDayLabel,
  getDayISO,
  getLongDayLabel,
  getTodayISO,
} from "../service/dayLabelUtils";
import { chevronPointing } from "../service/scrollMore";
import { useScrollMore } from "../hooks/useScrollMore";
import { AddPositionButton } from "./schedule/AddPositionButton";
import { ScrollMorePill } from "./ScrollMorePill";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { useIsMobile } from "../hooks/useIsMobile";
import { colors } from "@/constants/colors";
import { useRecoilValue } from "recoil";
import { activeRosterConflictsSelector, teamQualificationsSelector } from "../stores/assignmentConflictsStore";
import { shiftState, getActiveRosterFromState } from "../stores/shiftStore";
import { candidateNote, freeFirst, type SlotConflict } from "../service/assignmentConflicts";
import { ConflictIcon, candidateNoteColor, candidateNoteText, conflictText } from "./schedule/ConflictIcon";
import { RequirementsButton } from "./qualifications/RequirementsButton";
import { RequirementsPopoverHost } from "./qualifications/RequirementsPopover";

/** Desktop: the narrowest a shift column of the week grid gets (room for a short name). */
export const WEEK_CELL_MIN_WIDTH = "84px";

interface WeeklyRosterGridProps {
  posts: Post[];
  hours: UniqueString[];
  assignments: (string | null)[][];
  userShiftData: UserShiftData[];
  endTime: string;
  customCellDisplayNames: { [slotKey: string]: string };
  startDate: string | null;
  selectedUserId?: string | null;
  /** Current layouts: every selected person's cells are highlighted. Defaults to `[selectedUserId]`. */
  highlightedUserIds?: string[];
  onAssignmentChange?: (
    postIndex: number,
    hourIndex: number,
    userId: string | null
  ) => void;
  onDayDrillDown?: (dayIndex: number) => void;
  /** Current layouts: a selected person's cell gets the staff-selection chip tint instead of the dark fill. */
  tintHighlight?: boolean;
  /** Desktop week view: shows the round "+" in the corner above the positions column (never on the phone). */
  onAddPost?: () => void;
}

export function WeeklyRosterGrid({
  posts,
  hours,
  assignments,
  userShiftData,
  endTime: _endTime,
  customCellDisplayNames,
  startDate,
  selectedUserId,
  highlightedUserIds,
  onAssignmentChange,
  onDayDrillDown,
  tintHighlight = false,
  onAddPost,
}: WeeklyRosterGridProps) {
  const highlightIds = highlightedUserIds ?? (selectedUserId != null ? [selectedUserId] : []);
  const { t, i18n } = useTranslation();
  const isMobile = useIsMobile();
  const showAdd = onAddPost !== undefined && !isMobile;
  // The grid always shows the active roster (its props come from it), so its conflicts apply.
  const conflicts = useRecoilValue(activeRosterConflictsSelector);
  const qualifications = useRecoilValue(teamQualificationsSelector);
  const activeRoster = getActiveRosterFromState(useRecoilValue(shiftState));
  const locale = i18n.language === "he" ? "he-IL" : "en-US";
  const effectiveStartDate = startDate || getTodayISO();

  const shiftsPerDay = getShiftsPerDay(hours);

  // Generate badges from all users
  const badgeMap = useMemo(
    () =>
      generateBadges(
        userShiftData.map((u) => ({ id: u.user.id, name: u.user.name }))
      ),
    [userShiftData]
  );

  // Build user lookup
  const userMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of userShiftData) {
      map.set(u.user.id, u.user.name);
    }
    return map;
  }, [userShiftData]);

  // Build day structure: a compact header per day ("ו׳ 18.12" / "Fri 18/12"; the Hebrew short
  // weekday is "יום ו׳", whose first word alone named no day), the long form for the tooltip.
  const todayISO = getTodayISO();
  const days = useMemo(() => {
    return Array.from({ length: 7 }, (_, dayIndex) => {
      const slice = getDaySlice(hours.length, dayIndex);
      const dayHours = hours.slice(slice.start, slice.end);
      return {
        dayIndex,
        label: getCompactDayLabel(effectiveStartDate, dayIndex, locale),
        fullLabel: getLongDayLabel(effectiveStartDate, dayIndex, locale),
        isToday: getDayISO(effectiveStartDate, dayIndex) === todayISO,
        hours: dayHours,
        sliceStart: slice.start,
        sliceEnd: slice.end,
      };
    });
  }, [hours, effectiveStartDate, locale, todayISO]);

  // Scroll cues: "N more positions" under the rows, arrows + a fade when days are cut off.
  const dir: "ltr" | "rtl" = i18n.language === "he" ? "rtl" : "ltr";
  const scrollerRef = useRef<HTMLDivElement>(null);
  const more = useScrollMore({
    getScroller: () => scrollerRef.current,
    rowSelector: "[data-weekly-post-row]",
    horizontal: true,
  });
  const StartChevron = chevronPointing("start", dir) === "left" ? IconChevronLeft : IconChevronRight;
  const EndChevron = chevronPointing("end", dir) === "left" ? IconChevronLeft : IconChevronRight;

  const totalColumns = shiftsPerDay * 7;

  // Track which cell is being reassigned (desktop only)
  const [reassignCell, setReassignCell] = useState<{
    postIndex: number;
    hourIndex: number;
  } | null>(null);

  // Track which cell's name is revealed (mobile only)
  const [revealCell, setRevealCell] = useState<{
    postIndex: number;
    hourIndex: number;
  } | null>(null);

  function getCellDisplay(
    postIndex: number,
    hourIndex: number
  ): { badge: string; fullName: string } {
    const slotKey = `${postIndex}-${hourIndex}`;
    const customName = customCellDisplayNames[slotKey];
    if (customName) {
      return { badge: customName.slice(0, 3), fullName: customName };
    }
    const userId = assignments[postIndex]?.[hourIndex];
    if (!userId) return { badge: "–", fullName: "" };
    const badge = badgeMap.get(userId) || "??";
    const fullName = userMap.get(userId) || "";
    return { badge, fullName };
  }

  function handleCellClick(postIndex: number, hourIndex: number) {
    if (isMobile) {
      const { fullName } = getCellDisplay(postIndex, hourIndex);
      if (fullName === "") {
        setRevealCell(null);
        return;
      }
      if (revealCell?.postIndex === postIndex && revealCell?.hourIndex === hourIndex) {
        setRevealCell(null);
      } else {
        setRevealCell({ postIndex, hourIndex });
      }
      return;
    }
    if (reassignCell?.postIndex === postIndex && reassignCell?.hourIndex === hourIndex) {
      setReassignCell(null);
    } else {
      setReassignCell({ postIndex, hourIndex });
    }
  }

  function handleReassign(userId: string | null) {
    if (!reassignCell || !onAssignmentChange) return;
    onAssignmentChange(reassignCell.postIndex, reassignCell.hourIndex, userId);
    setReassignCell(null);
  }

  // Desktop cells show the person's name, so a column needs room for one (WEEK_CELL_MIN_WIDTH);
  // columns share the roster's width evenly and the grid scrolls sideways when 7 days do not fit.
  // The phone keeps the compact badges.
  const cellMin = isMobile ? "40px" : WEEK_CELL_MIN_WIDTH;

  // The memoized row-days (WeekRowDay) draw and click through these refs, so a row-day that did not
  // change still uses this render's closures (state, handlers) when it is drawn or clicked.
  const renderCount = useRef(0);
  renderCount.current++;
  const renderCellRef = useRef(renderCell);
  renderCellRef.current = renderCell;
  const cellClickRef = useRef(handleCellClick);
  cellClickRef.current = handleCellClick;
  // what every cell's look depends on besides its own content (the names: a conflict holds only ids)
  const segmentContext = `${isMobile ? 1 : 0}|${tintHighlight ? 1 : 0}|${i18n.language}|${qualifications.map((q) => q.name).join("\u0003")}`;

  return (
    <div className="relative flex flex-col h-full overflow-hidden">
      <div ref={scrollerRef} className="flex-1 overflow-auto" data-testid="weekly-roster-scroll">
        <div
          className="grid gap-1 min-w-min"
          style={{
            gridTemplateColumns: `fit-content(10rem) repeat(${totalColumns}, minmax(${cellMin}, 1fr))`,
          }}
          role="grid"
          data-testid="weekly-roster-grid"
        >
          {/* Row 1: Day headers ("ו׳ 18.12"); today's column is marked */}
          {showAdd ? (
            // one corner over both header rows, with the "add position" button at its start
            <div
              data-testid="weekly-corner"
              className="sticky start-0 z-20 row-span-2 flex items-center bg-background ps-2"
              style={{ minWidth: "7rem" }}
            >
              <AddPositionButton onClick={onAddPost} />
            </div>
          ) : (
            <div className="sticky start-0 z-20 bg-background" />
          )}
          {days.map((day) => (
            <div
              key={`day-header-${day.dayIndex}`}
              className={`text-start text-xs font-semibold py-1.5 ps-1 rounded-md whitespace-nowrap overflow-hidden text-ellipsis ${
                day.isToday ? "bg-primary/10 text-primary" : colors.text.default
              } ${isMobile ? "cursor-pointer hover:bg-accent/50" : ""}`}
              style={{ gridColumn: `span ${shiftsPerDay}` }}
              onClick={() => isMobile && onDayDrillDown?.(day.dayIndex)}
              data-testid={`day-header-${day.dayIndex}`}
              data-today={day.isToday ? "" : undefined}
              aria-current={day.isToday ? "date" : undefined}
              title={day.isToday ? `${day.fullLabel} (${t("today")})` : day.fullLabel}
            >
              <span dir="auto" className="tabular-nums">{day.label}</span>
              {day.isToday && <span className="sr-only"> ({t("today")})</span>}
            </div>
          ))}

          {/* Row 2: Shift time sub-headers */}
          {!showAdd && <div className="sticky start-0 z-20 bg-background" />}
          {days.map((day) =>
            day.hours.map((hour, shiftIndex) => {
              const time = getDisplayTime(hour.value);
              return (
                <div
                  key={`shift-header-${day.dayIndex}-${shiftIndex}`}
                  className="text-center text-[10px] text-muted-foreground py-1"
                  dir="ltr"
                >
                  {time}
                </div>
              );
            })
          )}

          {/* Data rows: one per post */}
          {posts.map((post, postIndex) => (
            <Fragment key={`post-row-${post.id}`}>
              {/* Post name (sticky at the start side; long names truncate, full name on hover) */}
              <div
                key={`post-${post.id}`}
                data-weekly-post-row=""
                className="sticky start-0 z-10 bg-background px-2 py-2 text-xs font-medium flex items-center whitespace-nowrap min-w-0"
                // desktop: 2rem of it is the requirements button, so a name keeps the same room
                style={{ minWidth: isMobile ? "5rem" : "7rem" }}
                title={post.value}
              >
                <span className="truncate" dir="auto">{post.value}</span>
                {!isMobile && (
                  <RequirementsButton
                    postId={post.id}
                    name={post.value}
                    requirements={post.requirements}
                    source="week-grid"
                    className="-my-1 ms-1"
                  />
                )}
              </div>

              {/* Assignment cells: one memoized segment per day of this row (see WeekRowDay) */}
              {days.map((day) => {
                const cells = day.hours.map((_, shiftIndex) => {
                  const hourIndex = day.sliceStart + shiftIndex;
                  const { badge, fullName } = getCellDisplay(postIndex, hourIndex);
                  const assignedUserId = assignments[postIndex]?.[hourIndex];
                  return {
                    hourIndex,
                    badge,
                    fullName,
                    isAssigned: assignedUserId !== null,
                    isSelectedUser: assignedUserId != null && highlightIds.includes(assignedUserId),
                    isReassigning: reassignCell?.postIndex === postIndex && reassignCell?.hourIndex === hourIndex,
                    isRevealing:
                      isMobile && revealCell?.postIndex === postIndex && revealCell?.hourIndex === hourIndex,
                    conflict: conflicts.slots[postIndex]?.[hourIndex] ?? null,
                  };
                });
                // An open reassign list reads the latest roster and staff: re-render it every time.
                const sig = cells.some((c) => c.isReassigning)
                  ? `open-${renderCount.current}`
                  : `${segmentContext}\u0002${weekCellsSig(cells)}`;
                return (
                  <WeekRowDay
                    key={`seg-${post.id}-${day.dayIndex}`}
                    postIndex={postIndex}
                    cells={cells}
                    sig={sig}
                    renderCell={renderCellRef}
                  />
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
      {/* Days cut off at the end side: a fade and an arrow there (and an arrow back at the start, in
          the top corner above the positions column, after the "+" when it is there, level with it).
          Overlaid, so they take no room. */}
      {more.canScrollEnd && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 end-0 w-8 from-background to-transparent ${
            dir === "rtl" ? "bg-gradient-to-r" : "bg-gradient-to-l"
          }`}
        />
      )}
      {more.canScrollStart && (
        <button
          type="button"
          data-testid="weekly-scroll-start"
          aria-label={t("scrollScheduleToStart")}
          onClick={() => more.scrollToward("start")}
          className={`absolute ${showAdd ? "top-[15px] start-12" : "top-0.5 start-0.5"} z-30 p-1 bg-secondary text-secondary-foreground hover:bg-secondary/80 rounded-control shadow-sm transition-colors border border-input inline-flex items-center justify-center`}
        >
          <StartChevron size={16} strokeWidth={2.5} />
        </button>
      )}
      {more.canScrollEnd && (
        <button
          type="button"
          data-testid="weekly-scroll-end"
          aria-label={t("scrollScheduleToEnd")}
          onClick={() => more.scrollToward("end")}
          className="absolute top-0.5 end-0.5 z-30 p-1 bg-secondary text-secondary-foreground hover:bg-secondary/80 rounded-control shadow-sm transition-colors border border-input inline-flex items-center justify-center"
        >
          <EndChevron size={16} strokeWidth={2.5} />
        </button>
      )}
      <ScrollMorePill
        show={more.canScrollDown}
        count={more.hiddenBelow}
        unit="positions"
        onClick={more.pageDown}
      />
      {!isMobile && <RequirementsPopoverHost />}
    </div>
  );

  // One cell (called by WeekRowDay with the latest closures, through renderCellRef).
  function renderCell(postIndex: number, cell: WeekCellView) {
                  const { hourIndex, badge, fullName, isAssigned, isSelectedUser, isReassigning, isRevealing, conflict } = cell;
                  const cellKey = `cell-${postIndex}-${hourIndex}`;
                  const cellDiv = (
                    <div
                      key={cellKey}
                      className={`relative rounded-md text-center py-2 text-xs cursor-default select-none transition-colors ${
                        isSelectedUser
                          ? tintHighlight
                            ? "staff-select-chip text-foreground font-medium"
                            : `${colors.cell.selected} font-bold`
                          : colors.cell.dim
                      } ${
                        isAssigned && !isSelectedUser
                          ? "font-medium"
                          : !isAssigned
                            ? "text-muted-foreground/40"
                            : ""
                      } ${
                        !isMobile
                          ? "cursor-pointer hover:bg-accent/50"
                          : ""
                      } ${isReassigning || isRevealing ? "ring-2 ring-primary ring-inset" : ""}`}
                      onClick={() => cellClickRef.current(postIndex, hourIndex)}
                      data-testid={`cell-${postIndex}-${hourIndex}`}
                      role="gridcell"
                      aria-label={
                        isMobile || !fullName
                          ? undefined
                          : conflict
                            ? `${fullName}. ${conflictText(t, conflict, qualifications)}`
                            : fullName
                      }
                    >
                      {isMobile ? (
                        badge
                      ) : (
                        // the name, cut at its end whatever its script (dir="auto"); full name in the tooltip
                        <span className={`block truncate ${conflict ? "px-3" : "px-1"}`} dir="auto">
                          {fullName || "–"}
                        </span>
                      )}

                      {/* Conflict mark: overlaid in the corner, so the cell keeps its size */}
                      {conflict && (
                        <ConflictIcon
                          conflict={conflict}
                          size={12}
                          className="absolute top-0.5 end-0.5"
                        />
                      )}

                      {/* Name reveal label (mobile only) */}
                      {isRevealing && (
                        <div
                          className="absolute top-full start-0 z-30 mt-0.5 bg-popover border rounded px-2 py-1 text-xs shadow-sm whitespace-nowrap"
                          data-testid={`reveal-name-${postIndex}-${hourIndex}`}
                        >
                          {fullName}
                          {conflict && (
                            <span className="block text-amber-700 dark:text-amber-400">
                              {conflictText(t, conflict, qualifications)}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Reassignment dropdown (desktop only) */}
                      {isReassigning && !isMobile && (
                        <div
                          className="absolute top-full start-0 z-30 mt-1 bg-popover border rounded-md shadow-lg py-1 min-w-[120px] w-max max-w-[16rem] max-h-48 overflow-y-auto"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            className="w-full text-start px-3 py-1.5 text-xs hover:bg-accent text-muted-foreground italic"
                            onClick={() => handleReassign(null)}
                          >
                            –
                          </button>
                          {freeFirst(userShiftData, (u) =>
                            candidateNote(activeRoster, userShiftData, u.user.id, postIndex, hourIndex)
                          ).map((u) => {
                            const candidate = candidateNote(activeRoster, userShiftData, u.user.id, postIndex, hourIndex);
                            const note = candidateNoteText(t, candidate, qualifications);
                            return (
                              <button
                                key={u.user.id}
                                className={`w-full flex items-center gap-2 text-start px-3 py-1.5 text-xs hover:bg-accent ${
                                  assignments[postIndex]?.[hourIndex] ===
                                  u.user.id
                                    ? "bg-primary/10 font-medium"
                                    : ""
                                }`}
                                onClick={() => handleReassign(u.user.id)}
                              >
                                <span className="truncate" dir="auto">{u.user.name}</span>
                                {note && (
                                  <span
                                    className={`ms-auto ${
                                      candidate?.kind === "unqualified" ? "min-w-0 truncate" : "flex-none whitespace-nowrap"
                                    } ${candidateNoteColor(candidate)} font-normal`}
                                    title={candidate?.kind === "unqualified" ? note : undefined}
                                  >
                                    {note}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );

                  return isMobile ? cellDiv : (
                    <Tooltip key={cellKey}>
                      <TooltipTrigger asChild>
                        {cellDiv}
                      </TooltipTrigger>
                      {fullName && (
                        <TooltipContent>
                          <p>{fullName}</p>
                          {conflict && <p>{conflictText(t, conflict, qualifications)}</p>}
                        </TooltipContent>
                      )}
                    </Tooltip>
                  );
  }
}

/** What one cell of the week grid shows. */
export interface WeekCellView {
  hourIndex: number;
  badge: string;
  fullName: string;
  isAssigned: boolean;
  isSelectedUser: boolean;
  isReassigning: boolean;
  isRevealing: boolean;
  conflict: SlotConflict | null;
}

/** Everything a row's day of cells shows, as one string: equal strings, equal cells. */
export function weekCellsSig(cells: WeekCellView[]): string {
  return cells
    .map((c) =>
      [
        c.hourIndex,
        c.badge,
        c.fullName,
        c.isAssigned ? 1 : 0,
        c.isSelectedUser ? 1 : 0,
        c.isReassigning ? 1 : 0,
        c.isRevealing ? 1 : 0,
        c.conflict ? `${c.conflict.unavailable ? 1 : 0}:${c.conflict.otherPosts.join("\u0003")}:${c.conflict.unqualified.join("\u0003")}` : "",
      ].join("\u0001")
    )
    .join("\u0002");
}

/**
 * One row's cells for one day (a fragment: the cells stay direct items of the grid). Memoized on
 * `sig`, so a roster write re-renders only the row-days whose cells changed (a day solved: that day's
 * column), not all posts x 7 days of cells. It draws with the grid's latest closures (`renderCell`).
 */
const WeekRowDay = memo(
  function WeekRowDay({
    postIndex,
    cells,
    renderCell,
  }: {
    postIndex: number;
    cells: WeekCellView[];
    sig: string;
    renderCell: { current: (postIndex: number, cell: WeekCellView) => JSX.Element };
  }) {
    return <>{cells.map((cell) => renderCell.current(postIndex, cell))}</>;
  },
  (a, b) => a.sig === b.sig && a.postIndex === b.postIndex && a.renderCell === b.renderCell
);
