/**
 * Drive's folder listing (files.list with a query) is eventually consistent: a file can be missing
 * from one listing while it exists. A synced file missing from a listing is acted on (removed here,
 * or written again) only once reading it by its recorded id confirms it is gone.
 */
import { teamState } from "../__fixtures__/state";
import { Device, FakeDrive, setCell } from "../__fixtures__/fakeDrive";
import { DRIVE_SYNC_RECORDS_KEY } from "../../../lib/driveSyncRecords";

async function synced() {
  const drive = new FakeDrive();
  const d = await new Device(drive, teamState()).sync();
  expect(d.records["roster:rb"].fileId).toBe(drive.byName("roster-rb.json")!.id);
  return { drive, d };
}

describe("a listing that lags behind", () => {
  it("hides a roster file: nothing removed here, team.json not written without it", async () => {
    const { drive, d } = await synced();
    const team = drive.byName("team.json")!.text;
    drive.hiddenFromList.add("roster-rb.json");
    await d.sync();
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(drive.byName("team.json")!.text).toBe(team);
    drive.hiddenFromList.clear();
    await d.sync();
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(drive.json("team.json").rosters.map((r: any) => r.id)).toEqual(["ra", "rb"]);
  });

  it("hides a roster file this device changed: no 'deleted on another device' question", async () => {
    const { drive, d } = await synced();
    d.edit(setCell("rb", 0, 0, "u2"));
    drive.hiddenFromList.add("roster-rb.json");
    await d.sync();
    expect(d.conflicts).toEqual([]);
    drive.hiddenFromList.clear();
    await d.sync();
    expect(drive.json("roster-rb.json").roster.assignments[0][0]).toBe("u2");
  });

  it("hides team.json: no second team.json is created, nothing else done that pass", async () => {
    const { drive, d } = await synced();
    drive.hiddenFromList.add("team.json");
    await d.sync();
    expect([...drive.files.values()].filter((f) => f.name === "team.json")).toHaveLength(1);
    expect(d.pushed).toEqual([]);
    drive.hiddenFromList.clear();
    await d.sync();
    expect(d.conflicts).toEqual([]);
  });

  it("a file really trashed is still handled as before (removed here)", async () => {
    const { drive, d } = await synced();
    drive.byName("roster-rb.json")!.trashed = true;
    await d.sync();
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra"]);
  });

  it("the direct read fails: no action this pass; the next pass acts", async () => {
    const { drive, d } = await synced();
    drive.byName("roster-rb.json")!.trashed = true;
    drive.getFileFails = true;
    await d.sync();
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    drive.getFileFails = false;
    await d.sync();
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra"]);
  });

  it("records without a file id (written before) get it from the listing; missing ones are never removed on a guess", async () => {
    const { drive, d } = await synced();
    const raw = JSON.parse(d.storage.getItem(DRIVE_SYNC_RECORDS_KEY)!);
    for (const k of Object.keys(raw.files)) delete raw.files[k].fileId;
    d.storage.setItem(DRIVE_SYNC_RECORDS_KEY, JSON.stringify(raw));
    drive.hiddenFromList.add("roster-rb.json");
    await d.sync();
    expect(d.state.rosters.map((r) => r.id)).toEqual(["ra", "rb"]);
    expect(d.records["roster:ra"].fileId).toBe(drive.byName("roster-ra.json")!.id);
    drive.hiddenFromList.clear();
    await d.sync();
    expect(d.records["roster:rb"].fileId).toBe(drive.byName("roster-rb.json")!.id);
  });
});
