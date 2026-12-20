// Drive sync records belong to one Drive folder AND one local store: records that outlive the data
// they describe (local store lost) or point at another account never apply.
import { DRIVE_SYNC_RECORDS_KEY, openSyncRecords, readLastSyncRecords } from "../driveSyncRecords";
import { MemoryStorage } from "../../service/driveSync/__fixtures__/fakeDrive";

const rec = { local: "L", remote: "R" };

describe("sync records", () => {
  it("are kept per folder and local store id", () => {
    const storage = new MemoryStorage();
    openSyncRecords("F1", "local-a", storage).set("team", rec);
    expect(openSyncRecords("F1", "local-a", storage).get()).toEqual({ team: rec });
    // the local store was lost and recreated: a new id, no records (a first sync, never deletions)
    expect(openSyncRecords("F1", "local-b", storage).get()).toEqual({});
    expect(readLastSyncRecords("local-b", storage)).toEqual({});
    expect(readLastSyncRecords("local-a", storage)).toEqual({ team: rec });
  });

  it("another folder (another Google account) has none, and knows this store synced elsewhere", () => {
    const storage = new MemoryStorage();
    openSyncRecords("F1", "local-a", storage).set("team", rec);
    const other = openSyncRecords("F2", "local-a", storage);
    expect(other.get()).toEqual({});
    expect(other.elsewhere).toBe(true);
    expect(openSyncRecords("F1", "local-a", storage).elsewhere).toBe(false);
    expect(openSyncRecords("F2", "local-b", storage).elsewhere).toBe(false);
  });

  it("records written without a local store id (an earlier build) read as none", () => {
    const storage = new MemoryStorage();
    storage.setItem(DRIVE_SYNC_RECORDS_KEY, JSON.stringify({ folderId: "F1", files: { team: rec } }));
    expect(openSyncRecords("F1", "local-a", storage).get()).toEqual({});
    expect(openSyncRecords("F1", "local-a", storage).elsewhere).toBe(false);
  });

  it("removing a record keeps the others", () => {
    const storage = new MemoryStorage();
    const s = openSyncRecords("F1", "local-a", storage);
    s.set("team", rec);
    s.set("roster:a", rec);
    s.set("team", null);
    expect(s.get()).toEqual({ "roster:a": rec });
  });
});
