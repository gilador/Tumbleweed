import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilState } from "recoil";
import type { SavedRange } from "../models";
import { shiftState } from "../stores/shiftStore";
import {
  addSavedRange,
  BUILT_IN_RANGES,
  readSavedRanges,
  removeSavedRange,
  restoreSavedRange,
  savedRangeError,
  type NamedHours,
} from "../service/savedRanges";

/**
 * The one way screens read and change the team's saved activity ranges (shared by all rosters).
 *
 * - `builtIns`: the ranges every team has, named in the current language
 * - `ranges`: the team's own, in the order they were added
 * - `errorOf(range)`: why it cannot be saved, or null
 * - `add(range)`: true when saved
 * - `remove(id)`: the function that puts it back at its place, or null when there was nothing to remove
 */
export function useSavedRanges() {
  const { t } = useTranslation();
  const [state, setState] = useRecoilState(shiftState);
  const { savedRanges } = state;
  const ranges = useMemo(() => readSavedRanges(savedRanges), [savedRanges]);
  const builtIns = useMemo(() => BUILT_IN_RANGES.map((r) => ({ ...r, name: t(r.labelKey) })), [t]);

  // Recoil runs an updater at once, so the outcome is known when setState returns.
  const add = useCallback(
    (range: NamedHours): boolean => {
      let added = false;
      setState((prev) => {
        const next = addSavedRange(prev, range, builtIns);
        added = next.id !== null;
        return next.state;
      });
      return added;
    },
    [setState, builtIns]
  );

  const remove = useCallback(
    (id: string): (() => void) | null => {
      const out: { removed: { range: SavedRange; index: number } | null } = { removed: null };
      setState((prev) => {
        const next = removeSavedRange(prev, id);
        out.removed = next.removed;
        return next.state;
      });
      const { removed } = out;
      return removed && (() => setState((prev) => restoreSavedRange(prev, removed.range, removed.index)));
    },
    [setState]
  );

  return { builtIns, ranges, errorOf: (range: NamedHours) => savedRangeError({ savedRanges }, range, builtIns), add, remove };
}
