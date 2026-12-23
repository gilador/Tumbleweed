/**
 * The solver's rules (service/shiftSolver.ts convertToLPFormat), checked on a finished roster. Used
 * by the tests to hold the whole-roster solve and the day-by-day solve (service/rollingSolve.ts) to
 * exactly the same rules, and by the day-by-day solve itself as a last check of its whole week:
 *
 *  1. every post on every shift has exactly one person;
 *  2. a person is assigned only where they are available;
 *  3. a person holds at most one post on a shift;
 *  4. a person never works two neighbouring shifts of the roster's flat shift list (in a weekly
 *     roster a day's last shift and the next day's first shift are neighbours too);
 *  5. with `eligible`: a person is assigned only to posts whose required qualifications they hold.
 *     The solver gets this one as unavailability (service/qualifications.ts `solverStaff`), so such
 *     a cell is reported once, as "qualification" (the real cause), not as "availability" too.
 *
 * `availability`: per person, posts x shifts (the solver's input, `UserShiftData.constraints`).
 * `result`: posts x shifts x people (the solver's output).
 * `eligible`: people x posts (service/qualifications.ts `eligibility`).
 */
import type { UserShiftData } from "@/models";

export type RuleViolation =
  | { rule: "coverage"; post: number; shift: number; count: number }
  | { rule: "qualification"; post: number; shift: number; person: number }
  | { rule: "availability"; post: number; shift: number; person: number }
  | { rule: "one-post-per-shift"; shift: number; person: number }
  | { rule: "neighbouring-shifts"; shift: number; person: number };

export function rosterRuleViolations(userData: UserShiftData[], result: boolean[][][], eligible?: boolean[][]): RuleViolation[] {
  const people = userData.length;
  const posts = userData[0]?.constraints.length ?? 0;
  const shifts = userData[0]?.constraints[0]?.length ?? 0;
  const out: RuleViolation[] = [];
  // how many posts each person holds on each shift
  const held: number[][] = Array.from({ length: people }, () => Array(shifts).fill(0));
  for (let p = 0; p < posts; p++) {
    for (let h = 0; h < shifts; h++) {
      let count = 0;
      for (let u = 0; u < people; u++) {
        if (!result?.[p]?.[h]?.[u]) continue;
        count++;
        held[u][h]++;
        if (eligible?.[u]?.[p] === false) out.push({ rule: "qualification", post: p, shift: h, person: u });
        else if (!userData[u].constraints[p]?.[h]?.availability) out.push({ rule: "availability", post: p, shift: h, person: u });
      }
      if (count !== 1) out.push({ rule: "coverage", post: p, shift: h, count });
    }
  }
  for (let u = 0; u < people; u++) {
    for (let h = 0; h < shifts; h++) {
      if (held[u][h] > 1) out.push({ rule: "one-post-per-shift", shift: h, person: u });
      if (h + 1 < shifts && held[u][h] > 0 && held[u][h + 1] > 0) out.push({ rule: "neighbouring-shifts", shift: h, person: u });
    }
  }
  return out;
}

/** Each person's number of assignments in a solver result (posts x shifts x people). */
export function assignmentsPerPerson(result: boolean[][][], people: number): number[] {
  const counts = Array(people).fill(0);
  for (const post of result) for (const shift of post) shift.forEach((on, u) => on && u < people && counts[u]++);
  return counts;
}

/** Fairness measures: the spread (most minus fewest assignments) and the objective's total deviation from the even share. */
export function fairness(result: boolean[][][], people: number): { spread: number; deviation: number; min: number; max: number } {
  const counts = assignmentsPerPerson(result, people);
  const total = counts.reduce((a, b) => a + b, 0);
  const avg = people > 0 ? total / people : 0;
  const min = Math.min(...counts);
  const max = Math.max(...counts);
  return { spread: max - min, deviation: counts.reduce((s, c) => s + Math.abs(c - avg), 0), min, max };
}
