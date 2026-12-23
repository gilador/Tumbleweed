/**
 * What the re-seating adds to a day on the heavy roster (20 posts, 58 staff, 20 shifts a day, a
 * week), on the main thread: from the moment a day's solve answers until the day is reported, with
 * the rules check. The solves are scripted (a valid seating at once), so only the app's own work is
 * measured. PREFERRED_TIMING=1 prints the numbers.
 */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../lib/waitForPaint", () => ({ waitForPaint: jest.fn(() => Promise.resolve()) }));
jest.mock("../shiftSolverClient", () => ({ solveInWorker: jest.fn() }));

import { eligibility } from "../qualifications";
import { rosterRuleViolations } from "../rosterRules";
import { optimizeAllRosters, type RosterInput } from "../shiftOptimizedService";
import { solveInWorker } from "../shiftSolverClient";
import type { UserShiftData } from "../../models";

const POSTS = 20;
const PEOPLE = 58;
const PER_DAY = 20;
const SHIFTS = PER_DAY * 7;
const QUALIFICATIONS = 6;

/** `preferences` per post; everyone holds two of the six qualifications and is available everywhere. */
function heavy(preferences: number): RosterInput {
  const posts = Array.from({ length: POSTS }, (_, p) => ({
    id: `p${p}`,
    value: `עמדה ${p}`,
    ...(preferences > 0
      ? { requirements: Array.from({ length: preferences }, (_, i) => ({ qualificationId: `q${(p + i) % QUALIFICATIONS}`, level: "preferred" as const })) }
      : {}),
  }));
  const hours = Array.from({ length: SHIFTS }, (_, h) => ({
    id: `h${h}`,
    value: `${Math.floor(h / PER_DAY)}·${String(h % PER_DAY).padStart(2, "0")}:00`,
  }));
  const userData: UserShiftData[] = Array.from({ length: PEOPLE }, (_, u) => ({
    user: { id: `u${u}`, name: `U${u}`, qualificationIds: [`q${u % QUALIFICATIONS}`, `q${(u * 5 + 1) % QUALIFICATIONS}`] },
    constraints: posts.map((p) => hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true }))),
    totalAssignments: 0,
  }));
  return { rosterId: "r", userData, posts, hours };
}

/** Milliseconds from each part's answer to its report, and the week. `fallback`: the days fail, so the one part is the whole week. */
async function timeDays(input: RosterInput, fallback = false): Promise<{ days: number[]; result: boolean[][][] }> {
  let shift = 0;
  let answeredAt = 0;
  const days: number[] = [];
  (solveInWorker as jest.Mock).mockImplementation(async (part: UserShiftData[]) => {
    if (fallback && part[0].constraints[0].length < SHIFTS) return { result: { result: [], isOptim: false } };
    const first = shift;
    shift += part[0].constraints[0].length;
    // 20 new people every shift, in turn: a person rests at least one shift between two
    const result = Array.from({ length: POSTS }, (_, p) =>
      Array.from({ length: shift - first }, (_, h) => part.map((_, u) => ((first + h) * POSTS + p) % PEOPLE === u))
    );
    answeredAt = performance.now();
    return { result: { result, isOptim: true } };
  });
  const run = await optimizeAllRosters([input], { onDaysSolved: () => days.push(performance.now() - answeredAt) });
  return { days, result: run.results.get("r")!.result };
}

it.each([1, 3])("heavy roster, %i preferences on every post: a day's re-seating is quick", async (preferences) => {
  const plain = await timeDays(heavy(0));
  const input = heavy(preferences);
  const { days, result } = await timeDays(input);
  const whole = await timeDays(input, true);

  if (process.env.PREFERRED_TIMING) {
    const show = (list: number[]) => list.map((ms) => ms.toFixed(2)).join(" ");
    process.stdout.write(`preferences ${preferences}: with ${show(days)} | without ${show(plain.days)} (ms per day) | whole week at once ${show(whole.days)}\n`);
  }
  expect(days).toHaveLength(7);
  expect(whole.days).toHaveLength(1);
  expect(whole.result).toEqual(result);
  expect(result).not.toEqual(plain.result);
  expect(rosterRuleViolations(input.userData, result, eligibility(input.userData, input.posts))).toEqual([]);
  // a few milliseconds in practice; the wide margin is for a busy test machine
  expect(Math.max(...days)).toBeLessThan(500);
});
