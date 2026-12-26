/**
 * The team's qualifications list between two devices. An empty list is absent from the files
 * (docs/superpowers/specs/staff-qualifications design A2), so a pull must replace the list, not merge it.
 */
import { Device, FakeDrive, renamePerson } from "../__fixtures__/fakeDrive";
import { teamState } from "../__fixtures__/state";
import { addQualification, removeQualification, setPeopleQualification } from "../../qualifications";

const DRIVER = { id: "q-driver00", name: "Driver" };
const withDriver = () => setPeopleQualification({ ...teamState(), qualifications: [DRIVER] }, ["u1"], DRIVER.id, true);

/** Two devices in sync, both with the list's only entry. */
async function twoWithDriver() {
  const drive = new FakeDrive();
  const a = await new Device(drive, withDriver()).sync();
  const b = await new Device(drive, withDriver()).sync();
  expect(b.conflicts).toEqual([]);
  expect(b.state.qualifications).toEqual([DRIVER]);
  return { drive, a, b };
}

describe("the qualifications list between two devices", () => {
  it("removing the last one reaches the other device, whose next edit does not bring it back", async () => {
    const { drive, a, b } = await twoWithDriver();
    await a.edit((s) => removeQualification(s, DRIVER.id)).sync();
    expect("qualifications" in drive.json("team.json")).toBe(false);

    await b.sync();
    expect(b.conflicts).toEqual([]);
    expect("qualifications" in b.state).toBe(false);
    expect(b.state.userShiftData[0].user.qualificationIds).toBeUndefined();

    await b.edit(renamePerson("u2", "Bobby")).sync();
    expect(b.pushed).toEqual(["team"]);
    expect("qualifications" in drive.json("team.json")).toBe(false);

    await a.sync();
    expect(a.state.userShiftData[1].user.name).toBe("Bobby");
    expect("qualifications" in a.state).toBe(false);
  });

  it("adding the first one reaches the other device", async () => {
    const drive = new FakeDrive();
    const a = await new Device(drive, teamState()).sync();
    const b = await new Device(drive, teamState()).sync();
    await a.edit((s) => addQualification(s, "Driver").state).sync();
    await b.sync();
    expect(b.conflicts).toEqual([]);
    expect(b.state.qualifications).toEqual([{ id: expect.any(String), name: "Driver" }]);
    expect(b.state.qualifications).toEqual(a.state.qualifications);
  });

  it("a pull of a roster file alone keeps the list", async () => {
    const { a, b } = await twoWithDriver();
    await a.edit((s) => ({ ...s, rosters: s.rosters.map((r) => (r.id === "rb" ? { ...r, assignments: [["u1", null, null, null]] } : r)) })).sync();
    expect(a.pushed).toEqual(["roster:rb"]);
    await b.sync();
    expect(b.state.rosters[1].assignments).toEqual([["u1", null, null, null]]);
    expect(b.state.qualifications).toEqual([DRIVER]);
  });

  it.each([
    ["drive", undefined],
    ["local", [DRIVER]],
  ] as const)("when both edited the team file, '%s' takes that side's list whole", async (choice, expected) => {
    const { a, b } = await twoWithDriver();
    await a.edit((s) => removeQualification(s, DRIVER.id)).sync();
    await b.edit(renamePerson("u2", "Bobby")).sync();
    expect(b.conflicts.map((c) => c.key)).toEqual(["team"]);
    await b.sync({ team: choice });
    expect(b.conflicts).toEqual([]);
    expect(b.state.qualifications).toEqual(expected);
    await a.sync();
    expect(a.state.qualifications).toEqual(expected);
  });
});
