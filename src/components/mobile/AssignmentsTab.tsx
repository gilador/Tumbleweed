import { useState, useMemo, Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { UserShiftData } from "../../models";
import { UniqueString } from "../../models/index";
import { IconCheck, IconChevronDown,IconChevronRight, IconChevronsDown, IconChevronsUp, IconClock,IconMapPin, IconMinus, IconPlus, IconSparkles, IconTrash } from "@tabler/icons-react";
import { anyCardOpen, isCardOpen, setAllCards, toggleCard, type OpenOverrides } from "./openOverrides";
import { FloatingActionButton } from "./FloatingActionButton";
import { CALCULATING_OTHER_ROSTER_KEY, findScheduleRunView } from "../findScheduleRunView";
import { findScheduleButtonState } from "../findScheduleButtonState";
import { ReassignSheet } from "./ReassignSheet";
import { ShiftTimesCard } from "./ShiftTimesCard";
import { useRememberedChoice } from "./useRememberedChoice";
import { SharePopup } from "../SharePopup";
import { shiftState, getActiveRosterFromState } from "../../stores/shiftStore";
import { DayTabStrip } from "../DayTabStrip";
import { rosterDayMarks } from "../../service/dayMarks";
import { getDaySlice, getDisplayTime, getShiftEndTime } from "../../service/weeklyScheduleUtils";
import { canCoverRoster, computeOpHours, rosterDays, staffShortfall } from "../../service/shiftLevels";
import { getTodayISO } from "../../service/dayLabelUtils";
import { formatTimeRange } from "../../lib/formatTimeRange";
import { WeeklyRosterGrid } from "../WeeklyRosterGrid";
import { activeRosterConflictsSelector } from "../../stores/assignmentConflictsStore";
import type { SlotConflict } from "../../service/assignmentConflicts";
import { ConflictIcon } from "../schedule/ConflictIcon";
import { useBackToClose } from "../../hooks/useBackToClose";
import { useQualificationGap } from "../../hooks/useQualificationGap";
import { useQualificationNames } from "../../hooks/useQualifications";
import { useSetupQualificationsSkipped } from "./useSetupQualificationsSkipped";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../elements/dialog";
import { Button } from "../elements/button";

interface AssignmentsTabProps {
  posts: UniqueString[];
  hours: UniqueString[];
  assignments: (string | null)[][];
  userShiftData: UserShiftData[];
  endTime: string;
  customCellDisplayNames: { [slotKey: string]: string };
  isOptimizeDisabled: boolean;
  isAlreadyOptimized: boolean;
  optimizeButtonTitle: string;
  onOptimize: () => Promise<void>;
  /** A weekly roster being solved day by day: the day being solved (1-based) of how many. */
  optimizeProgress?: { day: number; total: number } | null;
  /** The same progress, but only when THIS roster is the one being solved: what the day strip's marks follow. */
  dayProgress?: { day: number; total: number } | null;
  /** Stops the calculation in progress (a tap on the busy pill). */
  onStopOptimize?: () => void;
  /** Stop was tapped and the run is ending. */
  isStoppingOptimize?: boolean;
  /** The roster a run is solving (null: none): on another roster the pill shows it disabled, not busy. */
  optimizingRosterId?: string | null;
  onAssignmentChange:(postIndex: number, hourIndex: number, userId: string | null) => void;
  onClearAll: () => void;
  showInfo: (message: string, duration?: number) => void;
  /** Undo toast for shift-intensity changes made in the shift-times card. */
  showToastWithAction: (
    message: string,
    actionLabel: string,
    onAction: () => void,
    duration?: number,
    onClose?: () => void
  ) => string;
  dismissToast: (id: string) => void;
  onGoToTab?: (tab: "settings" | "staff" | "qualifications") => void;
  /** True once a first roster was ever set on this device: the setup card never shows again. */
  setupDone?: boolean;
  /** Opens the assistant drawer; the hint under the roster shows only when this is passed. */
  onOpenAssistant?: () => void;
}

type GroupBy = "time" | "post";
const GROUP_BY_CHOICES: readonly GroupBy[] = ["post", "time"];
type PeriodView = "week" | "day";
const PERIOD_VIEW_CHOICES: readonly PeriodView[] = ["week", "day"];

interface ReassignTarget {
  postIndex: number;
  hourIndex: number;
}

export function AssignmentsTab({
  posts,
  hours,
  assignments,
  userShiftData,
  endTime,
  customCellDisplayNames,
  isOptimizeDisabled,
  isAlreadyOptimized,
  optimizeButtonTitle,
  onOptimize,
  optimizeProgress,
  dayProgress = null,
  onStopOptimize,
  isStoppingOptimize = false,
  optimizingRosterId = null,
  onAssignmentChange,
  onClearAll,
  showToastWithAction,
  dismissToast,
  onGoToTab,
  setupDone = false,
  onOpenAssistant,
}: AssignmentsTabProps) {
  const { t, i18n } = useTranslation();
  const dir: "ltr" | "rtl" = i18n.language === "he" ? "rtl" : "ltr";
  const shiftStateValue = useRecoilValue(shiftState);
  const activeRoster = getActiveRosterFromState(shiftStateValue);
  // Double bookings / unavailable people: an amber mark on the row (the sheet explains it).
  const conflicts = useRecoilValue(activeRosterConflictsSelector);
  const conflictAt = (postIndex: number, hourIndex: number): SlotConflict | null =>
    conflicts.slots[postIndex]?.[hourIndex] ?? null;
  const scheduleMode = activeRoster.scheduleMode;
  const startDate = activeRoster.startDate;
  // Both view switches are remembered on this device.
  const [groupBy, setGroupBy] = useRememberedChoice<GroupBy>("tw-roster-group-by", GROUP_BY_CHOICES, "post");
  // A weekly roster opens on the whole-week table; the day list is one tap away. The choice only applies while the roster is weekly.
  const [periodView, setPeriodView] = useRememberedChoice<PeriodView>("tw-roster-period-view", PERIOD_VIEW_CHOICES, "week");
  const weeklyViewChosen = periodView === "week";
  const setWeeklyView = (week: boolean) => setPeriodView(week ? "week" : "day");
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [reassignTarget, setReassignTarget] = useState<ReassignTarget | null>(null);
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);
  // The phone's back button closes the clear-all confirmation instead of leaving the app.
  useBackToClose(isClearDialogOpen, () => setIsClearDialogOpen(false));
  const [selectedDay, setSelectedDay] = useState(0);

  const isWeekly = scheduleMode === "7d";
  const weeklyView = isWeekly && weeklyViewChosen;
  const daySlice = isWeekly ? getDaySlice(hours.length, selectedDay) : { start: 0, end: hours.length };
  const displayHours = hours.slice(daySlice.start, daySlice.end);

  // Determine current time slot
  const currentHourIndex = useMemo(() => {
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    for (let i = 0; i < hours.length; i++) {
      const [h, m] = hours[i].value.split(":").map(Number);
      const slotStart = h * 60 + m;

      let slotEnd: number;
      if (i + 1 < hours.length) {
        const [nh, nm] = hours[i + 1].value.split(":").map(Number);
        slotEnd = nh * 60 + nm;
      } else {
        const [eh, em] = endTime.split(":").map(Number);
        slotEnd = eh * 60 + em;
      }

      if (currentMinutes >= slotStart && currentMinutes < slotEnd) {
        return i;
      }
    }
    return -1;
  }, [hours, endTime]);

  // Open/closed cards (per card id; ids differ between the two views, so each keeps its own).
  const [overrides, setOverrides] = useState<OpenOverrides>({});
  const cardStates =
    groupBy === "time"
      ? displayHours.map((hour, localIndex) => {
          const hourIndex = daySlice.start + localIndex;
          return {
            id: hour.id,
            defaultOpen: hourIndex === currentHourIndex || hourIndex === currentHourIndex + 1 || currentHourIndex === -1,
          };
        })
      : posts.map((post) => ({ id: post.id, defaultOpen: true }));
  const anyOpen = anyCardOpen(overrides, cardStates);

  const hasAnyAssignments = assignments.some((post) =>
    (post ?? []).some((userId) => userId != null)
  );
  const postsDone = posts.length > 0;
  const days = rosterDays(activeRoster.scheduleMode);
  const canCover = canCoverRoster(
    computeOpHours(activeRoster.startTime, activeRoster.endTime),
    posts.length,
    userShiftData.length,
    days
  );
  // too few qualified people for that lightest arrangement (named in the setup card's red line)
  const { gapFor } = useQualificationGap();
  const qualificationGap = gapFor(days);
  const staffDone = userShiftData.length > 0 && (posts.length === 0 || (canCover && !qualificationGap));
  const needsMoreStaff = postsDone && userShiftData.length > 0 && !staffDone;
  // for the lightest arrangement (a single shift a day; a weekly roster: one a day for 7 days)
  const missingStaff = staffShortfall(posts.length, userShiftData.length, days);
  // The roster's own shifts, as the find schedule button counts them: the phone's version of the
  // desktop's hint. Left out while the setup card's red line already names a missing qualification.
  const rosterGap = gapFor(hours.length);
  // With no staff at all the screen asks for staff first, as the desktop hint does.
  const showRosterGap =
    rosterGap !== null &&
    userShiftData.length > 0 &&
    !(!setupDone && !hasAnyAssignments && needsMoreStaff && qualificationGap !== null);

  const buildTimeRangeLabel = (hourIndex: number): string => {
    const rawStart = hours[hourIndex]?.value || "";
    const start = isWeekly ? getDisplayTime(rawStart) : rawStart;
    // The last shift of a day ends at the roster's end time (see getShiftEndTime).
    const end = getShiftEndTime(hours, hourIndex, endTime);
    return formatTimeRange(start, end || undefined, dir);
  };

  const getUserName = (userId: string | null, postIndex: number, hourIndex: number): string => {
    const slotKey = `${postIndex}-${hourIndex}`;
    if (customCellDisplayNames[slotKey]) return customCellDisplayNames[slotKey];
    if (!userId) return "";
    const user = userShiftData.find((u) => u.user.id === userId);
    return user?.user.name || "";
  };

  // The pill shows a run only on the roster being solved (findScheduleRunView).
  const runView = findScheduleRunView(isOptimizing || !!optimizingRosterId, optimizingRosterId, activeRoster.id);

  const handleOptimize = async () => {
    setIsOptimizing(true);
    try {
      // (the run itself lets the spinner reach the screen first, after its stop is in place)
      await onOptimize();
    } finally {
      setIsOptimizing(false);
    }
  };

  // Qualifications are optional: the step is "passed" once the team has one, or after Skip.
  const hasQualifications = useQualificationNames().list.length > 0;
  const [qualificationsSkipped, skipQualifications] = useSetupQualificationsSkipped();

  const rawSteps = [
    { id: "posts", label: t("posts"), done: postsDone, skipped: false, optional: false },
    { id: "staff", label: t("staff"), done: staffDone, skipped: false, optional: false },
    { id: "qualifications", label: t("qualifications"), done: hasQualifications, skipped: qualificationsSkipped && !hasQualifications, optional: true },
    { id: "assign", label: t("setupAssignShort"), done: false, skipped: false, optional: false },
  ] as const;
  const passed = (s: { done: boolean; skipped: boolean }) => s.done || s.skipped;
  const currentIndex = rawSteps.findIndex((s) => !passed(s));
  const steps = rawSteps.map((s, i) => ({ ...s, current: i === currentIndex }));
  const doneCount = steps.filter(passed).length;
  const currentId = steps[currentIndex].id;

  // The last step has no card button: the floating button already offers "find schedule".
  const next: {
    label: string;
    onClick: () => void;
    icon: ReactNode;
  } | null =
    currentId === "posts"
      ? { label: t("setupAddPosts"), onClick: () => onGoToTab?.("settings"), icon: <IconPlus size={16} aria-hidden="true" /> }
      : currentId === "staff"
        ? { label: t("setupAddStaff"), onClick: () => onGoToTab?.("staff"), icon: <IconPlus size={16} aria-hidden="true" /> }
        : currentId === "qualifications"
          ? { label: t("setupAddQualifications"), onClick: () => onGoToTab?.("qualifications"), icon: <IconPlus size={16} aria-hidden="true" /> }
          : null;

  return (
    <div className="px-4 py-4 space-y-4 pb-24">
      {/* Header with actions and grouping toggle */}
        <div className="space-y-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold">{t("assignments")}</h1>
            <span className="text-xs bg-muted text-muted-foreground px-2 py-0.5 rounded font-medium">
              {scheduleMode === "7d" ? t("weeklyRoster") : t("singleDay")}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <SharePopup />
            <button
              onClick={() => setIsClearDialogOpen(true)}
              className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
              title={t("clearAllAssignmentsTitle")}
            >
              <IconTrash size={18} className="text-muted-foreground" />
            </button>
          </div>
        </div>
          <AssignmentsSummary postCount={posts.length} staffCount={userShiftData.length} />
        </div>
      {showRosterGap && (
        // the colours of the desktop hint's warning variant (ShiftManager `ActionHint`)
        <div
          role="status"
          data-testid="roster-missing-qualified"
          className="rounded-md px-3 py-1 text-xs text-start break-words text-amber-700 bg-amber-50 dark:text-amber-400 dark:bg-amber-950/30"
        >
          {rosterGap.text}
        </div>
      )}
      {!setupDone && !hasAnyAssignments && (
        <section data-testid="setup-checklist" aria-labelledby="setup-title" className="flex flex-col gap-3 rounded-lg bg-muted p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="setup-title" className="text-sm font-semibold">{t("setupTitle")}</h2>
            <span data-testid="setup-progress" className="text-xs text-muted-foreground tabular-nums">
              {t("setupProgress", { done: doneCount, total: steps.length })}
            </span>
          </div>

          <ol className="flex items-start">
            {steps.map((step, index) => (
              <Fragment key={step.id}>
                {index > 0 && (
                  <li
                    aria-hidden="true"
                    role="presentation"
                    // foreground/20, not the border colour: in dark mode the border colour equals the panel's tint.
                    className={`mt-[11px] h-0.5 flex-1 ${steps.slice(0, index).every(passed) ? "bg-primary" : "bg-foreground/20"}`}
                  />
                )}
                <li
                  data-testid={`setup-step-${step.id}`}
                  data-state={step.done ? "done" : step.skipped ? "skipped" : step.current ? "current" : "todo"}
                  aria-current={step.current ? "step" : undefined}
                  className="flex w-14 flex-none flex-col items-center gap-1"
                >
                  <span
                    aria-hidden="true"
                    className={`grid h-6 w-6 place-items-center rounded-full text-xs ${
                      step.done
                        ? "bg-primary text-primary-foreground"
                        : step.current
                          ? "border-2 border-foreground bg-background font-semibold text-foreground"
                          : "border border-foreground/25 bg-background text-muted-foreground"
                    }`}
                  >
                    {step.done ? <IconCheck size={14} /> : step.skipped ? <IconMinus size={14} /> : index + 1}
                  </span>
                  {/* "Qualifications" is wider than its box: it overflows, centred, into the room its short neighbours leave. */}
                  <span className={`${step.optional ? "whitespace-nowrap" : "max-w-full truncate"} text-[11px] ${step.current ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                    {step.label}
                  </span>
                  {step.optional && !step.done && (
                    <span className="-mt-1 whitespace-nowrap text-[11px] text-muted-foreground">{t("setupOptional")}</span>
                  )}
                  {step.done && <span className="sr-only">{t("setupStepDone")}</span>}
                  {step.skipped && <span className="sr-only">{t("setupStepSkipped")}</span>}
                </li>
              </Fragment>
            ))}
          </ol>

          {next && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="setup-next"
                onClick={next.onClick}
                className="inline-flex items-center gap-2 rounded-control px-4 min-h-[44px] text-sm font-medium bg-primary text-primary-foreground active:scale-[0.98]"
              >
                {next.icon}
                {next.label}
              </button>
              {currentId === "qualifications" && (
                <button
                  type="button"
                  data-testid="setup-skip"
                  onClick={skipQualifications}
                  className="rounded-control border border-foreground/25 px-4 min-h-[44px] text-sm font-medium text-muted-foreground active:scale-[0.98]"
                >
                  {t("setupSkip")}
                </button>
              )}
            </div>
          )}

          {needsMoreStaff && (
            <p data-testid="setup-need-staff" className="text-xs font-medium text-red-600 dark:text-red-400">
              {qualificationGap
                ? qualificationGap.text
                : missingStaff > 0 ? t("needMoreStaff", { count: missingStaff }) : t("noFeasibleSchedule")}
            </p>
          )}

          {currentId === "qualifications" && <p className="text-xs text-muted-foreground">{t("setupQualificationsHint")}</p>}
          {currentId === "assign" && <p className="text-xs text-muted-foreground">{t("emptyAssignmentsHint")}</p>}
        </section>
      )}
      {/* Shift times (activity range + shift intensity): they shape the roster below, so they sit
          right above it, collapsed to one summary row by default. Scrolls with the content. */}
      <ShiftTimesCard showToastWithAction={showToastWithAction} dismissToast={dismissToast} />
      {/* With no posts there is nothing to list yet: only the checklist and the shift times show. */}
      {postsDone && (
      <>
      <div className="flex w-full items-center gap-2">
        {isWeekly && (
          <div data-testid="roster-period-toggle" className="flex h-9 rounded-control border border-border overflow-hidden">
            <button
              onClick={() => setWeeklyView(false)}
              aria-pressed={!weeklyView}
              className={`flex items-center px-2.5 text-sm font-medium ${
                !weeklyView ? "bg-zinc-700 text-white" : "hover:bg-accent"
              }`}
            >
              {t("dailyView")}
            </button>
            <button
              onClick={() => setWeeklyView(true)}
              aria-pressed={weeklyView}
              className={`flex items-center px-2.5 text-sm font-medium ${
                weeklyView ? "bg-zinc-700 text-white" : "hover:bg-accent"
              }`}
            >
              {t("weeklyView")}
            </button>
          </div>
        )}
        {!weeklyView && (
          <>
            <div data-testid="roster-group-toggle" className="flex h-9 rounded-control border border-border overflow-hidden">
              <button
                onClick={() => setGroupBy("post")}
                aria-pressed={groupBy === "post"}
                className={`flex items-center gap-1 px-2.5 text-sm font-medium ${
                  groupBy === "post" ? "bg-zinc-700 text-white" : "hover:bg-accent"
                }`}
              >
                <IconMapPin size={14} />
                {t("post")}
              </button>
              <button
                onClick={() => setGroupBy("time")}
                aria-pressed={groupBy === "time"}
                className={`flex items-center gap-1 px-2.5 text-sm font-medium ${
                  groupBy === "time" ? "bg-zinc-700 text-white" : "hover:bg-accent"
                }`}
              >
                <IconClock size={14} />
                {t("time")}
              </button>
            </div>
            {cardStates.length >= 2 && (
              <button
                type="button"
                data-testid="roster-toggle-all"
                aria-label={anyOpen ? t("collapseAll") : t("expandAll")}
                onClick={() => setOverrides((o) => setAllCards(o, cardStates.map((c) => c.id), !anyOpen))}
                className="ms-auto inline-flex h-9 items-center gap-1.5 rounded-control px-2.5 text-sm font-medium text-muted-foreground hover:bg-accent"
              >
                {anyOpen ? (
                  <IconChevronsUp size={16} aria-hidden="true" />
                ) : (
                  <IconChevronsDown size={16} aria-hidden="true" />
                )}
                <span className="hidden min-[400px]:inline">{anyOpen ? t("collapseAll") : t("expandAll")}</span>
              </button>
            )}
          </>
        )}
      </div>

      {/* Weekly roster grid (mobile read-only) */}
      {weeklyView && isWeekly ? (
        <WeeklyRosterGrid
          posts={posts}
          hours={hours}
          assignments={assignments}
          userShiftData={userShiftData}
          endTime={endTime}
          customCellDisplayNames={customCellDisplayNames}
          startDate={startDate}
          onDayDrillDown={(dayIndex) => {
            setSelectedDay(dayIndex);
            setWeeklyView(false);
          }}
        />
      ) : (
      <>
      {/* Day tabs for weekly mode */}
      {isWeekly && (
        <DayTabStrip
          startDate={startDate || getTodayISO()}
          selectedDay={selectedDay}
          onDayChange={setSelectedDay}
          {...rosterDayMarks(assignments, posts.length, hours.length, isOptimizing ? dayProgress : null)}
        />
      )}

      {/* Assignment cards */}
      {groupBy === "time" ? (
        // Group by time
        <div className="space-y-3">
          {displayHours.map((hour, localIndex) => {
            const hourIndex = daySlice.start + localIndex;
            const isCurrent = hourIndex === currentHourIndex;
            const isNext = hourIndex === currentHourIndex + 1;
            const defaultExpanded = isCurrent || isNext || currentHourIndex === -1;

            return (
              <TimeCard
                key={hour.id}
                timeRange={buildTimeRangeLabel(hourIndex)}
                isCurrent={isCurrent}
                expanded={isCardOpen(overrides, hour.id, defaultExpanded)}
                onToggle={() => setOverrides((o) => toggleCard(o, hour.id, defaultExpanded))}
                posts={posts}
                getUserName={(postIndex) => getUserName(assignments[postIndex]?.[hourIndex], postIndex, hourIndex)}
                getConflict={(postIndex) => conflictAt(postIndex, hourIndex)}
                onTapAssignment={(postIndex) => setReassignTarget({ postIndex, hourIndex })}
              />
            );
          })}
        </div>
      ) : (
        // Group by post
        <div className="space-y-3">
          {posts.map((post, postIndex) => (
            <PostCard
              key={post.id}
              postName={post.value}
              expanded={isCardOpen(overrides, post.id, true)}
              onToggle={() => setOverrides((o) => toggleCard(o, post.id, true))}
              hours={displayHours}
              endTime={endTime}
              currentHourIndex={isWeekly ? currentHourIndex - daySlice.start : currentHourIndex}
              getUserName={(localIndex) => {
                const flatIndex = daySlice.start + localIndex;
                return getUserName(assignments[postIndex]?.[flatIndex], postIndex, flatIndex);
              }}
              getConflict={(localIndex) => conflictAt(postIndex, daySlice.start + localIndex)}
              onTapAssignment={(localIndex) => {
                const flatIndex = daySlice.start + localIndex;
                setReassignTarget({ postIndex, hourIndex: flatIndex });
              }}
              isWeekly={isWeekly}
            />
          ))}
        </div>
      )}
      </>
      )}
      </>
      )}

      {/* Quiet reminder (after the first roster was set) that the assistant takes free text. */}
      {setupDone && onOpenAssistant && (
        <button
          type="button"
          data-testid="assistant-hint"
          onClick={onOpenAssistant}
          className="mx-auto flex min-h-[44px] items-center justify-center gap-1.5 text-center text-xs text-muted-foreground"
        >
          <IconSparkles size={14} aria-hidden="true" className="flex-none" />
          {t("assistantHint")}
        </button>
      )}

      {/* FAB */}
      <FloatingActionButton
        onClick={handleOptimize}
        state={findScheduleButtonState(runView, isOptimizeDisabled, isAlreadyOptimized)}
        title={runView.elsewhere ? t(CALCULATING_OTHER_ROSTER_KEY) : optimizeButtonTitle}
        progress={runView.here ? optimizeProgress : null}
        weekly={isWeekly}
        onStop={onStopOptimize}
        stopping={isStoppingOptimize}
      />

      {/* Reassign Sheet */}
      {reassignTarget && (
        <ReassignSheet
          postIndex={reassignTarget.postIndex}
          hourIndex={reassignTarget.hourIndex}
          postName={posts[reassignTarget.postIndex]?.value || ""}
          timeRange={buildTimeRangeLabel(reassignTarget.hourIndex)}
          currentUserId={assignments[reassignTarget.postIndex]?.[reassignTarget.hourIndex] ?? null}
          userShiftData={userShiftData}
          onAssign={(userId) => {
            onAssignmentChange(reassignTarget.postIndex, reassignTarget.hourIndex, userId);
            setReassignTarget(null);
          }}
          onClose={() => setReassignTarget(null)}
        />
      )}

      {/* Clear dialog */}
      <Dialog open={isClearDialogOpen} onOpenChange={setIsClearDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("clearAllAssignmentsTitle")}</DialogTitle>
            <DialogDescription>
              {t("clearAllAssignmentsDescription")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" onClick={() => setIsClearDialogOpen(false)} size="sm">
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                onClearAll();
                setIsClearDialogOpen(false);
              }}
              size="sm"
            >
              {t("clear")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// --- Sub-components ---

function AssignmentsSummary({ postCount, staffCount }: { postCount: number; staffCount: number }) {
  const { t } = useTranslation();
  return (
    <p
      data-testid="assignments-summary"
      className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
    >
      <span>
        {t("posts")}: <span className="font-semibold text-foreground tabular-nums">{postCount}</span>
      </span>
      <span>
        {t("staff")}: <span className="font-semibold text-foreground tabular-nums">{staffCount}</span>
      </span>
    </p>
  );
}

function TimeCard({
  timeRange,
  isCurrent,
  expanded,
  onToggle,
  posts,
  getUserName,
  getConflict,
  onTapAssignment,
}: {
  timeRange: string;
  isCurrent: boolean;
  expanded: boolean;
  onToggle: () => void;
  posts: UniqueString[];
  getUserName: (postIndex: number) => string;
  getConflict?: (postIndex: number) => SlotConflict | null;
  onTapAssignment: (postIndex: number) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className={`rounded-lg border overflow-hidden ${isCurrent ? "border-primary border-2" : "border-border"}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex items-center justify-between w-full px-4 py-3 min-h-[48px] bg-muted/30"
      >
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{timeRange}</span>
          {isCurrent && (
            <span className="text-[10px] font-bold bg-primary text-primary-foreground px-2 py-0.5 rounded-full">
              {t("now")}
            </span>
          )}
        </div>
        {expanded ? (
          <IconChevronDown size={22} stroke={2} className="shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <IconChevronRight size={22} stroke={2} className="shrink-0 text-muted-foreground icon-flip" aria-hidden="true" />
        )}
      </button>
      {expanded && (
        <div className="divide-y divide-border">
          {posts.map((post, postIndex) => {
            const name = getUserName(postIndex);
            const conflict = name ? getConflict?.(postIndex) ?? null : null;
            return (
              <button
                key={post.id}
                onClick={() => onTapAssignment(postIndex)}
                className="flex items-center justify-between w-full px-4 min-h-[48px] hover:bg-accent/50"
              >
                <span className="text-xs text-muted-foreground">{post.value}</span>
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  {conflict && <ConflictIcon conflict={conflict} />}
                  <span className={`text-sm ${name ? "font-medium" : "text-muted-foreground italic"}`}>
                    {name || t("unassigned")}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function PostCard({
  postName,
  expanded,
  onToggle,
  hours,
  endTime,
  currentHourIndex,
  getUserName,
  getConflict,
  onTapAssignment,
  isWeekly = false,
}: {
  postName: string;
  expanded: boolean;
  onToggle: () => void;
  hours: UniqueString[];
  endTime: string;
  currentHourIndex: number;
  getUserName: (hourIndex: number) => string;
  getConflict?: (hourIndex: number) => SlotConflict | null;
  onTapAssignment: (hourIndex: number) => void;
  isWeekly?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const dir: "ltr" | "rtl" = i18n.language === "he" ? "rtl" : "ltr";

  const buildTimeRangeLabel = (hourIndex: number): string => {
    const rawStart = hours[hourIndex]?.value || "";
    const start = isWeekly ? getDisplayTime(rawStart) : rawStart;
    // The last shift of a day ends at the roster's end time (see getShiftEndTime).
    const end = getShiftEndTime(hours, hourIndex, endTime);
    return formatTimeRange(start, end || undefined, dir);
  };

  return (
    <div className="rounded-lg border border-border overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex items-center justify-between w-full px-4 py-3 min-h-[48px] bg-muted/30"
      >
        <span className="text-sm font-semibold">{postName}</span>
        {expanded ? (
          <IconChevronDown size={22} stroke={2} className="shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <IconChevronRight size={22} stroke={2} className="shrink-0 text-muted-foreground icon-flip" aria-hidden="true" />
        )}
      </button>
      {expanded && (
        <div className="divide-y divide-border">
          {hours.map((_, hourIndex) => {
            const name = getUserName(hourIndex);
            const conflict = name ? getConflict?.(hourIndex) ?? null : null;
            const isCurrent = hourIndex === currentHourIndex;
            return (
              <button
                key={hourIndex}
                onClick={() => onTapAssignment(hourIndex)}
                className={`flex items-center justify-between w-full px-4 min-h-[48px] hover:bg-accent/50 ${
                  isCurrent ? "bg-primary/5" : ""
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{buildTimeRangeLabel(hourIndex)}</span>
                  {isCurrent && (
                    <span className="text-[10px] font-bold bg-primary text-primary-foreground px-1.5 py-0.5 rounded-full">
                      {t("now")}
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  {conflict && <ConflictIcon conflict={conflict} />}
                  <span className={`text-sm ${name ? "font-medium" : "text-muted-foreground italic"}`}>
                    {name || t("unassigned")}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
