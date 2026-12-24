import type { RequirementShortfall } from "./qualifications";

export interface ShiftLevel {
  /** Number of shifts in the day */
  shifts: number;
  /** Duration of each shift in hours */
  duration: number;
  /** Whether this level is feasible with the current staff/posts */
  feasible: boolean;
  /** Total slots needed: shifts × posts */
  neededSlots: number;
  /** Total slots available: staff × maxPerWorker */
  availableSlots: number;
  /** How many shifts a typical worker does */
  shiftsPerWorker: number;
  /** Total work hours per worker */
  workHours: number;
  /** Minimum rest between shifts (= duration, from LP no-consecutive constraint) */
  restBetween: number;
  /** Additional staff needed to make this level feasible (undefined if feasible) */
  staffGap?: number;
  /** Posts to remove to make this level feasible (undefined if feasible) */
  postGap?: number;
}

/** Days in a roster: a weekly ("7d") roster is 7 days of the same shifts, a daily one is 1. */
export function rosterDays(scheduleMode?: string): number {
  return scheduleMode === "7d" ? 7 : 1;
}

/**
 * Staff the solver needs to fill every post of a roster whose shifts run one after another,
 * `slots` shifts in all (a weekly roster: shifts per day × 7), with everyone available.
 *
 * The solver (shiftOptimizedService, constraint 3) never gives one person two neighbouring
 * shifts of that list, and in a weekly roster a day's last shift and the next day's first shift
 * are neighbours too (with one shift a day: no two days in a row). Two neighbouring shifts
 * therefore need two separate crews, one person per post each; two crews taking turns cover
 * any number of shifts. So: one shift needs `posts` people, two or more need `2 × posts`.
 * This is the one rule the chips, the find-schedule guard and the failure messages share.
 */
export function requiredStaff(posts: number, slots: number): number {
  if (posts <= 0 || slots <= 0) return 0;
  return slots === 1 ? posts : 2 * posts;
}

/** Posts `staff` people can keep covered over `slots` shifts in a row (inverse of requiredStaff). */
function coverablePosts(staff: number, slots: number): number {
  return slots === 1 ? staff : Math.floor(staff / 2);
}

export interface LevelOptions {
  /** Minimum shift duration in hours (default 0.5). */
  minShiftDuration?: number;
  /** Days the shifts repeat over, one after another (7 for a weekly roster; default 1). */
  days?: number;
}

/**
 * Compute all feasible and infeasible shift levels for a given configuration.
 *
 * Each level represents a distinct shift count with a clean duration
 * (divisible into 15-minute increments). Feasibility follows the solver's
 * no-neighbouring-shifts rule over the whole roster (see requiredStaff):
 *   staff ≥ requiredStaff(posts, shifts × days)
 * `neededSlots`, `availableSlots`, `shiftsPerWorker` and `workHours` are per day.
 *
 * @param opHours - Operation hours (e.g., 10 for 08:00-18:00)
 * @param posts - Number of posts to fill
 * @param staff - Number of available workers
 * @param options - Minimum shift duration in hours (a number, default 0.5), or LevelOptions
 * @returns Array of ShiftLevel sorted by shift count ascending
 */
export function computeLevels(
  opHours: number,
  posts: number,
  staff: number,
  options: number | LevelOptions = {}
): ShiftLevel[] {
  if (opHours <= 0 || posts <= 0 || staff <= 0) {
    return [];
  }
  const opts: LevelOptions = typeof options === "number" ? { minShiftDuration: options } : options;
  const minShiftDuration = opts.minShiftDuration ?? 0.5;
  const days = Math.max(1, Math.floor(opts.days ?? 1));

  const maxShifts = Math.floor(opHours / minShiftDuration);
  const levels: ShiftLevel[] = [];

  for (let shiftCount = 1; shiftCount <= maxShifts; shiftCount++) {
    const duration = opHours / shiftCount;

    if (duration < minShiftDuration) break;

    // Only keep clean divisions: duration must be a multiple of 15 minutes (0.25h)
    if ((opHours * 4) % shiftCount !== 0) continue;

    const slots = shiftCount * days;
    const neededSlots = shiftCount * posts;
    // Post-shifts the staff can keep covered in a day, under the no-neighbouring-shifts rule
    const availableSlots = coverablePosts(staff, slots) * shiftCount;
    const feasible = staff >= requiredStaff(posts, slots);

    const shiftsPerWorker = feasible
      ? Math.ceil(neededSlots / staff)
      : 0;
    const workHours = shiftsPerWorker * duration;
    // Rest = one slot gap (guaranteed by LP no-consecutive constraint)
    // For 1 shift, no rest needed
    const restBetween = shiftCount === 1 ? 0 : duration;

    const level: ShiftLevel = {
      shifts: shiftCount,
      duration,
      feasible,
      neededSlots,
      availableSlots,
      shiftsPerWorker,
      workHours,
      restBetween,
    };

    if (!feasible) {
      level.staffGap = requiredStaff(posts, slots) - staff;
      level.postGap = posts - coverablePosts(staff, slots);
    }

    levels.push(level);
  }

  return levels;
}

/**
 * Daily operation hours for a roster's start/end times ("HH:MM"). Wraps past
 * midnight; defaults match the roster defaults. Shared by useLevels and the
 * optimisation/coverage guards so the formula lives in one place.
 */
export function computeOpHours(startTime?: string, endTime?: string): number {
  const [sh, sm] = (startTime || "08:00").split(":").map(Number);
  const [eh, em] = (endTime || "18:00").split(":").map(Number);
  let opMinutes = eh * 60 + em - (sh * 60 + sm);
  if (opMinutes <= 0) opMinutes += 24 * 60;
  return opMinutes / 60;
}

/**
 * True when at least one shift arrangement can cover every post with the given staff
 * (`days`: 7 for a weekly roster, whose lightest arrangement is one shift a day over 7 days).
 */
export function canCoverRoster(opHours: number, posts: number, staff: number, days: number = 1): boolean {
  return computeLevels(opHours, posts, staff, { days }).some((l) => l.feasible);
}

/**
 * How many more staff the solver needs (requiredStaff - staff, never below 0). `slots` is the
 * roster's number of shifts in a row (a weekly roster: shifts per day × 7, i.e. `hours.length`).
 * Without it (or 0): a single shift, the lightest daily arrangement (one person per post).
 * 0 when nothing is missing or when there are no posts.
 */
export function staffShortfall(posts: number, staff: number, slots?: number): number {
  if (posts <= 0) return 0;
  const run = slots !== undefined && slots > 0 ? slots : 1;
  return Math.max(0, requiredStaff(posts, run) - Math.max(0, staff));
}

/**
 * Why a find-schedule run cannot (or did not) fill the roster, for the message the user sees:
 * too few qualified people (`missing`: `requirementShortfall` of qualifications.ts for the same
 * roster), too few people (`count` more needed, by requiredStaff on the roster's real shifts), or,
 * when the headcount is enough, the staff's availability.
 */
export type StaffingProblem =
  | { kind: "needs_qualified"; shortfall: RequirementShortfall }
  | { kind: "needs_staff"; count: number }
  | { kind: "availability" };

export function explainStaffingProblem(
  posts: number,
  staff: number,
  slots: number,
  missing: RequirementShortfall | null = null
): StaffingProblem {
  if (missing) return { kind: "needs_qualified", shortfall: missing };
  const count = staffShortfall(posts, staff, slots);
  return count > 0 ? { kind: "needs_staff", count } : { kind: "availability" };
}

/**
 * True when posts and staff both exist but no arrangement can cover the roster
 * (the setup stepper and the tab dot treat this as "staff step not done").
 */
export function needsMoreStaffToCover(
  startTime: string | undefined,
  endTime: string | undefined,
  posts: number,
  staff: number,
  days: number = 1
): boolean {
  return posts > 0 && staff > 0 && !canCoverRoster(computeOpHours(startTime, endTime), posts, staff, days);
}
