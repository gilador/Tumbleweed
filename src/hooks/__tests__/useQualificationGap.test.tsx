/** The missing qualifications beside the shift levels: shown, and never a reason to re-cut the shifts. */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => `${key}|${o?.name ?? ""}|${o?.count ?? ""}` }),
}));

import { readFileSync } from "fs";
import { resolve } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import { RecoilRoot } from "recoil";
import { useLevels, type UseLevelsResult, pickSelectedLevel, shouldAutoApplyLevel } from "../useLevels";
import { useQualificationGap } from "../useQualificationGap";
import { computeLevels } from "../../service/shiftLevels";
import { setPostRequirement } from "../../service/qualifications";
import { teamState } from "../../service/driveSync/__fixtures__/state";
import { shiftState, type ShiftState } from "../../stores/shiftStore";

const DRIVER = "q-driver";

/** Roster B: one post, 4 shifts, three people; `required`: its post needs a driver, and one person is. */
function deskState(required: boolean, weekly = false): ShiftState {
  const s: ShiftState = {
    ...teamState(),
    activeRosterId: "rb",
    selectedShiftCount: 4,
    qualifications: [{ id: DRIVER, name: "נהג" }],
  };
  s.userShiftData = s.userShiftData.map((u, i) => (i === 0 ? { ...u, user: { ...u.user, qualificationIds: [DRIVER] } } : u));
  if (weekly) s.rosters = s.rosters.map((r) => (r.id === "rb" ? { ...r, scheduleMode: "7d" as const } : r));
  return required ? setPostRequirement(s, "rb", s.rosters[1].posts[0].id, DRIVER, "required") : s;
}

function read(state: ShiftState) {
  let out: { levels: UseLevelsResult; gap: ReturnType<typeof useQualificationGap> } | null = null;
  function Probe() {
    out = { levels: useLevels(), gap: useQualificationGap() };
    return null;
  }
  renderToStaticMarkup(
    <RecoilRoot initializeState={({ set }) => set(shiftState, state)}>
      <Probe />
    </RecoilRoot>
  );
  return out!;
}

describe("useQualificationGap", () => {
  it("one driver covers a single shift, not two in a row", () => {
    const { gap, levels } = read(deskState(true));
    expect(gap.gapFor(1)).toBeNull();
    expect(gap.gapFor(4)).toEqual({ missing: 1, text: "needQualified|\u2068נהג\u2069|1" });
    expect(levels.levels.map((l) => gap.levelGap(l) !== null)).toEqual(levels.levels.map((l) => l.shifts > 1));
  });

  it("a weekly roster's single daily shift repeats over the week", () => {
    const { gap, levels } = read(deskState(true, true));
    expect(levels.levels[0].shifts).toBe(1);
    expect(gap.levelGap(levels.levels[0])).not.toBeNull();
  });

  it("nothing to say without requirements", () => {
    const { gap, levels } = read(deskState(false));
    expect(gap.shortfalls).toEqual({ one: null, more: null });
    expect(levels.levels.every((l) => gap.levelGap(l) === null)).toBe(true);
  });
});

describe("a missing qualification never re-cuts the shifts", () => {
  it("levels, the selected one and the current one are the same with and without it", () => {
    const pick = ({ levels, selectedLevel, currentLevel }: UseLevelsResult) => ({ levels, selectedLevel, currentLevel });
    const without = pick(read(deskState(false)).levels);
    const missing = read(deskState(true));
    expect(missing.gap.levelGap(missing.levels.currentLevel!)).not.toBeNull(); // really short
    expect(pick(missing.levels)).toEqual(without);
    expect(without.currentLevel).toMatchObject({ shifts: 4, feasible: true });
  });

  it("the automatic re-cut has nothing to apply on an empty, unsolved roster", () => {
    const { levels } = read(deskState(true));
    expect(shouldAutoApplyLevel(levels.selectedLevel, levels.posts, levels.staff, 4, null, "24h")).toBe(false);
    // the same gate does re-cut when there are too few people for those shifts
    const onePerson = pickSelectedLevel(computeLevels(levels.opHours, 1, 1), 4);
    expect(shouldAutoApplyLevel(onePerson, 1, 1, 4, null, "24h")).toBe(true);
  });

  it("useLevels does not know about qualifications", () => {
    const src = readFileSync(resolve(__dirname, "../useLevels.ts"), "utf-8");
    expect(src).not.toMatch(/qualif|shortfall|requirement/i);
  });
});
