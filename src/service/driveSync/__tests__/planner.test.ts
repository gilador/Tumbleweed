import { planFile, planSync, planFirstSync, type FilePlanInput } from "../planner";

const rec = { local: "L0", remote: "R0" };
const roster = (local: string | null, record: typeof rec | null, remote: string | null): FilePlanInput => ({ key: "roster:a", local, record, remote });
const team = (local: string | null, record: typeof rec | null, remote: string | null): FilePlanInput => ({ key: "team", local, record, remote });

describe("planFile: decision table", () => {
  // [description, input, action, reason]
  const rows: [string, FilePlanInput, string, string | undefined][] = [
    ["unchanged on both sides", roster("L0", rec, "R0"), "none", undefined],
    ["changed here only", roster("L1", rec, "R0"), "push", undefined],
    ["changed on Drive only", roster("L0", rec, "R1"), "pull", undefined],
    ["changed on both", roster("L1", rec, "R1"), "conflict", "both-changed"],
    ["never synced, both exist", roster("L1", null, "R1"), "compare", undefined],
    ["never synced, only here", roster("L1", null, null), "create", undefined],
    ["never synced, only on Drive (added elsewhere)", roster(null, null, "R1"), "pull", undefined],
    ["removed on Drive, unchanged here", roster("L0", rec, null), "delete-local", undefined],
    ["removed on Drive, changed here", roster("L1", rec, null), "conflict", "deleted-remotely"],
    ["removed here, unchanged on Drive", roster(null, rec, "R0"), "trash-remote", undefined],
    ["removed here, changed on Drive", roster(null, rec, "R1"), "conflict", "deleted-locally"],
    ["gone on both sides", roster(null, rec, null), "forget", undefined],
    ["nothing anywhere", roster(null, null, null), "none", undefined],
    ["team file missing on Drive is written again (never a deletion)", team("L0", rec, null), "create", undefined],
    ["team file missing on Drive, changed here", team("L1", rec, null), "create", undefined],
    ["team unchanged", team("L0", rec, "R0"), "none", undefined],
    ["team changed on both", team("L1", rec, "R1"), "conflict", "both-changed"],
  ];
  it.each(rows)("%s", (_d, input, action, reason) => {
    const plan = planFile(input);
    expect(plan.action).toBe(action);
    expect(plan.reason).toBe(reason);
  });

  it("planSync puts the team file first", () => {
    expect(planSync([roster("L1", rec, "R0"), team("L0", rec, "R0")]).map((p) => p.key)).toEqual(["team", "roster:a"]);
  });
});

describe("planner: two devices", () => {
  // Each device compares with its own record of the last sync; Drive's version is shared.
  it("different rosters edited on each device: each pushes its own and pulls the other's", () => {
    // Device 1 edited A and pushed it (Drive A: R1). Device 2 edited B.
    const d2a = planFile({ key: "roster:a", local: "A0", record: { local: "A0", remote: "RA0" }, remote: "RA1" });
    const d2b = planFile({ key: "roster:b", local: "B1", record: { local: "B0", remote: "RB0" }, remote: "RB0" });
    expect([d2a.action, d2b.action]).toEqual(["pull", "push"]);
    // Device 1 then sees B changed on Drive, A as it left it
    const d1a = planFile({ key: "roster:a", local: "A1", record: { local: "A1", remote: "RA1" }, remote: "RA1" });
    const d1b = planFile({ key: "roster:b", local: "B0", record: { local: "B0", remote: "RB0" }, remote: "RB1" });
    expect([d1a.action, d1b.action]).toEqual(["none", "pull"]);
  });

  it("the same roster edited on both: the second to sync is asked", () => {
    expect(planFile({ key: "roster:a", local: "A2", record: { local: "A0", remote: "RA0" }, remote: "RA1" })).toEqual({
      key: "roster:a",
      action: "conflict",
      reason: "both-changed",
    });
  });

  it("one device offline then back: its edits push, everything changed meanwhile pulls, both-changed asks", () => {
    const back = [
      { key: "team", local: "T0", record: { local: "T0", remote: "RT0" }, remote: "RT3" },
      { key: "roster:a", local: "A5", record: { local: "A0", remote: "RA0" }, remote: "RA0" },
      { key: "roster:b", local: "B0", record: { local: "B0", remote: "RB0" }, remote: "RB2" },
      { key: "roster:c", local: "C1", record: { local: "C0", remote: "RC0" }, remote: "RC1" },
    ].map(planFile);
    expect(back.map((p) => p.action)).toEqual(["pull", "push", "pull", "conflict"]);
  });
});

describe("planFirstSync", () => {
  it.each([
    [{ remoteExists: false, equal: false }, "create"],
    [{ remoteExists: true, equal: true }, "adopt"],
    [{ remoteExists: true, equal: false }, "conflict"],
    [{ remoteExists: true, equal: false, legacy: { remoteChanged: false, localChanged: true } }, "push-all"],
    [{ remoteExists: true, equal: false, legacy: { remoteChanged: true, localChanged: false } }, "pull-all"],
    [{ remoteExists: true, equal: false, legacy: { remoteChanged: true, localChanged: true } }, "conflict"],
    [{ remoteExists: true, equal: false, legacy: { remoteChanged: false, localChanged: false } }, "conflict"],
  ] as const)("%j -> %s", (input, expected) => {
    expect(planFirstSync(input)).toBe(expected);
  });
});
