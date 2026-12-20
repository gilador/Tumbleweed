jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../highsLoader", () => ({ getHighs: jest.fn(), resetHighs: jest.fn() }));

import { autoAssignRoster, type Optimizer } from "../autoAssign";
import type { OptimizedShiftResult } from "../shiftOptimizedService";
import { roster24 } from "../../chat/model/__fixtures__/session-helpers";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

const optimizer =
  (result: Partial<OptimizedShiftResult> | null): Optimizer =>
  async (inputs) => ({
    results: new Map(result ? [[inputs[0].rosterId, { result: [], isOptim: true, ...result } as OptimizedShiftResult]] : []),
    allOptimal: !!result?.isOptim,
    durationMs: 1,
  });

describe("autoAssignRoster (the optimise button's run, for one roster)", () => {
  const state = roster24(); // 3 posts x 3 shifts, 6 staff
  const rosterId = state.rosters[0].id;

  it("maps the solver's result (post x shift x user) to user ids", async () => {
    // user index 1 (Daniel) on post 0 shift 2
    const result = [0, 1, 2].map((p) => [0, 1, 2].map((h) => state.userShiftData.map((_, u) => p === 0 && h === 2 && u === 1)));
    expect(await autoAssignRoster(state, rosterId, optimizer({ isOptim: true, result }))).toEqual({
      ok: true,
      assignments: [
        [null, null, "u_daniel"],
        [null, null, null],
        [null, null, null],
      ],
    });
  });

  it("the button's guard: too few staff to cover the roster", async () => {
    const few = { ...state, userShiftData: state.userShiftData.slice(0, 1) };
    // the roster's own 3 shifts need two crews of 3: 6 people, 1 present
    expect(await autoAssignRoster(few, rosterId, optimizer(null))).toEqual({ ok: false, reason: "needs_staff", count: 5 });
  });

  it("the solver's failures", async () => {
    expect(await autoAssignRoster(state, rosterId, optimizer({ isOptim: false, errorCode: "engine-unavailable" }))).toEqual({ ok: false, reason: "engine_unavailable" });
    expect(
      await autoAssignRoster(state, rosterId, optimizer({ isOptim: false, infeasiblePositions: [{ shift: 0, time_slot: 0, postID: "p", hourID: "h", description: "gate 06:00" }] })),
    ).toEqual({ ok: false, reason: "infeasible", slots: ["gate 06:00"] });
    expect(await autoAssignRoster(state, rosterId, optimizer({ isOptim: true, result: [] }))).toEqual({ ok: false, reason: "infeasible", slots: [] });
    expect(await autoAssignRoster(state, rosterId, async () => Promise.reject(new Error("boom")))).toEqual({ ok: false, reason: "error" });
  });
});
