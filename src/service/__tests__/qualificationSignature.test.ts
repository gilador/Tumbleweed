/**
 * The "solved" mark and qualifications (docs/superpowers/specs/staff-qualifications design G1): a roster
 * with requirements covers them and who holds what they use; a roster without any keeps the
 * version-2 signature it always had.
 */
import { buildOptimizationSignature, normalizeSavedSignature, signatureInputsPart } from "../optimizationSignature";
import type { ShiftState } from "../../stores/shiftStore";
import type { PostRequirement } from "../../models";
import { currentSignature, judgeOpen, solveOpen, teamState } from "../driveSync/__fixtures__/state";
import { switchRosterState } from "../rosterTransitions";

const DRIVER = "q-driver";
const BAR = "q-bar";
const UNUSED = "q-unused";

/** The open roster's (Kitchen: Grill, Bar) post `index` with these requirements (none: the key is absent). */
function need(index: number, requirements: PostRequirement[], rosterId = "ra") {
  return (s: ShiftState): ShiftState => ({
    ...s,
    rosters: s.rosters.map((r) =>
      r.id !== rosterId
        ? r
        : {
            ...r,
            posts: r.posts.map((p, i) => {
              if (i !== index) return p;
              const { requirements: _old, ...rest } = p;
              return requirements.length ? { ...rest, requirements } : rest;
            }),
          }
    ),
  });
}

/** Person `index` holding exactly these qualifications. */
function hold(index: number, ids: string[]) {
  return (s: ShiftState): ShiftState => ({
    ...s,
    userShiftData: s.userShiftData.map((u, i) => {
      if (i !== index) return u;
      const { qualificationIds: _old, ...user } = u.user;
      return { ...u, user: ids.length ? { ...user, qualificationIds: ids } : user };
    }),
  });
}

const apply = (s: ShiftState, ...steps: ((s: ShiftState) => ShiftState)[]) => steps.reduce((acc, f) => f(acc), s);

/** Solved: the Grill requires a driver and prefers a bartender; Alice holds both, Bob drives. */
const solvedWithNeeds = () =>
  solveOpen(
    apply(
      { ...teamState(), qualifications: [{ id: BAR, name: "Bar" }, { id: DRIVER, name: "Driver" }, { id: UNUSED, name: "Unused" }] },
      need(0, [{ qualificationId: BAR, level: "preferred" }, { qualificationId: DRIVER, level: "required" }]),
      hold(0, [BAR, DRIVER]),
      hold(1, [DRIVER])
    )
  );

describe("a roster without requirements", () => {
  // Pinned from the builder before qualifications were added. Users' saved "solved" marks are these
  // strings: do not update it to make the test pass.
  const PINNED_V2 =
    '{"v":2,"staff":[["u1","Alice",["101","111"]],["u2","Bob",["111","111"]],["u3","Carol",["111","110"]]],"posts":[["pa0","Grill"],["pa1","Bar"]],"hours":[["ha0","08:00"],["ha1","12:00"],["ha2","16:00"]],"startTime":"08:00","endTime":"20:00","selectedShiftCount":3,"assignments":[["u1","u2","u3"],["u2","u3","u1"]],"customCellDisplayNames":[]}';

  it("keeps the version-2 signature byte for byte", () => {
    expect(currentSignature(teamState())).toBe(PINNED_V2);
    expect(normalizeSavedSignature(PINNED_V2, "ra")).toBe(PINNED_V2);
  });

  it("so do people's qualifications and the team's list, while no post of it needs any", () => {
    const s = apply({ ...teamState(), qualifications: [{ id: DRIVER, name: "Driver" }] }, hold(0, [DRIVER]));
    expect(currentSignature(s)).toBe(PINNED_V2);
  });

  it("so does another roster's requirement", () => {
    const s = apply(teamState(), hold(0, [DRIVER]), need(0, [{ qualificationId: DRIVER, level: "required" }], "rb"));
    expect(currentSignature(s)).toBe(PINNED_V2);
  });
});

describe("a roster with requirements", () => {
  it("covers each post's requirements and, per person, the ids they use", () => {
    const parsed = JSON.parse(solvedWithNeeds().optimizationSignature!);
    expect(parsed.v).toBe(2);
    expect(parsed.req).toEqual([[[BAR, "preferred"], [DRIVER, "required"]], []]);
    expect(parsed.quals).toEqual([[BAR, DRIVER], [DRIVER], []]);
  });

  it("reads as optimal right after the solve and after a save and load", () => {
    const s = solvedWithNeeds();
    expect(judgeOpen(s)).toBe("optimal");
    expect(judgeOpen(JSON.parse(JSON.stringify(s)))).toBe("optimal");
  });

  it("the order the fields are stored in does not matter", () => {
    const s = solvedWithNeeds();
    const shuffled = apply(
      s,
      need(0, [{ qualificationId: DRIVER, level: "required" }, { qualificationId: BAR, level: "preferred" }]),
      hold(0, [DRIVER, BAR])
    );
    expect(judgeOpen(shuffled)).toBe("optimal");
  });

  const changes: [string, (s: ShiftState) => ShiftState][] = [
    ["a requirement is added to another post", need(1, [{ qualificationId: BAR, level: "required" }])],
    ["a requirement is removed", need(0, [{ qualificationId: DRIVER, level: "required" }])],
    ["every requirement is removed", need(0, [])],
    ["a level changes", need(0, [{ qualificationId: BAR, level: "required" }, { qualificationId: DRIVER, level: "required" }])],
    ["a person is granted a qualification the roster uses", hold(2, [DRIVER])],
    ["a person loses a qualification the roster requires", hold(1, [])],
    ["a person loses a qualification the roster prefers", hold(0, [DRIVER])],
  ];
  it.each(changes)("is marked as changed when %s", (_name, change) => {
    expect(judgeOpen(change(solvedWithNeeds()))).toBe("inputs-changed");
  });

  it("the first requirement of a solved roster marks it as changed", () => {
    expect(judgeOpen(need(0, [{ qualificationId: DRIVER, level: "required" }])(solveOpen(teamState())))).toBe("inputs-changed");
  });

  const nonChanges: [string, (s: ShiftState) => ShiftState][] = [
    ["a person gets a qualification no post of the roster uses", hold(2, [UNUSED])],
    ["it is added beside one the roster uses", hold(1, [DRIVER, UNUSED])],
    ["a qualification is renamed", (s) => ({ ...s, qualifications: s.qualifications!.map((q) => ({ ...q, name: `${q.name} 2` })) })],
    ["the list gets a new entry", (s) => ({ ...s, qualifications: [...s.qualifications!, { id: "q-new", name: "New" }] })],
    ["another roster's post gets a requirement", need(0, [{ qualificationId: UNUSED, level: "required" }], "rb")],
  ];
  it.each(nonChanges)("stays optimal when %s", (_name, change) => {
    expect(judgeOpen(change(solvedWithNeeds()))).toBe("optimal");
  });

  it("a hand edit of the cells still keeps the inputs part", () => {
    const s = solvedWithNeeds();
    const edited = { ...s, rosters: s.rosters.map((r) => (r.id === "ra" ? { ...r, assignments: [[null, "u2", "u3"], r.assignments[1]] } : r)) };
    expect(judgeOpen(edited)).toBe("hand-changed");
    expect(signatureInputsPart(s.optimizationSignature)).toContain('"req"');
  });

  it("the mark survives switching to another roster and back", () => {
    expect(judgeOpen(switchRosterState(switchRosterState(solvedWithNeeds(), "rb"), "ra"))).toBe("optimal");
  });

  it("a signature written by an older build (without the two keys) is not accepted", () => {
    const s = solvedWithNeeds();
    const { req: _r, quals: _q, ...old } = JSON.parse(s.optimizationSignature!);
    expect(judgeOpen({ ...s, optimizationSignature: JSON.stringify(old) })).toBe("inputs-changed");
  });

  it("nor is one saved before signatures had a version (plain JSON of the inputs)", () => {
    const s = solvedWithNeeds();
    const roster = teamState().rosters[0];
    const legacy = JSON.stringify({
      userShiftData: teamState().userShiftData,
      posts: roster.posts,
      hours: roster.hours,
      startTime: roster.startTime,
      endTime: roster.endTime,
      selectedShiftCount: 3,
      assignments: roster.assignments,
      customCellDisplayNames: {},
    });
    expect(judgeOpen({ ...teamState(), optimizationSignature: legacy })).toBe("optimal");
    expect(judgeOpen({ ...s, optimizationSignature: legacy })).toBe("inputs-changed");
  });

  it("does not change the state it reads (Recoil freezes it)", () => {
    const s = solvedWithNeeds();
    const freeze = (v: unknown): void => {
      if (v && typeof v === "object") {
        Object.freeze(v);
        Object.values(v).forEach(freeze);
      }
    };
    freeze(s);
    const roster = s.rosters[0];
    expect(() =>
      buildOptimizationSignature({
        userShiftData: s.userShiftData,
        posts: roster.posts,
        hours: roster.hours,
        startTime: roster.startTime,
        endTime: roster.endTime,
        selectedShiftCount: s.selectedShiftCount,
        assignments: roster.assignments,
        customCellDisplayNames: {},
        rosterId: "ra",
      })
    ).not.toThrow();
  });
});
