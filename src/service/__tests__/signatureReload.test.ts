// A solved roster must still be "optimal" after a page reload, and a real change must still end it.
import { readFileSync } from "fs";
import { resolve } from "path";
import { hydrateSavedShiftState } from "../hydrateShiftState";
import { normalizeSavedSignature, signatureInputsPart } from "../optimizationSignature";
import { insertPost } from "../postRows";
import { optimizationSignatureOf } from "../../chat/layoutWarning";
import type { Constraint, UniqueString, UserShiftData } from "../../models";
import type { PersistedShiftData, ShiftState } from "../../stores/shiftStore";

const ROSTER = "r1";
const posts: UniqueString[] = Array.from({ length: 7 }, (_, i) => ({ id: `post-${i}`, value: `Post ${i + 1}` }));
const std: UniqueString[] = [{ id: "hour-1", value: "08:00" }, { id: "hour-2", value: "13:00" }];

function grid(hours: UniqueString[], hourIdOf: (h: UniqueString, i: number) => string, keyOrder: "std" | "avail-first" = "std"): Constraint[][] {
  return posts.map((p) =>
    hours.map((h, i) =>
      keyOrder === "std"
        ? { postID: p.id, hourID: hourIdOf(h, i), availability: true }
        : ({ availability: true, postID: p.id, hourID: hourIdOf(h, i) } as Constraint),
    ),
  );
}

/** The reported roster: daily, 7 posts, 14 staff (exactly 2 x posts), 08:00-13:00 / 13:00-18:00, every cell assigned. */
function rosterState(hours: UniqueString[], makeGrid: () => Constraint[][], extra: Partial<ShiftState> = {}): ShiftState {
  const staff: UserShiftData[] = Array.from({ length: 14 }, (_, i) => {
    const g = makeGrid();
    return { user: { id: `u${i}`, name: `Person ${i}` }, constraints: g, constraintsByRoster: { [ROSTER]: g }, totalAssignments: 0 };
  });
  return {
    rosters: [
      {
        id: ROSTER,
        name: "",
        posts,
        hours,
        assignments: posts.map((_, p) => hours.map((_, h) => `u${p * 2 + h}`)),
        manuallyEditedSlots: {},
        customCellDisplayNames: {},
        scheduleMode: "24h",
        startTime: "08:00",
        endTime: "18:00",
        startDate: null,
        cachedWeeklyState: null,
      },
    ],
    activeRosterId: ROSTER,
    userShiftData: staff,
    hasInitialized: true,
    selectedShiftCount: 2,
    syncStatus: "synced",
    optimizationSignature: null,
    ...extra,
  } as ShiftState;
}

/** As the solve leaves it: the signature of the state it produced. */
const solved = (state: ShiftState): ShiftState => ({ ...state, optimizationSignature: optimizationSignatureOf(state) });

/** Persist (JSON, as shiftStore does), then load (as useShiftManagerInitialization does). */
function reload(state: ShiftState): ShiftState {
  const { syncStatus: _s, optimizationFailed: _f, ...persisted } = state;
  const saved = JSON.parse(JSON.stringify(persisted)) as PersistedShiftData;
  return { ...state, ...hydrateSavedShiftState(saved, []), hasInitialized: true, syncStatus: "syncing" };
}

/** useShiftOptimization's check. */
const stillOptimal = (s: ShiftState) =>
  optimizationSignatureOf(s) === normalizeSavedSignature(s.optimizationSignature, s.activeRosterId);
const inputsUnchanged = (s: ShiftState) =>
  signatureInputsPart(optimizationSignatureOf(s)) === signatureInputsPart(normalizeSavedSignature(s.optimizationSignature, s.activeRosterId));

/** The signature format saved before this change (plain JSON of the inputs). */
function oldFormatSignature(state: ShiftState): string {
  const r = state.rosters[0];
  return JSON.stringify({
    userShiftData: state.userShiftData,
    posts: r.posts,
    hours: r.hours,
    startTime: r.startTime,
    endTime: r.endTime,
    selectedShiftCount: state.selectedShiftCount,
    assignments: r.assignments,
    customCellDisplayNames: r.customCellDisplayNames ?? {},
  });
}

const editedHours: UniqueString[] = [{ id: "shift-0-08:00", value: "08:00" }, { id: "shift-1-13:00", value: "13:00" }];

describe("a solved roster reloads as optimal", () => {
  it("plain roster", () => {
    expect(stillOptimal(reload(solved(rosterState(std, () => grid(std, (h) => h.id)))))).toBe(true);
  });

  // The phone's shift-times editor gives the hours new ids but keeps each availability cell (with the
  // old hour id); the load re-lays the cells with the new ids.
  it("after shift times were edited (availability cells keep the old hour ids)", () => {
    const s = solved(rosterState(editedHours, () => grid(editedHours, (_h, i) => `hour-${i + 1}`)));
    expect(stillOptimal(reload(s))).toBe(true);
  });

  // The availability editor writes missing cells as { availability, postID, hourID }; the load rewrites them.
  it("with availability cells in another key order", () => {
    expect(stillOptimal(reload(solved(rosterState(std, () => grid(std, (h) => h.id, "avail-first")))))).toBe(true);
  });

  it("with availability rows shorter than the shifts (filled as available on load)", () => {
    expect(stillOptimal(reload(solved(rosterState(std, () => posts.map(() => [])))))).toBe(true);
  });

  it("with the shift count missing from the saved data (undefined vs null)", () => {
    const s = solved(rosterState(std, () => grid(std, (h) => h.id), { selectedShiftCount: undefined as unknown as null }));
    expect(stillOptimal(reload(s))).toBe(true);
  });

  it("with name overrides saved in a different key order", () => {
    const base = rosterState(std, () => grid(std, (h) => h.id));
    const a = solved({ ...base, rosters: [{ ...base.rosters[0], customCellDisplayNames: { "0-0": "x", "1-1": "y" } }] });
    const loaded = reload(a);
    const reordered = { ...loaded, rosters: [{ ...loaded.rosters[0], customCellDisplayNames: { "1-1": "y", "0-0": "x" } }] };
    expect(stillOptimal(reordered)).toBe(true);
  });

  it("reloading twice changes nothing", () => {
    const s = solved(rosterState(editedHours, () => grid(editedHours, (_h, i) => `hour-${i + 1}`)));
    expect(stillOptimal(reload(reload(s)))).toBe(true);
  });
});

describe("rosters saved with the old signature format", () => {
  it("stay optimal when nothing changed, even with stale availability ids", () => {
    const s = rosterState(editedHours, () => grid(editedHours, (_h, i) => `hour-${i + 1}`));
    expect(stillOptimal(reload({ ...s, optimizationSignature: oldFormatSignature(s) }))).toBe(true);
  });

  it("a real change still reads as changed", () => {
    const s = rosterState(std, () => grid(std, (h) => h.id));
    const loaded = reload({ ...s, optimizationSignature: oldFormatSignature(s) });
    const fewer = { ...loaded, userShiftData: loaded.userShiftData.slice(1) };
    expect(stillOptimal(fewer)).toBe(false);
    expect(inputsUnchanged(fewer)).toBe(false);
  });

  it("an unreadable signature is unknown (not optimal), not a crash", () => {
    expect(normalizeSavedSignature("not json", ROSTER)).toBeNull();
    expect(normalizeSavedSignature(JSON.stringify({ v: 99 }), ROSTER)).toBeNull();
  });
});

describe("a real change still ends the optimal state", () => {
  const base = reload(solved(rosterState(std, () => grid(std, (h) => h.id))));

  it("adding a post", () => {
    const s = insertPost(base, ROSTER, { id: "post-new", value: "New" }, 7);
    expect(inputsUnchanged(s)).toBe(false);
  });

  it("removing a person", () => {
    expect(inputsUnchanged({ ...base, userShiftData: base.userShiftData.slice(1) })).toBe(false);
  });

  it("editing shift hours", () => {
    const r = base.rosters[0];
    const s = { ...base, rosters: [{ ...r, hours: [r.hours[0], { ...r.hours[1], value: "14:00" }] }] };
    expect(inputsUnchanged(s)).toBe(false);
  });

  it("editing operating hours", () => {
    expect(inputsUnchanged({ ...base, rosters: [{ ...base.rosters[0], endTime: "19:00" }] })).toBe(false);
  });

  it("changing someone's availability (as the availability editor writes it: both grids)", () => {
    const u = base.userShiftData[0];
    const g = u.constraints.map((row) => row.map((c) => ({ ...c })));
    g[3][1] = { ...g[3][1], availability: false };
    const s = { ...base, userShiftData: [{ ...u, constraints: g, constraintsByRoster: { ...u.constraintsByRoster, [ROSTER]: g } }, ...base.userShiftData.slice(1)] };
    expect(inputsUnchanged(s)).toBe(false);
  });

  it("changing the shift count", () => {
    expect(inputsUnchanged({ ...base, selectedShiftCount: 3 })).toBe(false);
  });

  it("a hand edit to a cell ends optimal but keeps the inputs part", () => {
    const r = base.rosters[0];
    const assignments = r.assignments.map((row) => [...row]);
    assignments[0][0] = null;
    const s = { ...base, rosters: [{ ...r, assignments }] };
    expect(stillOptimal(s)).toBe(false);
    expect(inputsUnchanged(s)).toBe(true);
  });
});

describe("nothing acts on the placeholder state shown before the saved roster loads (source)", () => {
  const levels = readFileSync(resolve(__dirname, "../../hooks/useLevels.ts"), "utf8");
  const opt = readFileSync(resolve(__dirname, "../../hooks/useShiftOptimization.ts"), "utf8");

  it("useLevels does not re-cut shifts before the load", () => {
    const effect = levels.slice(levels.indexOf("useEffect(() => {"));
    expect(effect).toMatch(/^useEffect\(\(\) => \{\s*\/\/[^\n]*\n\s*if \(!recoilStateValue\.hasInitialized\) return;/);
  });

  // The check moved to service/optimizeStatus (deriveOptimizeStatus, called by the hook during the render).
  const status = readFileSync(resolve(__dirname, "../optimizeStatus.ts"), "utf8");

  it("useShiftOptimization does not drop the saved signature before the load", () => {
    const branch = status.slice(status.indexOf("// The inputs changed: the saved signature no longer applies."));
    expect(branch).toContain('effect: input.hasInitialized ? "clear-signature" : null,');
    expect(opt).toMatch(/optimizeStatus\.effect === "clear-signature"\) \{[\s\S]*?setRecoilState\(\(prev\) => \(\{\s*\.\.\.prev,\s*syncStatus: "no-optimised",\s*optimizationSignature: null,/);
  });

  it("useShiftOptimization compares with the saved signature in the current format", () => {
    expect(status).toContain("normalizeSavedSignature(input.optimizationSignature, input.activeRosterId)");
    expect(opt).toContain("optimizationSignature: recoilState.optimizationSignature,");
    expect(opt).toContain("activeRosterId: recoilState.activeRosterId,");
  });
});
