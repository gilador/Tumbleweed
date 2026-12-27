import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { IconAdjustments, IconAdjustmentsFilled, IconChevronLeft, IconChevronRight, IconPlus } from "@tabler/icons-react";
import { Post, User, UserShiftData } from "../models";
import { UniqueString } from "../models/index";
import {
  shiftState,
  getActiveRosterFromState,
  shiftScheduleInfoSelector,
} from "../stores/shiftStore";
import { DayTabStrip } from "./DayTabStrip";
import { daysWithAssignedUsers } from "../service/assignmentDays";
import { rosterDayMarks } from "../service/dayMarks";
import { BulkSelectionBar } from "./BulkSelectionBar";
import { useMultiSelectValue } from "../stores/selectionStore";
import { GroupToggle, GroupBy } from "./schedule/GroupToggle";
import { ShiftCard } from "./schedule/ShiftCard";
import { PostCard } from "./schedule/PostCard";
import { AddPositionButton } from "./schedule/AddPositionButton";
import { ScheduleNav } from "./schedule/ScheduleNav";
import { AssignWorkerPopover } from "./schedule/AssignWorkerPopover";
import { RequirementsPopoverHost } from "./qualifications/RequirementsPopover";
import { useContextMenu } from "../stores/contextMenuStore";
import { getDisplayTime, getDaySlice, getShiftEndTime } from "../service/weeklyScheduleUtils";
import { chevronPointing, horizontalFadeMask, horizontalStep } from "../service/scrollMore";
import { getTodayISO } from "../service/dayLabelUtils";
import { trackEvent } from "../lib/analytics";
import { formatTimeRange } from "../lib/formatTimeRange";
import { useFittedRowHeight } from "../hooks/useFittedRowHeight";

export interface AvailabilityTableViewProps {
  assignments?: (string | null)[][];
  posts: Post[];
  hours: UniqueString[];
  endTime?: string;
  isEditing?: boolean;
  onPostEdit?: (postId: string, newName: string) => void;
  onPostDeleteSingle?: (postId: string) => void;
  users?: User[];
  userShiftData?: UserShiftData[];
  selectedUserId?: string | null;
  /** Current layouts: every selected person (weekly day highlight). Defaults to `[selectedUserId]`. */
  highlightedUserIds?: string[];
  className?: string;
  onAssignmentEdit?: (
    postIndex: number,
    hourIndex: number,
    newUserName: string,
    userId?: string
  ) => void;
  customCellDisplayNames?: { [slotKey: string]: string };
  justAddedPostId?: string | null;
  onAddPost?: () => void;
  allPostIds?: string[];
  onBulkDelete?: (ids: string[]) => void;
  hasAssignments?: boolean;
  onClearAssignments?: () => void;
  /** Current layouts: cards fit their content (17rem to 24rem) instead of a fixed 17rem. */
  fillWidth?: boolean;
  /**
   * Layout prototype: clicking a roster cell opens the people picker (also
   * when editing is off) instead of cycling through people. Everything else
   * stays locked until editing is on.
   */
  assignOnClick?: boolean;
  /**
   * Short viewport: content placed at the start of the toolbar row (the roster title, switcher…),
   * making title + controls ONE compact row. Labels never wrap; the row wraps as a whole.
   */
  toolbarLead?: ReactNode;
  /** Short viewport: 72px bottom padding on each card scroll container (clears the floating solve button). */
  floatingClearance?: boolean;
  /** Current layouts: the posts selection bar is the quiet one-line text bar instead of pills. */
  quietSelectionBar?: boolean;
  /** Current layouts: post names are renamed by double-click; a plain click no longer renames or enters multi-select. */
  renamePencil?: boolean;
  /** Layout C, Time view: size rows so a whole number of them fills each card exactly. */
  fitRows?: boolean;
  /** Current layouts: the selected person's name chip is tinted instead of ringing the whole cell (see WhoCell). */
  tintHighlight?: boolean;
  /** Current layouts: shows the shift-settings toggle in the toolbar. */
  onToggleShiftSettings?: () => void;
  shiftSettingsOpen?: boolean;
  /** Whether the row of shift jump-chips (ScheduleNav) is shown above the cards. Default `true`. */
  shiftChips?: boolean;
  /** A line shown under the toolbar row, above the cards (also in the empty state). */
  summary?: ReactNode;
  /**
   * Desktop: content floating over the bottom-end corner of the cards area (the "find a schedule"
   * button). It reserves no height: the cards fill the whole area. The more-pill sits at the
   * card's start, so it stays clear of this end-corner button.
   */
  cornerOverlay?: ReactNode;
  /**
   * Desktop, weekly roster: the toolbar shared with the week view (ShiftManager's `weekToolbar`).
   * `start` (the day/week toggle) comes first, then Shift times, then the group
   * toggle (instead of the group toggle first). The controls cluster is 32px tall, as in the week view.
   */
  rosterToolbar?: { start?: ReactNode };
  /** Optional control of the shown day (weekly roster); internal state when omitted. */
  selectedDay?: number;
  onSelectedDayChange?: (day: number) => void;
  /** Optional control of time/position grouping; internal state when omitted. */
  groupBy?: GroupBy;
  onGroupByChange?: (next: GroupBy) => void;
  /** Weekly roster solved day by day: the day being solved (1-based) of how many (the day strip's marks). */
  dayProgress?: { day: number; total: number } | null;
}

const EMPTY_SET: Set<string> = new Set<string>();

/**
 * Current layouts: the narrowest a roster card shrinks to before the cards row scrolls.
 * Readability wins over fitting. 20rem = 320px = 2px borders + 28px row padding + 2 equal columns
 * of 145px. Person column: 12px cell padding + 2px chip + 24px avatar + 8px gap + 10px chip end
 * = 56px, so 89px (5.5rem) of name, and 67px (4.2rem) with the 14px warning icon + 8px gap.
 * Position column: 16px name padding, so 129px of name (about 99px, 6rem, while the 30px rename
 * pencil shows). The header (14px icon, time range, duration) needs about 190px, so the duration
 * never truncates at this width.
 */
export const CARD_MIN_WIDTH = "20rem";

export function AvailabilityTableView({
  assignments,
  posts,
  hours,
  endTime,
  isEditing = false,
  onPostEdit,
  onPostDeleteSingle,
  users = [],
  selectedUserId,
  highlightedUserIds,
  className = "",
  onAssignmentEdit,
  customCellDisplayNames = {},
  justAddedPostId,
  onAddPost,
  allPostIds,
  onBulkDelete,
  hasAssignments = false,
  onClearAssignments,
  fillWidth = false,
  assignOnClick = false,
  toolbarLead,
  floatingClearance = false,
  quietSelectionBar = false,
  renamePencil = false,
  fitRows = false,
  tintHighlight = false,
  onToggleShiftSettings,
  shiftSettingsOpen = false,
  shiftChips = true,
  summary,
  cornerOverlay,
  rosterToolbar,
  selectedDay: selectedDayProp,
  onSelectedDayChange,
  groupBy: groupByProp,
  onGroupByChange,
  dayProgress = null,
}: AvailabilityTableViewProps) {
  const compactToolbar = toolbarLead !== undefined;
  const { t, i18n } = useTranslation();
  const dir: "ltr" | "rtl" = i18n.language === "he" ? "rtl" : "ltr";
  const { multiSelected, multiSelectKind } = useMultiSelectValue();
  const checkedStaffIds: Set<string> =
    multiSelectKind === "staff" && multiSelected ? multiSelected : EMPTY_SET;
  const state = useRecoilValue(shiftState);
  const scheduleInfo = useRecoilValue(shiftScheduleInfoSelector);
  const activeRoster = getActiveRosterFromState(state);
  const scheduleMode = activeRoster.scheduleMode;
  const startDate = activeRoster.startDate;
  const [ownSelectedDay, setOwnSelectedDay] = useState(0);
  const selectedDay = selectedDayProp ?? ownSelectedDay;
  const setSelectedDay = onSelectedDayChange ?? setOwnSelectedDay;
  const [postsBarMounted, setPostsBarMounted] = useState(false);

  useEffect(() => {
    if (onBulkDelete && multiSelectKind === "posts") {
      setPostsBarMounted(true);
    }
  }, [onBulkDelete, multiSelectKind]);
  const [ownGroupBy, setOwnGroupBy] = useState<GroupBy>("position");
  const groupBy = groupByProp ?? ownGroupBy;
  const setGroupBy = onGroupByChange ?? setOwnGroupBy;

  // Locked: when not in editing mode, click handlers in cards should be gated.
  // Per architect plan + CTO note, isLocked === !isEditing in the OSS core path
  // (no separate lock signal exists today).
  const isLocked = !isEditing;
  const { state: ctxState, closeAssignPopover, openAssignPopoverFor } =
    useContextMenu();

  const isWeekly = scheduleMode === "7d";
  // fillWidth (current layouts): a card is as wide as its content needs, up to 24rem (the inline
  // style overrides the fixed-width classes). It never stretches across the roster: one shift with
  // short names is a compact card, not a row spread over the whole width. When the cards do not all
  // fit side by side they shrink (names may truncate) only down to CARD_MIN_WIDTH, the width that
  // keeps names readable; below that the row scrolls sideways.
  const fillStyle = fillWidth
    ? { flex: "0 1 auto", width: "fit-content", minWidth: CARD_MIN_WIDTH, maxWidth: "24rem" }
    : undefined;
  const daySlice = isWeekly
    ? getDaySlice(hours.length, selectedDay)
    : { start: 0, end: hours.length };
  const displayHours = hours.slice(daySlice.start, daySlice.end);

  // The last shift of the shown day ends at the roster's end time (see getShiftEndTime).
  const displayEndTime =
    getShiftEndTime(hours, daySlice.end - 1, endTime) || (isWeekly ? "??:??" : endTime);

  const dayHighlightIds = highlightedUserIds ?? (selectedUserId ? [selectedUserId] : []);
  const assignmentHighlightedDays: Set<number> | undefined = isWeekly
    ? daysWithAssignedUsers(assignments, hours.length, dayHighlightIds)
    : undefined;

  const handleAssignmentNameChange = (
    postIndex: number,
    hourIndex: number,
    newUserName: string,
    userId?: string
  ) => {
    onAssignmentEdit?.(postIndex, hourIndex, newUserName, userId);
  };

  const handleCellClick = (
    pi: number,
    si: number,
    anchor: HTMLSpanElement
  ) => {
    if (assignOnClick) {
      openAssignPopoverFor({
        targetId: posts[pi]?.id ?? "",
        anchorEl: anchor,
        postIndex: pi,
        shiftIndex: si,
      });
      return;
    }
    if (isLocked) return;
    // Cycle through users: empty -> first -> next -> ... -> empty.
    if (!users.length) return;
    const current = assignments?.[pi]?.[si] ?? null;
    const nextIdx = current === null ? 0 : users.findIndex((u) => u.id === current) + 1;
    if (nextIdx >= users.length) {
      handleAssignmentNameChange(pi, si, "");
    } else {
      handleAssignmentNameChange(pi, si, users[nextIdx].name, users[nextIdx].id);
    }
  };

  // Stable handlers for the cards' rows (memoized, see TimeViewPostRow): they call the latest
  // closures, so a row that did not change keeps its props and skips re-rendering.
  const latestHandlers = useRef({ handleCellClick, onPostEdit, onPostDeleteSingle });
  latestHandlers.current = { handleCellClick, onPostEdit, onPostDeleteSingle };
  const stableCellClick = useCallback(
    (pi: number, si: number, anchor: HTMLSpanElement) => latestHandlers.current.handleCellClick(pi, si, anchor),
    []
  );
  const stablePostEdit = useCallback(
    (postId: string, newName: string) => latestHandlers.current.onPostEdit?.(postId, newName),
    []
  );
  const stablePostDelete = useCallback((id: string) => latestHandlers.current.onPostDeleteSingle?.(id), []);

  const handleGroupChange = (next: GroupBy) => {
    if (next === groupBy) return;
    trackEvent("group-toggle-change", { from: groupBy, to: next });
    setGroupBy(next);
  };

  const shifts = displayHours.map((hour, localIndex) => {
    const startTimeStr = isWeekly ? getDisplayTime(hour.value) : hour.value;
    const nextHour = displayHours[localIndex + 1];
    const hourEndTime = nextHour
      ? isWeekly
        ? getDisplayTime(nextHour.value)
        : nextHour.value
      : displayEndTime || "??:??";
    return {
      si: daySlice.start + localIndex,
      from: startTimeStr,
      to: hourEndTime,
    };
  });

  const safeAssignments: (string | null)[][] =
    assignments ?? posts.map(() => hours.map(() => null));

  const durationLabel =
    scheduleInfo.shiftDuration > 0
      ? t("durationEach", { duration: scheduleInfo.shiftDuration })
      : undefined;

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // The rows are fitted to the scroller, which fills the whole area under the toolbar (nothing is
  // kept under the cards: the desktop's solve button floats over their bottom-end corner).
  const fittedRowHeight = useFittedRowHeight(scrollContainerRef, fitRows && groupBy === "time", posts.length);
  const persistKey = `tw-schedule-scroll:${groupBy}:${selectedDay}`;
  const firstScrollFiredRef = useRef(false);

  // Capture scroll position to sessionStorage; emit horizontal-scroll-start once.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    let ticking = false;
    const handler = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        try {
          sessionStorage.setItem(persistKey, String(el.scrollLeft));
        } catch {
          /* ignore storage errors */
        }
        if (!firstScrollFiredRef.current && Math.abs(el.scrollLeft) > 0) {
          trackEvent("horizontal-scroll-start", {});
          firstScrollFiredRef.current = true;
        }
        ticking = false;
      });
    };
    el.addEventListener("scroll", handler, { passive: true });
    return () => el.removeEventListener("scroll", handler);
  }, [persistKey]);

  // Restore scroll position when the layout key changes.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    let stored: string | null = null;
    try {
      stored = sessionStorage.getItem(persistKey);
    } catch {
      /* ignore */
    }
    el.scrollLeft = stored !== null ? Number(stored) || 0 : 0;
  }, [persistKey, posts.length, displayHours.length]);

  const [canScrollStart, setCanScrollStart] = useState(false);
  const [canScrollEnd, setCanScrollEnd] = useState(false);

  const updateChevronState = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const range = el.scrollWidth - el.clientWidth;
    const abs = Math.abs(el.scrollLeft);
    setCanScrollStart(abs > 0);
    setCanScrollEnd(abs < range - 1);
  }, []);

  useEffect(() => {
    updateChevronState();
  }, [updateChevronState, posts.length, displayHours.length, groupBy]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.addEventListener("scroll", updateChevronState, { passive: true });
    const observer = new ResizeObserver(updateChevronState);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", updateChevronState);
      observer.disconnect();
    };
  }, [updateChevronState]);

  const scrollByDirection = (direction: "start" | "end") => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const elDir = getComputedStyle(el).direction === "rtl" ? "rtl" : "ltr";
    el.scrollBy({
      left: horizontalStep(direction, elDir, el.scrollLeft, el.clientWidth * 0.8),
      behavior: "smooth",
    });
    trackEvent("schedule-grid-chevron-click", { direction });
  };
  // Each arrow points at the edge it sits on ("more this way"): in RTL the start arrow is on the
  // right and points right, the end arrow on the left points left.
  const StartChevron = chevronPointing("start", dir) === "left" ? IconChevronLeft : IconChevronRight;
  const EndChevron = chevronPointing("end", dir) === "left" ? IconChevronLeft : IconChevronRight;
  const edgeMask = horizontalFadeMask(canScrollStart, canScrollEnd, dir);

  const chips = useMemo(() => {
    if (groupBy === "time") {
      return shifts.map((s) => ({ id: `shift-${s.si}`, label: formatTimeRange(s.from, s.to, dir) }));
    }
    return posts.map((p) => ({ id: `post-${p.id}`, label: p.value }));
  }, [groupBy, shifts, posts]);

  const cardSelector = (id: string) => `[data-card-id="${id}"]`;

  const assignPopoverOpen =
    ctxState !== null &&
    ctxState.assignPopoverOpen &&
    ctxState.kind === "posts";
  const assignPostIndex = ctxState?.postIndex ?? null;
  const assignShiftIndex = ctxState?.shiftIndex ?? null;
  const assignAnchorEl = ctxState?.anchorEl ?? null;

  // Resolve a fallback anchor when right-click landed on the post head (no row).
  const resolvedAssignAnchor = useMemo(() => {
    if (!assignPopoverOpen) return null;
    if (assignAnchorEl) return assignAnchorEl;
    if (ctxState?.kind === "posts") {
      const pid = ctxState.targetId;
      const empty = document.querySelector<HTMLElement>(
        `[data-card-id="post-${pid}"] .who.empty, [data-post-id="${pid}"] .who.empty`
      );
      if (empty) return empty;
      return document.querySelector<HTMLElement>(
        `[data-card-id="post-${pid}"] .who, [data-post-id="${pid}"] .who`
      );
    }
    return null;
  }, [assignPopoverOpen, assignAnchorEl, ctxState]);

  // Assign-on-click: return focus to the cell the picker was opened from.
  const closeAndRestoreFocus = () => {
    const pi = ctxState?.postIndex;
    const si = ctxState?.shiftIndex;
    closeAssignPopover();
    if (!assignOnClick || pi === undefined || si === undefined) return;
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`.who[data-pi="${pi}"][data-si="${si}"]`)
        ?.focus();
    });
  };

  // In assign-on-click mode an empty cell has nothing to clear.
  const assignCellIsEmpty = (() => {
    if (assignPostIndex === null || assignShiftIndex === null) return false;
    const custom = customCellDisplayNames[`${assignPostIndex}-${assignShiftIndex}`];
    if (custom !== undefined) return custom === "" || custom === "-";
    const id = assignments?.[assignPostIndex]?.[assignShiftIndex] ?? null;
    return !id || !users.some((u) => u.id === id);
  })();

  const handleAssignSelect = (userId: string | null) => {
    if (assignPostIndex !== null && assignShiftIndex !== null) {
      const name = userId === null ? "" : users.find((u) => u.id === userId)?.name ?? "";
      handleAssignmentNameChange(assignPostIndex, assignShiftIndex, name, userId ?? undefined);
    } else if (ctxState?.kind === "posts" && resolvedAssignAnchor) {
      // Fallback: derive pi/si from the resolved cell's data attributes.
      const pi = Number(resolvedAssignAnchor.getAttribute("data-pi"));
      const si = Number(resolvedAssignAnchor.getAttribute("data-si"));
      if (!Number.isNaN(pi) && !Number.isNaN(si)) {
        const name = userId === null ? "" : users.find((u) => u.id === userId)?.name ?? "";
        handleAssignmentNameChange(pi, si, name, userId ?? undefined);
      }
    }
    closeAndRestoreFocus();
  };

  // The cards (or the empty-state prompt), filling the content column under the toolbar.
  const cardsArea =
          posts.length === 0 ? (
            <div data-testid="posts-empty" className="flex flex-col gap-2">
              {onAddPost && (
                <button
                  type="button"
                  onClick={onAddPost}
                  data-testid="posts-empty-add"
                  className="flex items-center rounded-lg border border-dashed border-border text-sm font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-h-[52px] gap-3 px-3.5 w-[17rem] max-w-full"
                >
                  <span
                    aria-hidden="true"
                    className="grid flex-none place-items-center rounded-full border border-dashed border-current h-8 w-8"
                  >
                    <IconPlus size={16} />
                  </span>
                  <span className="min-w-0 truncate text-start">{t("addPositionRow")}</span>
                </button>
              )}
              <p className="px-1 text-xs text-muted-foreground">{t("positionsEmptyHint")}</p>
            </div>
          ) : (
          <>
          {shiftChips && (
          <ScheduleNav
            chips={chips}
            scrollContainerRef={scrollContainerRef}
            cardSelector={cardSelector}
            onChipClick={(chipIndex) =>
              trackEvent("hour-strip-click", { chipIndex })
            }
          />
          )}

          <div className="flex flex-row flex-1 min-h-0">
          {onAddPost && (
            // beside the scroller, not in it: it stays put when the cards scroll and is never faded.
            // The box is the cards' header line (see .schedule-add), so the circle is centred on it.
            <div
              data-testid="schedule-add"
              className={`schedule-add flex flex-none items-center me-4 ${groupBy === "time" ? "h-4" : "h-7"}`}
            >
              <AddPositionButton onClick={onAddPost} />
            </div>
          )}
          <div className="flex flex-col flex-1 min-w-0 min-h-0 relative">
          <div
            ref={scrollContainerRef}
            className="schedule-scroll flex flex-row gap-3 pb-4 -mb-3 overflow-x-auto overflow-y-hidden flex-1 min-h-0 snap-x snap-proximity [&::-webkit-scrollbar]:hidden"
            data-fit-rows={fittedRowHeight !== null ? "" : undefined}
            style={{
              scrollBehavior: "smooth",
              scrollbarWidth: "none",
              ...(fittedRowHeight !== null ? { "--roster-row-h": `${fittedRowHeight}px` } : {}),
              // a soft fade on each edge with more cards behind it
              ...(edgeMask ? { maskImage: edgeMask, WebkitMaskImage: edgeMask } : {}),
            } as React.CSSProperties}
          >
            {groupBy === "time"
              ? shifts.map((s, idx) => (
                  <div
                    key={`shift-${s.si}`}
                    data-card-id={`shift-${s.si}`}
                    className="flex-none w-[17rem] snap-start h-full min-h-0 flex flex-col"
                    style={fillStyle}
                  >
                    <ShiftCard
                      shiftIndex={s.si}
                      startTime={s.from}
                      endTime={s.to}
                      duration={durationLabel}
                      posts={posts}
                      assignments={safeAssignments}
                      users={users}
                      selectedUserId={selectedUserId ?? null}
                      checkedStaffIds={checkedStaffIds}
                      customCellDisplayNames={customCellDisplayNames}
                      isLocked={isLocked}
                      onPostEdit={stablePostEdit}
                      onCellClick={stableCellClick}
                      assignOnClick={assignOnClick}
                      floatingClearance={floatingClearance}
                      renamePencil={renamePencil}
                      tintHighlight={tintHighlight}
                      autoFocusPostId={idx === 0 ? justAddedPostId ?? null : null}
                    />
                  </div>
                ))
              : posts.map((post, postIndex) => (
                  <div
                    key={post.id}
                    data-card-id={`post-${post.id}`}
                    className="flex-none w-[17rem] snap-start h-full min-h-0 flex flex-col"
                    style={fillStyle}
                  >
                    <PostCard
                      postIndex={postIndex}
                      post={post}
                      shifts={shifts}
                      assignments={safeAssignments}
                      users={users}
                      selectedUserId={selectedUserId ?? null}
                      checkedStaffIds={checkedStaffIds}
                      customCellDisplayNames={customCellDisplayNames}
                      isLocked={isLocked}
                      onPostEdit={stablePostEdit}
                      onPostDeleteSingle={stablePostDelete}
                      onCellClick={stableCellClick}
                      assignOnClick={assignOnClick}
                      floatingClearance={floatingClearance}
                      renamePencil={renamePencil}
                      tintHighlight={tintHighlight}
                      autoFocusEdit={justAddedPostId === post.id}
                    />
                  </div>
                ))}
          </div>
            {/* beside the cards, not on them: placed in index.css, see .schedule-arrow-start */}
            {canScrollStart && (
              <button
                type="button"
                data-testid="schedule-scroll-start"
                aria-label={t("scrollScheduleToStart")}
                onClick={() => scrollByDirection("start")}
                className="schedule-arrow-start absolute top-1/2 -translate-y-1/2 start-1 z-10 p-1 bg-secondary text-secondary-foreground hover:bg-secondary/80 rounded-control shadow-sm transition-colors border border-input inline-flex items-center justify-center"
              >
                <StartChevron size={20} strokeWidth={2.5} />
              </button>
            )}
            {canScrollEnd && (
              <button
                type="button"
                data-testid="schedule-scroll-end"
                aria-label={t("scrollScheduleToEnd")}
                onClick={() => scrollByDirection("end")}
                className="schedule-arrow-end absolute top-1/2 -translate-y-1/2 end-1 z-10 p-1 bg-secondary text-secondary-foreground hover:bg-secondary/80 rounded-control shadow-sm transition-colors border border-input inline-flex items-center justify-center"
              >
                <EndChevron size={20} strokeWidth={2.5} />
              </button>
            )}
          </div>
          </div>
          </>
          );

  return (
    <div className={`w-full h-full flex flex-col min-h-0 ${className}`}>
      <div className="flex-1 min-h-0 flex flex-col">
        <div
          data-testid="schedule-section-content"
          className={`${compactToolbar ? "pb-1" : "py-2"} px-1 flex flex-col flex-1 min-h-0${cornerOverlay ? " relative" : ""}`}
        >
          <div
            data-testid={compactToolbar ? "roster-compact-toolbar" : undefined}
            className={
              compactToolbar
                ? "d-strip-row flex items-center gap-x-2 gap-y-1.5 flex-wrap mb-1 min-w-0 [&_button]:whitespace-nowrap"
                : "d-strip-row flex items-center gap-3 flex-wrap mb-1"
            }
          >
            {toolbarLead}
            <div
              data-testid="schedule-controls-cluster"
              className={compactToolbar ? "contents" : `flex items-center gap-2${rosterToolbar ? " min-h-8" : ""}`}
            >
              {/* desktop weekly roster: the week view's toolbar order (see rosterToolbar) */}
              {rosterToolbar ? rosterToolbar.start : <GroupToggle value={groupBy} onChange={handleGroupChange} />}
              {onToggleShiftSettings && (
                <button
                  type="button"
                  data-testid="shift-settings-button"
                  onClick={onToggleShiftSettings}
                  aria-expanded={shiftSettingsOpen}
                  aria-label={compactToolbar ? t("shiftTimes") : undefined}
                  title={shiftSettingsOpen ? t("hideShiftAdjustment") : t("showShiftAdjustment")}
                  className="inline-flex items-center gap-1 h-[26px] px-3 rounded-control border border-border bg-background text-foreground text-xs font-medium hover:bg-muted"
                >
                  {shiftSettingsOpen ? <IconAdjustmentsFilled size={13} /> : <IconAdjustments size={13} />}
                  {!compactToolbar && t("shiftTimes")}
                </button>
              )}
              {rosterToolbar && <GroupToggle value={groupBy} onChange={handleGroupChange} />}
              {hasAssignments && onClearAssignments && (
                <button
                  type="button"
                  data-testid="clear-assignments-button"
                  onClick={onClearAssignments}
                  className="inline-flex items-center gap-1 h-[26px] px-3 rounded-control border border-border bg-background text-foreground text-xs font-medium hover:bg-muted"
                >
                  {t("clearAssignments")}
                </button>
              )}
            </div>
            {isWeekly && !rosterToolbar && (
              // at least the room the seven compact day chips need: if less is left on the
              // toolbar's line, the strip wraps to its own line instead of being cut off
              <div data-testid="day-strip-slot" className="flex-1 min-w-[min(100%,34rem)]">
                <DayTabStrip
                  startDate={startDate || getTodayISO()}
                  selectedDay={selectedDay}
                  onDayChange={setSelectedDay}
                  highlightedDays={assignmentHighlightedDays}
                  {...rosterDayMarks(assignments, posts.length, hours.length, dayProgress)}
                />
              </div>
            )}
            {onBulkDelete && postsBarMounted && (
              <div className="flex-1 min-w-0">
                <BulkSelectionBar
                  kind="posts"
                  total={posts.length}
                  allIds={allPostIds ?? posts.map((p) => p.id)}
                  onBulkDelete={onBulkDelete}
                  inline
                  compact={quietSelectionBar}
                  onExitComplete={() => setPostsBarMounted(false)}
                />
              </div>
            )}
          </div>

          {rosterToolbar && isWeekly ? (
            // desktop weekly roster: the days sit on the summary's line, after it, at its height
            // (compact chips), so the toolbar row above is the same in the day and week views
            <div data-testid="summary-days-row" className="flex flex-none items-center gap-x-3 gap-y-1 flex-wrap px-0.5 mb-2">
              {summary && <div data-testid="schedule-summary" className="flex-none">{summary}</div>}
              <div data-testid="day-strip-slot" className="flex-1 min-w-[min(100%,30rem)]">
                <DayTabStrip
                  compact
                  startDate={startDate || getTodayISO()}
                  selectedDay={selectedDay}
                  onDayChange={setSelectedDay}
                  highlightedDays={assignmentHighlightedDays}
                  {...rosterDayMarks(assignments, posts.length, hours.length, dayProgress)}
                />
              </div>
            </div>
          ) : (
            summary && <div data-testid="schedule-summary" className="flex-none px-0.5 mb-2">{summary}</div>
          )}

          {cardsArea}
          {cornerOverlay && (
            // over the cards, at the area's bottom-end corner; it takes no height, so the cards
            // fill the whole area. The row lets clicks through; only its content takes them.
            <div
              data-testid="roster-corner-overlay"
              className="pointer-events-none absolute inset-x-1 bottom-0 z-10 flex justify-end [&>*]:pointer-events-auto"
            >
              {cornerOverlay}
            </div>
          )}
        </div>
      </div>
      <AssignWorkerPopover
        anchorEl={resolvedAssignAnchor}
        users={users}
        open={assignPopoverOpen}
        onSelect={handleAssignSelect}
        onClose={closeAndRestoreFocus}
        unassignLabel={assignOnClick ? t("unassign") : undefined}
        hideUnassign={assignOnClick && assignCellIsEmpty}
        fitContent={assignOnClick}
        slot={
          assignPostIndex !== null && assignShiftIndex !== null
            ? { postIndex: assignPostIndex, shiftIndex: assignShiftIndex }
            : null
        }
      />
      <RequirementsPopoverHost />
    </div>
  );
}
