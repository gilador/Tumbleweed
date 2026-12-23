import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { shiftState, getActiveRosterFromState } from "../stores/shiftStore";
import { rosterShortfalls, shortfallFor, shortfallText, type RosterShortfalls } from "../service/qualifications";
import { rosterDays, type ShiftLevel } from "../service/shiftLevels";

export interface QualificationGap {
  missing: number;
  /** What is missing, in words. */
  text: string;
}

/**
 * The open roster's missing qualifications, for display only. Kept apart from useLevels on purpose:
 * its levels, and the automatic re-cut they drive, count people only, so a missing qualification
 * never changes the shifts.
 */
export function useQualificationGap(): {
  shortfalls: RosterShortfalls;
  /** What `shifts` shifts in a row are missing. */
  gapFor: (shifts: number) => QualificationGap | null;
  /** The same for an option of the shift chips (its shifts repeat over the roster's days). */
  levelGap: (level: ShiftLevel) => QualificationGap | null;
} {
  const { t } = useTranslation();
  const state = useRecoilValue(shiftState);
  const { posts, scheduleMode } = getActiveRosterFromState(state);
  const { userShiftData, qualifications } = state;

  const shortfalls = useMemo(() => rosterShortfalls(posts ?? [], userShiftData ?? []), [posts, userShiftData]);
  const gapFor = useCallback(
    (shifts: number): QualificationGap | null => {
      const shortfall = shortfallFor(shortfalls, shifts);
      if (!shortfall) return null;
      const text = shortfallText((key, options) => t(key, options), shortfall, { qualifications, posts: posts ?? [] });
      return { missing: shortfall.missing, text };
    },
    [shortfalls, t, qualifications, posts]
  );
  const levelGap = useCallback((level: ShiftLevel) => gapFor(level.shifts * rosterDays(scheduleMode)), [gapFor, scheduleMode]);
  return { shortfalls, gapFor, levelGap };
}
