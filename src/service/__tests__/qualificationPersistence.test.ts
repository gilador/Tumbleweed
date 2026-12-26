/**
 * The three qualification fields (the team's list, a person's ids, a post's requirements) are saved,
 * loaded and synced without loss, and a state without any of them is written as it always was
 * (docs/superpowers/specs/staff-qualifications design A2 to A4).
 */
import { parseStoredShiftState, serializeShiftStateForStorage } from "../../lib/localStorageUtils";
import { persistedPart } from "../../stores/persistenceHold";
import type { PersistedShiftData, ShiftState } from "../../stores/shiftStore";
import type { Constraint, PostRequirement, UniqueString } from "../../models";
import { hydrateSavedShiftState } from "../hydrateShiftState";
import { migrateSavedState } from "../stateMigrations";
import { CURRENT_SCHEMA_VERSION } from "../schemaVersion";
import { canonicalJson } from "../driveSync/canonicalJson";
import { syncFileTexts } from "../driveSync/fileTexts";
import { mergeFiles, splitState, type RosterFile, type TeamFile } from "../driveSync/files";
import { grid, persisted, teamState } from "../driveSync/__fixtures__/state";

const DRIVER = "q-driver00";
const FIRST_AID = "q-firstaid";
const GRILL_NEEDS: PostRequirement[] = [
  { qualificationId: DRIVER, level: "required" },
  { qualificationId: FIRST_AID, level: "preferred" },
];
const DESK_NEEDS: PostRequirement[] = [{ qualificationId: FIRST_AID, level: "required" }];
const LIST = [
  { id: DRIVER, name: "נהג" },
  { id: FIRST_AID, name: "First aid" },
];

/** Two rosters (the open one with a cached week), all three fields set; Carol and the Bar have none. */
function qualifiedState(): ShiftState {
  const s = teamState();
  const [kitchen, desk] = s.rosters;
  const users = s.userShiftData.map((u, i) => {
    if (i === 0) return { ...u, user: { ...u.user, qualificationIds: [DRIVER, FIRST_AID] } };
    if (i === 1) return { ...u, user: { ...u.user, qualificationIds: [FIRST_AID] } };
    return u;
  });
  const posts = [{ ...kitchen.posts[0], requirements: GRILL_NEEDS }, kitchen.posts[1]];
  const weekHours: UniqueString[] = Array.from({ length: 7 }, (_, d) => ({ id: `w${d}`, value: `${d}·08:00` }));
  return {
    ...s,
    qualifications: LIST,
    userShiftData: users,
    rosters: [
      {
        ...kitchen,
        posts,
        cachedWeeklyState: {
          hours: weekHours,
          assignments: posts.map(() => weekHours.map(() => null)),
          userShiftData: users.map((u) => ({ ...u, constraints: grid(posts, weekHours, [[0, 2]]) })),
          startDate: "2026-12-20",
        },
      },
      // its own shift count, as a roster that was open once has it (a merge fills in a missing one)
      { ...desk, posts: [{ ...desk.posts[0], requirements: DESK_NEEDS }], selectedShiftCount: 4 },
    ],
  };
}

/** What the store holds after a load, as hooks/useShiftManagerInitialization puts it together. */
function load(stored: string): PersistedShiftData {
  const saved = migrateSavedState(parseStoredShiftState(stored))!;
  return { ...saved, ...hydrateSavedShiftState(saved, []) };
}

/** Through the files' uploaded text and back. */
function throughDrive(state: PersistedShiftData): PersistedShiftData {
  const { team, rosters } = splitState(state);
  const files: Record<string, RosterFile> = {};
  for (const id of Object.keys(rosters)) files[id] = JSON.parse(canonicalJson(rosters[id]));
  return mergeFiles(JSON.parse(canonicalJson(team)) as TeamFile, files, state.activeRosterId);
}

function expectAllThree(s: PersistedShiftData) {
  expect(s.qualifications).toEqual(LIST);
  expect(s.userShiftData.map((u) => u.user.qualificationIds)).toEqual([[DRIVER, FIRST_AID], [FIRST_AID], undefined]);
  expect(s.rosters.map((r) => r.posts.map((p) => p.requirements))).toEqual([[GRILL_NEEDS, undefined], [DESK_NEEDS]]);
  const cached = s.rosters[0].cachedWeeklyState!;
  expect(cached.userShiftData.map((u) => u.user.qualificationIds)).toEqual([[DRIVER, FIRST_AID], [FIRST_AID], undefined]);
  // "none" is an absent key, never []
  expect("requirements" in s.rosters[0].posts[1]).toBe(false);
  expect("qualificationIds" in s.userShiftData[2].user).toBe(false);
}

describe("a state with qualifications", () => {
  it("survives the compact local text byte for byte", () => {
    const state = persistedPart(qualifiedState());
    const back = parseStoredShiftState<PersistedShiftData>(serializeShiftStateForStorage(state));
    expect(JSON.stringify(back)).toBe(JSON.stringify(state));
    expectAllThree(back);
  });

  it("survives a local save and load, and saving again writes the same text", () => {
    const state = persistedPart(qualifiedState());
    const stored = serializeShiftStateForStorage(state);
    const loaded = load(stored);
    expect(loaded).toEqual(state);
    expectAllThree(loaded);
    expect(load(serializeShiftStateForStorage(loaded))).toEqual(state);
  });

  it("splits into its Drive files: the list and people's ids in team.json, a post's needs in its roster's file", () => {
    const { team, rosters } = splitState(persistedPart(qualifiedState()));
    expect(team.qualifications).toEqual(LIST);
    expect(team.userShiftData.map((u) => u.user.qualificationIds)).toEqual([[DRIVER, FIRST_AID], [FIRST_AID], undefined]);
    expect(JSON.stringify(team)).not.toContain("requirements");
    expect(rosters.ra.roster.posts[0].requirements).toEqual(GRILL_NEEDS);
    expect(rosters.rb.roster.posts[0].requirements).toEqual(DESK_NEEDS);
    expect("qualifications" in rosters.ra).toBe(false);
  });

  it("survives Drive split and merge, and the merged state gives the same files", () => {
    const state = persistedPart(qualifiedState());
    const merged = throughDrive(state);
    expect(merged).toEqual(state);
    expectAllThree(merged);
    const again = splitState(merged);
    const first = splitState(state);
    expect(canonicalJson(again.team)).toBe(canonicalJson(first.team));
    expect(canonicalJson(again.rosters)).toBe(canonicalJson(first.rosters));
  });

  it("changes only the Drive file each field lives in", () => {
    const before = qualifiedState();
    const texts = syncFileTexts(persisted(before));
    const changedKeys = (after: ShiftState) => {
      const now = syncFileTexts(persisted(after));
      return Object.keys(now).filter((k) => now[k] !== texts[k]);
    };
    expect(changedKeys({ ...before, qualifications: [{ id: DRIVER, name: "Courier" }, LIST[1]] })).toEqual(["team"]);
    expect(
      changedKeys({
        ...before,
        userShiftData: before.userShiftData.map((u, i) => (i === 2 ? { ...u, user: { ...u.user, qualificationIds: [DRIVER] } } : u)),
      })
    ).toEqual(["team"]);
    expect(
      changedKeys({
        ...before,
        rosters: before.rosters.map((r) => (r.id === "rb" ? { ...r, posts: r.posts.map(({ requirements: _r, ...p }) => p) } : r)),
      })
    ).toEqual(["roster:rb"]);
  });

  it("needs no new version: the saved schema and the Drive formats stay", () => {
    const state = persistedPart(qualifiedState());
    const { team, rosters } = splitState(state);
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
    expect(state.schemaVersion).toBe(1);
    expect(team.format).toBe("team-1");
    expect(rosters.ra.format).toBe("roster-1");
  });
});

describe("a state without qualifications is written as before the feature", () => {
  const plain = (): ShiftState => {
    const posts = [{ id: "p0", value: "Bar" }];
    const hours = [{ id: "h0", value: "08:00" }, { id: "h1", value: "13:00" }];
    const off: Constraint[][] = grid(posts, hours, [[0, 1]]);
    return {
      rosters: [
        {
          id: "r1",
          name: "Day",
          posts,
          hours,
          assignments: [["u1", null]],
          manuallyEditedSlots: {},
          customCellDisplayNames: {},
          scheduleMode: "24h",
          startTime: "08:00",
          endTime: "18:00",
          startDate: null,
          cachedWeeklyState: null,
        },
      ],
      activeRosterId: "r1",
      userShiftData: [{ user: { id: "u1", name: "דנה" }, constraints: off, constraintsByRoster: { r1: off }, totalAssignments: 0 }],
      hasInitialized: true,
      selectedShiftCount: 2,
      optimizationSignature: null,
      syncStatus: "idle",
    };
  };

  // Pinned from the code before qualifications were added. A difference here means every device
  // uploads and re-saves for nothing: do not update these strings to make the test pass.
  const PINNED_LOCAL =
    '{"__format":"compact-1","__axes":[["p0"],["h0","h1"]],"rosters":[{"id":"r1","name":"Day","posts":[{"id":"p0","value":"Bar"}],"hours":[{"id":"h0","value":"08:00"},{"id":"h1","value":"13:00"}],"assignments":[["u1",null]],"manuallyEditedSlots":{},"customCellDisplayNames":{},"scheduleMode":"24h","startTime":"08:00","endTime":"18:00","startDate":null,"cachedWeeklyState":null}],"activeRosterId":"r1","userShiftData":[{"user":{"id":"u1","name":"דנה"},"constraints":{"__m":1,"p":0,"h":1,"f":[1]},"constraintsByRoster":{"r1":{"__m":1,"p":0,"h":1,"f":[1]}},"totalAssignments":0}],"hasInitialized":true,"selectedShiftCount":2,"optimizationSignature":null,"schemaVersion":1}';
  const PINNED_TEAM =
    '{"hasInitialized":true,"schemaVersion":1,"format":"team-1","rosters":[{"id":"r1","name":"Day"}],"userShiftData":[{"user":{"id":"u1","name":"דנה"},"totalAssignments":0}]}';
  const PINNED_ROSTER =
    '{"format":"roster-1","roster":{"id":"r1","posts":[{"id":"p0","value":"Bar"}],"hours":[{"id":"h0","value":"08:00"},{"id":"h1","value":"13:00"}],"assignments":[["u1",null]],"manuallyEditedSlots":{},"customCellDisplayNames":{},"scheduleMode":"24h","startTime":"08:00","endTime":"18:00","startDate":null,"cachedWeeklyState":null,"selectedShiftCount":2},"availability":{"u1":[[{"postID":"p0","hourID":"h0","availability":true},{"postID":"p0","hourID":"h1","availability":false}]]}}';

  it("locally", () => {
    expect(serializeShiftStateForStorage(persistedPart(plain()))).toBe(PINNED_LOCAL);
  });

  it("locally, after a load", () => {
    expect(load(serializeShiftStateForStorage(persistedPart(plain())))).toEqual(persistedPart(plain()));
  });

  it("team.json", () => {
    expect(syncFileTexts(persistedPart(plain())).team).toBe(PINNED_TEAM);
  });

  it("roster-<id>.json", () => {
    expect(syncFileTexts(persistedPart(plain()))["roster:r1"]).toBe(PINNED_ROSTER);
  });
});
