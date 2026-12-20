/**
 * The last shift of the day ends at the roster's closing time. Seen in the app: an 08:00-18:00 roster cut in four
 * shifts of 2.5 hours answered "who does the most shifts" with "2 shifts (19 hours)": the snapshot carried no closing
 * time, so the planner ran the 15:30 shift to the next day's 08:00 (16.5 hours). The snapshot now says `close`, and
 * the planner (run here as the browser runs it, Pyodide) counts 2.5 hours for it.
 */
import { spawnSync } from "child_process";
import { join } from "path";
import { createEmptyRoster } from "../../../models";
import { generateDynamicHours, getDefaultConstraints } from "../../../service/shiftManagerUtils";
import { initialLoadState, type ShiftState } from "../../../stores/shiftStore";
import { SUNDAY_NOON } from "../../__fixtures__/state";
import type { PlannerResponse, WorkloadAnswer } from "../contractTypes";
import { fixtureFromStore } from "../fixtureFromStore";
import { replyFromResponse } from "../replyFromResponse";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

const PEOPLE = ["Olivia", "Noah", "Leo", "Mia", "Jack", "Emma", "Liam", "Ava"];

/** 08:00-18:00, four shifts a day (08:00, 10:30, 13:00, 15:30), three posts, eight staff. */
function dayRoster(assign: [person: string, post: number, time: string][]): ShiftState {
  const roster = createEmptyRoster("day", "roster-day");
  roster.startTime = "08:00";
  roster.endTime = "18:00";
  roster.hours = generateDynamicHours("08:00", "18:00", 3, PEOPLE.length, 4);
  roster.posts = [0, 1, 2].map((i) => ({ id: `post_${i}`, value: `Post ${i + 1}` }));
  roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
  for (const [person, post, time] of assign) {
    const h = roster.hours.findIndex((x) => x.value.endsWith(time));
    if (h < 0) throw new Error(`no hour ${time}`);
    roster.assignments[post][h] = `u_${person.toLowerCase()}`;
  }
  const userShiftData = PEOPLE.map((name) => ({
    user: { id: `u_${name.toLowerCase()}`, name },
    constraints: getDefaultConstraints(roster.posts, roster.hours),
    totalAssignments: 0,
  }));
  return { ...initialLoadState, rosters: [roster], activeRosterId: roster.id, userShiftData, hasInitialized: true, selectedShiftCount: 4 };
}

function runPlanner(calls: { fixture: unknown; forms: unknown }[]): PlannerResponse[] {
  const script = join(__dirname, "..", "..", "..", "..", "scripts", "planner-pyodide-node.mjs");
  const out = spawnSync(process.execPath, [script], { input: JSON.stringify(calls), encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 120_000 });
  if (out.status !== 0) throw new Error(`planner-pyodide-node.mjs failed: ${out.stderr || out.error}`);
  return (JSON.parse(out.stdout) as ({ ok: true; result: PlannerResponse } | { ok: false; error: string })[]).map((r) => {
    if (!r.ok) throw new Error(r.error);
    return r.result;
  });
}

describe("workload hours on a roster that closes (08:00-18:00, four shifts of 2.5 hours)", () => {
  it("the 15:30 shift counts 2.5 hours, so two shifts are 5 hours", () => {
    const state = dayRoster([
      ["Olivia", 0, "10:30"],
      ["Olivia", 1, "15:30"],
      ["Noah", 0, "08:00"],
      ["Noah", 1, "10:30"],
      ["Leo", 2, "15:30"],
      ["Mia", 2, "13:00"],
      ["Jack", 0, "13:00"],
      ["Emma", 1, "08:00"],
      ["Liam", 2, "08:00"],
      ["Ava", 2, "10:30"],
    ]);
    const { fixture, maps } = fixtureFromStore(state, SUNDAY_NOON);
    expect(fixture.close).toBe("18:00");
    expect(fixture.shifts.map((s) => s.start)).toEqual(["08:00", "10:30", "13:00", "15:30"]);

    const forms = { forms: [{ form: "query", kind: "workload", rank: "both" }] };
    const [response] = runPlanner([{ fixture, forms }]);
    expect(response.kind).toBe("answer");
    const answer = (response as Extract<PlannerResponse, { kind: "answer" }>).answers[0] as unknown as WorkloadAnswer;
    expect(answer.rows.map((r) => [r.person, r.shifts, r.hours, r.end])).toEqual([
      ["u_olivia", 2, 5, "most"],
      ["u_noah", 2, 5, "most"],
      ["u_leo", 1, 2.5, "fewest"],
      ["u_mia", 1, 2.5, "fewest"],
      ["u_jack", 1, 2.5, "fewest"],
      ["u_emma", 1, 2.5, "fewest"],
      ["u_liam", 1, 2.5, "fewest"],
      ["u_ava", 1, 2.5, "fewest"],
    ]);

    const reply = replyFromResponse(response, { state, fixture, maps, newId: () => "id", sourceText: "who does the most shifts and who the fewest?" });
    expect(reply.replies).toEqual([
      { type: "answer", text: "Most: Olivia and Noah, 2 shifts (5 h). Fewest: Leo, Mia, Jack, Emma, Liam and Ava, 1 shift (2 h 30 min)." },
    ]);
  }, 130_000);
});
