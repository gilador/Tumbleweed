import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { Constraint, UserShiftData } from "../models";
import { UniqueString } from "../models/index";
import { shiftState, getActiveRosterFromState } from "../stores/shiftStore";
import { useMultiSelectValue, selectedStaffIdState } from "../stores/selectionStore";
import { getActiveStaffIds, hasCustomAvailability, type BulkAvailabilityAction } from "./availabilityHeatmapHelpers";
import type { DayIndicator } from "./DayTabStrip";
import { getDaySlice } from "../service/weeklyScheduleUtils";
import { getTodayISO, getWeekdayIndices, getWeekendIndices } from "../service/dayLabelUtils";

export interface AvailabilityEditingInput {
  posts: UniqueString[];
  hours: UniqueString[];
  userShiftData: UserShiftData[];
  onConstraintsChange: (userId: string, newConstraints: Constraint[][]) => void;
  onShowToast?: (message: string, type?: "success" | "error" | "info") => void;
}

/**
 * The availability editing state and actions shared by both renders of the availability map
 * (the classic AvailabilityHeatmap and its compact layout-prototype render). Rendering stays
 * in the components; every write to the constraints goes through here.
 */
export function useAvailabilityEditing({
  posts,
  hours,
  userShiftData,
  onConstraintsChange,
  onShowToast,
}: AvailabilityEditingInput) {
  const { t } = useTranslation();
  const state = useRecoilValue(shiftState);
  const activeRoster = getActiveRosterFromState(state);
  const scheduleMode = activeRoster.scheduleMode;
  const startDate = activeRoster.startDate;
  const isWeekly = scheduleMode === "7d";
  const { multiSelected, multiSelectKind } = useMultiSelectValue();
  const selectedStaffId = useRecoilValue(selectedStaffIdState);
  const [selectedDay, setSelectedDay] = useState(0);

  const activeStaffIds = getActiveStaffIds(
    multiSelected,
    multiSelectKind,
    selectedStaffId
  );

  const totalStaff = userShiftData.length;
  const activeCount = activeStaffIds.length;

  // Build per-active-user constraint arrays (effective view)
  const perUserConstraints = useMemo(() => {
    const map: Record<string, Constraint[][]> = {};
    for (const id of activeStaffIds) {
      const data = userShiftData.find((u) => u.user.id === id);
      const cons =
        data?.constraintsByRoster?.[activeRoster.id] ||
        data?.constraints ||
        [];
      map[id] = cons;
    }
    return map;
  }, [activeStaffIds, userShiftData, activeRoster.id]);

  const daySlice = isWeekly
    ? getDaySlice(hours.length, selectedDay)
    : { start: 0, end: hours.length };
  const displayHours = hours.slice(daySlice.start, daySlice.end);

  /** How many active staff are available at [postIndex][flat hour index]. */
  const countAvailable = (postIndex: number, hourIndex: number): number => {
    let n = 0;
    for (const id of activeStaffIds) {
      const c = perUserConstraints[id]?.[postIndex]?.[hourIndex];
      if (c?.availability !== false) n++;
    }
    return n;
  };

  const dayIndicators: DayIndicator[] | undefined = isWeekly && activeCount > 0
    ? Array.from({ length: 7 }, (_, dayIdx) => {
        const slice = getDaySlice(hours.length, dayIdx);
        let allFull = true;
        let allEmpty = true;
        for (let p = 0; p < posts.length; p++) {
          for (let h = slice.start; h < slice.end; h++) {
            // count availables across active staff
            const avail = countAvailable(p, h);
            if (avail < activeCount) allFull = false;
            if (avail > 0) allEmpty = false;
          }
        }
        return allFull ? ("full" as const) : allEmpty ? ("empty" as const) : ("partial" as const);
      })
    : undefined;

  // helper: ensure a constraint exists for [postIndex][hourIndex] in a constraints array
  const ensureCellConstraint = (
    cons: Constraint[][],
    postIndex: number,
    hourIndex: number
  ): Constraint => {
    const row = cons[postIndex] || [];
    const cell = row[hourIndex];
    if (cell) return cell;
    return {
      availability: true,
      postID: posts[postIndex]?.id || "",
      hourID: hours[hourIndex]?.id || "",
    };
  };

  const writeForEachActive = (
    transform: (cons: Constraint[][]) => Constraint[][]
  ) => {
    for (const id of activeStaffIds) {
      const cons = perUserConstraints[id] || [];
      onConstraintsChange(id, transform(cons));
    }
  };

  const padToHours = (cons: Constraint[][]): Constraint[][] => {
    return cons.map((postCons, pIdx) => {
      const updated = [...postCons];
      while (updated.length < hours.length) {
        updated.push({
          availability: true,
          postID: posts[pIdx]?.id || "",
          hourID: hours[updated.length]?.id || "",
        });
      }
      return updated;
    });
  };

  /** True when every active person is available in the whole row (within the shown day). */
  const isPostRowAllFull = (postIndex: number): boolean => {
    for (let h = daySlice.start; h < daySlice.end; h++) {
      for (const id of activeStaffIds) {
        const c = perUserConstraints[id]?.[postIndex]?.[h];
        if (c?.availability === false) return false;
      }
    }
    return true;
  };

  /** True when every active person is available in the whole hour column. */
  const isHourColumnAllFull = (hourIndex: number): boolean => {
    for (let p = 0; p < posts.length; p++) {
      for (const id of activeStaffIds) {
        const c = perUserConstraints[id]?.[p]?.[hourIndex];
        if (c?.availability === false) return false;
      }
    }
    return true;
  };

  const toggleAvailabilityCell = (postIndex: number, hourIndex: number) => {
    if (activeCount === 0) return;
    if (postIndex < 0 || postIndex >= posts.length) return;
    if (hourIndex < 0 || hourIndex >= hours.length) return;

    // Count current availables to compute target state
    const currentAvail = countAvailable(postIndex, hourIndex);
    // If all available, set all unavailable; otherwise, set all available
    const targetAvailability = currentAvail < activeCount;

    writeForEachActive((cons) => {
      const padded = padToHours(cons);
      return padded.map((postCons, pIdx) => {
        if (pIdx !== postIndex) return postCons;
        return postCons.map((c, hIdx) => {
          if (hIdx !== hourIndex) return c;
          return { ...ensureCellConstraint(cons, pIdx, hIdx), availability: targetAvailability };
        });
      });
    });
  };

  const togglePostRowAvailability = (postIndex: number) => {
    if (activeCount === 0) return;
    const target = !isPostRowAllFull(postIndex);
    writeForEachActive((cons) => {
      const padded = padToHours(cons);
      return padded.map((postCons, pIdx) => {
        if (pIdx !== postIndex) return postCons;
        return postCons.map((c, hIdx) => {
          if (hIdx < daySlice.start || hIdx >= daySlice.end) return c;
          return { ...c, availability: target };
        });
      });
    });
  };

  const toggleHourColumnAvailability = (hourIndex: number) => {
    if (activeCount === 0) return;
    const target = !isHourColumnAllFull(hourIndex);
    writeForEachActive((cons) => {
      const padded = padToHours(cons);
      return padded.map((postCons) =>
        postCons.map((c, hIdx) => {
          if (hIdx !== hourIndex) return c;
          return { ...c, availability: target };
        })
      );
    });
  };

  const handleSetAllAvailable = (available: boolean) => {
    if (activeCount === 0) return;
    writeForEachActive((cons) => {
      const padded = padToHours(cons);
      return padded.map((postCons) =>
        postCons.map((c) => ({ ...c, availability: available }))
      );
    });
    onShowToast?.(
      available
        ? t("availabilityResetToAllAvailable")
        : t("availabilitySetToAllUnavailable"),
      "success"
    );
  };

  const handleSetDaysOnly = (availableDays: number[]) => {
    if (!isWeekly || activeCount === 0) return;
    const daySlices = Array.from({ length: 7 }, (_, dayIdx) =>
      getDaySlice(hours.length, dayIdx)
    );
    const dayForHour = (hIdx: number): number => {
      for (let d = 0; d < daySlices.length; d++) {
        if (hIdx >= daySlices[d].start && hIdx < daySlices[d].end) return d;
      }
      return -1;
    };
    writeForEachActive((cons) => {
      const padded = padToHours(cons);
      return padded.map((postCons) =>
        postCons.map((c, hIdx) => {
          const dayIdx = dayForHour(hIdx);
          return { ...c, availability: availableDays.includes(dayIdx) };
        })
      );
    });
    onShowToast?.(t("availabilityUpdated"), "success");
  };

  const handleSetWeekdaysOnly = () => handleSetDaysOnly(getWeekdayIndices(startDate || getTodayISO()));
  const handleSetWeekendsOnly = () => handleSetDaysOnly(getWeekendIndices(startDate || getTodayISO()));

  // The quick actions (all available / unavailable, weekdays / weekends only) overwrite every shift
  // of the selected people: when that would wipe a custom pattern, they wait for a confirmation.
  const [pendingBulk, setPendingBulk] = useState<BulkAvailabilityAction | null>(null);
  const runBulk = (action: BulkAvailabilityAction) => {
    if (action === "available") handleSetAllAvailable(true);
    else if (action === "unavailable") handleSetAllAvailable(false);
    else if (action === "weekdays") handleSetWeekdaysOnly();
    else handleSetWeekendsOnly();
  };
  const requestBulk = (action: BulkAvailabilityAction) => {
    if (activeCount === 0) return;
    const grids = activeStaffIds.map((id) => perUserConstraints[id] || []);
    if (hasCustomAvailability(grids, posts.length, hours.length)) setPendingBulk(action);
    else runBulk(action);
  };
  const confirmBulk = () => {
    if (pendingBulk) runBulk(pendingBulk);
    setPendingBulk(null);
  };
  const cancelBulk = () => setPendingBulk(null);

  const toggleDayAvailability = (dayIndex: number, setAvailable: boolean) => {
    if (activeCount === 0) return;
    const slice = getDaySlice(hours.length, dayIndex);
    writeForEachActive((cons) => {
      const padded = padToHours(cons);
      return padded.map((postCons) =>
        postCons.map((c, hIdx) => {
          if (hIdx < slice.start || hIdx >= slice.end) return c;
          return { ...c, availability: setAvailable };
        })
      );
    });
  };

  const handleCopyAvailability = (targetDayIndices: number[]) => {
    if (activeCount === 0) return;
    const sourceSlice = getDaySlice(hours.length, selectedDay);
    writeForEachActive((cons) => {
      const padded = padToHours(cons);
      return padded.map((postCons) => {
        const newPostCons = [...postCons];
        const sourcePattern = newPostCons.slice(sourceSlice.start, sourceSlice.end);
        for (const targetDay of targetDayIndices) {
          const targetSlice = getDaySlice(hours.length, targetDay);
          for (let i = 0; i < sourcePattern.length; i++) {
            if (newPostCons[targetSlice.start + i]) {
              newPostCons[targetSlice.start + i] = {
                ...newPostCons[targetSlice.start + i],
                availability: sourcePattern[i].availability,
              };
            }
          }
        }
        return newPostCons;
      });
    });
  };

  return {
    state,
    activeRoster,
    startDate,
    isWeekly,
    activeStaffIds,
    totalStaff,
    activeCount,
    perUserConstraints,
    selectedDay,
    setSelectedDay,
    daySlice,
    displayHours,
    dayIndicators,
    countAvailable,
    isPostRowAllFull,
    isHourColumnAllFull,
    toggleAvailabilityCell,
    togglePostRowAvailability,
    toggleHourColumnAvailability,
    handleSetAllAvailable,
    handleSetWeekdaysOnly,
    handleSetWeekendsOnly,
    pendingBulk,
    requestBulk,
    confirmBulk,
    cancelBulk,
    toggleDayAvailability,
    handleCopyAvailability,
  };
}
