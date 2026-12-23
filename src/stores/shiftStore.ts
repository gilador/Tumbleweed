import { atom, selector, AtomEffect, DefaultValue } from "recoil";
import { UniqueString } from "../models/index";
import { UserShiftData, RosterState, Qualification, SavedRange, createEmptyRoster, getActiveRoster } from "../models";
import { SyncStatus } from "../components/SyncStatusIcon";
import {
  saveStateToLocalStorage,
  LOCAL_STORAGE_KEY,
  LAST_LOCAL_SAVE_KEY,
  computeChecksum,
} from "../lib/localStorageUtils";
import { PersistenceHold, latestSave, persistedPart, savedPart } from "./persistenceHold";
import { noteLocalSave } from "../lib/localSaveEvents";
import { localSaveAllowed, subscribeLocalLoadState } from "../lib/localLoadState";
import { isNonUserWrite, noteUserEditSaved } from "../lib/persistentStorage";

// Data structure for persistence, excluding syncStatus
export interface PersistedShiftData {
  // Multi-roster structure
  rosters: RosterState[];
  activeRosterId: string;
  userShiftData: UserShiftData[];
  // The team's qualifications list, shared by all rosters. Absent when empty (never []).
  // Write it only through service/qualifications.
  qualifications?: Qualification[];
  // The team's saved activity ranges, shared by all rosters. Absent when empty (never []).
  // Read and write it only through service/savedRanges.
  savedRanges?: SavedRange[];
  hasInitialized: boolean;
  restTime?: number; // legacy, migrated to selectedShiftCount
  zeroRest?: boolean; // legacy, removed
  selectedShiftCount: number | null;
  // Snapshot of inputs used for the last successful optimization.
  // If current inputs match this, the schedule is considered optimized.
  optimizationSignature?: string | null;
  // Names this device's local store (never synced to Drive): see lib/localLoadState.ts.
  localDataId?: string;
  // Missing on a current shape means 1. Every save writes the current number (service/stateMigrations).
  schemaVersion?: number;
}

// Full state including syncStatus
export interface ShiftState extends PersistedShiftData {
  syncStatus: SyncStatus;
  optimizationFailed?: boolean;
}

// --- Backward-compatible accessors ---
export function getActiveRosterFromState(state: ShiftState): RosterState {
  return getActiveRoster(state.rosters, state.activeRosterId);
}

export function updateActiveRoster(
  state: ShiftState,
  updater: (roster: RosterState) => RosterState
): ShiftState {
  return {
    ...state,
    rosters: state.rosters.map((r) =>
      r.id === state.activeRosterId ? updater(r) : r
    ),
  };
}

export function updateRosterById(
  state: ShiftState,
  rosterId: string,
  updater: (roster: RosterState) => RosterState
): ShiftState {
  return {
    ...state,
    rosters: state.rosters.map((r) =>
      r.id === rosterId ? updater(r) : r
    ),
  };
}

const defaultRoster = createEmptyRoster("", "default-roster");

export const initialLoadState: ShiftState = {
  rosters: [defaultRoster],
  activeRosterId: defaultRoster.id,
  userShiftData: [],
  hasInitialized: false,
  syncStatus: "idle",
  selectedShiftCount: null,
  optimizationSignature: null,
};

// --- Legacy format detection and migration ---
interface LegacyPersistedShiftData {
  posts: UniqueString[];
  hours: UniqueString[];
  userShiftData: UserShiftData[];
  hasInitialized: boolean;
  assignments: (string | null)[][];
  manuallyEditedSlots: {
    [slotKey: string]: {
      originalUserId: string | null;
      currentUserId: string | null;
    };
  };
  customCellDisplayNames: { [slotKey: string]: string };
  startTime: string;
  endTime: string;
  restTime: number;
  scheduleMode: "24h" | "7d";
  startDate: string | null;
  cachedWeeklyState: {
    hours: UniqueString[];
    assignments: (string | null)[][];
    userShiftData: UserShiftData[];
    startDate: string;
  } | null;
}

export function isLegacyFormat(data: any): data is LegacyPersistedShiftData {
  return data && "posts" in data && !("rosters" in data);
}

export function migrateLegacyState(legacy: LegacyPersistedShiftData): PersistedShiftData {
  const rosterId = "migrated-roster-1";
  const roster: RosterState = {
    id: rosterId,
    name: "",
    posts: legacy.posts || [],
    hours: legacy.hours || [],
    assignments: legacy.assignments || [],
    manuallyEditedSlots: legacy.manuallyEditedSlots || {},
    customCellDisplayNames: legacy.customCellDisplayNames || {},
    scheduleMode: legacy.scheduleMode || "24h",
    startTime: legacy.startTime || "08:00",
    endTime: legacy.endTime || "18:00",
    startDate: legacy.startDate || null,
    cachedWeeklyState: legacy.cachedWeeklyState || null,
  };

  const migratedUsers: UserShiftData[] = (legacy.userShiftData || []).map((u) => ({
    ...u,
    constraintsByRoster: { [rosterId]: u.constraints },
  }));

  return {
    rosters: [roster],
    activeRosterId: rosterId,
    userShiftData: migratedUsers,
    hasInitialized: legacy.hasInitialized,
    selectedShiftCount: null,
  };
}

// Saving can be held while the find-schedule button writes a weekly roster day by day (each save
// serialises the whole state): see stores/persistenceHold.ts.
const persistenceHold = new PersistenceHold<ShiftState | DefaultValue>();

/**
 * Holds saving the roster until the returned release is called. Holds count: the last release saves
 * what changed meanwhile, once (the state as it is then, including a write not yet committed).
 */
export function holdPersistence(): () => void {
  return persistenceHold.hold();
}

/** True while saving is held (a find-schedule run is writing): Drive sync waits too (hooks/useDrivePersistence). */
export function isPersistenceHeld(): boolean {
  return persistenceHold.held;
}

/** Resolves once a held save has been released (and its pending save flushed, if there was one). */
export function whenPersistenceIdle(): Promise<void> {
  return persistenceHold.whenIdle();
}

const concreteState = (value: ShiftState | DefaultValue): ShiftState =>
  value instanceof DefaultValue ? initialLoadState : value;

// Define the persistence effect (exported for its tests)
export const persistenceEffect: AtomEffect<ShiftState> = ({
  setSelf,
  onSet,
}) => {
  let blockedBase: ShiftState | null = null;
  onSet((newValue, oldValue) => {
    console.log("[persistenceEffect] onSet triggered.");
    // After a failed load, nothing is saved over the unreadable record until a copy of it is kept
    // (lib/localLoadState; hooks/useShiftManagerInitialization makes the copy). The first value
    // seen meanwhile (the fallback) is the base of one catch-up save once the copy is kept.
    if (!localSaveAllowed()) {
      if (blockedBase === null && !(newValue instanceof DefaultValue)) blockedBase = newValue;
      return;
    }
    if (newValue instanceof DefaultValue) {
      void saveDefault();
      return;
    }
    // A marked state is a load or a Drive pull (lib/persistentStorage), not the user's edit.
    const userEdit = !isNonUserWrite(newValue);
    if (persistenceHold.note(oldValue, (base) => saveLatest(base, undefined, undefined, userEdit))) return;
    const oldSerialized = JSON.stringify(savedPart(concreteState(oldValue)));
    const change = latestSave(newValue, concreteState(oldValue), oldSerialized);
    // Nothing saved changed: no save and no status update.
    if (!change) return;
    saveLatest(oldValue, oldSerialized, { value: newValue, change }, userEdit);
  });

  const saveDefault = async () => {
    console.log("[persistenceEffect] Atom was reset.");
    try {
      await saveStateToLocalStorage(LOCAL_STORAGE_KEY, persistedPart(initialLoadState));
    } catch (error) {
      console.error("[shiftStore] onSet (DefaultValue): Error saving:", error);
    }
  };

  /**
   * Saves the state as it is now, against `base`. The state is read inside a functional update, so
   * a write that is queued but not yet committed (e.g. the find-schedule run's final write, just
   * before it releases the hold) is kept and is what gets saved; only the sync status is changed.
   * Never writes a captured value back. `known`: the save already worked out for a value (reused
   * when the state is still that value, so a big roster is not serialised twice).
   */
  const saveLatest = (
    base: ShiftState | DefaultValue,
    serializedBase?: string,
    known?: { value: ShiftState; change: NonNullable<ReturnType<typeof latestSave>> },
    userEdit = true
  ) => {
    // A hold's release runs this later: saving may have been disallowed since the change was noted.
    // That is not a sync. Do not leave the status on "syncing".
    if (!localSaveAllowed()) {
      setSelf((current) => {
        if (current instanceof DefaultValue || current.syncStatus !== "syncing") return current;
        return { ...current, syncStatus: "idle" };
      });
      return;
    }
    const out: { data?: PersistedShiftData } = {};
    setSelf((current) => {
      if (current instanceof DefaultValue) return current;
      const change =
        known && current === known.value ? known.change : latestSave(current, concreteState(base), serializedBase);
      if (!change) return current;
      out.data = change.data;
      return change.next;
    });
    if (out.data) void persist(out.data, userEdit);
  };

  const persist = async (newPersistedData: PersistedShiftData, userEdit: boolean) => {
    console.log("[persistenceEffect] Data changed, proceeding with save.");
    const startTime = Date.now();

    try {
      await saveStateToLocalStorage(LOCAL_STORAGE_KEY, newPersistedData);
      // What is saved now (the sync icon compares the state with it: lib/localSaveEvents).
      noteLocalSave(newPersistedData);
      if (userEdit) noteUserEditSaved();

      // Only update local save timestamp if content actually changed (by checksum)
      const newChecksum = await computeChecksum(newPersistedData);
      const lastChecksum = localStorage.getItem("tumbleweed-local-checksum");
      if (newChecksum !== lastChecksum) {
        localStorage.setItem("tumbleweed-local-checksum", newChecksum);
        localStorage.setItem(LAST_LOCAL_SAVE_KEY, new Date().toISOString());
      }

      console.log("[persistenceEffect] Successfully saved to localStorage.");

      const delayNeeded = Math.max(0, 1000 - (Date.now() - startTime));
      setTimeout(() => {
        setSelf((currentState) => {
          const base = currentState instanceof DefaultValue ? initialLoadState : currentState;
          return { ...base, syncStatus: "synced" as SyncStatus };
        });
      }, delayNeeded);
    } catch (error) {
      console.error("[shiftStore] onSet: Error saving:", error);
      const delayNeeded = Math.max(0, 1000 - (Date.now() - startTime));
      setTimeout(() => {
        setSelf((currentState) => {
          const base = currentState instanceof DefaultValue ? initialLoadState : currentState;
          return { ...base, syncStatus: "out-of-sync" as SyncStatus };
        });
      }, delayNeeded);
    }
  };

  // Once the copy of an unreadable record is kept: one save of the edits made while saving waited
  // (the state as it is then, against the fallback; nothing when only the fallback was shown). A
  // find-schedule run holding saving does it when it releases.
  const unsubscribe = subscribeLocalLoadState(() => {
    if (blockedBase === null || !localSaveAllowed()) return;
    const base = blockedBase;
    blockedBase = null;
    if (persistenceHold.note(base, (b) => saveLatest(b))) return;
    saveLatest(base);
  });
  return unsubscribe;
};

export const shiftState = atom<ShiftState>({
  key: "shiftState",
  default: initialLoadState,
  effects: [persistenceEffect],
});

export interface ShiftScheduleInfo {
  shiftDuration: number;
  shiftsCount: number;
  shiftStartTimes: string[];
}

/**
 * Derived selector: computes shift duration, count, and start times
 * from the active roster's parameters. Single source of truth for
 * both toolbar and config dialog.
 */
export const shiftScheduleInfoSelector = selector<ShiftScheduleInfo>({
  key: "shiftScheduleInfo",
  get: ({ get }) => {
    const state = get(shiftState);
    const roster = getActiveRoster(state.rosters, state.activeRosterId);

    // Read directly from the roster — this is the actual data the grid uses.
    const hours = roster.hours || [];
    const startTimes = hours.map((h) => h.value);

    // Extract raw time from hour value (handles weekly "day·HH:MM" format)
    const parseTime = (val: string): [number, number] => {
      // Weekly format: "0·08:00" → extract "08:00"
      const timeStr = val.includes("·") ? val.split("·")[1] : val;
      const [h, m] = timeStr.split(":").map(Number);
      return [h || 0, m || 0];
    };

    const shiftsCount = roster.scheduleMode === "7d"
      ? Math.round(hours.length / 7)
      : hours.length;

    // Derive duration from the actual hours in the roster
    let shiftDuration = 0;
    if (roster.scheduleMode === "7d" && hours.length >= 2) {
      // For weekly mode, find consecutive hours on the same day
      const day0Hours = hours.filter((h) => h.value.startsWith("0·"));
      if (day0Hours.length >= 2) {
        const [h1, m1] = parseTime(day0Hours[0].value);
        const [h2, m2] = parseTime(day0Hours[1].value);
        let diffMin = (h2 * 60 + m2) - (h1 * 60 + m1);
        if (diffMin <= 0) diffMin += 24 * 60;
        shiftDuration = diffMin / 60;
      } else if (day0Hours.length === 1) {
        // Single shift per day
        const startTime = roster.startTime || "08:00";
        const endTime = roster.endTime || "18:00";
        const [sh, sm] = startTime.split(":").map(Number);
        const [eh, em] = endTime.split(":").map(Number);
        let diffMin = (eh * 60 + em) - (sh * 60 + sm);
        if (diffMin <= 0) diffMin += 24 * 60;
        shiftDuration = diffMin / 60;
      }
    } else if (hours.length >= 2) {
      const [h1, m1] = parseTime(hours[0].value);
      const [h2, m2] = parseTime(hours[1].value);
      let diffMin = (h2 * 60 + m2) - (h1 * 60 + m1);
      if (diffMin <= 0) diffMin += 24 * 60;
      shiftDuration = diffMin / 60;
    } else if (hours.length === 1) {
      const startTime = roster.startTime || "08:00";
      const endTime = roster.endTime || "18:00";
      const [sh, sm] = startTime.split(":").map(Number);
      const [eh, em] = endTime.split(":").map(Number);
      let diffMin = (eh * 60 + em) - (sh * 60 + sm);
      if (diffMin <= 0) diffMin += 24 * 60;
      shiftDuration = diffMin / 60;
    }

    return {
      shiftDuration,
      shiftsCount,
      shiftStartTimes: startTimes,
    };
  },
});
