/**
 * Saving the roster can be held while the find-schedule button writes a weekly roster day by day
 * (stores/shiftStore.ts, hooks/useShiftOptimization.ts): each save serialises the whole state (tens
 * of MB for a big roster) on the main thread. This module is the hold's bookkeeping and the
 * decision of what one save writes, pure so it can be tested without React or Recoil.
 *
 *  - Holds count: each `hold()` returns its own release (calling it twice does nothing), and saving
 *    resumes only when every holder has released. One run's release never ends another run's hold.
 *  - While held, a change is only noted: the value before the first held change (`base`) and how to
 *    save later. The last release saves once, if anything changed meanwhile.
 *  - A save never writes a captured value back into the state: it reads the state as it is when the
 *    save runs (`latestSave`, used inside a functional update), so a write queued but not yet
 *    committed (the run's final write) is kept and is what gets saved.
 */
import type { PersistedShiftData, ShiftState } from "./shiftStore";
import { CURRENT_SCHEMA_VERSION } from "../service/schemaVersion";

export class PersistenceHold<Base> {
  private holders = 0;
  private pending: { base: Base; flush: (base: Base) => void } | null = null;
  private idleWaiters: Array<() => void> = [];

  get held(): boolean {
    return this.holders > 0;
  }

  /** Resolves when saving is not held. The last release flushes a pending save before this resolves. */
  whenIdle(): Promise<void> {
    if (!this.held) return Promise.resolve();
    return new Promise((resolve) => {
      this.idleWaiters.push(resolve);
    });
  }

  /** Holds saving until the returned release is called (each release counts once). */
  hold(): () => void {
    this.holders++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holders--;
      if (this.holders > 0) return;
      const pending = this.pending;
      this.pending = null;
      pending?.flush(pending.base);
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      for (const resolve of waiters) resolve();
    };
  }

  /**
   * A change while held: remembers the value before the first held change and how to save once
   * released. Returns false when not held (the caller saves now).
   */
  note(oldValue: Base, flush: (base: Base) => void): boolean {
    if (!this.held) return false;
    this.pending = { base: this.pending ? this.pending.base : oldValue, flush };
    return true;
  }
}

/** What is saved of a state: everything but the sync status and the failure flag, with the current schema version. A newer version already on the state is left as it is (never downgraded). */
export function persistedPart(state: ShiftState): PersistedShiftData {
  const { syncStatus: _ss, optimizationFailed: _of, ...data } = state;
  const version = data.schemaVersion;
  if (version === CURRENT_SCHEMA_VERSION) return data;
  if (typeof version === "number" && version > CURRENT_SCHEMA_VERSION) return data;
  return { ...data, schemaVersion: CURRENT_SCHEMA_VERSION };
}

/**
 * What one save writes of a state: `persistedPart`, and with no staff left the per-roster slot edits
 * and cell names go too. Built as a copy (only the rosters that change are new): state objects are
 * frozen by Recoil in development and cached by identity elsewhere, so they are never changed.
 */
export function savedPart(state: ShiftState): PersistedShiftData {
  const data = persistedPart(state);
  if (!(data.hasInitialized && data.userShiftData?.length === 0)) return data;
  let cleaned = false;
  const rosters = data.rosters.map((roster) => {
    const slots = Object.keys(roster.manuallyEditedSlots ?? {}).length > 0;
    const names = Object.keys(roster.customCellDisplayNames ?? {}).length > 0;
    if (!slots && !names) return roster;
    cleaned = true;
    return {
      ...roster,
      ...(slots ? { manuallyEditedSlots: {} } : {}),
      ...(names ? { customCellDisplayNames: {} } : {}),
    };
  });
  return cleaned ? { ...data, rosters } : data;
}

/**
 * One save of `current` against `base` (the state last saved, or before the held changes): the
 * state to put back (`current` with its sync status turned "syncing", and the rosters as saved when
 * the save cleaned them, so the state shows it) and the data to save; null when nothing saved
 * changed. `serializedBase` may be passed when already computed (`savedPart` of `base`).
 */
export function latestSave(
  current: ShiftState,
  base: ShiftState,
  serializedBase: string = JSON.stringify(savedPart(base))
): { next: ShiftState; data: PersistedShiftData } | null {
  const data = savedPart(current);
  if (JSON.stringify(data) === serializedBase) return null;
  const next: ShiftState = { ...current, syncStatus: "syncing" };
  if (data.rosters !== current.rosters) next.rosters = data.rosters;
  return { next, data };
}
