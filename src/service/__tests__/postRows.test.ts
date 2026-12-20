import type { Constraint, RosterState, UniqueString, UserShiftData } from "../../models";
import type { ShiftState } from "../../stores/shiftStore";
import { insertPost, removePosts } from "../postRows";

const hours: UniqueString[] = [
  { id: "h0", value: "08:00" },
  { id: "h1", value: "12:00" },
];
const weekHours: UniqueString[] = [
  { id: "d0-h0", value: "0|08:00" },
  { id: "d1-h0", value: "1|08:00" },
  { id: "d2-h0", value: "2|08:00" },
];
const posts: UniqueString[] = [
  { id: "post-b", value: "Post 2" },
  { id: "post-a", value: "Post 1" },
  { id: "post-c", value: "Gate" },
];

/** A grid where cell (p, h) is unavailable when `deny(p, h)`. */
const grid = (hs: UniqueString[], deny: (p: number, h: number) => boolean): Constraint[][] =>
  posts.map((post, p) => hs.map((hour, h) => ({ postID: post.id, hourID: hour.id, availability: !deny(p, h) })));

const user = (id: string, deny: (p: number, h: number) => boolean, otherRoster: Constraint[][]): UserShiftData => ({
  user: { id, name: id },
  constraints: grid(hours, deny),
  constraintsByRoster: { r1: grid(hours, deny), r2: otherRoster },
  totalAssignments: 0,
});

const otherRosterGrid: Constraint[][] = [[{ postID: "x", hourID: "y", availability: false }]];

function makeState(): ShiftState {
  const r1: RosterState = {
    id: "r1",
    name: "Main",
    posts,
    hours,
    assignments: [
      ["w1", "w2"],
      ["w2", null],
      [null, "w1"],
    ],
    manuallyEditedSlots: {
      "1-0": { originalUserId: "w1", currentUserId: "w2" },
      "2-1": { originalUserId: null, currentUserId: "w1" },
    },
    customCellDisplayNames: { "0-1": "Guest", "2-0": "Temp" },
    scheduleMode: "24h",
    startTime: "08:00",
    endTime: "16:00",
    startDate: null,
    cachedWeeklyState: {
      hours: weekHours,
      assignments: [
        ["w1", null, "w2"],
        [null, "w2", null],
        ["w2", "w1", null],
      ],
      userShiftData: [
        {
          user: { id: "w1", name: "w1" },
          constraints: grid(weekHours, (p, h) => p === 0 && h === 2),
          constraintsByRoster: { r1: grid(weekHours, (p, h) => p === 0 && h === 2) },
          totalAssignments: 0,
        },
        {
          user: { id: "w2", name: "w2" },
          constraints: grid(weekHours, (p) => p === 2),
          totalAssignments: 0,
        },
      ],
      startDate: "2026-12-14",
    },
  };
  const r2: RosterState = { ...r1, id: "r2", name: "Other", cachedWeeklyState: null };
  return {
    rosters: [r1, r2],
    activeRosterId: "r1",
    userShiftData: [
      user("w1", (p, h) => p === 0 && h === 1, otherRosterGrid),
      user("w2", (p) => p === 1, otherRosterGrid),
    ],
    hasInitialized: true,
    selectedShiftCount: null,
    syncStatus: "synced",
  } as ShiftState;
}

/** Everything the app stores for one post, gathered from every index-based structure. */
function postData(state: ShiftState, rosterId: string, postId: string) {
  const roster = state.rosters.find((r) => r.id === rosterId)!;
  const p = roster.posts.findIndex((x) => x.id === postId);
  const slots = <T>(m: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(m)
        .filter(([k]) => k.startsWith(`${p}-`))
        .map(([k, v]) => [k.split("-")[1], v]),
    );
  const cache = roster.cachedWeeklyState;
  return {
    assignments: roster.assignments[p],
    availability: state.userShiftData.map((u) => u.constraints[p]),
    availabilityByRoster: state.userShiftData.map((u) => u.constraintsByRoster![rosterId][p]),
    customNames: slots(roster.customCellDisplayNames),
    manualEdits: slots(roster.manuallyEditedSlots),
    cachedAssignments: cache?.assignments[p],
    cachedAvailability: cache?.userShiftData.map((u) => u.constraints[p]),
  };
}

function expectAligned(state: ShiftState, rosterId: string) {
  const roster = state.rosters.find((r) => r.id === rosterId)!;
  const n = roster.posts.length;
  expect(roster.assignments).toHaveLength(n);
  for (const u of state.userShiftData) {
    expect(u.constraints).toHaveLength(n);
    expect(u.constraintsByRoster![rosterId]).toEqual(u.constraints);
    u.constraints.forEach((row, p) => row.forEach((c) => expect(c.postID).toBe(roster.posts[p].id)));
  }
  const cache = roster.cachedWeeklyState;
  if (cache) {
    expect(cache.assignments).toHaveLength(n);
    for (const u of cache.userShiftData) {
      expect(u.constraints).toHaveLength(n);
      u.constraints.forEach((row, p) => row.forEach((c) => expect(c.postID).toBe(roster.posts[p].id)));
    }
  }
}

const newPost: UniqueString = { id: "post-new", value: "Post 4" };

describe("insertPost", () => {
  it("puts the new post first and keeps every existing post's data on that post", () => {
    const before = makeState();
    const after = insertPost(before, "r1", newPost, 0);
    const roster = after.rosters[0];
    expect(roster.posts.map((p) => p.id)).toEqual(["post-new", "post-b", "post-a", "post-c"]);
    for (const p of posts) expect(postData(after, "r1", p.id)).toEqual(postData(before, "r1", p.id));
    expectAligned(after, "r1");
  });

  it("gives the new post an empty row everywhere", () => {
    const after = insertPost(makeState(), "r1", newPost, 0);
    const data = postData(after, "r1", "post-new");
    expect(data.assignments).toEqual([null, null]);
    expect(data.customNames).toEqual({});
    expect(data.manualEdits).toEqual({});
    for (const row of data.availability) {
      expect(row).toEqual(hours.map((h) => ({ postID: "post-new", hourID: h.id, availability: true })));
    }
    expect(data.cachedAssignments).toEqual([null, null, null]);
    for (const row of data.cachedAvailability!) {
      expect(row).toEqual(weekHours.map((h) => ({ postID: "post-new", hourID: h.id, availability: true })));
    }
  });

  it("re-keys the slot maps (regression: the bug left worker-1 on the new post)", () => {
    const after = insertPost(makeState(), "r1", newPost, 0).rosters[0];
    expect(after.assignments).toEqual([[null, null], ["w1", "w2"], ["w2", null], [null, "w1"]]);
    expect(after.customCellDisplayNames).toEqual({ "1-1": "Guest", "3-0": "Temp" });
    expect(Object.keys(after.manuallyEditedSlots).sort()).toEqual(["2-0", "3-1"]);
  });

  it("appends when inserting at the end and leaves other rosters alone", () => {
    const before = makeState();
    const after = insertPost(before, "r1", newPost, posts.length);
    expect(after.rosters[0].posts.map((p) => p.id)).toEqual(["post-b", "post-a", "post-c", "post-new"]);
    for (const p of posts) expect(postData(after, "r1", p.id)).toEqual(postData(before, "r1", p.id));
    expect(after.rosters[1]).toBe(before.rosters[1]);
    for (const u of after.userShiftData) expect(u.constraintsByRoster!.r2).toBe(otherRosterGrid);
    expectAligned(after, "r1");
  });

  it("updates only the roster's constraintsByRoster entry when it is not the active roster", () => {
    const before = makeState();
    const after = insertPost(before, "r2", newPost, 0);
    after.userShiftData.forEach((u, i) => {
      expect(u.constraints).toBe(before.userShiftData[i].constraints);
      expect(u.constraintsByRoster!.r2).toHaveLength(posts.length + 1);
      expect(u.constraintsByRoster!.r2[0][0].postID).toBe("post-new");
    });
  });

  it("does not mutate its input", () => {
    const before = makeState();
    const snapshot = JSON.stringify(before);
    insertPost(before, "r1", newPost, 0);
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe("removePosts", () => {
  it("removes exactly one post's data and keeps the others aligned", () => {
    const before = makeState();
    const after = removePosts(before, "r1", ["post-a"]);
    expect(after.rosters[0].posts.map((p) => p.id)).toEqual(["post-b", "post-c"]);
    for (const id of ["post-b", "post-c"]) expect(postData(after, "r1", id)).toEqual(postData(before, "r1", id));
    expect(after.rosters[0].manuallyEditedSlots).toEqual({ "1-1": { originalUserId: null, currentUserId: "w1" } });
    expect(after.rosters[0].customCellDisplayNames).toEqual({ "0-1": "Guest", "1-0": "Temp" });
    expectAligned(after, "r1");
  });

  it("removes several posts at once (bulk delete)", () => {
    const before = makeState();
    const after = removePosts(before, "r1", ["post-b", "post-c"]);
    expect(after.rosters[0].posts.map((p) => p.id)).toEqual(["post-a"]);
    expect(postData(after, "r1", "post-a")).toEqual(postData(before, "r1", "post-a"));
    expect(after.rosters[0].customCellDisplayNames).toEqual({});
    expectAligned(after, "r1");
  });

  it("add then remove gives back the original data", () => {
    const before = makeState();
    const after = removePosts(insertPost(before, "r1", newPost, 0), "r1", ["post-new"]);
    expect(after.rosters[0]).toEqual(before.rosters[0]);
    expect(after.userShiftData).toEqual(before.userShiftData);
  });

  it("returns the same state when no post matches", () => {
    const before = makeState();
    expect(removePosts(before, "r1", ["nope"])).toBe(before);
    expect(removePosts(before, "nope", ["post-a"])).toBe(before);
  });
});
