/**
 * The Drive sync's safety rules (service/driveSync/engine.ts), each from a defect found in review:
 * lost local data never turns into deletions on Drive, rounds plan from the state they applied,
 * an emptied Drive is not a deletion, a bad file is skipped not fatal, a lost upload answer is not a
 * conflict, a find-schedule run is never synced mid-way, a fresh device takes Drive's data, the
 * legacy migration keeps each roster's signature, and two devices migrating at once make one copy.
 */
import { runSyncPass, runSyncRounds, commitPulled, checkTeamFile } from "../engine";
import { mergeFiles, type RosterFile } from "../files";
import { canonicalByName } from "../listing";
import { hydrateSavedShiftState } from "../../hydrateShiftState";
import { removeRosterState, switchRosterState, addRosterState, seedRosterFrom } from "../../rosterTransitions";
import { buildDefaultShiftData } from "../../defaultShiftState";
import { generateDynamicHours } from "../../shiftManagerUtils";
import { defaultPosts, OPERATION_END_TIME, OPERATION_START_TIME, MINIMUM_REST_TIME } from "../../../constants/shiftManagerConstants";
import { persisted, solveOpen, teamState, judgeOpen } from "../__fixtures__/state";
import { Device, FakeDrive, content, renamePerson, setCell, sha256 } from "../__fixtures__/fakeDrive";
import { localDataSyncable } from "../../../lib/localLoadState";
import type { ShiftState } from "../../../stores/shiftStore";

/** What the app starts with when nothing is saved (hooks/useShiftManagerInitialization), untouched. */
function realDefault(): ShiftState {
  const hours = generateDynamicHours(OPERATION_START_TIME, OPERATION_END_TIME, defaultPosts.length, 2, MINIMUM_REST_TIME);
  return {
    ...buildDefaultShiftData(hours),
    hasInitialized: true,
    selectedShiftCount: null,
    optimizationSignature: null,
    syncStatus: "idle",
  } as ShiftState;
}

/** Every non-trashed file name appears once. */
function noDuplicates(drive: FakeDrive): void {
  const names = [...drive.files.values()].filter((f) => !f.trashed).map((f) => f.name);
  expect(new Set(names).size).toBe(names.length);
}

async function synced(): Promise<{ drive: FakeDrive; d1: Device }> {
  const drive = new FakeDrive();
  const d1 = await new Device(drive, teamState()).sync();
  expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
  return { drive, d1 };
}

describe("1. lost local data never deletes Drive's copy", () => {
  it("records kept while the local store is reset (new local store id): a first sync, Drive untouched, its data taken", async () => {
    const { drive, d1 } = await synced();
    const before = drive.byName("team.json")!.text;
    // The browser lost the local store; the records survived in localStorage. The app starts again
    // with its default data and a NEW local store id (lib/localLoadState).
    const reset = new Device(drive, realDefault());
    reset.storage = d1.storage;
    await reset.sync();
    expect(reset.conflicts).toEqual([]);
    expect(reset.pushed).toEqual([]);
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
    expect(drive.byName("team.json")!.text).toBe(before);
    expect(reset.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(content(reset.state)).toEqual(content(d1.state));
  });

  it("the review's case (records apply, every synced roster gone here): asked, nothing trashed, team.json not overwritten", async () => {
    const { drive, d1 } = await synced();
    const teamBefore = drive.byName("team.json")!.text;
    d1.state = {
      ...teamState(),
      localDataId: d1.state.localDataId,
      rosters: [{ ...teamState().rosters[0], id: "default-roster", name: "" }],
      activeRosterId: "default-roster",
      userShiftData: [],
    } as ShiftState;
    await d1.sync();
    expect(d1.conflicts).toEqual([{ key: "removed-here", kind: "removed-here", reason: "removed-many", names: ["Kitchen", "Front desk"] }]);
    expect(drive.names()).toContain("roster-ra.json");
    expect(drive.names()).toContain("roster-rb.json");
    expect(drive.byName("team.json")!.text).toBe(teamBefore);
    // "Drive" brings them back
    await d1.sync({ "removed-here": "drive" });
    expect(d1.state.rosters.map((r) => r.id).sort()).toEqual(["default-roster", "ra", "rb"]);
  });

  it("removing two rosters is asked once; confirming trashes both", async () => {
    const drive = new FakeDrive();
    const three = addRosterState(teamState(), seedRosterFrom(teamState().rosters[0], "Patio", "rc"));
    const d = await new Device(drive, three).sync();
    d.edit((s) => removeRosterState(removeRosterState(s, "rb"), "rc"));
    await d.sync();
    expect(d.conflicts.map((c) => c.key)).toEqual(["removed-here"]);
    expect(drive.names()).toContain("roster-rb.json");
    await d.sync({ "removed-here": "local" });
    expect(drive.names()).toEqual(["roster-ra.json", "team.json"]);
    expect(drive.json("team.json").rosters.map((r: any) => r.id)).toEqual(["ra"]);
  });

  it("removing one roster is not asked", async () => {
    const { drive, d1 } = await synced();
    d1.edit((s) => removeRosterState(s, "rb"));
    await d1.sync();
    expect(d1.conflicts).toEqual([]);
    expect(drive.names()).toEqual(["roster-ra.json", "team.json"]);
  });

  it("only data really loaded (or the new default) is synced: never before the load, never a failed load's fallback", () => {
    expect(localDataSyncable("loaded")).toBe(true);
    expect(localDataSyncable("fresh")).toBe(true);
    expect(localDataSyncable("pending")).toBe(false);
    expect(localDataSyncable("failed")).toBe(false);
  });
});

describe("2. each round plans from the state the previous round applied", () => {
  it("a removal pulled in round 1 is not uploaded again in round 2 (also through the hook's loop)", async () => {
    const drive = new FakeDrive();
    const d1 = await new Device(drive, teamState()).sync();
    const d2 = await new Device(drive, teamState()).sync();
    d1.edit((s) => removeRosterState(s, "rb"));
    await d1.sync();
    // The review's probe: round 2 planned from the state captured before round 1 re-uploaded rb.
    const stale = persisted(d2.state);
    const r1 = await runSyncPass({ io: drive.io(), sha256, openRecords: d2.openRecords, local: stale });
    const applied = { ...d2.state, ...r1.next!, ...hydrateSavedShiftState(r1.next!, []) };
    await commitPulled(d2.openRecords(r1.folderId), r1.pulled, persisted(applied), sha256);
    const r2 = await runSyncPass({ io: drive.io(), sha256, openRecords: d2.openRecords, local: stale });
    expect(r2.pushed).toContain("roster:rb"); // the bug, reproduced with a stale base

    // The real loop: d3 the same way, through runSyncRounds.
    const drive2 = new FakeDrive();
    const e1 = await new Device(drive2, teamState()).sync();
    const e2 = await new Device(drive2, teamState()).sync();
    e1.edit((s) => removeRosterState(s, "rb"));
    await e1.sync();
    const bases: string[][] = [];
    let state = e2.state;
    const result = await runSyncRounds({
      io: drive2.io(),
      sha256,
      openRecords: e2.openRecords,
      local: persisted(state),
      apply: (next) => {
        state = { ...state, ...next, ...hydrateSavedShiftState(next, []) };
        bases.push(state.rosters.map((r) => r.id));
        return persisted(state);
      },
    });
    expect(result.pushed).not.toContain("roster:rb");
    expect(drive2.names()).toEqual(["roster-ra.json", "team.json"]);
    expect(state.rosters.map((r) => r.id)).toEqual(["ra"]);
  });

  it("the migration's pull-all path too: the legacy data taken, nothing local re-uploaded afterwards", async () => {
    const drive = new FakeDrive();
    drive.put("roster-data.json", JSON.parse(JSON.stringify({ ...teamState(), syncStatus: "synced" })));
    const d = await new Device(drive, realDefault()).sync();
    expect(d.conflicts).toEqual([]);
    expect(drive.names()).toEqual(["roster-data.json", "roster-ra.json", "roster-rb.json", "team.json"]);
    expect(d.pushed).not.toContain("roster:default-roster");
    noDuplicates(drive);
  });
});

describe("3. an emptied Drive is not a deletion; a bad file is skipped, not fatal", () => {
  it("every file trashed: the local data is written again (no throw, nothing removed here), every pass", async () => {
    const { drive, d1 } = await synced();
    drive.trashAll();
    for (let i = 0; i < 2; i++) {
      await d1.sync();
      expect(d1.conflicts).toEqual([]);
      expect(d1.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
      expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
    }
  });

  it("team.json and one roster file gone: the Drive copy was reset, not a deletion: written again, nothing removed here", async () => {
    const { drive, d1 } = await synced();
    drive.byName("team.json")!.trashed = true;
    drive.byName("roster-rb.json")!.trashed = true;
    await d1.sync();
    expect(d1.conflicts).toEqual([]);
    expect(d1.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
  });

  it("every roster file trashed (team.json kept): written again, never all removed here", async () => {
    const { drive, d1 } = await synced();
    drive.byName("roster-ra.json")!.trashed = true;
    drive.byName("roster-rb.json")!.trashed = true;
    await d1.sync();
    expect(d1.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
  });

  it("two of three roster files gone from Drive: asked before removing them here", async () => {
    const drive = new FakeDrive();
    const three = addRosterState(teamState(), seedRosterFrom(teamState().rosters[0], "Patio", "rc"));
    const d = await new Device(drive, three).sync();
    drive.byName("roster-rb.json")!.trashed = true;
    drive.byName("roster-rc.json")!.trashed = true;
    await d.sync();
    expect(d.conflicts).toEqual([{ key: "removed-on-drive", kind: "removed-on-drive", reason: "removed-many", names: ["Front desk", "Patio"] }]);
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb", "rc"]);
    await d.sync({ "removed-on-drive": "local" });
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "roster-rc.json", "team.json"]);
  });

  it("one roster file trashed on Drive (by another device): removed here, as before", async () => {
    const { drive, d1 } = await synced();
    drive.byName("roster-rb.json")!.trashed = true;
    await d1.sync();
    expect(d1.state.rosters.map((r) => r.id)).toEqual(["ra"]);
  });

  it("a corrupt roster file is reported and skipped; the other files keep syncing", async () => {
    const { drive, d1 } = await synced();
    const d2 = await new Device(drive, teamState()).sync();
    drive.put("roster-rb.json", "{not json", true);
    d1.edit(setCell("ra", 0, 0, "u3"));
    await d1.sync();
    expect(d1.pushed).toEqual(["roster:ra"]);
    await d2.sync();
    expect(d2.problems).toEqual([{ key: "roster:rb", fileName: "roster-rb.json", name: "Front desk", kind: "unreadable" }]);
    expect(d2.state.rosters.find((r) => r.id === "ra")!.assignments[0][0]).toBe("u3");
    expect(d2.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]); // its own copy of rb kept
  });

  it("a roster file from a newer app version: reported, never overwritten (even when this device's is chosen)", async () => {
    const { drive, d1 } = await synced();
    const newer = { ...drive.json("roster-rb.json"), format: "roster-2" };
    drive.put("roster-rb.json", newer);
    const newerText = drive.byName("roster-rb.json")!.text;
    d1.edit(setCell("rb", 0, 0, "u2")).edit(setCell("ra", 0, 0, "u3"));
    await d1.sync();
    expect(d1.conflicts.map((c) => c.key)).toEqual(["roster:rb"]);
    await d1.sync({ "roster:rb": "local" });
    expect(d1.problems).toEqual([{ key: "roster:rb", fileName: "roster-rb.json", name: "Front desk", kind: "newer-version" }]);
    expect(drive.byName("roster-rb.json")!.text).toBe(newerText);
    expect(drive.json("roster-ra.json").roster.assignments[0][0]).toBe("u3");
  });

  it("a roster added by a newer app version (its file unreadable here): the team list is not written back without it", async () => {
    const { drive, d1 } = await synced();
    // the newer device adds roster rc in its own format and lists it
    const rc = { ...drive.json("roster-ra.json"), format: "roster-2" };
    drive.put("roster-rc.json", rc);
    const team = drive.json("team.json");
    drive.put("team.json", { ...team, rosters: [...team.rosters, { id: "rc", name: "Patio" }] });
    const teamText = drive.byName("team.json")!.text;
    await d1.sync();
    expect(d1.problems.map((p) => [p.key, p.kind])).toEqual([["roster:rc", "newer-version"]]);
    expect(d1.pushed).toEqual([]);
    expect(drive.byName("team.json")!.text).toBe(teamText);
    await d1.sync();
    expect(d1.pushed).toEqual([]);
    expect(drive.byName("team.json")!.text).toBe(teamText);
  });

  it("a team.json from a newer app version on a first sync: reported, nothing written or taken", async () => {
    const { drive } = await synced();
    drive.put("team.json", { ...drive.json("team.json"), format: "team-7" });
    const before = drive.names();
    const text = drive.byName("team.json")!.text;
    const d = await new Device(drive, renamePerson("u1", "Other")(teamState())).sync();
    expect(d.problems.map((p) => [p.key, p.kind])).toEqual([["team", "newer-version"]]);
    expect(d.conflicts).toEqual([]);
    expect(d.pushed).toEqual([]);
    expect(drive.names()).toEqual(before);
    expect(drive.byName("team.json")!.text).toBe(text);
    expect(d.state.userShiftData[0].user.name).toBe("Other");
  });

  it("a team.json with a newer schemaVersion is not uploaded", async () => {
    const { drive, d1 } = await synced();
    drive.put("team.json", { ...drive.json("team.json"), schemaVersion: 2 });
    const text = drive.byName("team.json")!.text;
    d1.edit(renamePerson("u1", "Other"));
    await d1.sync();
    if (d1.conflicts.length > 0) await d1.sync(Object.fromEntries(d1.conflicts.map((c) => [c.key, "local" as const])));
    expect(d1.problems.some((p) => p.key === "team" && p.kind === "newer-version")).toBe(true);
    expect(drive.byName("team.json")!.text).toBe(text);
    expect(d1.pushed).not.toContain("team");
  });

  it("a newer team schema skips roster pulls and pushes even when the roster format is still roster-1", async () => {
    const { drive, d1 } = await synced();
    const team = { ...drive.json("team.json"), schemaVersion: 2 };
    drive.put("team.json", team);
    const ra = drive.json("roster-ra.json");
    ra.roster.assignments[0][0] = "u9";
    drive.put("roster-ra.json", ra);
    const raText = drive.byName("roster-ra.json")!.text;
    const rbText = drive.byName("roster-rb.json")!.text;
    const teamText = drive.byName("team.json")!.text;
    d1.edit(setCell("rb", 0, 0, "u2"));
    await d1.sync();
    expect(d1.problems).toEqual([{ key: "team", fileName: "team.json", kind: "newer-version" }]);
    expect(d1.conflicts).toEqual([]);
    expect(d1.pushed).toEqual([]);
    expect(drive.byName("team.json")!.text).toBe(teamText);
    expect(drive.byName("roster-ra.json")!.text).toBe(raText);
    expect(drive.byName("roster-rb.json")!.text).toBe(rbText);
    expect(d1.state.rosters.find((r) => r.id === "ra")!.assignments[0][0]).toBe("u1");
    expect(d1.state.rosters.find((r) => r.id === "rb")!.assignments[0][0]).toBe("u2");
  });

  it('team.json schemaVersion "2" is newer-version: not read, not uploaded, rosters left alone', async () => {
    const team = (schemaVersion?: unknown, present = true) => {
      const raw: Record<string, unknown> = { format: "team-1", rosters: [] };
      if (present) raw.schemaVersion = schemaVersion;
      return raw;
    };
    expect(checkTeamFile(team(undefined, false))).toMatchObject({ ok: true });
    expect(checkTeamFile(team("1"))).toMatchObject({ ok: true });
    expect(checkTeamFile(team(1))).toMatchObject({ ok: true });
    for (const schemaVersion of ["2", 2]) {
      expect(checkTeamFile(team(schemaVersion))).toEqual({ ok: false, kind: "newer-version" });
    }
    for (const schemaVersion of [0, -1, 1.5, null, "nope"]) {
      expect(checkTeamFile(team(schemaVersion))).toEqual({ ok: false, kind: "malformed" });
    }

    const { drive, d1 } = await synced();
    drive.put("team.json", { ...drive.json("team.json"), schemaVersion: "2" });
    const teamText = drive.byName("team.json")!.text;
    const raText = drive.byName("roster-ra.json")!.text;
    d1.edit(setCell("ra", 0, 0, "u4"));
    await d1.sync();
    expect(d1.problems).toEqual([{ key: "team", fileName: "team.json", kind: "newer-version" }]);
    expect(d1.pushed).toEqual([]);
    expect(d1.conflicts).toEqual([]);
    expect(drive.byName("team.json")!.text).toBe(teamText);
    expect(drive.byName("roster-ra.json")!.text).toBe(raText);
  });

  it("an unreadable team.json on a regular pass: reported; roster edits still sync", async () => {
    const { drive, d1 } = await synced();
    drive.put("team.json", "garbage", true);
    d1.edit(setCell("ra", 1, 1, "u1"));
    await d1.sync();
    expect(d1.problems.map((p) => p.key)).toEqual(["team"]);
    expect(drive.json("roster-ra.json").roster.assignments[1][1]).toBe("u1");
  });

  it("a failure after k of n uploads, then the next pass: no loss, no duplicate files", async () => {
    const drive = new FakeDrive();
    const d = new Device(drive, addRosterState(teamState(), seedRosterFrom(teamState().rosters[0], "Patio", "rc")));
    let n = 0;
    drive.beforeUpload = () => {
      if (++n === 2) throw new Error("network");
    };
    await expect(d.sync()).rejects.toThrow("network");
    expect(drive.names()).toEqual(["roster-ra.json"]);
    drive.beforeUpload = null;
    await d.sync();
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "roster-rc.json", "team.json"]);
    noDuplicates(drive);
    const other = await new Device(drive, realDefault()).sync();
    expect(content(other.state)).toEqual(content(d.state));
  });
});

describe("4/5. same bytes are never a conflict", () => {
  it("an upload Drive applied whose answer was lost: next pass records it, no conflict, no upload", async () => {
    const { drive, d1 } = await synced();
    d1.edit((s) => ({ ...s, rosters: s.rosters.map((r) => (r.id === "ra" ? { ...r, assignments: [["u3", "u3", "u3"], ["u1", "u1", "u1"]] } : r)) }));
    drive.afterUpload = () => {
      throw new Error("answer lost");
    };
    await expect(d1.sync()).rejects.toThrow("answer lost");
    drive.afterUpload = null;
    const uploads = drive.uploads.length;
    await d1.sync();
    expect(d1.conflicts).toEqual([]);
    expect(drive.uploads.length).toBe(uploads);
    await d1.sync();
    expect(d1.pushed).toEqual([]);
  });

  it("the same edit made on two devices is not a conflict", async () => {
    const { drive, d1 } = await synced();
    const d2 = await new Device(drive, teamState()).sync();
    d1.edit(setCell("ra", 0, 0, "u3"));
    d2.edit(setCell("ra", 0, 0, "u3"));
    await d1.sync();
    await d2.sync();
    expect(d2.conflicts).toEqual([]);
    expect(d2.pushed).toEqual([]);
  });
});

describe("6. nothing is written or applied while a find-schedule run holds writing", () => {
  it("held mid-pass: stops before the next upload; nothing pulled is applied; resumes once released", async () => {
    const drive = new FakeDrive();
    const d = new Device(drive, teamState());
    let held = false;
    drive.afterUpload = () => {
      held = true;
    };
    await d.sync({}, { shouldPause: () => held });
    expect(d.paused).toBe(true);
    expect(drive.names()).toEqual(["roster-ra.json"]);
    drive.afterUpload = null;
    held = false;
    await d.sync({}, { shouldPause: () => held });
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
  });

  it("a download is not applied while held", async () => {
    const { drive, d1 } = await synced();
    const d2 = await new Device(drive, teamState()).sync();
    d1.edit(setCell("ra", 0, 0, "u3"));
    await d1.sync();
    const before = d2.state;
    const records = d2.records;
    let calls = 0;
    // held after the pass started (the run began meanwhile)
    await d2.sync({}, { shouldPause: () => ++calls > 1 });
    expect(d2.paused).toBe(true);
    expect(d2.state).toBe(before);
    expect(d2.records).toEqual(records);
  });
});

describe("7. the legacy migration keeps each roster's own signature", () => {
  it("the legacy file's open roster (B, solved) keeps its signature; this device's open roster (A) does not get it", async () => {
    const drive = new FakeDrive();
    const onB = solveOpen(switchRosterState(teamState(), "rb"));
    drive.put("roster-data.json", JSON.parse(JSON.stringify({ ...onB, syncStatus: "synced" })));
    const d = await new Device(drive, realDefault()).sync();
    const files: Record<string, RosterFile> = { ra: drive.json("roster-ra.json"), rb: drive.json("roster-rb.json") };
    expect(files.rb.roster.optimizationSignature).toBe(onB.optimizationSignature);
    expect(files.ra.roster.optimizationSignature).toBeUndefined();
    const onA = { ...d.state, ...mergeFiles(drive.json("team.json"), files, "ra") } as ShiftState;
    expect(judgeOpen(onA)).toBe("unsolved");
    expect(judgeOpen(switchRosterState(onA, "rb"))).toBe("optimal");
  });
});

describe("8. a fresh device and the first-sync question", () => {
  it("the app's real default takes Drive's data without asking and uploads nothing", async () => {
    const { drive, d1 } = await synced();
    const before = drive.names();
    const fresh = await new Device(drive, realDefault()).sync();
    expect(fresh.conflicts).toEqual([]);
    expect(fresh.pushed).toEqual([]);
    expect(drive.names()).toEqual(before);
    expect(content(fresh.state)).toEqual(content(d1.state));
    await fresh.sync();
    expect(fresh.pushed).toEqual([]);
  });

  it("Drive holding only an untouched default (another fresh device): this device's data is taken without asking", async () => {
    const drive = new FakeDrive();
    await new Device(drive, realDefault()).sync();
    expect(drive.names()).toEqual(["roster-default-roster.json", "team.json"]);
    const d = await new Device(drive, teamState()).sync();
    expect(d.conflicts).toEqual([]);
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
  });

  it("the question says what differs; 'keep mine' keeps Drive's own rosters too (no invisible orphans)", async () => {
    const drive = new FakeDrive();
    const theirs = addRosterState(teamState(), seedRosterFrom(teamState().rosters[0], "Patio", "rc"));
    await new Device(drive, theirs).sync();
    const mine = renamePerson("u1", "Alicia")(setCell("ra", 0, 0, "u3")(teamState()));
    const d = await new Device(drive, { ...mine, rosters: [...mine.rosters, { ...seedRosterFrom(mine.rosters[0], "Bar", "rd") }] }).sync();
    expect(d.conflicts).toEqual([
      { key: "only-here", kind: "only-here", reason: "only-here", names: ["Bar"] },
      {
        key: "all",
        kind: "all",
        reason: "first-sync",
        details: { onlyHere: ["Bar"], onlyOnDrive: ["Patio"], differing: ["Kitchen"], staffDiffers: true, staffHere: 3, staffOnDrive: 3 },
      },
    ]);
    await d.sync({ all: "local", "only-here": "local" });
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb", "rd", "rc"]);
    expect(d.state.userShiftData[0].user.name).toBe("Alicia");
    expect(drive.json("roster-ra.json").roster.assignments[0][0]).toBe("u3");
    expect(drive.json("team.json").rosters.map((r: any) => r.id)).toEqual(["ra", "rb", "rd", "rc"]);
    expect(drive.json("team.json").userShiftData[0].user.name).toBe("Alicia");
  });

  it("'use Drive' keeps this device's own rosters (uploaded), takes Drive's staff and differing rosters", async () => {
    const drive = new FakeDrive();
    const d1 = await new Device(drive, teamState()).sync();
    const mine = renamePerson("u1", "Alicia")(setCell("ra", 0, 0, "u3")(teamState()));
    const d = await new Device(drive, { ...mine, rosters: [...mine.rosters, seedRosterFrom(mine.rosters[0], "Bar", "rd")] }).sync();
    await d.sync({ all: "drive", "only-here": "local" });
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb", "rd"]);
    expect(d.state.userShiftData[0].user.name).toBe("Alice");
    expect(d.state.rosters[0].assignments[0][0]).toBe(d1.state.rosters[0].assignments[0][0]);
    expect(drive.names()).toContain("roster-rd.json");
    expect(drive.json("team.json").rosters.map((r: any) => r.id)).toEqual(["ra", "rb", "rd"]);
  });
});

describe("second review: an old app version still writing the legacy file (S4)", () => {
  it("is reported (read-only: the legacy content is never read), and only when it wrote after the migration", async () => {
    const drive = new FakeDrive();
    const legacy = JSON.parse(JSON.stringify({ ...teamState(), syncStatus: "synced" }));
    drive.put("roster-data.json", legacy);
    const hash = await sha256(JSON.stringify(legacy));
    const d = await new Device(drive, teamState(), { driveChecksum: hash, localChecksum: hash }).sync();
    expect(d.problems).toEqual([]); // the legacy file is older than the migration
    drive.downloads = [];
    drive.put("roster-data.json", { ...legacy, userShiftData: [] });
    await d.sync();
    expect(d.problems).toEqual([{ key: "legacy", fileName: "roster-data.json", kind: "old-app-writing" }]);
    expect(drive.downloads).not.toContain("roster-data.json");
    expect(d.state.userShiftData).toHaveLength(3);
  });
});

describe("second review: no silent resurrection (S1)", () => {
  const three = () => addRosterState(teamState(), seedRosterFrom(teamState().rosters[0], "Patio", "rc"));

  it("a device without records holding a roster deleted elsewhere is asked before adding it back", async () => {
    const drive = new FakeDrive();
    const a = await new Device(drive, three()).sync();
    a.edit((s) => removeRosterState(s, "rc"));
    await a.sync();
    const old = await new Device(drive, three()).sync();
    expect(old.conflicts).toEqual([{ key: "only-here", kind: "only-here", reason: "only-here", names: ["Patio"] }]);
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
    // "remove from this device": Drive's set wins
    await old.sync({ "only-here": "drive" });
    expect(old.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
    await old.sync();
    expect(old.conflicts).toEqual([]);
    expect(old.pushed).toEqual([]);
    await a.sync();
    expect(a.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
  });

  it("'add to Drive' adds it, and the other device gets it", async () => {
    const drive = new FakeDrive();
    const a = await new Device(drive, teamState()).sync();
    const other = await new Device(drive, three()).sync({ "only-here": "local" });
    expect(other.conflicts).toEqual([]);
    expect(drive.names()).toContain("roster-rc.json");
    expect(drive.json("team.json").rosters.map((r: any) => r.id)).toEqual(["ra", "rb", "rc"]);
    await a.sync();
    expect(a.state.rosters.map((r) => r.id)).toEqual(["ra", "rb", "rc"]);
  });

  it("an empty Drive is not asked about (first device)", async () => {
    const d = await new Device(new FakeDrive(), three()).sync();
    expect(d.conflicts).toEqual([]);
  });
});

describe("11. two devices, accounts", () => {
  it("two devices migrating at once: one team.json, the second device adopts the first's copy", async () => {
    const drive = new FakeDrive();
    const legacy = JSON.parse(JSON.stringify({ ...teamState(), syncStatus: "synced" }));
    drive.put("roster-data.json", legacy);
    const hash = await sha256(JSON.stringify(legacy));
    // What the first device writes, prepared on a copy.
    const other = new FakeDrive();
    other.put("roster-data.json", legacy);
    await new Device(other, teamState(), { driveChecksum: hash, localChecksum: hash }).sync();
    const written = ["roster-ra.json", "roster-rb.json", "team.json"].map((n) => [n, other.byName(n)!.text] as const);
    // The second device lists; right then the first device writes its copy.
    let first = true;
    drive.afterList = () => {
      if (!first) return;
      first = false;
      for (const [name, text] of written) drive.create(name, text);
    };
    const d2 = await new Device(drive, teamState(), { driveChecksum: hash, localChecksum: hash }).sync();
    noDuplicates(drive);
    expect(d2.conflicts).toEqual([]);
    expect(Object.keys(d2.records).sort()).toEqual(["roster:ra", "roster:rb", "team"]);
  });

  it("duplicate names (created at the very same time) resolve to the oldest copy on every device", () => {
    const files = [
      { id: "b", name: "team.json", createdTime: "2026-01-02" },
      { id: "a", name: "team.json", createdTime: "2026-01-01" },
      { id: "c", name: "team.json" },
    ];
    expect(canonicalByName(files).map((f) => f.id)).toEqual(["a"]);
    expect(canonicalByName([...files].reverse()).map((f) => f.id)).toEqual(["a"]);
  });

  it("another Google account with an empty Drive: asked before this device's data goes there", async () => {
    const { d1 } = await synced();
    const second = new FakeDrive();
    second.folderId = "folder-2";
    d1.drive = second;
    await d1.sync();
    expect(d1.conflicts).toEqual([{ key: "all", kind: "all", reason: "other-account" }]);
    expect(second.names()).toEqual([]);
    await d1.sync({ all: "drive" });
    expect(second.names()).toEqual([]);
    await d1.sync({ all: "local" });
    expect(second.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
  });

  it("another Google account with an empty Drive, this device untouched (default): not asked", async () => {
    const drive = new FakeDrive();
    const d = await new Device(drive, realDefault()).sync();
    const second = new FakeDrive();
    second.folderId = "folder-2";
    d.drive = second;
    await d.sync();
    expect(d.conflicts).toEqual([]);
  });

  it("another Google account with other data: compared and asked (records of the first account do not apply)", async () => {
    const { d1 } = await synced();
    const second = new FakeDrive();
    second.folderId = "folder-2";
    await new Device(second, renamePerson("u2", "Robert")(teamState())).sync();
    d1.drive = second;
    await d1.sync();
    expect(d1.conflicts.map((c) => c.key)).toEqual(["all"]);
  });

  it("an interrupted migration runs again: no duplicates, the legacy file untouched", async () => {
    const drive = new FakeDrive();
    drive.put("roster-data.json", JSON.parse(JSON.stringify({ ...teamState(), syncStatus: "synced" })));
    const legacyText = drive.byName("roster-data.json")!.text;
    const d = new Device(drive, realDefault());
    let n = 0;
    drive.beforeUpload = () => {
      if (++n === 2) throw new Error("network");
    };
    await expect(d.sync()).rejects.toThrow("network");
    drive.beforeUpload = null;
    await d.sync();
    noDuplicates(drive);
    expect(drive.byName("roster-data.json")!.text).toBe(legacyText);
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(drive.names()).toEqual(["roster-data.json", "roster-ra.json", "roster-rb.json", "team.json"]);
  });
});
