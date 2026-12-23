/**
 * A weekly roster solved one day at a time, with the whole-roster model's rules (shiftSolver.ts):
 * the whole week in one model grows too big to solve in reasonable time, seven days one after
 * the other stay small.
 *
 * What ties the days together in the whole-week model, and how each day carries it:
 *  - "no one on two neighbouring shifts" also joins a day's last shift and the next day's first
 *    shift: whoever got the previous day's last shift is not available for this day's first shift
 *    (exactly that constraint, nothing more);
 *  - the fairness goal (each person's assignments close to the even share): each day's goal is
 *    seeded with everyone's assignments in the earlier days, against the even share up to the end
 *    of this day, so the week as a whole stays balanced.
 * Nothing else in the model spans days (covering a shift, availability and one post per shift are
 * all within one shift).
 *
 * A day can fail although the week could be solved (the earlier days' choice can block it). Then
 * the previous day and this day are solved again together, and if that fails too the whole week is
 * solved in one model, as before. A partial week is never a success. A part that starts on the
 * week's first day carries nothing in, so when HiGHS proves it infeasible the week is infeasible too
 * and the run stops there.
 *
 * Pure: the part solver is passed in (shiftOptimizedService runs it in the solver worker).
 */
import type { Constraint, UniqueString, UserShiftData } from "@/models";
import type { OptimizedShiftResult, SolveOptions } from "./shiftSolver";
import { isWeeklyHour } from "./weeklyScheduleUtils";
import { rosterRuleViolations } from "./rosterRules";

export const WEEK_DAYS = 7;

export type PartSolver = (userData: UserShiftData[], options?: SolveOptions) => Promise<OptimizedShiftResult>;

export interface RollingProgress {
  /** Day `day` (0-based) of `total` is about to be solved. */
  onDayStart?(day: number, total: number): void;
  /** Shifts [start, end) of the week are solved: `result` is posts x (end - start) x people. */
  onDaysSolved?(start: number, end: number, result: boolean[][][]): void;
  /** The week goes to the whole-week solve (no more day-by-day progress to show). */
  onFullWeek?(): void;
  /** True when the run should stop (checked before each solve and before each report). */
  isCancelled?(): boolean;
}

export interface RollingResult extends OptimizedShiftResult {
  /** Stopped by `isCancelled`: no result, and not a failure either. */
  cancelled?: true;
  /** How the week was solved: the day blocks, in order ([first day, last day]), and whether the whole-week model was needed. */
  path: { blocks: Array<[number, number]>; fullWeek: boolean };
}

/** A weekly roster: its shifts are the 7 days' shifts in a row ("d·HH:MM"). */
export function isWeeklyRoster(hours: UniqueString[] | undefined): boolean {
  return !!hours && hours.length > 0 && hours.length % WEEK_DAYS === 0 && isWeeklyHour(hours[0].value);
}

function emptyResult(posts: number, shifts: number, people: number): boolean[][][] {
  return Array.from({ length: posts }, () => Array.from({ length: shifts }, () => Array(people).fill(false)));
}

/** A shift some post of which nobody is available for (the whole-roster solve reports it at once). */
function hasUncoveredShift(userData: UserShiftData[], posts: number, shifts: number): boolean {
  for (let p = 0; p < posts; p++) {
    for (let h = 0; h < shifts; h++) {
      if (!userData.some((u) => u.constraints[p]?.[h]?.availability)) return true;
    }
  }
  return false;
}

/**
 * `eligible` (people x posts, service/qualifications.ts) is only for the end-of-week check: the days
 * already keep required qualifications, because `userData` marks those posts unavailable.
 */
export async function solveWeekByDay(
  userData: UserShiftData[],
  solvePart: PartSolver,
  progress: RollingProgress = {},
  eligible?: boolean[][]
): Promise<RollingResult> {
  const people = userData.length;
  const posts = userData[0]?.constraints.length ?? 0;
  const shifts = userData[0]?.constraints[0]?.length ?? 0;
  const perDay = shifts / WEEK_DAYS;
  const path: RollingResult["path"] = { blocks: [], fullWeek: false };

  const wholeWeek = async (): Promise<RollingResult> => {
    path.fullWeek = true;
    progress.onFullWeek?.();
    const full = await solvePart(userData);
    if (progress.isCancelled?.()) return { result: emptyResult(posts, shifts, people), isOptim: false, cancelled: true, path };
    if (full.isOptim) progress.onDaysSolved?.(0, shifts, full.result);
    return { ...full, path };
  };

  // Not a week of whole days, or a shift nobody can take: the whole-roster solve, as before.
  if (people === 0 || posts === 0 || !Number.isInteger(perDay) || perDay < 1 || hasUncoveredShift(userData, posts, shifts)) {
    return wholeWeek();
  }

  const week = emptyResult(posts, shifts, people);
  const cancelled = (): RollingResult => ({ result: emptyResult(posts, shifts, people), isOptim: false, cancelled: true, path });

  /** Each person's assignments in the week's shifts before `end`. */
  const countsBefore = (end: number): number[] => {
    const counts = Array(people).fill(0);
    for (let p = 0; p < posts; p++) for (let h = 0; h < end; h++) week[p][h].forEach((on, u) => on && counts[u]++);
    return counts;
  };

  /** Solves days first..last with what the earlier (accepted) days carry in. */
  const solveDays = async (first: number, last: number): Promise<OptimizedShiftResult> => {
    const start = first * perDay;
    const end = (last + 1) * perDay;
    // whoever has the previous day's last shift (any post) cannot take this part's first shift
    const blocked = new Set<number>();
    if (start > 0) for (let p = 0; p < posts; p++) week[p][start - 1].forEach((on, u) => on && blocked.add(u));
    const part: UserShiftData[] = userData.map((u, ui) => ({
      ...u,
      constraints: u.constraints.map((row) =>
        row.slice(start, end).map((c, i): Constraint => (i === 0 && blocked.has(ui) ? { ...c, availability: false } : c))
      ),
    }));
    return solvePart(part, {
      priorAssigned: countsBefore(start),
      // the even share of every shift up to the end of this part
      expectedAvg: (posts * end) / people,
    });
  };

  /** Writes days first..last into the week (they replace whatever was there) and reports them. */
  const accept = (first: number, last: number, part: boolean[][][]) => {
    const start = first * perDay;
    const end = (last + 1) * perDay;
    for (let p = 0; p < posts; p++) for (let h = start; h < end; h++) week[p][h] = [...part[p][h - start]];
    path.blocks.push([first, last]);
    progress.onDaysSolved?.(start, end, part);
  };

  /** The week cannot be solved: a part with nothing carried in was proven infeasible. */
  const weekInfeasible = (part: OptimizedShiftResult, first: number): RollingResult => {
    const offset = first * perDay;
    const hours = userData[0]?.constraints[0] ?? [];
    return {
      result: emptyResult(posts, shifts, people),
      isOptim: false,
      error: part.error,
      solverStatus: part.solverStatus,
      infeasiblePositions: part.infeasiblePositions?.map((pos) => ({
        ...pos,
        time_slot: pos.time_slot + offset,
        hourID: hours[pos.time_slot + offset]?.hourID ?? pos.hourID,
        description: `Post ${pos.shift + 1} at time slot ${pos.time_slot + offset + 1}`,
      })),
      path,
    };
  };
  const provenInfeasible = (r: OptimizedShiftResult) => r.solverStatus === "Infeasible";

  for (let day = 0; day < WEEK_DAYS; day++) {
    if (progress.isCancelled?.()) return cancelled();
    progress.onDayStart?.(day, WEEK_DAYS);
    const alone = await solveDays(day, day);
    if (progress.isCancelled?.()) return cancelled();
    if (alone.isOptim) {
      accept(day, day, alone.result);
      continue;
    }
    if (alone.errorCode === "engine-unavailable") return { ...alone, result: emptyResult(posts, shifts, people), path };
    if (day === 0) {
      if (provenInfeasible(alone)) return weekInfeasible(alone, 0);
      return wholeWeek();
    }

    // The previous day's choice may block this one: the two days again, together.
    const pair = await solveDays(day - 1, day);
    if (progress.isCancelled?.()) return cancelled();
    if (pair.isOptim) {
      accept(day - 1, day, pair.result);
      continue;
    }
    if (pair.errorCode === "engine-unavailable") return { ...pair, result: emptyResult(posts, shifts, people), path };
    if (day - 1 === 0 && provenInfeasible(pair)) return weekInfeasible(pair, 0);

    // Still not: the whole week in one model (the solve before day-by-day).
    return wholeWeek();
  }

  // A safety net, once per week (not per day): the days together must keep the whole-roster rules
  // (rosterRules.ts). If they do not, the day-by-day result is discarded and the whole week is
  // solved in one model, as after a failed day: never a week that breaks the rules as a success.
  const violations = rosterRuleViolations(userData, week, eligible);
  if (violations.length > 0) {
    console.warn(`Day-by-day week breaks the roster rules (${violations.length} violations); solving the whole week instead.`);
    return wholeWeek();
  }
  return { result: week, isOptim: true, path };
}
