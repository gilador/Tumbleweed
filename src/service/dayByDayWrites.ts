/**
 * The find-schedule button's writes while a weekly roster is solved day by day
 * (hooks/useShiftOptimization.ts, service/findScheduleRun.ts, service/rollingSolve.ts): each solved
 * day goes into the roster at once, so the user sees the week fill in, and the run stays
 * all-or-nothing from the user's side:
 *
 *  - `writeDays` puts a solved day's people into its cells (people by their ids as the solver saw
 *    them when the run started). It writes only while nothing the run depends on has changed since
 *    the run started or since its own last write: the staff (who, in which order, and each person's
 *    availability for this roster and qualifications), the roster's posts (with their requirements)
 *    and shifts, its assignments and its cell names. These are compared by value (a reference check
 *    first, so an unchanged roster costs little): a state replaced by an equal one (loading, another roster's edit, a status update) is
 *    not a change. A real change (the user assigned or cleared a cell, edited availability, changed
 *    the shifts) makes the run stale: nothing more is written, and the run stops (`stale`).
 *  - `restore` takes the run's writes back: each cell goes back to how it was before the run,
 *    unless the user changed it since (their change stays).
 *  - `owns` tells the final step whether the cells it wrote are still untouched; `changed` whether
 *    anything the run depends on changed since the run started (for a roster it did not write).
 *
 * The functions take and return a whole ShiftState, for use inside a Recoil updater.
 */
import type { Constraint, Post, RosterState, UniqueString, UserShiftData } from "../models";
import { updateRosterById, type ShiftState } from "../stores/shiftStore";

interface Written {
  assignments: (string | null)[][];
  names: { [slotKey: string]: string };
}

/** A cell cleared by hand keeps an empty name override that would hide the solver's pick: drop those (as the final apply does). */
export function keptCellNames(names: RosterState["customCellDisplayNames"]): { [slotKey: string]: string } {
  return Object.fromEntries(Object.entries(names || {}).filter(([, name]) => name !== "" && name !== "-"));
}

function sameList(a: UniqueString[] | undefined, b: UniqueString[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((x, i) => x === b[i] || (x?.id === b[i]?.id && x?.value === b[i]?.value));
}

/**
 * The same requirements on each post. Kept apart from sameList: `restore` asks only whether the
 * cells still line up, and a requirement moves no cell.
 */
function sameRequirements(a: Post[], b: Post[]): boolean {
  if (a === b) return true;
  return a.every((post, i) => {
    const x = post?.requirements ?? [];
    const y = b[i]?.requirements ?? [];
    return x === y || (x.length === y.length && x.every((r, k) => r.qualificationId === y[k].qualificationId && r.level === y[k].level));
  });
}

function sameIds(a: string[] = [], b: string[] = []): boolean {
  return a === b || (a.length === b.length && a.every((id, i) => id === b[i]));
}

function sameCells(a: (string | null)[][] | undefined, b: (string | null)[][] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((row, p) => row === b[p] || (row?.length === b[p]?.length && row.every((cell, h) => cell === b[p][h])));
}

function sameNames(a: { [slotKey: string]: string } | undefined, b: { [slotKey: string]: string } | undefined): boolean {
  if (a === b) return true;
  const ka = Object.keys(a || {});
  const kb = Object.keys(b || {});
  return ka.length === kb.length && ka.every((k) => (b || {})[k] === (a || {})[k] && k in (b || {}));
}

/** The availability the solver sees for this roster (the hook's precedence). */
function availabilityOf(u: UserShiftData, rosterId: string): Constraint[][] | undefined {
  return u?.constraintsByRoster?.[rosterId] || u?.constraints;
}

function sameAvailability(a: Constraint[][] | undefined, b: Constraint[][] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((row, p) => row === b[p] || (row?.length === b[p]?.length && row.every((c, h) => !!c?.availability === !!b[p][h]?.availability)));
}

/** The same people, in the same order, with the same availability for this roster and the same qualifications. */
function sameStaff(a: UserShiftData[] | undefined, b: UserShiftData[] | undefined, rosterId: string): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((u, i) => {
    const v = b[i];
    if (u === v) return true;
    return (
      u?.user?.id === v?.user?.id &&
      sameIds(u?.user?.qualificationIds, v?.user?.qualificationIds) &&
      sameAvailability(availabilityOf(u, rosterId), availabilityOf(v, rosterId))
    );
  });
}

export class DayByDayWrites {
  /** Set when something other than this run changed what it depends on. */
  stale = false;
  private readonly written = new Map<string, Written>();

  constructor(private readonly start: ShiftState) {}

  private startRoster(rosterId: string): RosterState | undefined {
    return this.start.rosters.find((r) => r.id === rosterId);
  }

  /** The solver's inputs for this roster changed (staff, availability, qualifications, posts, requirements, shifts), or the roster is gone. */
  private inputsChanged(state: ShiftState, rosterId: string): boolean {
    const now = state.rosters.find((r) => r.id === rosterId);
    const then = this.startRoster(rosterId);
    if (!now || !then) return true;
    if (!sameList(now.posts, then.posts) || !sameList(now.hours, then.hours)) return true;
    if (!sameRequirements(now.posts, then.posts)) return true;
    return !sameStaff(state.userShiftData, this.start.userShiftData, rosterId);
  }

  private changedSince(state: ShiftState, rosterId: string): boolean {
    if (this.inputsChanged(state, rosterId)) return true;
    const now = state.rosters.find((r) => r.id === rosterId)!;
    const then = this.startRoster(rosterId)!;
    const mine = this.written.get(rosterId);
    return (
      !sameCells(now.assignments, mine ? mine.assignments : then.assignments) ||
      !sameNames(now.customCellDisplayNames, mine ? mine.names : then.customCellDisplayNames)
    );
  }

  /** Writes shifts [start, end) of the roster from `part` (posts x (end - start) x people). */
  writeDays(state: ShiftState, rosterId: string, start: number, end: number, part: boolean[][][]): ShiftState {
    if (this.stale || this.changedSince(state, rosterId)) {
      this.stale = true;
      return state;
    }
    const roster = state.rosters.find((r) => r.id === rosterId)!;
    const ids = (this.start.userShiftData || []).map((u) => u.user.id);
    const assignments = roster.posts.map((_, p) =>
      roster.hours.map((_, h) => {
        if (h < start || h >= end) return roster.assignments?.[p]?.[h] ?? null;
        const who = part[p]?.[h - start]?.findIndex((on) => on) ?? -1;
        return who >= 0 && who < ids.length ? ids[who] : null;
      })
    );
    const names = keptCellNames(roster.customCellDisplayNames);
    this.written.set(rosterId, { assignments, names });
    return updateRosterById(state, rosterId, (r) => ({ ...r, assignments, customCellDisplayNames: names }));
  }

  /** This run wrote the roster's cells and nobody has changed them (or what they depend on) since. */
  owns(state: ShiftState, rosterId: string): boolean {
    return this.written.has(rosterId) && !this.changedSince(state, rosterId);
  }

  /** Anything the run depends on for this roster changed since the run started (or since its last write). */
  changed(state: ShiftState, rosterId: string): boolean {
    return this.changedSince(state, rosterId);
  }

  /** Whether this run wrote any of the roster's cells. */
  wrote(rosterId: string): boolean {
    return this.written.has(rosterId);
  }

  /**
   * Takes the run's writes back. Untouched since: the roster exactly as it was before the run.
   * Changed by the user since: each cell the user did not change goes back to how it was before the
   * run, the user's changes stay. When the roster's posts or shifts changed meanwhile, the cells no
   * longer line up with the run's: the roster stays as the user left it.
   */
  restore(state: ShiftState, rosterId: string): ShiftState {
    const mine = this.written.get(rosterId);
    const then = this.startRoster(rosterId);
    const now = state.rosters.find((r) => r.id === rosterId);
    if (!mine || !then || !now) return state;
    const untouched = !this.changedSince(state, rosterId);
    this.written.delete(rosterId);
    if (untouched) {
      return updateRosterById(state, rosterId, (r) => ({
        ...r,
        assignments: then.assignments,
        customCellDisplayNames: then.customCellDisplayNames,
      }));
    }
    if (!sameList(now.posts, then.posts) || !sameList(now.hours, then.hours)) return state;

    // a cell still holding the run's pick was not changed by the user: back to its value before the run
    const kept = (p: number, h: number) => (now.assignments?.[p]?.[h] ?? null) !== (mine.assignments[p]?.[h] ?? null);
    const assignments = now.posts.map((_, p) =>
      now.hours.map((_, h) => (kept(p, h) ? now.assignments?.[p]?.[h] ?? null : then.assignments?.[p]?.[h] ?? null))
    );
    // the name overrides the run dropped come back on cells the user did not change; the user's own stay
    const names = { ...(now.customCellDisplayNames || {}) };
    for (const [key, name] of Object.entries(then.customCellDisplayNames || {})) {
      if (key in mine.names || key in names) continue;
      const [p, h] = key.split("-").map(Number);
      if (!kept(p, h)) names[key] = name;
    }
    return updateRosterById(state, rosterId, (r) => ({ ...r, assignments, customCellDisplayNames: names }));
  }
}
