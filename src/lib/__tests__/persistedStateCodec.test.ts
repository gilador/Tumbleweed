import {
  compactPersistedState,
  expandPersistedState,
  isCompactPersistedState,
  COMPACT_FORMAT,
} from "../persistedStateCodec";

type Cell = { postID: string; hourID: string; availability: boolean };

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}-${i + 1}`);
const axis = (prefix: string, n: number) => ids(prefix, n).map((id, i) => ({ id, value: `${prefix} ${i + 1}` }));

function matrix(posts: string[], hours: string[], unavailable: (p: number, h: number) => boolean = () => false): Cell[][] {
  return posts.map((postID, p) => hours.map((hourID, h) => ({ postID, hourID, availability: !unavailable(p, h) })));
}

function makeState(staff: number, nPosts: number, nHours: number, unavailable?: (s: number, p: number, h: number) => boolean) {
  const posts = axis("post", nPosts);
  const hours = axis("hour", nHours);
  const postIds = posts.map((p) => p.id);
  const hourIds = hours.map((h) => h.id);
  const userShiftData = Array.from({ length: staff }, (_, s) => {
    const m = matrix(postIds, hourIds, unavailable ? (p, h) => unavailable(s, p, h) : undefined);
    return {
      user: { id: `worker-${s + 1}`, name: `עובד ${s + 1}` },
      constraints: m,
      constraintsByRoster: { "default-roster": JSON.parse(JSON.stringify(m)) },
      totalAssignments: 0,
    };
  });
  return {
    rosters: [
      {
        id: "default-roster",
        name: "",
        posts,
        hours,
        assignments: postIds.map(() => hourIds.map(() => null)),
        manuallyEditedSlots: {},
        customCellDisplayNames: {},
        scheduleMode: "24h",
        startTime: "08:00",
        endTime: "18:00",
        startDate: null,
        cachedWeeklyState: null,
      },
    ],
    activeRosterId: "default-roster",
    userShiftData,
    hasInitialized: true,
    selectedShiftCount: null,
  };
}

/** Round trip through a JSON string, exactly as localStorage does, and compare byte-for-byte. */
function roundTrip(state: unknown) {
  const stored = JSON.stringify(compactPersistedState(state));
  const back = expandPersistedState(JSON.parse(stored));
  expect(JSON.stringify(back)).toBe(JSON.stringify(state));
  expect(back).toEqual(state);
  return { stored, back };
}

describe("persistedStateCodec", () => {
  it("round-trips all-available matrices and stores them compactly", () => {
    const state = makeState(3, 2, 3);
    const { stored } = roundTrip(state);
    const compact = JSON.parse(stored);
    expect(compact.__format).toBe(COMPACT_FORMAT);
    expect(compact.userShiftData[0].constraints).toEqual({ __m: 1, p: 0, h: 1, f: [] });
    // Post/hour ids are stored once for every staff member and roster.
    expect(compact.__axes).toEqual([["post-1", "post-2"], ["hour-1", "hour-2", "hour-3"]]);
    expect(compact.userShiftData[2].constraintsByRoster["default-roster"]).toEqual({ __m: 1, p: 0, h: 1, f: [] });
  });

  it("round-trips some unavailable cells", () => {
    const state = makeState(4, 3, 5, (s, p, h) => (s + p + h) % 4 === 0);
    const { stored } = roundTrip(state);
    expect(JSON.parse(stored).userShiftData[0].constraints.f.length).toBeGreaterThan(0);
  });

  it("stores the minority (true cells) when most cells are unavailable", () => {
    const state = makeState(1, 2, 3, (_s, p, h) => !(p === 1 && h === 2));
    const { stored } = roundTrip(state);
    expect(JSON.parse(stored).userShiftData[0].constraints).toEqual({ __m: 1, p: 0, h: 1, t: [5] });
  });

  it("round-trips multiple rosters with different shapes", () => {
    const state: any = makeState(2, 2, 2, (s, p, h) => s === 1 && p === 0 && h === 1);
    const otherPosts = ids("other-post", 3);
    const otherHours = ids("other-hour", 4);
    state.rosters.push({ ...state.rosters[0], id: "roster-2", posts: otherPosts.map((id) => ({ id, value: id })) });
    for (const u of state.userShiftData) {
      u.constraintsByRoster["roster-2"] = matrix(otherPosts, otherHours, (p, h) => p === 2 && h === 3);
    }
    const { stored } = roundTrip(state);
    expect(JSON.parse(stored).__axes).toHaveLength(4);
  });

  it("compacts matrices inside cachedWeeklyState (weekly hours)", () => {
    const state: any = makeState(2, 2, 2);
    const weeklyHours = ids("w-hour", 14);
    state.rosters[0].cachedWeeklyState = {
      hours: weeklyHours.map((id) => ({ id, value: id })),
      assignments: [],
      userShiftData: state.userShiftData.map((u: any) => ({
        ...u,
        constraints: matrix(["post-1", "post-2"], weeklyHours, (p, h) => h === p),
      })),
      startDate: "2026-12-05",
    };
    const { stored } = roundTrip(state);
    const cached = JSON.parse(stored).rosters[0].cachedWeeklyState;
    expect(cached.userShiftData[0].constraints.__m).toBe(1);
    expect(cached.userShiftData[0].constraintsByRoster["default-roster"].__m).toBe(1);
  });

  it("keeps cells with a different key order byte-identical", () => {
    const state: any = makeState(1, 2, 2);
    state.userShiftData[0].constraints[1][0] = { availability: false, postID: "post-2", hourID: "hour-1" };
    const { stored } = roundTrip(state);
    expect(JSON.parse(stored).userShiftData[0].constraints.o).toEqual([["availability,postID,hourID", [2]]]);
  });

  describe("matrices that cannot be compacted stay verbose", () => {
    const cases: [string, (m: any[][]) => any][] = [
      ["extra cell field", (m) => ((m[0][0] = { ...m[0][0], assignedUser: "x" }), m)],
      ["ragged rows", (m) => (m[1].pop(), m)],
      ["non-boolean availability", (m) => ((m[0][1] = { ...m[0][1], availability: "yes" }), m)],
      ["null cell", (m) => ((m[1][1] = null), m)],
      ["hour ids differ between rows", (m) => ((m[1][0] = { ...m[1][0], hourID: "zzz" }), m)],
      ["post id differs inside a row", (m) => ((m[0][1] = { ...m[0][1], postID: "zzz" }), m)],
      ["empty row", (m) => [[], ...m]],
      ["empty matrix", () => []],
      ["not an array", () => ({ some: "object" })],
      ["object that looks like a compact matrix", () => ({ __m: 1, p: 0, h: 0, f: [] })],
      ["null", () => null],
    ];
    it.each(cases)("%s", (_name, mutate) => {
      const state: any = makeState(2, 2, 2);
      const odd = mutate(state.userShiftData[1].constraints);
      state.userShiftData[1].constraints = odd;
      const { stored } = roundTrip(state);
      const compact = JSON.parse(stored);
      expect(compact.userShiftData[0].constraints.__m).toBe(1); // neighbours still compact
      if (odd && typeof odd === "object" && "__m" in odd) {
        expect(compact.userShiftData[1].constraints).toEqual({ __m: 0, v: odd });
      } else {
        expect(compact.userShiftData[1].constraints).toEqual(odd);
      }
    });

    it("a staff member whose matrix does not match the roster still round-trips", () => {
      const state: any = makeState(2, 2, 2);
      // Stale matrix built for other posts/hours: kept exactly (compacted against its own ids).
      state.userShiftData[1].constraintsByRoster["default-roster"] = matrix(["old-post"], ["old-hour-1", "old-hour-2"], () => true);
      roundTrip(state);
    });
  });

  it("passes legacy verbose input through expand unchanged", () => {
    const legacy = makeState(2, 2, 2, (s) => s === 0);
    expect(isCompactPersistedState(legacy)).toBe(false);
    expect(expandPersistedState(legacy)).toBe(legacy);
    const parsed = JSON.parse(JSON.stringify(legacy));
    expect(expandPersistedState(parsed)).toEqual(legacy);
  });

  it("handles the legacy single-roster format (top-level posts and cachedWeeklyState)", () => {
    const s: any = makeState(2, 2, 2, (_s, p) => p === 1);
    const legacy = {
      posts: s.rosters[0].posts,
      hours: s.rosters[0].hours,
      userShiftData: s.userShiftData.map(({ constraintsByRoster: _c, ...u }: any) => u),
      cachedWeeklyState: { hours: [], assignments: [], userShiftData: s.userShiftData, startDate: "x" },
      hasInitialized: true,
    };
    roundTrip(legacy);
  });

  it("preserves unknown fields everywhere and does not mutate the input", () => {
    const state: any = makeState(2, 2, 2);
    state.futureTopLevel = { nested: [1, 2, 3] };
    state.rosters[0].futureRosterField = "keep";
    state.userShiftData[0].assignments = [[true, false], [false, true]];
    state.userShiftData[0].futureStaffField = { a: 1 };
    state.userShiftData[1].user.extra = "x";
    const before = JSON.stringify(state);
    const { back } = roundTrip(state);
    expect(JSON.stringify(state)).toBe(before);
    expect((back as any).futureTopLevel).toEqual({ nested: [1, 2, 3] });
  });

  it("leaves non-object values and states using reserved keys untouched", () => {
    expect(compactPersistedState(null)).toBeNull();
    expect(compactPersistedState([1, 2])).toEqual([1, 2]);
    const reserved = { __format: "mine", userShiftData: [] };
    expect(compactPersistedState(reserved)).toBe(reserved);
    expect(expandPersistedState(reserved)).toBe(reserved);
  });

  it("throws on a compact state referencing a missing axis (corrupt data)", () => {
    const bad = { __format: COMPACT_FORMAT, __axes: [], userShiftData: [{ constraints: { __m: 1, p: 0, h: 1, f: [] } }] };
    expect(() => expandPersistedState(bad)).toThrow();
  });

  it("size: 50 staff x 21 posts x 20 hours all available", () => {
    const state = makeState(50, 21, 20);
    const verbose = JSON.stringify(state).length;
    const { stored } = roundTrip(state);
    // eslint-disable-next-line no-console
    console.log(`[persistedStateCodec size] verbose=${verbose} compact=${stored.length}`);
    expect(verbose).toBeGreaterThan(2_000_000);
    expect(stored.length).toBeLessThan(100_000);
  });
});
