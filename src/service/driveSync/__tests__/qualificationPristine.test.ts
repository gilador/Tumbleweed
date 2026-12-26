/**
 * A default device whose only edit is a qualification is the user's data, so a first Drive sync asks
 * before replacing it (docs/superpowers/specs/staff-qualifications design G4).
 */
import { isPristineDefault } from "../pristine";
import { buildDefaultShiftData } from "../../defaultShiftState";
import type { PersistedShiftData } from "../../../stores/shiftStore";

const fresh = (): PersistedShiftData => ({
  ...buildDefaultShiftData([{ id: "hour-1", value: "08:00" }, { id: "hour-2", value: "13:00" }]),
  hasInitialized: true,
  selectedShiftCount: null,
  optimizationSignature: null,
});

describe("isPristineDefault and qualifications", () => {
  it("the untouched default is pristine", () => {
    expect(isPristineDefault(fresh())).toBe(true);
  });

  it("an entry in the team's list counts as touched", () => {
    expect(isPristineDefault({ ...fresh(), qualifications: [{ id: "q-1", name: "נהג" }] })).toBe(false);
  });

  it.each([0, 1])("a qualification on default person %i counts as touched", (index) => {
    const s = fresh();
    const userShiftData = s.userShiftData.map((u, i) => (i === index ? { ...u, user: { ...u.user, qualificationIds: ["q-1"] } } : u));
    expect(isPristineDefault({ ...s, userShiftData })).toBe(false);
  });

  it.each(["required", "preferred"] as const)("a %s qualification on a default post counts as touched", (level) => {
    const s = fresh();
    const rosters = s.rosters.map((r) => ({
      ...r,
      posts: r.posts.map((p, i) => (i === 1 ? { ...p, requirements: [{ qualificationId: "q-1", level }] } : p)),
    }));
    expect(isPristineDefault({ ...s, rosters })).toBe(false);
  });
});
