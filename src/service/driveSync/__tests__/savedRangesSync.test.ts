/** The team's saved ranges between two devices: an empty list is absent, so a pull must replace the list, not merge it. */
import { Device, FakeDrive, renamePerson } from "../__fixtures__/fakeDrive";
import { teamState } from "../__fixtures__/state";
import { addSavedRange, removeSavedRange } from "../../savedRanges";

const LUNCH = { id: "r-1", name: "Lunch service", start: "11:00", end: "15:30" };

it("adding the first one reaches the other device", async () => {
  const drive = new FakeDrive();
  const a = await new Device(drive, teamState()).sync();
  const b = await new Device(drive, teamState()).sync();
  await a.edit((s) => addSavedRange(s, LUNCH, []).state).sync();
  expect(a.pushed).toEqual(["team"]);
  await b.sync();
  expect(b.conflicts).toEqual([]);
  expect(b.state.savedRanges).toEqual([{ ...LUNCH, id: expect.any(String) }]);
  expect(b.state.savedRanges).toEqual(a.state.savedRanges);
});

it("removing the last one reaches the other device, whose next edit does not bring it back", async () => {
  const drive = new FakeDrive();
  const a = await new Device(drive, { ...teamState(), savedRanges: [LUNCH] }).sync();
  const b = await new Device(drive, { ...teamState(), savedRanges: [LUNCH] }).sync();
  await a.edit((s) => removeSavedRange(s, LUNCH.id).state).sync();
  await b.sync();
  expect(b.conflicts).toEqual([]);
  expect("savedRanges" in b.state).toBe(false);
  await b.edit(renamePerson("u2", "Bobby")).sync();
  expect(b.pushed).toEqual(["team"]);
  expect("savedRanges" in drive.json("team.json")).toBe(false);
});
