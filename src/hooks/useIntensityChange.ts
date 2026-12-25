import { useCallback, useRef, useState } from "react";
import { useRecoilState } from "recoil";
import {
  ShiftState,
  shiftState,
  getActiveRosterFromState,
  updateActiveRoster,
} from "../stores/shiftStore";
import { UniqueString, UserShiftData } from "../models/index";
import { ShiftLevel } from "../service/shiftLevels";
import {
  generateDynamicHours,
  generateWeeklyDynamicHours,
} from "../service/shiftManagerUtils";
import { buildHoursChangeState, buildLevelApplyState, shiftsForcedByHours } from "../service/shiftLayout";
import { trackEvent } from "../lib/analytics";

/** A new cut of the day: the number of shifts and the operating hours it is for. */
export interface PendingCut {
  shifts: number;
  startTime: string;
  endTime: string;
}

export interface IntensitySnapshot {
  startTime: string;
  endTime: string;
  hours: UniqueString[];
  assignments: (string | null)[][];
  selectedShiftCount: number | null;
  userShiftData: UserShiftData[];
}

export interface ConfirmState {
  open: boolean;
  pending: PendingCut | null;
  clearedShiftCount: number;
}

export interface UseIntensityChangeResult {
  requestLevelChange: (level: ShiftLevel) => void;
  /** New operating hours; asks first when they cannot keep the number of shifts of a roster with assignments. */
  requestHoursChange: (startTime: string, endTime: string) => void;
  confirmState: ConfirmState;
  cancelConfirm: () => void;
  acceptConfirm: () => void;
}

export interface UseIntensityChangeOpts {
  showToastWithAction: (
    message: string,
    actionLabel: string,
    onAction: () => void,
    duration?: number,
    onClose?: () => void
  ) => string;
  dismissToast: (id: string) => void;
  posts: UniqueString[];
  startTime: string;
  endTime: string;
  scheduleMode: "24h" | "7d";
  surface: "desktop" | "mobile";
  setLevel: (shiftCount: number) => void;
  /** Localized "Changed to N shifts" message */
  toastMessage: (newShifts: number) => string;
  /** Localized "Undo" label */
  undoLabel: string;
}

// buildLevelApplyState lives in service/shiftLayout.ts (pure, no hook or analytics imports, so the
// chat's card apply can use the same setting change); re-exported here for existing callers.
export { buildLevelApplyState };

/**
 * Pure: capture a snapshot from the current state for undo. Captures
 * the operating hours, roster.hours, roster.assignments, selectedShiftCount, and userShiftData
 * (which buildLevelApplyState mutates).
 */
export function captureSnapshot(state: ShiftState): IntensitySnapshot {
  const roster = getActiveRosterFromState(state);
  return {
    startTime: roster.startTime,
    endTime: roster.endTime,
    hours: roster.hours ? roster.hours.map((h) => ({ ...h })) : [],
    assignments: (roster.assignments || []).map((row) => row.slice()),
    selectedShiftCount: state.selectedShiftCount,
    userShiftData: (state.userShiftData || []).map((u) => ({
      ...u,
      constraints: u.constraints
        ? u.constraints.map((row) => row.slice())
        : u.constraints,
      constraintsByRoster: u.constraintsByRoster
        ? { ...u.constraintsByRoster }
        : u.constraintsByRoster,
    })),
  };
}

/**
 * Pure: restore a previously captured snapshot. A person who still exists keeps
 * their current `user` (name, qualifications): undo is about the shift layout.
 */
export function restoreSnapshot(
  prev: ShiftState,
  snapshot: IntensitySnapshot
): ShiftState {
  const currentUsers = new Map(
    (prev.userShiftData || []).map((u) => [u.user.id, u.user])
  );
  return {
    ...updateActiveRoster(prev, (r) => ({
      ...r,
      startTime: snapshot.startTime,
      endTime: snapshot.endTime,
      hours: snapshot.hours,
      assignments: snapshot.assignments,
    })),
    selectedShiftCount: snapshot.selectedShiftCount,
    userShiftData: snapshot.userShiftData.map((u) => ({
      ...u,
      user: currentUsers.get(u.user.id) ?? u.user,
    })),
  };
}

/**
 * Pure: decide whether to require explicit confirm for the level change.
 * Returns a triple of booleans for the calling logic to act on.
 */
export function shouldConfirmLevelChange(
  state: ShiftState,
  level: ShiftLevel,
  startTime: string,
  endTime: string,
  postsLen: number,
  staffCount: number,
  scheduleMode: "24h" | "7d"
): {
  isNoOp: boolean;
  willClearAssignments: boolean;
  hasAssignments: boolean;
} {
  const roster = getActiveRosterFromState(state);
  const currentShifts = state.selectedShiftCount;
  const isNoOp = currentShifts === level.shifts;

  const expectedNewHours =
    scheduleMode === "7d"
      ? generateWeeklyDynamicHours(
          startTime,
          endTime,
          postsLen,
          staffCount,
          level.shifts
        )
      : generateDynamicHours(
          startTime,
          endTime,
          postsLen,
          staffCount,
          level.shifts
        );

  const willClearAssignments =
    (roster.hours?.length || 0) !== expectedNewHours.length;

  const hasAssignments = (roster.assignments || []).some((row) =>
    row.some((cell) => cell !== null)
  );

  return { isNoOp, willClearAssignments, hasAssignments };
}

export function useIntensityChange(
  opts: UseIntensityChangeOpts
): UseIntensityChangeResult & {
  /** Whether the confirm dialog is currently visible (UI-only — used to gate auto-apply effects) */
  isConfirmOpen: boolean;
} {
  const {
    showToastWithAction,
    dismissToast,
    posts,
    startTime,
    endTime,
    scheduleMode,
    surface,
    setLevel,
    toastMessage,
    undoLabel,
  } = opts;
  const [recoilStateValue, setRecoilState] = useRecoilState(shiftState);
  const [confirmState, setConfirmState] = useState<ConfirmState>({
    open: false,
    pending: null,
    clearedShiftCount: 0,
  });
  const snapshotRef = useRef<IntensitySnapshot | null>(null);
  const activeToastIdRef = useRef<string | null>(null);

  const staffCount = recoilStateValue.userShiftData?.length || 0;

  const dropActiveSnapshot = useCallback(() => {
    if (activeToastIdRef.current) {
      const id = activeToastIdRef.current;
      activeToastIdRef.current = null;
      // Best-effort dismiss — caller's toast manager removes by id.
      dismissToast(id);
    }
    snapshotRef.current = null;
  }, [dismissToast]);

  const performApply = useCallback(
    (cut: PendingCut, fromShifts: number, confirmed: boolean) => {
      // Last-write-wins: drop any pending snapshot/toast before capturing fresh.
      dropActiveSnapshot();

      snapshotRef.current = captureSnapshot(recoilStateValue);

      setRecoilState((prev) =>
        buildLevelApplyState(
          prev,
          cut,
          cut.startTime,
          cut.endTime,
          posts.length,
          staffCount,
          scheduleMode
        )
      );
      setLevel(cut.shifts);

      trackEvent("intensity-change", {
        from: fromShifts,
        to: cut.shifts,
        layout: surface,
        confirmed,
      });

      const toastId = showToastWithAction(
        toastMessage(cut.shifts),
        undoLabel,
        () => {
          // Undo click
          const snap = snapshotRef.current;
          if (!snap) return;
          trackEvent("intensity-undo-click", {
            from: cut.shifts,
            to: snap.selectedShiftCount ?? cut.shifts,
            layout: surface,
          });
          setRecoilState((prev) => restoreSnapshot(prev, snap));
          snapshotRef.current = null;
          activeToastIdRef.current = null;
        },
        8000,
        () => {
          // Toast closed (timeout, programmatic dismiss, or close button) — drop snapshot.
          snapshotRef.current = null;
          activeToastIdRef.current = null;
        }
      );
      activeToastIdRef.current = toastId;
    },
    [
      dropActiveSnapshot,
      recoilStateValue,
      setRecoilState,
      posts.length,
      staffCount,
      scheduleMode,
      setLevel,
      surface,
      showToastWithAction,
      toastMessage,
      undoLabel,
    ]
  );

  const requestLevelChange = useCallback(
    (level: ShiftLevel) => {
      if (!level.feasible) return;
      const { isNoOp, willClearAssignments, hasAssignments } =
        shouldConfirmLevelChange(
          recoilStateValue,
          level,
          startTime,
          endTime,
          posts.length,
          staffCount,
          scheduleMode
        );
      if (isNoOp) return;

      const fromShifts = recoilStateValue.selectedShiftCount ?? 0;
      const cut = { shifts: level.shifts, startTime, endTime };

      if (willClearAssignments && hasAssignments) {
        setConfirmState({
          open: true,
          pending: cut,
          clearedShiftCount: fromShifts,
        });
        return;
      }

      performApply(cut, fromShifts, false);
    },
    [
      recoilStateValue,
      startTime,
      endTime,
      posts.length,
      staffCount,
      scheduleMode,
      performApply,
    ]
  );

  const requestHoursChange = useCallback(
    (newStart: string, newEnd: string) => {
      const shifts = shiftsForcedByHours(recoilStateValue, newStart, newEnd);
      if (shifts !== null) {
        setConfirmState({
          open: true,
          pending: { shifts, startTime: newStart, endTime: newEnd },
          clearedShiftCount: recoilStateValue.selectedShiftCount ?? 0,
        });
        return;
      }
      setRecoilState((prev) => buildHoursChangeState(prev, newStart, newEnd));
    },
    [recoilStateValue, setRecoilState]
  );

  const cancelConfirm = useCallback(() => {
    const fromShifts = recoilStateValue.selectedShiftCount ?? 0;
    const toShifts = confirmState.pending?.shifts ?? fromShifts;
    setConfirmState({ open: false, pending: null, clearedShiftCount: 0 });
    trackEvent("intensity-confirm-cancel", {
      from: fromShifts,
      to: toShifts,
      layout: surface,
    });
  }, [confirmState.pending, recoilStateValue.selectedShiftCount, surface]);

  const acceptConfirm = useCallback(() => {
    const pending = confirmState.pending;
    if (!pending) return;
    const fromShifts = recoilStateValue.selectedShiftCount ?? 0;
    setConfirmState({ open: false, pending: null, clearedShiftCount: 0 });
    performApply(pending, fromShifts, true);
  }, [confirmState.pending, recoilStateValue.selectedShiftCount, performApply]);

  return {
    requestLevelChange,
    requestHoursChange,
    confirmState,
    cancelConfirm,
    acceptConfirm,
    isConfirmOpen: confirmState.open,
  };
}
