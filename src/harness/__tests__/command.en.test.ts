/**
 * Command layer (command.ts): reply edits, clause splitting + coverage, name slots, expansions.
 * Implementer-written cases with synthetic names (not from any test set).
 */
import { resolveCommand, type PlannedOp } from "../command";
import { englishPack as en } from "../lang/en";
import type { HarnessConstraint } from "../types";
import { gaz, roster7d } from "../__fixtures__/roster";

const PEOPLE = [["p_rina", "Rina"], ["p_yoav", "Yoav"], ["p_talia", "Talia"], ["p_tom", "Tom"], ["p_gil", "Gil"]] as const;
const MON = 1, TUE = 2, FRI = 5;
const week = roster7d([
  ["p_rina", "post_gate", MON, "06:00"],
  ["p_yoav", "post_tower", MON, "20:00"],
  ["p_tom", "post_kitchen", TUE, "12:00"],
  ["p_tom", "post_gate", FRI, "17:00"],
]);
const G = (extras = {}) => gaz(week, extras, PEOPLE);
const run = (t: string, opts = {}, g = G()) => resolveCommand(t, g, en, opts);
const keys = (ops: PlannedOp[]) => ops.map((o) => [o.type, o.action, o.kind, o.person ?? o.name ?? o.persons?.join("+"), o.post ?? o.posts?.join("+"), o.day, o.slot].filter((x) => x != null).join(" "));
const pending: PlannedOp[] = [{ type: "assign", person: "Rina", personId: "p_rina", post: "gate", postId: "post_gate", day: "monday", slot: "morning" }];

describe("card replies", () => {
  it.each(["yes", "yep go for it", "sure thing", "ok"])("%s -> plain yes", (t) => {
    const x = run(t, { pending });
    expect([x.reply, x.ops.length]).toEqual([{ answer: "yes", edit: false }, 1]);
  });
  it.each(["no thanks", "nope", "cancel that"])("%s -> plain no", (t) => expect(run(t, { pending }).reply?.answer).toBe("no"));
  it.each([
    ["yes but on tuesday", "assign Rina gate tuesday morning"],
    ["ok but make it the evening shift", "assign Rina gate monday evening"],
    ["sure, but put yoav instead", "assign Yoav gate monday morning"],
    ["yes, but wednesday not monday", "assign Rina gate wednesday morning"],
    ["yes make it tom", "assign Tom gate monday morning"],
  ])("%s -> an edited NEW card, never a plain yes", (t, want) => {
    const x = run(t, { pending });
    expect(x.reply).toEqual({ answer: "other", edit: true });
    expect(keys(x.ops.filter((o) => o.type !== "card_reply"))).toEqual([want]);
    expect(x.outcome.type).toBe("proceed");
  });
  it("an edit with nothing to change asks", () => {
    const x = run("yes but differently", { pending });
    expect([x.reply?.answer, x.outcome.type]).toEqual(["other", "ask"]);
  });
  it("an edit when the pending card's ops are unknown asks", () => {
    const x = run("yes but on tuesday", { pending: [] });
    expect([x.reply?.answer, x.outcome.type]).toEqual(["other", "ask"]);
  });
  it("yes + an extra command keeps yes and adds the command", () => {
    const x = run("yes and also enroll mira", { pending });
    expect(keys(x.ops)).toEqual(["card_reply", "add_person Mira"]);
    expect(x.reply?.answer).toBe("yes");
  });
});

describe("clause splitter", () => {
  it("two assigns joined by 'and' (the second elliptical)", () => {
    const x = run("put rina on gate monday morning and yoav on tower monday night");
    expect(keys(x.ops)).toEqual(["assign Rina gate monday morning", "assign Yoav tower monday night"]);
    expect(x.outcome.type).toBe("proceed");
  });
  it.each(["rina cant do mondays, also ban yoav from the kitchen", "rina cant do mondays; ban yoav from the kitchen", "rina cant do mondays plus ban yoav from the kitchen"])("%s -> two constraints", (t) => {
    expect(keys(run(t).ops)).toEqual(["constraint add unavailable Rina monday", "constraint add post_deny Yoav kitchen"]);
  });
  it("names joined by 'and' stay in one clause and distribute", () => {
    expect(keys(run("rina and talia cant work friday").ops)).toEqual(["constraint add unavailable Rina friday", "constraint add unavailable Talia friday"]);
  });
  it("gapping inherits the verb", () => {
    expect(keys(run("ban talia from the kitchen and rina from the tower").ops)).toEqual(["constraint add post_deny Talia kitchen", "constraint add post_deny Rina tower"]);
  });
  it("a pronoun refers to the previous clause's person", () => {
    expect(keys(run("tom cant do nights and keep him off the gate").ops)).toEqual(["constraint add unavailable Tom night", "constraint add post_deny Tom gate"]);
  });
  it("a person added in one clause can be assigned in the next", () => {
    const x = run("add kofi to the roster, then put him on gate friday noon");
    expect([keys(x.ops), x.outcome.type]).toEqual([["add_person Kofi", "assign Kofi gate friday noon"], "proceed"]);
  });
  it("coverage: a clause with nothing the system can do makes the whole message an ask", () => {
    const x = run("put rina on gate monday morning and sort out the thing with the lights");
    expect([x.outcome.type, x.outcome.type === "ask" && x.outcome.reason]).toEqual(["ask", "uncovered"]);
    expect(x.lines).toEqual([]);
  });
});

describe("unknown words", () => {
  it("filler is not a name", () => {
    const x = run("umm pls put rina on the gate monday morning asap i guess");
    expect([keys(x.ops), x.outcome.type]).toEqual([["assign Rina gate monday morning"], "proceed"]);
  });
  it("a possessive without the apostrophe resolves to the roster person", () => {
    expect(keys(run("take toms tuesday shift off").ops)).toEqual(["unassign Tom tuesday"]);
  });
  it("a typo of an op word is corrected, a typo of a post asks", () => {
    expect(keys(run("asign rina to the kitchen sunday night").ops)).toEqual(["assign Rina kitchen sunday night"]);
    const x = run("put rina on the gaet monday morning");
    expect([x.outcome.type, x.outcome.type === "ask" && x.outcome.reason]).toEqual(["ask", "did_you_mean"]);
  });
  it("an unknown in a name slot is still 'not on the roster'", () => {
    expect(run("put zara on the gate monday morning").outcome.type).toBe("block");
  });
});

describe("expansion and policy", () => {
  it("assign without a day or shift asks", () => {
    expect(run("put yoav on the kitchen").outcome).toMatchObject({ type: "ask", reason: "which_day_slot" });
    expect(run("put yoav on the kitchen thursday").outcome).toMatchObject({ type: "ask", reason: "which_slot" });
  });
  it("unassign-all expands to the person's shifts", () => {
    const x = run("take tom off everything");
    expect([keys(x.ops), x.lines.length, x.outcome.type]).toEqual([["unassign Tom"], 2, "proceed"]);
    expect(run("take talia off everything").outcome).toMatchObject({ type: "ask", reason: "nothing_matches" });
  });
  it("move to another post, cell by cell", () => {
    expect(keys(run("move rina from gate to tower on monday").ops)).toEqual(["unassign Rina gate monday morning", "assign Rina tower monday morning"]);
  });
  it("replacement fragment: 'X off post day, Y on'", () => {
    expect(keys(run("tom off kitchen tuesday, gil on").ops)).toEqual(["unassign Tom kitchen tuesday noon", "assign Gil kitchen tuesday noon"]);
  });
  it("weekend = Friday + Saturday by default", () => {
    expect(keys(run("gil cant work weekends").ops)).toEqual(["constraint add unavailable Gil friday", "constraint add unavailable Gil saturday"]);
    expect(keys(resolveCommand("gil cant work weekends", G(), en, { weekendDays: [6, 0] }).ops)).toEqual(["constraint add unavailable Gil saturday", "constraint add unavailable Gil sunday"]);
  });
  it("'nights only' = unavailable on every other shift", () => {
    expect(keys(run("talia only does nights").ops)).toEqual(["morning", "noon", "afternoon", "evening"].map((s) => `constraint add unavailable Talia ${s}`));
  });
  it("day range", () => {
    expect(keys(run("yoav is away thursday to saturday").ops)).toEqual(["thursday", "friday", "saturday"].map((d) => `constraint add unavailable Yoav ${d}`));
  });
  it("remove-constraint expands to the matching rules", () => {
    const constraints: HarnessConstraint[] = [{ id: "c1", personId: "p_gil", kind: "post_deny", postIds: ["post_gate"] }, { id: "c2", personId: "p_gil", kind: "unavailable", postIds: [], day: TUE }];
    const g = G({ constraints });
    expect(keys(run("drop all of gils restrictions", {}, g).ops)).toEqual(["constraint remove post_deny Gil gate", "constraint remove unavailable Gil tuesday"]);
    expect(keys(run("gil is allowed on the gate again", {}, g).ops)).toEqual(["constraint remove post_deny Gil gate"]);
  });
  it("staffing", () => {
    const [o] = run("the gate needs 2 people every night").ops;
    expect(o).toMatchObject({ type: "staffing", post: "gate", count: 2, days: "all", hours: "night" });
  });
});
