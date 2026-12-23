/** Staff qualifications (qualifications.ts): the operations, the canonical form, eligibility and the solver's mask. */
import {
  addQualification,
  eligibility,
  isEligible,
  qualificationNameError,
  removeQualification,
  renameQualification,
  setPeopleQualification,
  setPostRequirement,
  solverStaff,
} from "../qualifications";
import { rosterRuleViolations } from "../rosterRules";
import type { Constraint, Post, RosterState, UserShiftData } from "../../models";
import { createEmptyRoster } from "../../models";
import type { ShiftState } from "../../stores/shiftStore";

const HOURS = [
  { id: "h0", value: "08:00" },
  { id: "h1", value: "16:00" },
];

const grid = (posts: Post[], availability = true): Constraint[][] =>
  posts.map((p) => HOURS.map((h) => ({ postID: p.id, hourID: h.id, availability })));

function rosterOf(id: string, posts: Post[], cachedStaff?: UserShiftData[]): RosterState {
  return {
    ...createEmptyRoster(id, id),
    posts,
    hours: HOURS,
    cachedWeeklyState: cachedStaff ? { hours: HOURS, assignments: [], userShiftData: cachedStaff, startDate: "2026-01-01" } : null,
  };
}

function person(id: string, name: string, rosters: RosterState[], qualificationIds?: string[]): UserShiftData {
  const constraintsByRoster = Object.fromEntries(rosters.map((r) => [r.id, grid(r.posts)]));
  return {
    user: { id, name, ...(qualificationIds ? { qualificationIds } : {}) },
    constraints: constraintsByRoster[rosters[0].id],
    constraintsByRoster,
    totalAssignments: 0,
  };
}

const posts = (prefix: string): Post[] => [
  { id: `${prefix}-bar`, value: "בר" },
  { id: `${prefix}-floor`, value: "רצפה" },
];

/** Two rosters, three people, the qualifications נהג (q-b) and ברמן (q-a). */
function start(): ShiftState {
  const rosters = [rosterOf("r1", posts("r1")), rosterOf("r2", posts("r2"))];
  return {
    rosters,
    activeRosterId: "r1",
    userShiftData: [person("u1", "דנה", rosters), person("u2", "יוסי", rosters), person("u3", "מאיה", rosters)],
    qualifications: [
      { id: "q-b", name: "נהג" },
      { id: "q-a", name: "Barman" },
    ],
    hasInitialized: true,
    selectedShiftCount: null,
    syncStatus: "idle",
  };
}

/** Any write to the state (at any depth) throws. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

const plain = () => {
  const state = start();
  delete state.qualifications;
  return deepFreeze(state);
};
const base = () => deepFreeze(start());

describe("names", () => {
  it("empty, too long, duplicate ignoring case and spaces", () => {
    const s = base();
    expect(qualificationNameError(s, "   ")).toBe("empty");
    expect(qualificationNameError(s, "א".repeat(24))).toBeNull();
    expect(qualificationNameError(s, ` ${"א".repeat(24)} `)).toBeNull();
    expect(qualificationNameError(s, "א".repeat(25))).toBe("tooLong");
    expect(qualificationNameError(s, " bARMAN ")).toBe("duplicate");
    expect(qualificationNameError(s, "barman", "q-a")).toBeNull();
    expect(qualificationNameError(s, "barman", "q-b")).toBe("duplicate");
    expect(qualificationNameError(plain(), "נהג")).toBeNull();
  });
});

describe("addQualification", () => {
  it("adds a trimmed name with a new id, at the end of the list", () => {
    const s = base();
    const { state, id } = addQualification(s, "  אחראי משמרת ");
    expect(id).toMatch(/^q-[0-9a-z]{8}$/);
    expect(state.qualifications).toEqual([...s.qualifications!, { id, name: "אחראי משמרת" }]);
    expect(state.userShiftData).toBe(s.userShiftData);
    expect(state.syncStatus).toBe("idle"); // works on the full state
  });

  it("creates the list when there is none", () => {
    const { state, id } = addQualification(plain(), "נהג");
    expect(state.qualifications).toEqual([{ id, name: "נהג" }]);
  });

  it.each(["", "  ", "נהג", "BARMAN", "x".repeat(25)])("refuses %p: the same state and no id", (name) => {
    const s = base();
    const out = addQualification(s, name);
    expect(out.id).toBeNull();
    expect(out.state).toBe(s);
  });
});

describe("renameQualification", () => {
  it("changes the name only", () => {
    const s = base();
    const next = renameQualification(s, "q-a", " ברמן ");
    expect(next.qualifications).toEqual([
      { id: "q-b", name: "נהג" },
      { id: "q-a", name: "ברמן" },
    ]);
    expect(next.rosters).toBe(s.rosters);
    expect(renameQualification(s, "q-a", "BARMAN").qualifications![1].name).toBe("BARMAN");
  });

  it("invalid, unchanged or unknown: the same state", () => {
    const s = base();
    for (const name of ["", "נהג", "x".repeat(25), " Barman "]) expect(renameQualification(s, "q-a", name)).toBe(s);
    expect(renameQualification(s, "q-zzz", "חדש")).toBe(s);
    const none = plain();
    expect(renameQualification(none, "q-a", "חדש")).toBe(none);
  });
});

describe("setPeopleQualification", () => {
  it("grants to several people, sorted and without repeats; others keep their object", () => {
    const s = base();
    let next = setPeopleQualification(s, ["u1", "u2"], "q-b", true);
    next = setPeopleQualification(next, ["u1"], "q-a", true);
    expect(next.userShiftData.map((u) => u.user.qualificationIds)).toEqual([["q-a", "q-b"], ["q-b"], undefined]);
    expect(next.userShiftData[2]).toBe(s.userShiftData[2]);
    // u1 already holds it: only u3 changes
    const more = setPeopleQualification(next, ["u1", "u3"], "q-b", true);
    expect(more.userShiftData[0]).toBe(next.userShiftData[0]);
    expect(more.userShiftData[2].user.qualificationIds).toEqual(["q-b"]);
  });

  it("removing the last one removes the field: the state serialises as before", () => {
    const s = base();
    const back = setPeopleQualification(setPeopleQualification(s, ["u1"], "q-a", true), ["u1"], "q-a", false);
    expect("qualificationIds" in back.userShiftData[0].user).toBe(false);
    expect(JSON.stringify(back)).toBe(JSON.stringify(s));
  });

  it("nothing to change, or an id not in the list: the same state", () => {
    const s = deepFreeze(setPeopleQualification(base(), ["u1"], "q-a", true));
    expect(setPeopleQualification(s, ["u1"], "q-a", true)).toBe(s);
    expect(setPeopleQualification(s, ["u2"], "q-a", false)).toBe(s);
    expect(setPeopleQualification(s, ["nobody"], "q-a", true)).toBe(s);
    expect(setPeopleQualification(s, [], "q-a", true)).toBe(s);
    expect(setPeopleQualification(s, ["u1"], "q-unknown", true)).toBe(s);
  });

  it("writes canonical ids over a list that was not", () => {
    const s = start();
    s.userShiftData[0].user.qualificationIds = ["q-b", "q-b"];
    expect(setPeopleQualification(s, ["u1"], "q-a", true).userShiftData[0].user.qualificationIds).toEqual(["q-a", "q-b"]);
  });
});

describe("setPostRequirement", () => {
  it("sets a level, one entry per qualification, sorted; only that roster changes", () => {
    const s = base();
    let next = setPostRequirement(s, "r1", "r1-bar", "q-b", "required");
    next = setPostRequirement(next, "r1", "r1-bar", "q-a", "preferred");
    next = setPostRequirement(next, "r1", "r1-bar", "q-b", "preferred");
    expect(next.rosters[0].posts[0].requirements).toEqual([
      { qualificationId: "q-a", level: "preferred" },
      { qualificationId: "q-b", level: "preferred" },
    ]);
    expect(next.rosters[0].posts[1]).toBe(s.rosters[0].posts[1]);
    expect(next.rosters[1]).toBe(s.rosters[1]);
  });

  it("removing the last one removes the field: the state serialises as before", () => {
    const s = base();
    const back = setPostRequirement(setPostRequirement(s, "r1", "r1-bar", "q-a", "required"), "r1", "r1-bar", "q-a", null);
    expect("requirements" in back.rosters[0].posts[0]).toBe(false);
    expect(JSON.stringify(back)).toBe(JSON.stringify(s));
  });

  it("nothing to change, or an unknown roster, post or qualification: the same state", () => {
    const s = deepFreeze(setPostRequirement(base(), "r1", "r1-bar", "q-a", "required"));
    expect(setPostRequirement(s, "r1", "r1-bar", "q-a", "required")).toBe(s);
    expect(setPostRequirement(s, "r1", "r1-floor", "q-a", null)).toBe(s);
    expect(setPostRequirement(s, "r9", "r1-bar", "q-b", "required")).toBe(s);
    expect(setPostRequirement(s, "r1", "nope", "q-b", "required")).toBe(s);
    expect(setPostRequirement(s, "r1", "r1-bar", "q-unknown", "required")).toBe(s);
  });
});

describe("removeQualification", () => {
  /** q-a on people, on posts of both rosters, and on the staff cached in both; q-b beside it here and there. */
  function referenced(): ShiftState {
    const need = (id: string, level: "required" | "preferred") => ({ qualificationId: id, level });
    const r1 = posts("r1");
    const r2 = posts("r2");
    r1[0].requirements = [need("q-a", "required"), need("q-b", "preferred")];
    r2[1].requirements = [need("q-a", "preferred")];
    const rosters = [rosterOf("r1", r1), rosterOf("r2", r2)];
    const staff = () => [person("u1", "דנה", rosters, ["q-a", "q-b"]), person("u2", "יוסי", rosters, ["q-a"]), person("u3", "מאיה", rosters)];
    return deepFreeze({
      ...start(),
      rosters: [rosterOf("r1", r1, staff()), rosterOf("r2", r2, staff())],
      userShiftData: staff(),
    });
  }

  it("clears the list, people, posts of every roster and every cached week in one update", () => {
    const s = referenced();
    const next = removeQualification(s, "q-a");
    expect(JSON.stringify(next)).not.toContain("q-a");
    expect(next.qualifications).toEqual([{ id: "q-b", name: "נהג" }]);
    expect(next.userShiftData.map((u) => u.user.qualificationIds)).toEqual([["q-b"], undefined, undefined]);
    expect("qualificationIds" in next.userShiftData[1].user).toBe(false);
    expect(next.rosters[0].posts[0].requirements).toEqual([{ qualificationId: "q-b", level: "preferred" }]);
    expect("requirements" in next.rosters[1].posts[1]).toBe(false);
    for (const r of next.rosters) {
      expect(r.cachedWeeklyState!.userShiftData.map((u) => u.user.qualificationIds)).toEqual([["q-b"], undefined, undefined]);
    }
    expect(next.userShiftData[2]).toBe(s.userShiftData[2]);
  });

  it("removing the last one leaves no trace of the feature", () => {
    const next = removeQualification(removeQualification(referenced(), "q-a"), "q-b");
    expect("qualifications" in next).toBe(false);
    expect(JSON.stringify(next)).not.toMatch(/qualif|requirements/);
  });

  it("an unused one touches only the list; an unknown one nothing", () => {
    const s = base();
    const next = removeQualification(s, "q-a");
    expect(next.rosters).toBe(s.rosters);
    expect(next.userShiftData).toBe(s.userShiftData);
    expect(removeQualification(s, "q-unknown")).toBe(s);
    const none = plain();
    expect(removeQualification(none, "q-a")).toBe(none);
  });

  it("clears leftover references to an id the list no longer knows", () => {
    const { qualifications: _list, ...rest } = referenced();
    expect(JSON.stringify(removeQualification(deepFreeze(rest), "q-a"))).not.toContain("q-a");
  });
});

describe("eligibility", () => {
  const post = (...reqs: Array<[string, "required" | "preferred"]>): Post => ({
    id: "p",
    value: "בר",
    requirements: reqs.map(([qualificationId, level]) => ({ qualificationId, level })),
  });

  it("needs every required qualification; preferred ones never block", () => {
    expect(isEligible({}, { requirements: undefined })).toBe(true);
    expect(isEligible({}, post(["q-a", "preferred"]))).toBe(true);
    expect(isEligible({}, post(["q-a", "required"]))).toBe(false);
    expect(isEligible({ qualificationIds: ["q-a"] }, post(["q-a", "required"], ["q-b", "required"]))).toBe(false);
    expect(isEligible({ qualificationIds: ["q-a", "q-b"] }, post(["q-a", "required"], ["q-b", "required"]))).toBe(true);
  });

  it("is [person][post]", () => {
    const rosters = [rosterOf("r1", posts("r1"))];
    const staff = [person("u1", "דנה", rosters, ["q-a"]), person("u2", "יוסי", rosters)];
    expect(eligibility(staff, [post(["q-a", "required"]), { id: "x", value: "רצפה" }, post(["q-b", "required"])])).toEqual([
      [true, true, false],
      [false, true, false],
    ]);
  });
});

describe("solverStaff", () => {
  /** What both callers built before the feature. */
  const todaysInput = (s: ShiftState, r: RosterState) => (s.userShiftData || []).map((u) => ({ ...u, constraints: u.constraintsByRoster?.[r.id] || u.constraints }));

  it("no required requirement: identical to today's input", () => {
    let s = start();
    s.userShiftData[1].constraintsByRoster!.r2[0][1].availability = false;
    delete s.userShiftData[2].constraintsByRoster; // falls back to `constraints`
    for (const r of s.rosters) expect(solverStaff(deepFreeze(s), r)).toStrictEqual(todaysInput(s, r));
    s = setPostRequirement(s, "r2", "r2-bar", "q-a", "preferred");
    expect(solverStaff(s, s.rosters[1])).toStrictEqual(todaysInput(s, s.rosters[1]));
  });

  it("masks every shift of a post the person is not eligible for, and nothing else; the state is not written", () => {
    let s = setPostRequirement(base(), "r2", "r2-bar", "q-a", "required");
    s = deepFreeze(setPeopleQualification(s, ["u1"], "q-a", true));
    const before = JSON.stringify(s);
    const input = solverStaff(s, s.rosters[1]);
    expect(input.map((u) => u.constraints.map((row) => row.map((c) => c.availability)))).toEqual([
      [[true, true], [true, true]],
      [[false, false], [true, true]],
      [[false, false], [true, true]],
    ]);
    expect(input[1].constraints[0].map((c) => [c.postID, c.hourID])).toEqual([["r2-bar", "h0"], ["r2-bar", "h1"]]);
    expect(JSON.stringify(s)).toBe(before);
    // the other roster has no requirement
    expect(solverStaff(s, s.rosters[0])).toStrictEqual(todaysInput(s, s.rosters[0]));
  });

  it("an id the list does not know still applies", () => {
    const s = start();
    s.rosters[0].posts[0].requirements = [{ qualificationId: "q-other-device", level: "required" }];
    expect(solverStaff(s, s.rosters[0]).every((u) => u.constraints[0].every((c) => c.availability === false))).toBe(true);
  });

  it("writes missing cells and missing rows of a masked post explicitly, leaving no holes", () => {
    const s = start();
    s.rosters[0].posts[0].requirements = [{ qualificationId: "q-a", level: "required" }];
    s.userShiftData[0].constraintsByRoster!.r1[0] = [];
    const cells = [
      { postID: "r1-bar", hourID: "h0", availability: false },
      { postID: "r1-bar", hourID: "h1", availability: false },
    ];
    expect(solverStaff(s, s.rosters[0])[0].constraints[0]).toEqual(cells);

    const last = start();
    last.rosters[0].posts[1].requirements = [{ qualificationId: "q-a", level: "required" }];
    last.userShiftData[0].constraintsByRoster!.r1 = [];
    const [row0, row1] = solverStaff(last, last.rosters[0])[0].constraints;
    expect(row0).toEqual([]);
    expect(row1.map((c) => c.availability)).toEqual([false, false]);
  });
});

describe("rosterRuleViolations with eligibility", () => {
  it("names the qualification, not the availability the mask set", () => {
    const s = setPostRequirement(start(), "r1", "r1-bar", "q-a", "required");
    const roster = s.rosters[0];
    const input = solverStaff(s, roster);
    const on = (u: number) => [0, 1, 2].map((i) => i === u);
    const result = [[on(0), on(1)], [on(1), on(2)]];
    result[1] = [on(2), on(0)];
    const eligible = eligibility(input, roster.posts);
    const rules = rosterRuleViolations(input, result, eligible).filter((v) => v.rule !== "neighbouring-shifts");
    expect(rules).toEqual([
      { rule: "qualification", post: 0, shift: 0, person: 0 },
      { rule: "qualification", post: 0, shift: 1, person: 1 },
    ]);
    // without the argument, as before
    expect(rosterRuleViolations(input, result).filter((v) => v.rule === "availability")).toHaveLength(2);
  });
});
