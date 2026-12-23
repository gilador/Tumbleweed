/**
 * "Preferred" qualifications, settled after the solve: the people the solver put on a shift may trade
 * posts within that shift, so that as many preferred requirements as possible are met. Pure.
 *
 * Who works when never changes, so everyone's number of shifts, one post per shift and no two
 * neighbouring shifts all hold as the solver left them. A person is only seated where they are
 * available and hold the required qualifications. On a tie people stay where the solver put them.
 *
 * Each shift is a maximum-weight assignment of its people to its posts (Kuhn-Munkres), with the
 * weight of a seat = preferred requirements met x (posts + 1) + (1 if it is the person's current
 * seat): all the kept seats of a shift together never outweigh one more preference met.
 */
import type { Post, UserShiftData } from "../models";

export interface SeatingRules {
  /** Per person, their grid of posts x shifts as given to the solver. A missing cell is unavailable, as in the solver. */
  availability: Pick<UserShiftData, "constraints">[];
  /** [person][post]: holds the post's required qualifications (service/qualifications.ts `eligibility`). */
  eligible: boolean[][];
  /** [person][post]: how many of the post's preferred requirements the person meets (`preferredHits`). */
  preferredHits: number[][];
  /**
   * The shift of the `availability` grids that is the result's first shift (default 0). For a part of
   * a roster checked against the whole roster's grids: the `start` of RollingProgress.onDaysSolved.
   */
  firstShift?: number;
}

/** [person][post]: how many of the post's "preferred" requirements the person holds. */
export function preferredHits(staff: Pick<UserShiftData, "user">[], posts: Pick<Post, "requirements">[]): number[][] {
  return staff.map(({ user }) =>
    posts.map(
      (post) =>
        (post.requirements ?? []).filter((r) => r.level === "preferred" && user.qualificationIds?.includes(r.qualificationId)).length
    )
  );
}

/**
 * The solver's `result` (posts x shifts x people; a whole roster or a run of its shifts) with the
 * people of each shift in their best seats. Never writes to `result`; returns the same object when
 * nobody moves, else a copy that shares the cells that did not change.
 *
 * A shift that is not a valid full seating to begin with (an empty post, a person twice, a seat its
 * person may not take) is left exactly as it is.
 */
export function reseatForPreferences(result: boolean[][][], rules: SeatingRules): boolean[][][] {
  if (!rules.preferredHits.some((posts) => posts.some((hits) => hits > 0))) return result;
  const shifts = result[0]?.length ?? 0;
  let next = result;
  for (let h = 0; h < shifts; h++) {
    const seated = seatedPeople(result, h);
    const best = seated && bestSeating(seated, h + (rules.firstShift ?? 0), rules);
    if (!seated || !best) continue;
    best.forEach((person, p) => {
      if (person === seated[p]) return;
      if (next === result) next = result.map((post) => [...post]);
      next[p][h] = result[p][h].map((_, u) => u === person);
    });
  }
  return next;
}

/** The person on each post of a shift, or null unless every post has exactly one, all different. */
function seatedPeople(result: boolean[][][], shift: number): number[] | null {
  const seated: number[] = [];
  for (const post of result) {
    const cell = post[shift] ?? [];
    const person = cell.indexOf(true);
    if (person === -1 || cell.indexOf(true, person + 1) !== -1 || seated.includes(person)) return null;
    seated.push(person);
  }
  return seated;
}

/** The best person for each post among `seated` (the current person of each post), or null when a current seat is not allowed. */
function bestSeating(seated: number[], shift: number, { availability, eligible, preferredHits: hits }: SeatingRules): number[] | null {
  const n = seated.length;
  const allowed = (person: number, post: number) =>
    !!eligible[person]?.[post] && !!availability[person]?.constraints[post]?.[shift]?.availability;
  if (!seated.every(allowed)) return null;

  const perHit = n + 1;
  // [post][seat]: the weight of giving the post to the person who now has seat `seat`; null: not allowed
  const weight = seated.map((_, post) =>
    seated.map((person, seat) => (allowed(person, post) ? (hits[person]?.[post] ?? 0) * perHit + (seat === post ? 1 : 0) : null))
  );
  // One excluded seat costs more than all the others can earn. The current seating has none, so the best has none.
  const excluded = 1 + weight.reduce((sum, row) => sum + Math.max(...row.map((w) => w ?? 0)), 0);
  return minCostAssignment(weight.map((row) => row.map((w) => (w === null ? excluded : -w)))).map((seat) => seated[seat]);
}

/**
 * Kuhn-Munkres with potentials, O(n^3): the column given to each row of a square cost matrix so that
 * the total cost is smallest. Whole-number costs, so the comparisons are exact; no randomness, so the
 * same matrix always gives the same answer. Rows and columns are 1-based inside; 0 means "none".
 */
function minCostAssignment(cost: number[][]): number[] {
  const n = cost.length;
  const rowPotential: number[] = Array(n + 1).fill(0);
  const colPotential: number[] = Array(n + 1).fill(0);
  const rowOfCol: number[] = Array(n + 1).fill(0);

  for (let row = 1; row <= n; row++) {
    // grow a tree of tight pairs from `row` until it reaches a free column
    const slack: number[] = Array(n + 1).fill(Infinity);
    const cameFrom: number[] = Array(n + 1).fill(0);
    const inTree: boolean[] = Array(n + 1).fill(false);
    rowOfCol[0] = row;
    let col = 0;
    do {
      inTree[col] = true;
      const treeRow = rowOfCol[col];
      let delta = Infinity;
      let nearest = 0;
      for (let c = 1; c <= n; c++) {
        if (inTree[c]) continue;
        const reduced = cost[treeRow - 1][c - 1] - rowPotential[treeRow] - colPotential[c];
        if (reduced < slack[c]) {
          slack[c] = reduced;
          cameFrom[c] = col;
        }
        if (slack[c] < delta) {
          delta = slack[c];
          nearest = c;
        }
      }
      for (let c = 0; c <= n; c++) {
        if (inTree[c]) {
          rowPotential[rowOfCol[c]] += delta;
          colPotential[c] -= delta;
        } else {
          slack[c] -= delta;
        }
      }
      col = nearest;
    } while (rowOfCol[col] !== 0);
    // shift the matches along the path back to `row`
    while (col !== 0) {
      rowOfCol[col] = rowOfCol[cameFrom[col]];
      col = cameFrom[col];
    }
  }

  const colOfRow: number[] = Array(n).fill(0);
  for (let c = 1; c <= n; c++) colOfRow[rowOfCol[c] - 1] = c - 1;
  return colOfRow;
}
