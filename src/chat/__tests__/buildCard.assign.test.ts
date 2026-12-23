import { SUNDAY_NOON, seedState24, seedState7d } from "../__fixtures__/state";
import type { PostRequirement } from "../../models";
import { applyCard, applyChanges, BlockedCardError } from "../applyCard";
import { buildCard, type BuildResult } from "../buildCard";
import { hourIdsFor } from "../cells";
import { fingerprint, viewOf } from "../storeView";
import type { Card } from "../types";
import { resolveCommand, type PlannedOp } from "../../harness/command";
import { englishPack } from "../../harness/lang/en";
import { generateDynamicHours } from "../../service/shiftManagerUtils";
import type { ShiftState } from "../../stores/shiftStore";

/** A built card (a refused result read as a card only fails the assertion that uses it). */
type Built = BuildResult & { card: Card };

function parse(text: string, state: ShiftState, opts: { pending?: PlannedOp[]; now?: Date } = {}) {
  const view = viewOf(state, opts.now ?? SUNDAY_NOON);
  const res = resolveCommand(text, view.gaz, englishPack, { pending: opts.pending, today: view.today ?? undefined });
  return { view, res };
}

function buildOps(ops: PlannedOp[], text: string, state: ShiftState, now: Date = SUNDAY_NOON): Built {
  let n = 0;
  return buildCard({ ops, text, state, view: viewOf(state, now), newId: () => `id${++n}` }) as Built;
}

function build(text: string, state: ShiftState = seedState7d(), opts: { pending?: PlannedOp[]; now?: Date } = {}): Built {
  const { res } = parse(text, state, opts);
  return buildOps(res.ops, text, state, opts.now);
}

const rows = (b: Built) => b.card.rows.map((r) => ({ text: r.text, changes: r.changes.length }));

/** Marks one cell (post label, day index, "HH:MM") unavailable for a user. */
function unavailable(state: ShiftState, userId: string, post: string, dayIndex: number, time: string): ShiftState {
  const roster = state.rosters[0];
  const p = roster.posts.findIndex((x) => x.value === post);
  const h = roster.hours.findIndex((x) => x.value === `${dayIndex}·${time}`);
  return {
    ...state,
    userShiftData: state.userShiftData.map((u) =>
      u.user.id !== userId ? u : { ...u, constraints: u.constraints.map((row, i) => row.map((c, j) => (i === p && j === h ? { ...c, availability: false } : c))) },
    ),
  };
}

describe("buildCard: assign, unassign, swap", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("one row for a plain assign", () => {
    const b = build("put Noa on the gate sunday morning");
    expect(rows(b)).toEqual([{ text: "Noa → gate, Sunday morning", changes: 1 }]);
  });

  it("the card carries an id, the state's fingerprint, the source text and the ops", () => {
    const state = seedState7d();
    const b = build("put Noa on the gate sunday morning", state);
    expect(b.type).toBe("card");
    expect(b.card.fingerprint).toBe(fingerprint(state));
    expect(b.card.sourceText).toBe("put Noa on the gate sunday morning");
    expect(b.card.ops.map((o) => o.type)).toEqual(["assign"]);
    expect(b.card.id).toBeTruthy();
    expect(new Set([b.card.id, ...b.card.rows.map((r) => r.id)]).size).toBe(1 + b.card.rows.length);
  });

  it("the assign row writes the named cell", () => {
    const state = seedState7d();
    const b = build("put Noa on the gate sunday morning", state);
    const next = applyChanges(state, b.card.rows.flatMap((r) => r.changes));
    const roster = next.rosters[0];
    const h = roster.hours.findIndex((x) => x.value === "0·06:00");
    expect(roster.assignments[0][h]).toBe("u_noa");
    expect(roster.assignments.flat().filter(Boolean)).toHaveLength(1);
  });

  it("says who is replaced", () => {
    const b = build("put Daniel on gate sunday morning", seedState7d({ assign: [["Noa", "gate", 0, "06:00"]] }));
    expect(b.card.rows[0].note).toBe("replaces Noa");
    expect(b.card.rows[0].changes).toHaveLength(1);
  });

  it("an assign to a cell the person already holds changes nothing", () => {
    const b = build("put Noa on gate sunday morning", seedState7d({ assign: [["Noa", "gate", 0, "06:00"]] }));
    expect(b.card.rows[0]).toMatchObject({ text: "Noa → gate, Sunday morning", note: "already there", changes: [] });
  });

  it("blocks a row when the person is marked unavailable", () => {
    const b = build("put Noa on gate sunday morning", unavailable(seedState7d(), "u_noa", "gate", 0, "06:00"));
    expect(b.card.rows[0].blocked).toBe("Noa is marked unavailable there");
  });

  it("resolves tonight and tomorrow through today", () => {
    expect(rows(build("put Noa on gate tonight"))).toEqual([{ text: "Noa → gate, Sunday night", changes: 1 }]);
    expect(rows(build("put Noa on gate tomorrow morning"))).toEqual([{ text: "Noa → gate, Monday morning", changes: 1 }]);
  });

  it("refuses a symbolic day when today is outside the roster week", () => {
    const state = seedState7d();
    const { res } = parse("put Noa on gate tonight", state);
    expect(buildOps(res.ops, "put Noa on gate tonight", state, new Date("2026-12-20T12:00:00"))).toEqual({
      type: "refused",
      code: "not_understood",
      text: "I can't tell which day that is. Name the day.",
    });
  });

  it("unassign rows name the cell", () => {
    const b = build("remove Noa from gate friday", seedState7d({ assign: [["Noa", "gate", 5, "06:00"]] }));
    expect(rows(b)).toEqual([{ text: "Noa off gate, Friday morning", changes: 1 }]);
    expect(b.card.rows[0].changes[0]).toMatchObject({ kind: "set_cell", postId: "post_gate", userId: null });
  });

  it("refuses an unassign with no matching cell", () => {
    expect(build("remove Noa from gate friday", seedState7d({ assign: [["Noa", "gate", 6, "06:00"]] }))).toEqual({
      type: "refused",
      code: "not_understood",
      text: "Noa has no shift there.",
    });
  });

  it("an edited unassign uses the new day, not the old op's cells", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 5, "06:00"], ["Noa", "gate", 6, "06:00"]] });
    const pending = parse("remove Noa from gate friday", state).res.ops;
    const { res } = parse("yes but saturday", state, { pending });
    expect(res.reply?.edit).toBe(true);
    const b = buildOps(res.ops, "yes but saturday", state);
    expect(rows(b)).toEqual([{ text: "Noa off gate, Saturday morning", changes: 1 }]);
    expect(rows(b).some((r) => r.text.includes("Friday"))).toBe(false);
  });

  it("never reads op.cells", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 5, "06:00"], ["Noa", "gate", 6, "06:00"]] });
    const { res } = parse("remove Noa from gate saturday", state);
    const tampered = res.ops.map((o) => ({ ...o, cells: [{ personId: "u_noa", postId: "post_gate", hourId: "nope", slotId: null, day: 5 }] }));
    expect(rows(buildOps(tampered, "remove Noa from gate saturday", state))).toEqual([{ text: "Noa off gate, Saturday morning", changes: 1 }]);
  });

  it("swap gives one row per affected cell and a second swap restores the grid", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Daniel", "tower", 0, "14:00"], ["Noa", "kitchen", 1, "22:00"]] });
    const b = build("swap Noa and Daniel", state);
    expect(rows(b)).toEqual([
      { text: "gate, Sunday morning: Noa → Daniel", changes: 1 },
      { text: "tower, Sunday afternoon: Daniel → Noa", changes: 1 },
      { text: "kitchen, Monday night: Noa → Daniel", changes: 1 },
    ]);
    const swapped = applyChanges(state, b.card.rows.flatMap((r) => r.changes));
    expect(swapped.rosters[0].assignments).not.toEqual(state.rosters[0].assignments);
    const back = build("swap Noa and Daniel", swapped);
    const restored = applyChanges(swapped, back.card.rows.flatMap((r) => r.changes));
    expect(restored.rosters[0].assignments).toEqual(state.rosters[0].assignments);
  });

  it("a swap on a day only touches that day", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Daniel", "tower", 1, "14:00"]] });
    expect(rows(build("swap Noa and Daniel sunday", state))).toEqual([{ text: "gate, Sunday morning: Noa → Daniel", changes: 1 }]);
  });

  it("a swap keeps the shift it was given", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 5, "06:00"], ["Noa", "tower", 5, "14:00"], ["Daniel", "kitchen", 5, "06:00"], ["Daniel", "gate", 5, "22:00"]] });
    const b = build("swap Noa and Daniel friday morning", state);
    expect(rows(b)).toEqual([
      { text: "gate, Friday morning: Noa → Daniel", changes: 1 },
      { text: "kitchen, Friday morning: Daniel → Noa", changes: 1 },
    ]);
    expect(b.card.rows.every((r) => r.text.includes("morning"))).toBe(true);
  });

  it("refuses a swap whose shift is not on the roster", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 5, "06:00"], ["Daniel", "kitchen", 5, "06:00"]] });
    const { res } = parse("swap Noa and Daniel friday morning", state);
    const ops = res.ops.map((o) => (o.type === "swap" ? { ...o, slot: "brunch", slotId: null } : o));
    expect(buildOps(ops, "swap Noa and Daniel friday brunch", state)).toEqual({ type: "refused", code: "no_such_shift", text: "There is no brunch shift." });
  });

  it("an unassign with no post covers every post the person holds, one row each", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 5, "06:00"], ["Noa", "tower", 5, "14:00"], ["Noa", "kitchen", 6, "06:00"]] });
    expect(rows(build("remove Noa friday", state))).toEqual([
      { text: "Noa off gate, Friday morning", changes: 1 },
      { text: "Noa off tower, Friday afternoon", changes: 1 },
    ]);
  });

  it("a swap row is blocked when the incoming person is unavailable there", () => {
    const state = unavailable(seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Daniel", "tower", 0, "14:00"]] }), "u_daniel", "gate", 0, "06:00");
    const b = build("swap Noa and Daniel", state);
    expect(b.card.rows.map((r) => r.blocked)).toEqual(["Daniel is marked unavailable there", undefined]);
  });

  it("refuses a day in a 24-hour roster", () => {
    expect(build("put Noa on gate friday morning", seedState24())).toMatchObject({ type: "refused", code: "no_days" });
    expect(build("put Noa on gate friday morning", seedState24())).toMatchObject({
      text: "This roster has no days. Leave the day out, or switch to the weekly view.",
    });
  });

  it("accepts today in a 24-hour roster and leaves the day out of the row", () => {
    expect(rows(build("put Noa on gate tonight", seedState24()))).toEqual([{ text: "Noa → gate, night", changes: 1 }]);
  });

  it("refuses tomorrow in a 24-hour roster", () => {
    expect(build("put Noa on gate tomorrow morning", seedState24())).toMatchObject({ type: "refused", code: "no_days" });
  });

  it("omits the day in a 24-hour roster", () => {
    expect(rows(build("put Noa on gate morning", seedState24()))).toEqual([{ text: "Noa → gate, morning", changes: 1 }]);
  });

  it("names a shift with no word label by its start time", () => {
    const base = seedState24();
    const roster = { ...base.rosters[0], hours: generateDynamicHours("06:00", "06:00", 3, 6, 6) };
    roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
    const state = { ...base, rosters: [roster] };
    expect(rows(build("put Noa on gate 10:00", state))).toEqual([{ text: "Noa → gate, 10:00", changes: 1 }]);
  });

  it("two assigns in one message give one card with two rows", () => {
    const b = build("put Noa on gate sunday morning and Daniel on tower monday night");
    expect(b.type).toBe("card");
    expect(rows(b)).toEqual([
      { text: "Noa → gate, Sunday morning", changes: 1 },
      { text: "Daniel → tower, Monday night", changes: 1 },
    ]);
  });

  it("a later row sees the earlier rows of the same card", () => {
    const b = build("put Noa and Daniel on gate sunday morning");
    expect(b.card.rows.map((r) => r.note)).toEqual([undefined, "replaces Noa"]);
  });

  it("refuses other write ops until they are supported", () => {
    const state = seedState7d();
    const text = "add a shift called late night from 23:00 to 03:00";
    const { res } = parse(text, state);
    expect(res.ops.map((o) => o.type)).toContain("add_slot");
    expect(buildOps(res.ops, text, state)).toMatchObject({ type: "refused", code: "unsupported" });
  });
});

/** Adds the team's list, one post's requirements and people's qualifications to a state. */
function qualify(state: ShiftState, postId: string, requirements: PostRequirement[], held: Record<string, string[]> = {}): ShiftState {
  return {
    ...state,
    qualifications: [{ id: "q-bar", name: "barman" }, { id: "q-car", name: "driver" }],
    rosters: state.rosters.map((r) => ({ ...r, posts: r.posts.map((p) => (p.id === postId ? { ...p, requirements } : p)) })),
    userShiftData: state.userShiftData.map((u) => (held[u.user.id] ? { ...u, user: { ...u.user, qualificationIds: held[u.user.id] } } : u)),
  };
}
const BAR: PostRequirement[] = [{ qualificationId: "q-bar", level: "required" }];

describe("buildCard: a post that requires a qualification", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("blocks an assign of a person who lacks it, with its own reason, and the card cannot be applied", () => {
    const state = qualify(seedState7d(), "post_gate", BAR);
    const b = build("put Noa on gate sunday morning", state);
    expect(b.card.rows).toHaveLength(1);
    expect(b.card.rows[0]).toMatchObject({ text: "Noa → gate, Sunday morning", blocked: "Noa is not qualified there, missing: barman" });
    expect(b.card.rows[0].changes.map((c) => c.kind)).toEqual(["set_cell"]);
    expect(() => applyCard(state, b.card)).toThrow(BlockedCardError);
  });

  it("does not block a person who holds it, or a post that requires nothing", () => {
    const state = qualify(seedState7d(), "post_gate", BAR, { u_noa: ["q-bar"] });
    expect(build("put Noa on gate sunday morning", state).card.rows[0].blocked).toBeUndefined();
    expect(build("put Daniel on tower sunday morning", state).card.rows[0].blocked).toBeUndefined();
  });

  it("blocks an assign that replaces the holder", () => {
    const state = qualify(seedState7d({ assign: [["Noa", "gate", 0, "06:00"]] }), "post_gate", BAR, { u_noa: ["q-bar"] });
    expect(build("put Daniel on gate sunday morning", state).card.rows[0]).toMatchObject({ note: "replaces Noa", blocked: "Daniel is not qualified there, missing: barman" });
  });

  it("blocks a swap whichever of the two would land on the post", () => {
    const state = qualify(seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Daniel", "tower", 0, "14:00"]] }), "post_gate", BAR, { u_noa: ["q-bar"] });
    const blocked = (text: string, s: ShiftState) => build(text, s).card.rows.map((r) => r.blocked);
    expect(blocked("swap Noa and Daniel", state)).toEqual(["Daniel is not qualified there, missing: barman", undefined]);
    expect(blocked("swap Daniel and Noa", state)).toEqual(["Daniel is not qualified there, missing: barman", undefined]);
    const other = qualify(seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Daniel", "tower", 0, "14:00"]] }), "post_tower", BAR, { u_daniel: ["q-bar"] });
    expect(blocked("swap Noa and Daniel", other)).toEqual([undefined, "Noa is not qualified there, missing: barman"]);
  });

  it("names every missing qualification, and one the team's list does not have", () => {
    const requirements: PostRequirement[] = [...BAR, { qualificationId: "q-car", level: "required" }, { qualificationId: "q-gone", level: "required" }];
    const blocked = (held?: string[]) => build("put Noa on gate sunday morning", qualify(seedState7d(), "post_gate", requirements, held ? { u_noa: held } : {})).card.rows[0].blocked;
    expect(blocked()).toBe("Noa is not qualified there, missing: barman, driver, Unknown qualification");
    expect(blocked(["q-bar", "q-gone"])).toBe("Noa is not qualified there, missing: driver");
  });

  it("says both reasons when the person is also unavailable", () => {
    const state = unavailable(qualify(seedState7d(), "post_gate", BAR), "u_noa", "gate", 0, "06:00");
    expect(build("put Noa on gate sunday morning", state).card.rows[0].blocked).toBe("Noa is marked unavailable there; Noa is not qualified there, missing: barman");
  });

  it("a person the same card adds holds no qualification", () => {
    const ops = [{ type: "add_person", name: "Ami" }, { type: "assign", personId: "new:Ami", postId: "post_gate", slotId: "slot@06:00", day: "sunday" }] as unknown as PlannedOp[];
    expect(buildOps(ops, "x", qualify(seedState7d(), "post_gate", BAR)).card.rows.map((r) => r.blocked)).toEqual([undefined, "Ami is not qualified there, missing: barman"]);
  });

  it.each([
    ["no requirements", []],
    ["a preferred one", [{ qualificationId: "q-bar", level: "preferred" }]],
  ] as [string, PostRequirement[]][])("%s: the same rows as without the feature", (_, requirements) => {
    const plain = unavailable(seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Daniel", "tower", 0, "14:00"]] }), "u_daniel", "gate", 0, "06:00");
    const state = qualify(plain, "post_gate", requirements, { u_eve: ["q-bar"] });
    for (const text of ["put Daniel on gate sunday morning", "put Eve on gate monday morning", "swap Noa and Daniel", "remove Noa from gate sunday"]) {
      expect(build(text, state).card.rows).toEqual(build(text, plain).card.rows);
    }
    expect(build("put Daniel on gate sunday morning", state).card.rows[0].blocked).toBe("Daniel is marked unavailable there");
  });
});

describe("hourIdsFor", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("selects by shift and weekday", () => {
    const view = viewOf(seedState7d(), SUNDAY_NOON);
    const value = (id: string) => view.roster.hours.find((h) => h.id === id)!.value;
    expect(hourIdsFor(view, { slotId: "slot@06:00", day: "friday" }).map(value)).toEqual(["5·06:00"]);
    expect(hourIdsFor(view, { slotId: "slot@06:00", day: null })).toHaveLength(7);
    expect(hourIdsFor(view, { slotId: null, day: "monday" }).map(value)).toEqual(["1·06:00", "1·14:00", "1·22:00"]);
    expect(hourIdsFor(view, { slotId: null, day: null })).toHaveLength(21);
  });

  it("follows the roster's start weekday", () => {
    const view = viewOf(seedState7d({ startDate: "2026-12-08" }), new Date("2026-12-08T12:00:00"));
    const value = (id: string) => view.roster.hours.find((h) => h.id === id)!.value;
    expect(hourIdsFor(view, { slotId: "slot@06:00", day: "tuesday" }).map(value)).toEqual(["0·06:00"]);
    expect(hourIdsFor(view, { slotId: "slot@06:00", day: "today" }).map(value)).toEqual(["0·06:00"]);
  });
});
