/** A missing required qualification disables "find a schedule", by the same value that stops the solver. */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("react-i18next", () => {
  const { heText } = require("../../components/qualifications/__fixtures__/mount");
  return { useTranslation: () => ({ t: heText }) };
});
jest.mock("../../service/findScheduleRun", () => ({ runFindSchedule: jest.fn(async () => {}) }));

import { renderToStaticMarkup } from "react-dom/server";
import { RecoilRoot, useRecoilCallback } from "recoil";
import type { RequirementLevel } from "../../models";
import { useShiftOptimization } from "../useShiftOptimization";
import { useQualificationGap } from "../useQualificationGap";
import { teamState } from "../../service/driveSync/__fixtures__/state";
import { runFindSchedule } from "../../service/findScheduleRun";
import { requirementShortfall, setPeopleQualification, setPostRequirement } from "../../service/qualifications";
import { getActiveRosterFromState, shiftState, type ShiftState } from "../../stores/shiftStore";

const DRIVER = "q-driver";
const LINE = "חסרים בעלי הסמכה ״\u2068נהג\u2069״: 1";
const TOAST = "אי אפשר לאייש את כל המשמרות. חסרים בעלי הסמכה ״\u2068נהג\u2069״: 1";

/** Roster B open: one post at `level`, `shifts` shifts, three people, `drivers` of them qualified. */
function desk({ level = "required", drivers = 1, shifts = 4, weekly = false }: { level?: RequirementLevel | null; drivers?: number; shifts?: number; weekly?: boolean } = {}): ShiftState {
  let s: ShiftState = { ...teamState(), activeRosterId: "rb", qualifications: [{ id: DRIVER, name: "נהג" }] };
  s = {
    ...s,
    rosters: s.rosters.map((r) =>
      r.id !== "rb" ? r : {
        ...r,
        hours: weekly
          ? Array.from({ length: 7 }, (_, d) => ({ id: `d${d}-h0`, value: `${d}-07:00` }))
          : r.hours.slice(0, shifts),
        assignments: [Array.from({ length: weekly ? 7 : shifts }, () => null)],
        scheduleMode: weekly ? ("7d" as const) : r.scheduleMode,
      }
    ),
  };
  s = setPeopleQualification(s, ["u1", "u2", "u3"].slice(0, drivers), DRIVER, true);
  return setPostRequirement(s, "rb", "pb0", DRIVER, level);
}

function open(state: ShiftState, isEditing = false) {
  const show = { success: jest.fn(), error: jest.fn(), info: jest.fn() };
  let hook!: ReturnType<typeof useShiftOptimization>;
  let gap!: ReturnType<typeof useQualificationGap>;
  let read!: () => ShiftState;
  function Probe() {
    hook = useShiftOptimization(isEditing, show.success, show.error, show.info);
    gap = useQualificationGap();
    read = useRecoilCallback(({ snapshot }) => () => snapshot.getLoadable(shiftState).valueOrThrow());
    return null;
  }
  renderToStaticMarkup(
    <RecoilRoot initializeState={({ set }) => set(shiftState, state)}>
      <Probe />
    </RecoilRoot>
  );
  return { hook, gap, show, state: () => read() };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("disabled exactly when the solver's guard finds a missing qualification", () => {
  const cases: [string, ShiftState, boolean][] = [
    ["one driver for shifts in a row", desk(), true],
    ["no driver for one shift", desk({ drivers: 0, shifts: 1 }), true],
    ["one driver for one shift", desk({ shifts: 1 }), false],
    ["two drivers", desk({ drivers: 2 }), false],
    ["only preferred", desk({ drivers: 0, level: "preferred" }), false],
    ["no requirement", desk({ drivers: 0, level: null }), false],
    ["weekly, one shift a day, one driver", desk({ weekly: true }), true],
    ["weekly, two drivers", desk({ weekly: true, drivers: 2 }), false],
    ["the missing qualification is in another roster", { ...desk(), activeRosterId: "ra" }, false],
  ];

  it.each(cases)("%s", (_, state, disabled) => {
    const { hook, gap } = open(state);
    const { posts, hours } = getActiveRosterFromState(state);
    expect(requirementShortfall(posts, state.userShiftData, hours.length) !== null).toBe(disabled);
    expect(hook.isOptimizeDisabled).toBe(disabled);
    expect(hook.isAlreadyOptimized).toBe(false);
    // the banner says the same thing for the roster's own shifts
    const said = gap.gapFor(hours.length);
    expect(said !== null).toBe(disabled);
    if (said) expect(hook.optimizeButtonTitle).toBe(said.text);
  });

  it("too few people in all (no qualification involved): still ready, and the click explains", async () => {
    const state = desk({ level: null });
    const { hook, show } = open({ ...state, userShiftData: state.userShiftData.slice(0, 1) });
    expect(hook.isOptimizeDisabled).toBe(false);
    await hook.handleOptimize();
    expect(show.error).toHaveBeenCalledWith("אין מספיק אנשי צוות לכיסוי כל המשמרות. חסרים אנשי צוות: 1");
    expect(runFindSchedule).not.toHaveBeenCalled();
  });
});

describe("the title and a call while disabled", () => {
  it("the title names what is missing, and which posts when no single qualification explains it", () => {
    expect(open(desk()).hook.optimizeButtonTitle).toBe(LINE);

    // two people hold both, one nothing; each post needs a different one: enough holders of each, not enough people
    const AID = "q-aid";
    let s = desk({ drivers: 2, shifts: 2 });
    s = { ...s, qualifications: [...s.qualifications!, { id: AID, name: "עזרה ראשונה" }] };
    s = { ...s, rosters: s.rosters.map((r) => (r.id === "rb" ? { ...r, posts: [{ ...r.posts[0], value: "משלוחים" }, { id: "pb1", value: "מרפאה" }] } : r)) };
    s = setPostRequirement(setPeopleQualification(s, ["u1", "u2"], AID, true), "rb", "pb1", AID, "required");
    const { hook } = open(s);
    expect(hook.isOptimizeDisabled).toBe(true);
    expect(hook.optimizeButtonTitle).toBe("אין מספיק אנשי צוות מוסמכים לעמדות: \u2068משלוחים, מרפאה\u2069. חסרים: 2");
  });

  it("handleOptimize reports the missing qualification, not 'already optimised', and never solves", async () => {
    const { hook, show, state } = open(desk());
    await hook.handleOptimize();
    expect(show.error.mock.calls).toEqual([[TOAST]]);
    expect(show.info).not.toHaveBeenCalled();
    expect(runFindSchedule).not.toHaveBeenCalled();
    expect(state().optimizationFailed).toBe(true);
  });

  it("covered: handleOptimize solves", async () => {
    const { hook, show } = open(desk({ drivers: 2 }));
    await hook.handleOptimize();
    expect(runFindSchedule).toHaveBeenCalledTimes(1);
    expect(show.error).not.toHaveBeenCalled();
  });

  it("edit mode keeps its own title and answer", async () => {
    const { hook, show } = open(desk(), true);
    expect(hook.optimizeButtonTitle).toBe("לא ניתן לבצע אופטימיזציה: במצב עריכה.");
    await hook.handleOptimize();
    expect(show.info).toHaveBeenCalledTimes(1);
    expect(show.error).not.toHaveBeenCalled();
  });
});
