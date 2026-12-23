/**
 * What is missing when there are too few qualified people (qualifications.ts `qualificationShortfall`):
 * its outcomes, its words, and its agreement with the real HiGHS solver (node build). The solver is the
 * source of truth: with everyone available, "it finds a roster" and "nothing is missing" are the same.
 */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../highsLoader", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const load = require("highs");
  let instance: Promise<unknown> | null = null;
  return {
    getHighs: () => (instance ??= load()),
    resetHighs: () => {
      instance = null;
    },
  };
});

import { readFileSync } from "fs";
import { resolve } from "path";
import { createEmptyRoster, type Post, type RosterState, type UserShiftData } from "../../models";
import type { ShiftState } from "../../stores/shiftStore";
import { autoAssignRoster } from "../autoAssign";
import {
  isEligible,
  qualificationShortfall,
  requirementShortfall,
  rosterShortfalls,
  shortfallFor,
  shortfallText,
  solverStaff,
} from "../qualifications";
import { explainStaffingProblem, requiredStaff, staffShortfall } from "../shiftLevels";
import { optimizeShift } from "../shiftOptimizedService";

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

/** One post per entry, requiring those ids. */
const postsOf = (...required: string[][]): Post[] =>
  required.map((ids, p) => ({
    id: `p${p}`,
    value: `עמדה ${p}`,
    ...(ids.length ? { requirements: ids.map((qualificationId) => ({ qualificationId, level: "required" as const })) } : {}),
  }));
/** One person per entry, holding those ids. */
const people = (...held: string[][]) => held.map((ids, u) => ({ user: { id: `u${u}`, name: `U${u}`, ...(ids.length ? { qualificationIds: ids } : {}) } }));
const nobodySpecial = (n: number) => people(...Array.from({ length: n }, () => []));

/** Everyone available everywhere, `shifts` shifts in a row. */
function stateFor(posts: Post[], staff: ReturnType<typeof people>, shifts: number): ShiftState {
  const roster: RosterState = {
    ...createEmptyRoster("סידור", "r"),
    posts,
    hours: Array.from({ length: shifts }, (_, h) => ({ id: `h${h}`, value: `${String(6 + h).padStart(2, "0")}:00` })),
  };
  const userShiftData: UserShiftData[] = staff.map(({ user }) => {
    const constraints = posts.map((p) => roster.hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true })));
    return { user, constraints, constraintsByRoster: { r: constraints }, totalAssignments: 0 };
  });
  return { rosters: [roster], activeRosterId: "r", userShiftData, hasInitialized: true, selectedShiftCount: null, syncStatus: "idle" };
}

describe("without requirements", () => {
  it("null exactly when there are enough people, else today's count as plain headcount", () => {
    for (let posts = 0; posts <= 4; posts++) {
      for (const shifts of [0, 1, 2, 3, 7]) {
        for (let staff = 0; staff <= 9; staff++) {
          const required = postsOf(...Array.from({ length: posts }, () => []));
          const found = qualificationShortfall(required, nobodySpecial(staff), shifts);
          expect(found === null).toBe(staff >= requiredStaff(posts, shifts));
          if (found) expect(found).toEqual({ kind: "headcount", missing: staffShortfall(posts, staff, shifts) });
          // call sites that name qualifications see nothing at all
          expect(requirementShortfall(required, nobodySpecial(staff), shifts)).toBeNull();
        }
      }
    }
  });

  it("a preferred qualification is not a requirement", () => {
    const posts: Post[] = [{ id: "p0", value: "בר", requirements: [{ qualificationId: "a", level: "preferred" }] }];
    expect(qualificationShortfall(posts, nobodySpecial(2), 2)).toBeNull();
  });
});

describe("what is missing", () => {
  it("one qualification with fewer holders than the posts that need it", () => {
    const posts = postsOf(["driver"], []);
    expect(qualificationShortfall(posts, people(["driver"], [], [], []), 1)).toBeNull();
    // two shifts in a row: two drivers
    expect(qualificationShortfall(posts, people(["driver"], [], [], []), 2)).toEqual({ kind: "qualification", qualificationId: "driver", missing: 1 });
    expect(qualificationShortfall(posts, people(["driver"], [], [], []), 14)).toEqual({ kind: "qualification", qualificationId: "driver", missing: 1 });
  });

  it("several are short: the largest gap", () => {
    const posts = postsOf(["driver"], ["bar"], ["bar"]);
    expect(qualificationShortfall(posts, people(["driver"], [], [], [], [], []), 2)).toEqual({ kind: "qualification", qualificationId: "bar", missing: 4 });
  });

  it("a qualification is named before a general lack of people", () => {
    expect(qualificationShortfall(postsOf(["driver"], [], []), people(["driver"]), 2)).toMatchObject({ kind: "qualification", missing: 1 });
  });

  it("enough holders of each, but the same people: the posts that compete for them", () => {
    const posts = postsOf([], ["driver"], ["bar"]);
    const both = ["bar", "driver"];
    expect(qualificationShortfall(posts, people([], both, []), 1)).toEqual({ kind: "posts", postIds: ["p1", "p2"], missing: 1 });
    expect(qualificationShortfall(posts, people(both, both, [], [], [], []), 2)).toEqual({ kind: "posts", postIds: ["p1", "p2"], missing: 2 });
  });

  it("a post that needs two qualifications nobody holds together; posts that can be filled are left out", () => {
    const posts = postsOf(["driver", "bar"], ["aid"]);
    expect(qualificationShortfall(posts, people(["driver"], ["bar"], ["aid"]), 1)).toEqual({ kind: "posts", postIds: ["p0"], missing: 1 });
  });

  it("requirements met, too few people: headcount, with the count of today", () => {
    const posts = postsOf(["driver"], [], []);
    const staff = people(["driver"], ["driver"], []);
    expect(qualificationShortfall(posts, staff, 2)).toEqual({ kind: "headcount", missing: staffShortfall(3, 3, 2) });
    expect(requirementShortfall(posts, staff, 2)).toBeNull();
  });

  it("the two answers of a roster: one shift, or more in a row", () => {
    const posts = postsOf(["driver"]);
    const staff = people(["driver"], []);
    const both = rosterShortfalls(posts, staff);
    for (const shifts of [0, 1, 2, 3, 7, 21]) expect(shortfallFor(both, shifts)).toEqual(requirementShortfall(posts, staff, shifts));
  });

  it("explainStaffingProblem names it, and is unchanged without it", () => {
    const shortfall = { kind: "qualification" as const, qualificationId: "driver", missing: 1 };
    expect(explainStaffingProblem(2, 4, 2, shortfall)).toEqual({ kind: "needs_qualified", shortfall });
    expect(explainStaffingProblem(2, 4, 2, null)).toEqual({ kind: "availability" });
    expect(explainStaffingProblem(2, 3, 2, null)).toEqual({ kind: "needs_staff", count: 1 });
  });
});

describe("in words", () => {
  const load = (n: string): Record<string, string> => JSON.parse(readFileSync(resolve(__dirname, `../../locales/${n}.json`), "utf-8"));
  const en = load("en");
  const he = load("he");
  const speak = (locale: Record<string, unknown>) => (key: string, options?: Record<string, unknown>) =>
    String(locale[key]).replace(/\{\{(\w+)\}\}/g, (_, name) => String(options?.[name]));
  const names = { qualifications: [{ id: "driver", name: "נהג" }], posts: postsOf([], [], []) };
  const short = { kind: "qualification" as const, qualificationId: "driver", missing: 2 };

  it("names the qualification and the number, in a line and in the toast", () => {
    expect(shortfallText(speak(he), short, names)).toBe("חסרים בעלי הסמכה ״\u2068נהג\u2069״: 2");
    expect(shortfallText(speak(he), short, names, "toast")).toBe("אי אפשר לאייש את כל המשמרות. חסרים בעלי הסמכה ״\u2068נהג\u2069״: 2");
    expect(shortfallText(speak(en), short, names)).toBe('Missing people qualified as "\u2068נהג\u2069": 2');
  });

  it("an id the team's list does not know (or no list yet)", () => {
    expect(shortfallText(speak(he), { ...short, qualificationId: "q-x" }, names)).toBe("חסרים בעלי הסמכה ״\u2068הסמכה לא מזוהה\u2069״: 2");
    expect(shortfallText(speak(en), short, { posts: [] })).toContain('"\u2068Unknown qualification\u2069"');
  });

  it("names the posts, in the roster's order", () => {
    const text = shortfallText(speak(he), { kind: "posts", postIds: ["p2", "p0"], missing: 1 }, names, "toast");
    expect(text).toBe("אין מספיק אנשי צוות מוסמכים לעמדות: \u2068עמדה 0, עמדה 2\u2069. חסרים: 1");
  });

  it("every text of design D4 exists in both languages, with the same placeholders", () => {
    const keys = [
      "needQualified", "optimizationNeedsQualified", "needQualifiedForPosts", "conflictUnqualified", "candidateUnqualified", "postNeeds",
      "qualifications", "requirements", "levelRequired", "levelPreferred", "levelNone", "manageQualifications", "unknownQualification",
    ];
    const slots = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const key of keys) expect(slots(he[key])).toEqual(slots(en[key]));
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });
});

describe("the assistant's fill returns the same explanation", () => {
  const never = async () => {
    throw new Error("the solver must not run");
  };

  it("too few qualified people: the existing reason, with the shortfall, and no solve", async () => {
    const shortfall = { kind: "qualification", qualificationId: "driver", missing: 1 };
    const enough = stateFor(postsOf(["driver"], []), people(["driver"], [], [], []), 2);
    expect(await autoAssignRoster(enough, "r", never)).toEqual({ ok: false, reason: "infeasible", slots: [], shortfall });
    const few = stateFor(postsOf(["driver"], []), people(["driver"], []), 2);
    expect(await autoAssignRoster(few, "r", never)).toEqual({ ok: false, reason: "needs_staff", count: 2, shortfall });
  });

  it("enough qualified people but not when needed: availability, no shortfall", async () => {
    const state = stateFor(postsOf(["driver"], []), people(["driver"], ["driver"], [], []), 2);
    for (const u of [0, 1]) state.userShiftData[u].constraints[0][0].availability = false;
    const result = await autoAssignRoster(state, "r");
    expect(result).toMatchObject({ ok: false, reason: "infeasible" });
    expect(result).not.toHaveProperty("shortfall");
  }, 60000);
});

describe("agreement with the solver (real HiGHS)", () => {
  /** A repeatable random sequence (mulberry32). */
  function random(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("on random small rosters: it finds a roster exactly when nothing is missing", async () => {
    const next = random(20261222);
    const some = (chance: number) => ["a", "b", "c"].filter(() => next() < chance);
    const seen: Record<string, number> = { none: 0, qualification: 0, posts: 0, headcount: 0 };
    for (let i = 0; i < 250; i++) {
      const shifts = [1, 2, 3, 5][Math.floor(next() * 4)];
      const posts = postsOf(...Array.from({ length: 1 + Math.floor(next() * 3) }, () => some(0.35)));
      const need = requiredStaff(posts.length, shifts);
      const staff = people(...Array.from({ length: Math.max(1, need - 1 + Math.floor(next() * 4)) }, () => some(0.6)));
      const state = stateFor(posts, staff, shifts);

      const shortfall = qualificationShortfall(posts, staff, shifts);
      seen[shortfall?.kind ?? "none"]++;
      const solved = (await optimizeShift(solverStaff(state, state.rosters[0]))).isOptim;
      const about = JSON.stringify({ i, shifts, posts: posts.map((p) => p.requirements), staff: staff.map((u) => u.user.qualificationIds), shortfall });
      expect({ about, solved }).toEqual({ about, solved: shortfall === null });

      // the posts named really are short: fewer people can fill them than they need
      if (shortfall?.kind === "posts") {
        const named = posts.filter((p) => shortfall.postIds.includes(p.id));
        const able = staff.filter((u) => named.some((p) => isEligible(u.user, p))).length;
        expect(named.length * Math.min(shifts, 2) - able).toBe(shortfall.missing);
      }
    }
    // every outcome was met often enough to mean something
    for (const kind of Object.keys(seen)) expect(seen[kind]).toBeGreaterThanOrEqual(5);
  }, 120000);
});
