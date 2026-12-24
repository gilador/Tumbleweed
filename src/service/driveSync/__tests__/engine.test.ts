/**
 * Sync passes between devices over an in-memory Drive folder: per-roster files, conflicts, removals,
 * the migration from the legacy single file, and an old app version still writing that file.
 */
import { runSyncPass } from "../engine";
import { canonicalizeState, mergeFiles, type RosterFile, type TeamFile } from "../files";
import { switchRosterState, removeRosterState, addRosterState, seedRosterFrom } from "../../rosterTransitions";
import { persisted, solveOpen, teamState, judgeOpen, grid, POSTS_A, HOURS_A } from "../__fixtures__/state";
import { Device, FakeDrive, content, renamePerson, setCell, sha256 } from "../__fixtures__/fakeDrive";
import type { ShiftState } from "../../../stores/shiftStore";

async function twoSyncedDevices() {
  const drive = new FakeDrive();
  const d1 = await new Device(drive, teamState()).sync();
  const d2 = await new Device(drive, { ...teamState(), rosters: [], userShiftData: [] } as ShiftState).sync();
  expect(d2.conflicts.map((c) => c.key)).toEqual(["all"]);
  await d2.sync({ all: "drive" });
  expect(d2.conflicts).toEqual([]);
  expect(content(d2.state)).toEqual(content(d1.state));
  return { drive, d1, d2 };
}

describe("first connection", () => {
  it("an empty folder gets team.json and one file per roster; the legacy file is never written", async () => {
    const drive = new FakeDrive();
    const d1 = await new Device(drive, teamState()).sync();
    expect(drive.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
    expect(d1.pushed.sort()).toEqual(["roster:ra", "roster:rb", "team"]);
    const team: TeamFile = drive.json("team.json");
    expect(team.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect("activeRosterId" in team).toBe(false);
    // a second pass does nothing
    await d1.sync();
    expect(d1.pushed).toEqual([]);
  });

  it("a device with different local data is asked once (never silently replaced); Drive's choice takes it all", async () => {
    await twoSyncedDevices();
  });

  it("a device with the same data only records it", async () => {
    const drive = new FakeDrive();
    await new Device(drive, teamState()).sync();
    const d2 = await new Device(drive, teamState()).sync();
    expect(d2.conflicts).toEqual([]);
    expect(d2.pushed).toEqual([]);
    expect(Object.keys(d2.records).sort()).toEqual(["roster:ra", "roster:rb", "team"]);
  });

  it("choosing this device's data writes it over Drive's", async () => {
    const drive = new FakeDrive();
    await new Device(drive, teamState()).sync();
    const mine = renamePerson("u1", "Alicia")(teamState());
    const d2 = await new Device(drive, mine).sync();
    await d2.sync({ all: "local" });
    expect(drive.json("team.json").userShiftData[0].user.name).toBe("Alicia");
  });
});

describe("two devices", () => {
  it("a tab switch uploads nothing", async () => {
    const { d1 } = await twoSyncedDevices();
    d1.edit((s) => switchRosterState(s, "rb"));
    await d1.sync();
    expect(d1.pushed).toEqual([]);
    expect(d1.conflicts).toEqual([]);
  });

  it("different rosters edited on each device: both edits end up on both, no question", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit(setCell("ra", 0, 0, "u3"));
    d2.edit(setCell("rb", 0, 3, "u2"));
    await d1.sync();
    expect(d1.pushed).toEqual(["roster:ra"]);
    await d2.sync();
    expect(d2.conflicts).toEqual([]);
    expect(d2.pushed).toEqual(["roster:rb"]);
    await d1.sync();
    expect(d1.conflicts).toEqual([]);
    expect(content(d1.state)).toEqual(content(d2.state));
    expect(d1.state.rosters.find((r) => r.id === "rb")!.assignments[0][3]).toBe("u2");
    expect(d2.state.rosters.find((r) => r.id === "ra")!.assignments[0][0]).toBe("u3");
  });

  it("the same roster edited on both: the second device is asked about that roster, by name", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit(setCell("ra", 0, 0, "u3"));
    d2.edit(setCell("ra", 0, 0, "u2"));
    await d1.sync();
    await d2.sync();
    expect(d2.conflicts).toEqual([{ key: "roster:ra", kind: "roster", name: "Kitchen", reason: "both-changed" }]);
    // local edits are not overwritten while the question is open
    expect(d2.state.rosters[0].assignments[0][0]).toBe("u2");
    await d2.sync({ "roster:ra": "local" });
    expect(drive(d2).json("roster-ra.json").roster.assignments[0][0]).toBe("u2");
    await d1.sync();
    expect(d1.conflicts).toEqual([]);
    expect(d1.state.rosters[0].assignments[0][0]).toBe("u2");
  });

  it("the same roster edited on both, Drive chosen: this device takes Drive's roster, others untouched", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit(setCell("ra", 0, 0, "u3"));
    d2.edit(setCell("ra", 0, 0, "u2")).edit(setCell("rb", 0, 0, "u1"));
    await d1.sync();
    await d2.sync();
    await d2.sync({ "roster:ra": "drive" });
    expect(d2.state.rosters[0].assignments[0][0]).toBe("u3");
    expect(d2.state.rosters[1].assignments[0][0]).toBe("u1");
  });

  it("one device offline then back: its edits push, the other's pull, a roster both changed asks", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    // d2 offline: edits roster A twice and roster B
    d2.edit(setCell("ra", 1, 1, "u1")).edit(setCell("ra", 1, 2, "u2")).edit(setCell("rb", 0, 1, "u3"));
    // d1 meanwhile: staff rename (team) and roster B
    d1.edit(renamePerson("u3", "Caroline")).edit(setCell("rb", 0, 2, "u3"));
    await d1.sync();
    expect(d1.pushed.sort()).toEqual(["roster:rb", "team"]);
    await d2.sync();
    expect(d2.conflicts.map((c) => c.key)).toEqual(["roster:rb"]);
    expect(d2.state.userShiftData[2].user.name).toBe("Caroline"); // team pulled
    expect(d2.state.rosters[0].assignments[1][1]).toBe("u1"); // own A kept
    await d2.sync({ "roster:rb": "local" });
    await d1.sync();
    expect(content(d1.state)).toEqual(content(d2.state));
  });

  it("staff changed on both devices: one question about the staff list", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit(renamePerson("u1", "A1"));
    d2.edit(renamePerson("u2", "B2"));
    await d1.sync();
    await d2.sync();
    expect(d2.conflicts).toEqual([{ key: "team", kind: "team", reason: "both-changed" }]);
  });

  it("solved signatures travel per roster", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit(solveOpen).edit((s) => solveOpen(switchRosterState(s, "rb")));
    await d1.sync();
    await d2.sync();
    expect(d2.state.activeRosterId).toBe("ra"); // its own open roster kept
    expect(judgeOpen(d2.state)).toBe("optimal");
    expect(judgeOpen(switchRosterState(d2.state, "rb"))).toBe("optimal");
  });
});

describe("rosters added and removed", () => {
  it("a roster added on one device appears on the other", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit((s) => addRosterState(s, seedRosterFrom(s.rosters[0], "Patio", "rc")));
    await d1.sync();
    expect(drive(d1).names()).toContain("roster-rc.json");
    expect(drive(d1).json("team.json").rosters.map((r: any) => r.id)).toEqual(["ra", "rb", "rc"]);
    await d2.sync();
    expect(d2.state.rosters.map((r) => r.id)).toEqual(["ra", "rb", "rc"]);
    expect(d2.conflicts).toEqual([]);
  });

  it("rosters added on both devices are both kept", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit((s) => addRosterState(s, seedRosterFrom(s.rosters[0], "Patio", "rc")));
    d2.edit((s) => addRosterState(s, seedRosterFrom(s.rosters[0], "Bar", "rd")));
    await d1.sync();
    await d2.sync();
    // the team file changed on both: asked; keeping this device's list still keeps the other's roster file
    expect(d2.conflicts.map((c) => c.key)).toEqual(["team"]);
    await d2.sync({ team: "drive" });
    expect(d2.state.rosters.map((r) => r.id)).toEqual(["ra", "rb", "rc", "rd"]);
    await d2.sync();
    await d1.sync();
    expect(d1.state.rosters.map((r) => r.id)).toEqual(["ra", "rb", "rc", "rd"]);
  });

  it("a roster removed on one device: its file goes to the Drive trash (not deleted) and the other device drops it", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit((s) => removeRosterState(s, "rb"));
    await d1.sync();
    const file = [...drive(d1).files.values()].find((f) => f.name === "roster-rb.json")!;
    expect(file.trashed).toBe(true); // still there, in the trash
    expect(drive(d1).json("team.json").rosters.map((r: any) => r.id)).toEqual(["ra"]);
    await d2.sync();
    expect(d2.conflicts).toEqual([]);
    expect(d2.state.rosters.map((r) => r.id)).toEqual(["ra"]);
    expect(d2.state.userShiftData.every((u) => !("rb" in (u.constraintsByRoster ?? {})))).toBe(true);
  });

  it("removed on one device but edited on the other: asked; keeping it brings it back", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit((s) => removeRosterState(s, "rb"));
    d2.edit(setCell("rb", 0, 0, "u2"));
    await d1.sync();
    await d2.sync();
    expect(d2.conflicts).toEqual([{ key: "roster:rb", kind: "roster", name: "Front desk", reason: "deleted-remotely" }]);
    await d2.sync({ "roster:rb": "local" });
    expect(drive(d2).json("roster-rb.json").roster.assignments[0][0]).toBe("u2");
    expect(drive(d2).json("team.json").rosters.map((r: any) => r.id)).toEqual(["ra", "rb"]);
    await d1.sync();
    expect(d1.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
  });

  it("removed here but edited on the other device: asked; Drive brings it back", async () => {
    const { d1, d2 } = await twoSyncedDevices();
    d1.edit(setCell("rb", 0, 0, "u2"));
    d2.edit((s) => removeRosterState(s, "rb"));
    await d1.sync();
    await d2.sync();
    expect(d2.conflicts).toEqual([{ key: "roster:rb", kind: "roster", name: "Front desk", reason: "deleted-locally" }]);
    await d2.sync({ "roster:rb": "drive" });
    expect(d2.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(d2.state.rosters[1].assignments[0][0]).toBe("u2");
  });
});

describe("migration from the legacy single file", () => {
  /** The legacy file as the old version wrote it: the whole state (with the open roster and sync status). */
  const legacyOf = (s: ShiftState) => JSON.parse(JSON.stringify({ ...s, syncStatus: "synced" }));

  it("a device in sync with the legacy file writes the per-file copy; every roster, person, availability and assignment intact; the legacy file untouched", async () => {
    const drive = new FakeDrive();
    const s = solveOpen(teamState());
    const legacy = legacyOf(s);
    drive.put("roster-data.json", legacy);
    const before = drive.byName("roster-data.json")!.text;
    const hash = await sha256(JSON.stringify(legacy));
    const d = await new Device(drive, s, { driveChecksum: hash, localChecksum: hash }).sync();
    expect(d.conflicts).toEqual([]);
    expect(drive.names()).toEqual(["roster-data.json", "roster-ra.json", "roster-rb.json", "team.json"]);
    expect(drive.byName("roster-data.json")!.text).toBe(before);
    // the per-file copy describes exactly the legacy data
    const rosters: Record<string, RosterFile> = { ra: drive.json("roster-ra.json"), rb: drive.json("roster-rb.json") };
    const rebuilt = mergeFiles(drive.json("team.json"), rosters, legacy.activeRosterId);
    expect(rebuilt).toEqual(canonicalizeState(persisted(legacy)));
    expect(rebuilt.rosters.map((r) => r.assignments)).toEqual(s.rosters.map((r) => r.assignments));
    expect(rebuilt.userShiftData.map((u) => u.constraintsByRoster)).toEqual(s.userShiftData.map((u) => u.constraintsByRoster));
    expect(rebuilt.optimizationSignature).toBe(s.optimizationSignature);
  });

  it("a device with other data (never synced) is asked; Drive's staff is taken, its own roster kept, and the per-file copy written", async () => {
    const drive = new FakeDrive();
    const s = teamState();
    drive.put("roster-data.json", legacyOf(s));
    const mine = { ...teamState(), rosters: [{ ...s.rosters[0], id: "my-roster", name: "Mine" }], userShiftData: [] } as ShiftState;
    const d = await new Device(drive, { ...mine, activeRosterId: "my-roster" }).sync();
    expect(d.conflicts.map((c) => c.key)).toEqual(["all"]);
    expect(d.conflicts[0].details).toEqual({ onlyHere: ["Mine"], onlyOnDrive: ["Kitchen", "Front desk"], differing: [], staffDiffers: true, staffHere: 0, staffOnDrive: 3 });
    expect(drive.names()).toEqual(["roster-data.json"]); // nothing written while asking
    await d.sync({ all: "drive" });
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb", "my-roster"]);
    expect(d.state.userShiftData.map((u) => u.user.id)).toEqual(["u1", "u2", "u3"]);
    expect(content(d.state).rosters.ra).toEqual(content(s).rosters.ra);
    expect(drive.names()).toEqual(["roster-data.json", "roster-my-roster.json", "roster-ra.json", "roster-rb.json", "team.json"]);
    await d.sync();
    expect(d.pushed).toEqual([]);
  });

  it("a legacy file in the oldest format (one roster at the top level) is migrated too", async () => {
    const drive = new FakeDrive();
    const g = grid(POSTS_A, HOURS_A, [[0, 0]]);
    drive.put("roster-data.json", {
      posts: POSTS_A,
      hours: HOURS_A,
      userShiftData: [{ user: { id: "u1", name: "Alice" }, constraints: g, totalAssignments: 0 }],
      hasInitialized: true,
      assignments: [["u1", null, null], [null, null, null]],
      manuallyEditedSlots: {},
      customCellDisplayNames: {},
      startTime: "08:00",
      endTime: "20:00",
      restTime: 8,
      scheduleMode: "24h",
      startDate: null,
      cachedWeeklyState: null,
    });
    const d = await new Device(drive, teamState()).sync();
    await d.sync({ all: "drive" });
    // Drive's roster added, this device's rosters kept (only on one side: kept on either choice)
    expect(d.state.rosters.map((r) => r.id)).toEqual(["migrated-roster-1", "ra", "rb"]);
    expect(d.state.rosters[0].assignments[0][0]).toBe("u1");
    expect(d.state.userShiftData.map((u) => u.user.id)).toEqual(["u1"]);
    expect(d.state.userShiftData[0].constraintsByRoster!["migrated-roster-1"][0][0].availability).toBe(false);
    expect(drive.names()).toContain("roster-migrated-roster-1.json");
  });

  it("this device unchanged since its last legacy sync, the per-file copy already made elsewhere: taken without a question", async () => {
    const drive = new FakeDrive();
    const d1 = await new Device(drive, renamePerson("u1", "Newer")(teamState())).sync();
    expect(d1.conflicts).toEqual([]);
    const old = teamState();
    const d2 = await new Device(drive, old, { driveChecksum: "x", localChecksum: "x" }).sync();
    expect(d2.conflicts).toEqual([]);
    expect(d2.state.userShiftData[0].user.name).toBe("Newer");
  });

  it("after migration the legacy file is never read again: the old version's writes there change nothing", async () => {
    const drive = new FakeDrive();
    drive.put("roster-data.json", legacyOf(teamState()));
    const hash = await sha256(JSON.stringify(drive.json("roster-data.json")));
    const d = await new Device(drive, teamState(), { driveChecksum: hash, localChecksum: hash }).sync();
    drive.downloads = [];
    // the old version keeps writing its single file
    drive.put("roster-data.json", legacyOf(renamePerson("u1", "From old app")(teamState())));
    await d.sync();
    // a brand-new device too: it reads team.json, never the legacy file
    const fresh = await new Device(drive, teamState()).sync();
    expect(drive.downloads).not.toContain("roster-data.json");
    expect(d.state.userShiftData[0].user.name).toBe("Alice");
    expect(fresh.conflicts).toEqual([]);
    expect(fresh.state.userShiftData[0].user.name).toBe("Alice");
  });
});

describe("downloads are recorded only once applied", () => {
  it("a pass whose result is not applied leaves the records as they were", async () => {
    const { drive: dr, d1, d2 } = await twoSyncedDevices();
    d1.edit(setCell("ra", 0, 0, "u3"));
    await d1.sync();
    const before = { ...d2.records };
    const result = await runSyncPass({ io: dr.io(), sha256, openRecords: d2.openRecords, local: persisted(d2.state) });
    expect(result.next).not.toBeNull();
    expect(d2.records).toEqual(before); // not applied: nothing recorded
  });
});

describe("roster names live only in team.json", () => {
  it("a roster removed here but changed on Drive is asked about by its name (read from team.json)", async () => {
    const dr = new FakeDrive();
    const d1 = await new Device(dr, teamState()).sync();
    const d2 = await new Device(dr, teamState()).sync();
    d1.edit(setCell("rb", 0, 0, "u2"));
    d2.edit((s) => removeRosterState(s, "rb"));
    await d1.sync();
    await d2.sync();
    expect(d2.conflicts).toEqual([{ key: "roster:rb", kind: "roster", name: "Front desk", reason: "deleted-locally" }]);
  });

  describe("a roster removed here but changed on Drive", () => {
    /** d2 removed a roster, d1 changed it; d2 is asked. */
    async function asked(removedId = "rb") {
      const dr = new FakeDrive();
      const d1 = await new Device(dr, teamState()).sync();
      const d2 = await new Device(dr, teamState()).sync();
      d1.edit(setCell(removedId, 0, 0, "u2"));
      d2.edit((s) => removeRosterState(s, removedId));
      await d1.sync();
      const team = dr.byName("team.json")!.text;
      await d2.sync();
      expect(d2.conflicts.map((c) => c.key)).toEqual([`roster:${removedId}`]);
      return { dr, d1, d2, team };
    }
    const names = (d: Device) => Object.fromEntries(d.state.rosters.map((r) => [r.id, r.name]));
    const NAMES = { ra: "Kitchen", rb: "Front desk" };

    it("team.json is not written without it while the question is open, also with staff edits here", async () => {
      const { dr, d2, team } = await asked();
      expect(d2.pushed).toEqual([]);
      d2.edit(renamePerson("u1", "Alicia"));
      await d2.sync();
      expect(d2.conflicts.map((c) => c.key)).toEqual(["roster:rb"]);
      expect(dr.byName("team.json")!.text).toBe(team);
    });

    it.each(["ra", "rb"])("Drive chosen: %s comes back with its name, on both devices, and staff edits here are sent", async (id) => {
      const { dr, d1, d2 } = await asked(id);
      d2.edit(renamePerson("u1", "Alicia"));
      await d2.sync({ [`roster:${id}`]: "drive" });
      expect(d2.conflicts).toEqual([]);
      expect(names(d2)).toEqual(NAMES);
      expect(Object.fromEntries(dr.json("team.json").rosters.map((r: { id: string; name: string }) => [r.id, r.name]))).toEqual(NAMES);
      expect(dr.json("team.json").userShiftData[0].user.name).toBe("Alicia");
      await d1.sync();
      expect(d1.conflicts).toEqual([]);
      expect(names(d1)).toEqual(NAMES);
      await d2.sync();
      expect(d2.pushed).toEqual([]);
    });

    it("Drive chosen but the result is not applied: Drive still has the name for the next time", async () => {
      const { dr, d2, team } = await asked();
      const input = { io: dr.io(), sha256, openRecords: d2.openRecords, local: persisted(d2.state) };
      const result = await runSyncPass({ ...input, resolutions: { "roster:rb": "drive" } });
      expect(result.next!.rosters.find((r) => r.id === "rb")!.name).toBe("Front desk");
      expect(dr.byName("team.json")!.text).toBe(team);
      await d2.sync();
      await d2.sync({ "roster:rb": "drive" });
      expect(names(d2)).toEqual(NAMES);
    });

    it("this device chosen: it is removed on Drive and team.json follows", async () => {
      const { dr, d2 } = await asked();
      await d2.sync({ "roster:rb": "local" });
      expect(d2.conflicts).toEqual([]);
      expect(dr.names()).toEqual(["roster-ra.json", "team.json"]);
      expect(dr.json("team.json").rosters).toEqual([{ id: "ra", name: "Kitchen" }]);
    });

    it("two removed here, one of them changed on Drive: after confirming, the changed one still comes back with its name", async () => {
      const dr = new FakeDrive();
      const three = addRosterState(teamState(), seedRosterFrom(teamState().rosters[0], "Patio", "rc"));
      const d1 = await new Device(dr, three).sync();
      const d2 = await new Device(dr, three).sync();
      d1.edit(setCell("rb", 0, 0, "u2"));
      d2.edit((s) => removeRosterState(removeRosterState(s, "rb"), "rc"));
      await d1.sync();
      await d2.sync();
      await d2.sync({ "removed-here": "local" });
      expect(d2.conflicts.map((c) => c.key)).toEqual(["roster:rb"]);
      await d2.sync({ "roster:rb": "drive" });
      expect(names(d2)).toEqual(NAMES);
      expect(dr.names()).toEqual(["roster-ra.json", "roster-rb.json", "team.json"]);
      expect(dr.json("team.json").rosters.map((r: { name: string }) => r.name)).toEqual(["Kitchen", "Front desk"]);
      await d1.sync();
      expect(names(d1)).toEqual(NAMES);
    });

    it("the staff list changed on both sides too: each question is asked once, the roster keeps its name", async () => {
      const { dr, d1, d2 } = await asked();
      d1.edit(renamePerson("u2", "Bobby"));
      d2.edit(renamePerson("u1", "Alicia"));
      await d1.sync();
      await d2.sync();
      expect(d2.conflicts.map((c) => c.key).sort()).toEqual(["roster:rb", "team"]);
      await d2.sync({ "roster:rb": "drive", team: "local" });
      expect(d2.conflicts).toEqual([]);
      expect(names(d2)).toEqual(NAMES);
      expect(dr.json("team.json").rosters.map((r: { name: string }) => r.name)).toEqual(["Kitchen", "Front desk"]);
      expect(dr.json("team.json").userShiftData[0].user.name).toBe("Alicia");
    });
  });
});

function drive(d: Device): FakeDrive {
  return d.drive;
}
