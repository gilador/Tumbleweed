// Roster writes re-render only what changed (testEnvironment is node: no DOM renderer, so the memo
// decisions are tested as the pure functions the components use, plus a few source-text checks).
import { readFileSync } from "fs";
import { resolve } from "path";

// analytics reads import.meta.env (Vite only)
jest.mock("../../lib/analytics", () => ({ trackEvent: () => {} }));

import { sameSlotConflict } from "../../service/assignmentConflicts";
import { sameTimeViewPostRowProps } from "../schedule/TimeViewPostRow";
import { weekCellsSig, type WeekCellView } from "../WeeklyRosterGrid";
import { countAssignments } from "../../service/staffSort";
import { stateJson } from "../../lib/stateJson";
import { setPostRequirement } from "../../service/qualifications";
import { DRIVER, ROSTER, team } from "../qualifications/__fixtures__/team";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

describe("sameSlotConflict", () => {
  it("compares what the mark says, not the object", () => {
    expect(sameSlotConflict(null, null)).toBe(true);
    expect(sameSlotConflict(null, undefined)).toBe(true);
    expect(sameSlotConflict({ otherPosts: ["A"], unavailable: false, unqualified: [] }, { otherPosts: ["A"], unavailable: false, unqualified: [] })).toBe(true);
    expect(sameSlotConflict({ otherPosts: ["A"], unavailable: false, unqualified: [] }, { otherPosts: ["B"], unavailable: false, unqualified: [] })).toBe(false);
    expect(sameSlotConflict({ otherPosts: [], unavailable: true, unqualified: [] }, { otherPosts: [], unavailable: false, unqualified: [] })).toBe(false);
    expect(sameSlotConflict({ otherPosts: [], unavailable: true, unqualified: [] }, null)).toBe(false);
  });

  it("compares the missing qualifications too", () => {
    const lacks = (...unqualified: string[]) => ({ otherPosts: [], unavailable: false, unqualified });
    expect(sameSlotConflict(lacks("q-a", "q-b"), lacks("q-a", "q-b"))).toBe(true);
    expect(sameSlotConflict(lacks("q-a"), lacks("q-b"))).toBe(false);
    expect(sameSlotConflict(lacks("q-a"), lacks("q-a", "q-b"))).toBe(false);
    expect(sameSlotConflict(lacks("q-a"), lacks())).toBe(false);
  });
});

describe("time view rows are memoized", () => {
  const user = { id: "u1", name: "Ann" };
  const onPostRename = () => {};
  const onCellClick = () => {};
  const base = {
    postId: "p1",
    postName: "Gate",
    postIndex: 0,
    shiftIndex: 3,
    assignedUser: user,
    customDisplayName: undefined,
    isHighlighted: false,
    isLocked: true,
    onPostRename,
    onCellClick,
    conflict: null,
  };

  it("a row with the same cell keeps its render (a fresh but equal conflict included)", () => {
    expect(sameTimeViewPostRowProps(base, { ...base })).toBe(true);
    const c1 = { ...base, conflict: { otherPosts: ["Door"], unavailable: false, unqualified: [] } };
    const c2 = { ...base, conflict: { otherPosts: ["Door"], unavailable: false, unqualified: [] } };
    expect(sameTimeViewPostRowProps(c1, c2)).toBe(true);
  });

  it("re-renders when its person, name override, highlight, conflict or a handler changes", () => {
    expect(sameTimeViewPostRowProps(base, { ...base, assignedUser: { id: "u2", name: "Bo" } })).toBe(false);
    expect(sameTimeViewPostRowProps(base, { ...base, customDisplayName: "x" })).toBe(false);
    expect(sameTimeViewPostRowProps(base, { ...base, isHighlighted: true })).toBe(false);
    expect(sameTimeViewPostRowProps(base, { ...base, conflict: { otherPosts: [], unavailable: true, unqualified: [] } })).toBe(false);
    expect(sameTimeViewPostRowProps(base, { ...base, onCellClick: () => {} })).toBe(false);
  });

  it("a post's requirements count by identity: a change redraws its own rows, no others", () => {
    const before = team();
    const after = setPostRequirement(before, ROSTER, "p2", DRIVER, "preferred");
    const row = (state: typeof before, post: number) => ({ ...base, requirements: state.rosters[0].posts[post].requirements });
    expect(sameTimeViewPostRowProps(row(before, 0), row(after, 0))).toBe(true);
    expect(sameTimeViewPostRowProps(row(before, 1), row(after, 1))).toBe(false);
    expect(sameTimeViewPostRowProps(row(before, 2), row(after, 2))).toBe(true);
    // a rebuilt copy would redraw the row every time, so the card must pass the post's own array
    const copied = { ...base, requirements: [...before.rosters[0].posts[0].requirements!] };
    expect(sameTimeViewPostRowProps(row(before, 0), copied)).toBe(false);
    expect(read("../schedule/ShiftCard.tsx")).toContain("requirements={post.requirements}");
    // the row reads names only: useQualifications would subscribe it to every roster change
    expect(read("../qualifications/RequirementChip.tsx")).not.toContain("useQualifications()");
  });

  it("the roster table hands the rows stable handlers and the cards hand each row its own conflict", () => {
    const table = read("../AvailabilityTableView.tsx");
    expect(table).toMatch(/const stableCellClick = useCallback\(/);
    expect(table.match(/onCellClick=\{stableCellClick\}/g)).toHaveLength(2);
    expect(table.match(/onPostEdit=\{stablePostEdit\}/g)).toHaveLength(2);
    const row = read("../schedule/TimeViewPostRow.tsx");
    expect(row).toContain("export const TimeViewPostRow = memo(TimeViewPostRowView, sameTimeViewPostRowProps);");
    // opening the assign picker / menu does not re-render every row
    expect(row).toContain("const openContextMenu = useOpenContextMenu();");
    expect(row).not.toContain("useContextMenu()");
  });
});

describe("week grid row-days are memoized", () => {
  const cell = (over: Partial<WeekCellView> = {}): WeekCellView => ({
    hourIndex: 0,
    badge: "An",
    fullName: "Ann",
    isAssigned: true,
    isSelectedUser: false,
    isReassigning: false,
    isRevealing: false,
    conflict: null,
    ...over,
  });

  it("equal cells give the same signature; any shown change gives another", () => {
    const day = [cell(), cell({ hourIndex: 1 })];
    expect(weekCellsSig(day)).toBe(weekCellsSig([cell(), cell({ hourIndex: 1 })]));
    for (const changed of [
      { fullName: "Bo" },
      { badge: "Bo" },
      { isAssigned: false },
      { isSelectedUser: true },
      { isRevealing: true },
      { isReassigning: true },
      { conflict: { otherPosts: ["Door"], unavailable: false, unqualified: [] } },
      { conflict: { otherPosts: [], unavailable: false, unqualified: ["q-a"] } },
    ]) {
      expect(weekCellsSig([cell(), cell({ hourIndex: 1, ...changed })])).not.toBe(weekCellsSig(day));
    }
  });

  it("a cell already marked gets another signature when what it lacks changes", () => {
    const sig = (...unqualified: string[]) => weekCellsSig([cell({ conflict: { otherPosts: [], unavailable: true, unqualified } })]);
    expect(sig("q-a")).toBe(sig("q-a"));
    expect(new Set([sig(), sig("q-a"), sig("q-b"), sig("q-a", "q-b")]).size).toBe(4);
  });

  it("a renamed qualification redraws the cells (a conflict holds only ids)", () => {
    expect(read("../WeeklyRosterGrid.tsx")).toMatch(/const segmentContext = `.*\$\{qualifications\.map\(\(q\) => q\.name\)/);
  });

  it("one segment per row and day, drawn with the grid's latest closures", () => {
    const grid = read("../WeeklyRosterGrid.tsx");
    expect(grid).toContain("<WeekRowDay");
    expect(grid).toContain("(a, b) => a.sig === b.sig && a.postIndex === b.postIndex && a.renderCell === b.renderCell");
    expect(grid).toContain("onClick={() => cellClickRef.current(postIndex, hourIndex)}");
  });
});

describe("print view days are memoized", () => {
  it("a day's table is rendered again only when what it shows changed", () => {
    const print = read("../PrintView.tsx");
    expect(print).toContain("(a, b) => a.sig === b.sig");
    expect(print).toContain("<PrintDay key={dayIdx} day={day} sig={printDaySig(day)} />");
  });
});

describe("countAssignments (cached per roster matrix)", () => {
  it("counts each person's cells, also when asked again or for a new matrix", () => {
    const m1 = [["a", "b", null], ["a", null, "a"]];
    expect(countAssignments(m1, "a")).toBe(3);
    expect(countAssignments(m1, "a")).toBe(3);
    expect(countAssignments(m1, "b")).toBe(1);
    expect(countAssignments(m1, "z")).toBe(0);
    const m2 = [["b", "b", null], ["a", null, null]];
    expect(countAssignments(m2, "a")).toBe(1);
    expect(countAssignments(m2, "b")).toBe(2);
  });
});

describe("stateJson", () => {
  it("is exactly JSON.stringify of the state, staff cached by identity", () => {
    const users = [
      { user: { id: "u1", name: "Ann" }, constraints: [[{ availability: true }]], extra: undefined },
      { user: { id: "u2", name: "Bo" } },
    ];
    const state = {
      rosters: [{ id: "r", assignments: [["u1", null]], customCellDisplayNames: {} }],
      activeRosterId: "r",
      userShiftData: users,
      hasInitialized: true,
      optimizationSignature: undefined,
      selectedShiftCount: null,
      odd: [undefined, () => 1],
    } as unknown as Record<string, unknown>;
    expect(stateJson(state)).toBe(JSON.stringify(state));
    expect(stateJson(state)).toBe(JSON.stringify(state));
    // a replaced staff member is serialised afresh
    const next = { ...state, userShiftData: [users[0], { user: { id: "u2", name: "Bea" } }] };
    expect(stateJson(next)).toBe(JSON.stringify(next));
  });
});
