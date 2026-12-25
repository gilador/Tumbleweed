/** The hook the qualification screens read and write through, over a real Recoil store. */
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
let mockDemo = false;
jest.mock("../../lib/demoMode", () => ({
  ...jest.requireActual("../../lib/demoMode"),
  get isDemo() {
    return mockDemo;
  },
}));

import { renderToStaticMarkup } from "react-dom/server";
import { trackEvent } from "../../lib/analytics";
import { RecoilRoot, useRecoilCallback } from "recoil";
import { useQualifications } from "../useQualifications";
import { shiftState, type ShiftState } from "../../stores/shiftStore";
import { buildOptimizationSignature } from "../../service/optimizationSignature";
import { BARTENDER, DRIVER, FIRST_AID, LEAD, OTHER_ROSTER, ROSTER, team } from "../../components/qualifications/__fixtures__/team";

function open(state: ShiftState = team()) {
  let hook!: ReturnType<typeof useQualifications>;
  let read!: () => ShiftState;
  function Probe() {
    hook = useQualifications();
    read = useRecoilCallback(({ snapshot }) => () => snapshot.getLoadable(shiftState).valueOrThrow());
    return null;
  }
  renderToStaticMarkup(
    <RecoilRoot initializeState={({ set }) => set(shiftState, state)}>
      <Probe />
    </RecoilRoot>
  );
  return { hook, state: () => read() };
}

const heldBy = (state: ShiftState, userId: string) =>
  state.userShiftData.find((u) => u.user.id === userId)!.user.qualificationIds;
const requirementsOf = (state: ShiftState, postId: string) =>
  state.rosters.flatMap((r) => r.posts).find((p) => p.id === postId)!.requirements;

describe("reading", () => {
  it("names by id; an unknown id gets the unknown text", () => {
    const { hook } = open();
    expect(hook.list.map((q) => q.name)).toEqual(["נהג", "ברמן", "אחראי משמרת", "עזרה ראשונה"]);
    expect(hook.nameOf(LEAD)).toBe("אחראי משמרת");
    expect(hook.nameOf("q-gone")).toBe("unknownQualification");
    expect([hook.isKnown(LEAD), hook.isKnown("q-gone")]).toEqual([true, false]);
  });

  it("orders ids as the list, unknown last; requirements with the required ones first", () => {
    const { hook } = open();
    expect(hook.inOrder([FIRST_AID, "q-gone", BARTENDER, DRIVER])).toEqual([DRIVER, BARTENDER, FIRST_AID, "q-gone"]);
    const ordered = hook.orderRequirements([
      { qualificationId: DRIVER, level: "preferred" },
      { qualificationId: FIRST_AID, level: "required" },
      { qualificationId: BARTENDER, level: "required" },
    ]);
    expect(ordered.map((r) => r.qualificationId)).toEqual([BARTENDER, FIRST_AID, DRIVER]);
  });

  it("counts people, and posts of every roster by level", () => {
    const { hook } = open();
    expect(hook.usageOf(DRIVER)).toEqual({ people: 2, requiredBy: 1, preferredBy: 1 });
    expect(hook.usageOf(LEAD)).toEqual({ people: 1, requiredBy: 0, preferredBy: 0 });
  });

  it("what several people hold, with how many of them", () => {
    const { hook } = open();
    expect(hook.heldBy(["u1", "u3", "u4"])).toEqual([
      { id: DRIVER, count: 2 },
      { id: BARTENDER, count: 1 },
      { id: LEAD, count: 1 },
      { id: FIRST_AID, count: 1 },
    ]);
  });

  it("works for a team without qualifications", () => {
    const { qualifications: _none, ...bare } = team();
    expect(open(bare).hook.list).toEqual([]);
  });
});

describe("changing", () => {
  it("add returns the new id, usable at once, or why the name is refused", () => {
    const { hook, state } = open();
    const added = hook.add("  מלצר ");
    expect(added.error).toBeNull();
    hook.setPeople(["u2", "u4"], added.id!, true);
    expect(state().qualifications!.slice(-1)).toEqual([{ id: added.id, name: "מלצר" }]);
    expect(heldBy(state(), "u4")).toEqual([added.id]);
    const before = state();
    expect(hook.add("נהג")).toEqual({ id: null, error: "duplicate" });
    expect(hook.add(" ")).toEqual({ id: null, error: "empty" });
    expect(hook.add("א".repeat(25))).toEqual({ id: null, error: "tooLong" });
    expect(state()).toBe(before);
  });

  it("add stops at the demo's five, with no name error", () => {
    mockDemo = true;
    try {
      const { hook, state } = open();
      expect(hook.add("מלצר").error).toBeNull();
      expect(hook.add("נהג")).toEqual({ id: null, error: "duplicate" });
      expect(hook.add("טבח")).toEqual({ id: null, error: null });
      expect(state().qualifications).toHaveLength(5);
    } finally {
      mockDemo = false;
    }
  });

  it("rename says what is wrong, or null", () => {
    const { hook, state } = open();
    expect(hook.rename(DRIVER, "ברמן")).toBe("duplicate");
    expect(hook.rename(DRIVER, "נהג משאית")).toBeNull();
    expect(state().qualifications![0]).toEqual({ id: DRIVER, name: "נהג משאית" });
  });

  it("remove clears the list, the people and every roster", () => {
    const { hook, state } = open();
    hook.remove(DRIVER);
    expect(JSON.stringify(state())).not.toContain(DRIVER);
  });

  it("setPeople gives and takes, for one or several", () => {
    const { hook, state } = open();
    hook.setPeople(["u1", "u2"], FIRST_AID, true);
    expect(heldBy(state(), "u2")).toEqual([FIRST_AID, BARTENDER]);
    hook.setPeople(["u2"], BARTENDER, false);
    expect(heldBy(state(), "u2")).toEqual([FIRST_AID]);
  });

  it("setRequirement writes the given roster's post, and null removes", () => {
    const { hook, state } = open();
    hook.setRequirement(OTHER_ROSTER, "p9", DRIVER, "required");
    expect(requirementsOf(state(), "p9")).toEqual([{ qualificationId: DRIVER, level: "required" }]);
    hook.setRequirement(ROSTER, "p2", BARTENDER, null);
    expect(requirementsOf(state(), "p2")).toBeUndefined();
  });
});

describe("analytics", () => {
  const events = () => jest.mocked(trackEvent).mock.calls;
  beforeEach(() => jest.mocked(trackEvent).mockClear());

  it("one event per change, with counts and levels only", () => {
    const { hook } = open();
    const { id } = hook.add("מלצר");
    hook.rename(id!, "מלצר ראשי");
    hook.setPeople(["u1", "u2", "u4"], DRIVER, true); // u1 holds it already
    hook.setPeople(["u1", "u2"], DRIVER, false);
    hook.setRequirement(ROSTER, "p3", LEAD, "required");
    hook.setRequirement(ROSTER, "p3", LEAD, "preferred");
    hook.setRequirement(ROSTER, "p3", LEAD, null);
    hook.remove(BARTENDER);
    expect(events()).toEqual([
      ["qualification-add", { totalAfter: 5 }],
      ["qualification-rename", {}],
      ["qualification-grant", { count: 2 }],
      ["qualification-revoke", { count: 2 }],
      ["post-requirement-set", { level: "required" }],
      ["post-requirement-set", { level: "preferred" }],
      ["post-requirement-set", { level: "none" }],
      ["qualification-delete", { peopleCount: 2, postCount: 1 }],
    ]);
    expect(JSON.stringify(events())).not.toMatch(/[א-ת]/);
  });

  it("nothing when nothing changed", () => {
    const { hook } = open();
    hook.add("נהג");
    hook.rename(DRIVER, "ברמן");
    hook.rename(DRIVER, "נהג");
    hook.setPeople(["u1"], DRIVER, true);
    hook.setPeople(["u4"], DRIVER, false);
    hook.setRequirement(ROSTER, "p2", BARTENDER, "required");
    hook.remove("q-gone");
    expect(events()).toEqual([]);
  });
});

describe("the solved mark", () => {
  const signature = (state: ShiftState) => {
    const { posts, hours, startTime, endTime, assignments } = state.rosters[0];
    const { userShiftData, selectedShiftCount } = state;
    return buildOptimizationSignature({
      userShiftData, posts, hours, startTime, endTime, assignments, selectedShiftCount, customCellDisplayNames: {}, rosterId: ROSTER,
    });
  };

  it("the actions change it without marking anything themselves; a rename does not", () => {
    const { hook, state } = open();
    const solved = signature(state());
    hook.rename(DRIVER, "נהגת");
    expect(signature(state())).toBe(solved);
    hook.setPeople(["u4"], DRIVER, true);
    const granted = signature(state());
    expect(granted).not.toBe(solved);
    hook.setRequirement(ROSTER, "p3", LEAD, "preferred");
    expect(signature(state())).not.toBe(granted);
  });
});
