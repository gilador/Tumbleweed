/**
 * Parser gaps the chat panel needs, run against the app's own 7-day seed roster
 * (shifts start 06:00 / 14:00 / 22:00 → morning / afternoon / night).
 */
import { resolveCommand } from "../command";
import { englishPack } from "../lang/en";
import { viewOf } from "../../chat/storeView";
import { SUNDAY_NOON, seedState7d } from "../../chat/__fixtures__/state";

describe("chat panel parser gaps", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  const run = (t: string, today = 0) => resolveCommand(t, viewOf(seedState7d(), SUNDAY_NOON).gaz, englishPack, { today });

  // the parser's convention for an implied day is the symbolic "today" (as for "tonight"), not a weekday name
  it("this afternoon means today", () => {
    const r = run("put Eve on the gate this afternoon");
    expect(r.outcome.type).toBe("proceed");
    expect(r.ops[0]).toMatchObject({ type: "assign", person: "Eve", day: "today", slotId: "slot@14:00" });
  });

  it("this morning means today", () => {
    expect(run("put Eve on the gate this morning").ops[0]).toMatchObject({ type: "assign", day: "today", slotId: "slot@06:00" });
  });

  it("a post rule keeps the day it was given", () => {
    const r = run("Noa can't do kitchen on Fridays");
    expect(r.ops[0]).toMatchObject({ type: "constraint", kind: "post_deny", day: "friday" });
  });

  it("a post rule with no day has no day", () => {
    expect(run("Noa can't do kitchen").ops[0].day ?? null).toBeNull();
  });

  it.each(["put Noa on gate sunday at 14:00", "put Noa on gate sunday 14:00"])("%s names the 14:00 shift", (t) => {
    expect(run(t).ops[0]).toMatchObject({ type: "assign", slotId: "slot@14:00", day: "sunday" });
  });
});
