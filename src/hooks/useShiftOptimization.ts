import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilState } from "recoil";
import { shiftState, getActiveRosterFromState, holdPersistence } from "../stores/shiftStore";
import { optimizeAllRosters } from "../service/shiftOptimizedService";
import { explainStaffingProblem, staffShortfall } from "../service/shiftLevels";
import { requirementShortfall, shortfallText, type RequirementShortfall } from "../service/qualifications";
import { deriveOptimizeStatus, failedRunInputs } from "../service/optimizeStatus";
import { runFindSchedule } from "../service/findScheduleRun";
import { waitForPaint } from "../lib/waitForPaint";
import { trackDemoAction } from "../lib/demoActions";

export function formatOptimizationDuration(ms: number): string {
  const rounded = Math.max(0, ms);
  if (rounded < 1000) return `${Math.round(rounded)}ms`;
  if (rounded < 60000) return `${(rounded / 1000).toFixed(1)}s`;
  const totalSec = Math.round(rounded / 1000);
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return `${minutes}m ${seconds}s`;
}

export function useShiftOptimization(
  isEditing: boolean,
  showSuccess: (
    message: string,
    duration?: number,
    highlightText?: string
  ) => void,
  showError: (message: string, duration?: number) => void,
  showInfo: (message: string, duration?: number) => void
) {
  const { t } = useTranslation();
  const [recoilState, setRecoilState] = useRecoilState(shiftState);
  // A weekly roster is solved day by day: the day being solved (1-based) of how many, while it runs.
  const [optimizeProgress, setOptimizeProgress] = useState<{ day: number; total: number } | null>(null);
  // The roster the run in progress is solving (null when none runs): the user can switch rosters
  // meanwhile, and the day strip's progress marks belong to this roster only.
  const [optimizingRosterId, setOptimizingRosterId] = useState<string | null>(null);
  // The user's stop of the run in progress (null when none runs), and "stop was pressed, the run is ending".
  const runStop = useRef<AbortController | null>(null);
  const [isStopping, setIsStopping] = useState(false);

  /**
   * Stops the calculation in progress: the worker's solve ends at once (a main-thread solve cannot
   * be interrupted and ends first); the run then puts the roster back as it was before it started.
   */
  const stopOptimize = useCallback(() => {
    const run = runStop.current;
    if (!run || run.signal.aborted) return;
    setIsStopping(true);
    run.abort();
  }, []);

  const activeRoster = getActiveRosterFromState(recoilState);

  // The required qualifications the roster's own shifts are missing: the one value that both
  // disables the button and stops handleOptimize (guardMissing), so the two cannot disagree.
  const shiftCount = activeRoster.hours?.length || 0;
  const missingQualified = useMemo(
    () => requirementShortfall(activeRoster.posts ?? [], recoilState.userShiftData ?? [], shiftCount),
    [activeRoster.posts, recoilState.userShiftData, shiftCount]
  );
  const missingText = (shortfall: RequirementShortfall, where: "line" | "toast" = "toast") =>
    shortfallText((key, options) => t(key, options), shortfall, { qualifications: recoilState.qualifications, posts: activeRoster.posts ?? [] }, where);

  // The button's status, derived during the render from the current state (service/optimizeStatus):
  // a roster switch shows the new roster's status in the same frame, never a frame later.
  const optimizeStatus = useMemo(
    () =>
      deriveOptimizeStatus({
        isEditing,
        hasInitialized: recoilState.hasInitialized,
        syncStatus: recoilState.syncStatus,
        optimizationSignature: recoilState.optimizationSignature,
        activeRosterId: recoilState.activeRosterId,
        userShiftData: recoilState.userShiftData,
        selectedShiftCount: recoilState.selectedShiftCount,
        shortfall: missingQualified,
        roster: {
          posts: activeRoster.posts,
          hours: activeRoster.hours,
          startTime: activeRoster.startTime,
          endTime: activeRoster.endTime,
          assignments: activeRoster.assignments,
          customCellDisplayNames: activeRoster.customCellDisplayNames,
        },
      }),
    [
      isEditing,
      recoilState.hasInitialized,
      recoilState.activeRosterId,
      recoilState.syncStatus,
      recoilState.optimizationSignature,
      activeRoster.assignments,
      activeRoster.customCellDisplayNames,
      recoilState.userShiftData,
      activeRoster.posts,
      activeRoster.hours,
      activeRoster.startTime,
      activeRoster.endTime,
      recoilState.selectedShiftCount,
      missingQualified,
    ]
  );
  const isOptimizeDisabled = optimizeStatus.disabled;
  const isAlreadyOptimized = optimizeStatus.alreadyOptimized;
  const optimizeButtonTitle = optimizeStatus.shortfall ? missingText(optimizeStatus.shortfall, "line") : t(optimizeStatus.titleKey);

  // The status's state change, after the render (it never changes what the button shows).
  useEffect(() => {
    if (optimizeStatus.effect === "mark-not-optimised") {
      setRecoilState((prev) => ({
        ...prev,
        syncStatus: "no-optimised",
      }));
    } else if (optimizeStatus.effect === "clear-signature") {
      // The inputs changed: the saved signature no longer applies (never before the saved roster
      // has loaded: deriveOptimizeStatus asks for it only once hasInitialized).
      setRecoilState((prev) => ({
        ...prev,
        syncStatus: "no-optimised",
        optimizationSignature: null,
      }));
    }
  }, [optimizeStatus, setRecoilState]);

  // A failed run's warning ends once what it failed on has changed and no people are missing any more.
  const failedInputs = useRef<string | null>(null);
  const staffMissing =
    missingQualified !== null ||
    staffShortfall(activeRoster.posts?.length || 0, recoilState.userShiftData?.length || 0, shiftCount) > 0;
  useEffect(() => {
    if (!recoilState.optimizationFailed) {
      failedInputs.current = null;
      return;
    }
    const inputs = failedRunInputs({
      activeRosterId: recoilState.activeRosterId,
      userShiftData: recoilState.userShiftData,
      selectedShiftCount: recoilState.selectedShiftCount,
      roster: activeRoster,
    });
    failedInputs.current ??= inputs;
    if (inputs !== failedInputs.current && !staffMissing) {
      setRecoilState((prev) => ({ ...prev, optimizationFailed: false }));
    }
  }, [
    recoilState.optimizationFailed,
    recoilState.activeRosterId,
    recoilState.userShiftData,
    recoilState.selectedShiftCount,
    activeRoster,
    staffMissing,
    setRecoilState,
  ]);

  const handleOptimize = async () => {
    console.log("Optimization process started.");
    // (disabled by missing qualifications: the guard below names them)
    if (isOptimizeDisabled && !optimizeStatus.shortfall) {
      console.log("Optimization skipped: button is disabled.");
      showInfo(t("optimizationSkippedAlreadyOptimized"));
      return;
    }

    // Nothing can be assigned: no posts, no staff, no shifts, or too few (qualified) staff for the
    // roster's own shifts (all of them in a row: a weekly roster's hours span the week). Report it,
    // with how many people are missing and which qualification, instead of running the solver.
    const guardPosts = activeRoster.posts?.length || 0;
    const guardStaff = recoilState.userShiftData?.length || 0;
    const guardHours = shiftCount;
    const guardShortfall = staffShortfall(guardPosts, guardStaff, guardHours);
    const guardMissing = missingQualified;
    if (guardPosts === 0 || guardStaff === 0 || guardHours === 0 || guardShortfall > 0 || guardMissing) {
      if (guardMissing) {
        setRecoilState((prev) => ({ ...prev, optimizationFailed: true }));
        showError(missingText(guardMissing));
      } else if (guardShortfall > 0) {
        // the Staff tab's red dot
        setRecoilState((prev) => ({ ...prev, optimizationFailed: true }));
        showError(t("optimizationNeedsStaff", { count: guardShortfall }));
      } else {
        showError(t("optimizationInfeasible"));
      }
      return;
    }

    // The solver could not fill the roster: which qualified people or how many people are missing for
    // its shifts, or, when there are enough, the staff's availability (never a misleading "add staff").
    const staffingProblemMessage = () => {
      const problem = explainStaffingProblem(guardPosts, guardStaff, guardHours, guardMissing);
      if (problem.kind === "needs_qualified") return missingText(problem.shortfall);
      return problem.kind === "needs_staff"
        ? t("optimizationNeedsStaff", { count: problem.count })
        : t("optimizationAvailabilityInfeasible");
    };

    // The user's stop for this run (stopOptimize aborts it), in place before anything is awaited, so a
    // stop pressed while the busy button is first drawn is not lost.
    const stop = new AbortController();
    runStop.current = stop;
    trackDemoAction("find-schedule");
    setOptimizingRosterId(activeRoster.id);
    try {
      await runFindSchedule({
        state: recoilState,
        rosterId: activeRoster.id,
        update: setRecoilState,
        optimize: optimizeAllRosters,
        holdPersistence,
        waitForPaint: () => waitForPaint(),
        setProgress: setOptimizeProgress,
        stop,
        t: (key, options) => t(key, options),
        showSuccess,
        showError,
        showInfo,
        staffingProblemMessage,
        formatDuration: formatOptimizationDuration,
      });
    } finally {
      setOptimizeProgress(null);
      setOptimizingRosterId(null);
      if (runStop.current === stop) runStop.current = null;
      setIsStopping(false);
    }
  };

  // Leaving (e.g. the layout switches between desktop and phone) stops the run in progress the same
  // way as the stop button: its days go back, and saving is released by the run itself.
  useEffect(
    () => () => {
      runStop.current?.abort();
    },
    []
  );

  return {
    isOptimizeDisabled,
    isAlreadyOptimized,
    optimizeButtonTitle,
    handleOptimize,
    optimizeProgress,
    optimizingRosterId,
    stopOptimize,
    isStopping,
  };
}
