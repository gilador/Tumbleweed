/**
 * Product decisions 2026-10-10: the swap op, the "add X to <known post>" rule, the dawn alias, and
 * post rules without a time scope. Implementer-written cases (not Gor's set).
 */
import { buildDiff } from "../diff";
import { englishPack as en } from "../lang/en";
import { resolveUtterance } from "../resolver";
import type { HarnessConstraint } from "../types";
import { gaz, roster24, roster7d } from "../__fixtures__/roster";

const FRI = 5;
const week = roster7d([
  ["p_jonathan", "post_gate", FRI, "06:00"],
  ["p_noa", "post_tower", FRI, "20:00"],
  ["p_noa", "post_kitchen", 1, "06:00"], // Monday: out of a Friday swap's scope
]);
const r = (t: string, g = gaz(week)) => resolveUtterance(t, g, en);
const night = (g = gaz(week)) => g.slots.find((s) => s.label === "night")!.id;

describe("swap", () => {
  it.each(["swap jonathan and noa on friday", "switch Jonathan and Noa on Friday", "trade Jonathan with Noa friday"])("%s -> swap op, two exact people", (t) => {
    const x = r(t);
    expect([x.op?.type, x.outcome.type, x.spans.filter((s) => s.kind === "person").map((s) => s.id)]).toEqual(["swap", "proceed", ["p_jonathan", "p_noa"]]);
  });

  it("is its own inverse: swapping twice restores the cells", () => {
    const card = buildDiff(r("swap jonathan and noa on friday"), gaz(week), en)!;
    const apply = (cells: Map<string, string>, changes: typeof card.lines[number]["changes"]) => {
      for (const c of changes) if (c.op === "unassign") cells.delete(`${c.postId}/${c.hourId}`);
      for (const c of changes) if (c.op === "assign") cells.set(`${c.postId}/${c.hourId}`, c.personId);
      return cells;
    };
    const before = new Map(gaz(week).assignments.map((a) => [`${a.postId}/${a.hourId}`, a.personId]));
    const once = apply(new Map(before), card.lines.flatMap((l) => l.changes));
    expect(once.get("post_gate/d5h0")).toBe("p_noa");
    expect(once.get("post_tower/d5h4")).toBe("p_jonathan");
    // swap again on the swapped roster
    const swapped = roster7d([["p_noa", "post_gate", FRI, "06:00"], ["p_jonathan", "post_tower", FRI, "20:00"], ["p_noa", "post_kitchen", 1, "06:00"]]);
    const again = buildDiff(r("swap jonathan and noa on friday", gaz(swapped)), gaz(swapped), en)!;
    expect(apply(once, again.lines.flatMap((l) => l.changes))).toEqual(before);
  });

  it("respects the day scope (Noa's Monday shift is not on the card)", () => {
    const card = buildDiff(r("swap jonathan and noa on friday"), gaz(week), en)!;
    expect(card.lines).toHaveLength(2);
    expect(card.lines.every((l) => l.changes.every((c) => "day" in c && c.day === "5"))).toBe(true);
  });

  it("validates both people after the swap: an allow rule blocks that row only", () => {
    const rules: HarnessConstraint[] = [{ id: "c1", personId: "p_jonathan", kind: "post_allow", postIds: ["post_gate"] }];
    const g = gaz(week, { constraints: rules });
    const card = buildDiff(r("swap jonathan and noa on friday", g), g, en)!;
    expect(card.lines.map((l) => [l.text, l.blocked, l.reasons])).toEqual([
      ["gate, morning: Jonathan → Noa", false, []],
      ["tower, night: Noa → Jonathan", true, ["Jonathan: gate only"]],
    ]);
  });

  it("a deny rule or an unavailability on the incoming person blocks the row", () => {
    const g = gaz(week, { constraints: [
      { id: "c1", personId: "p_noa", kind: "post_deny", postIds: ["post_gate"] },
      { id: "c2", personId: "p_jonathan", kind: "unavailable", postIds: [], day: FRI, slotId: night() },
    ] });
    const card = buildDiff(r("swap jonathan and noa on friday", g), g, en)!;
    expect(card.lines.map((l) => l.reasons)).toEqual([["Noa: never gate"], ["Jonathan: unavailable friday night"]]);
    expect(card.lines.every((l) => l.blocked)).toBe(true);
  });

  it("nothing in scope -> an info card with no rows (nothing to write)", () => {
    const card = buildDiff(r("swap jonathan and noa on sunday"), gaz(week), en)!;
    expect([card.lines.length, card.info]).toEqual([0, "Jonathan and Noa have no shifts to swap sunday."]);
  });

  it("needs exactly two people: one -> ask 'Swap who with whom?'", () => {
    const x = r("swap noa on friday");
    expect([x.op?.type, x.outcome.type, "message" in x.outcome && x.outcome.message]).toEqual(["swap", "ask", "Swap who with whom?"]);
  });

  it("an unknown person in a swap blocks (never created)", () => {
    const x = r("swap noa and zebulun on friday");
    expect([x.outcome.type, "reason" in x.outcome && x.outcome.reason]).toEqual(["block", "not_on_roster"]);
    expect(buildDiff(x, gaz(week), en)).toBeNull();
  });

  it("a typo'd person in a swap asks did-you-mean first", () => {
    const x = r("swap jonathon and noa on friday");
    expect([x.outcome.type, "reason" in x.outcome && x.outcome.reason]).toEqual(["ask", "did_you_mean"]);
  });
});

describe("add X to <known post>", () => {
  const g = gaz(roster24());
  it("unknown X + exact roster post -> add_person then assign, one card with 2 rows", () => {
    const x = resolveUtterance("add Zevulun to the gate", g, en);
    expect([x.op?.type, x.op?.then?.type, x.outcome.type]).toEqual(["add_person", "assign", "proceed"]);
    const card = buildDiff(x, g, en)!;
    expect([card.title, card.lines.length, card.requiresYes]).toEqual(["Add Zevulun as a person and assign to gate?", 2, true]);
    expect(g.people.some((p) => p.name === "Zevulun")).toBe(false); // nothing written
  });

  it("'add X into <post>' and a slot ride along", () => {
    const x = resolveUtterance("add Zevulun into kitchen tonight", g, en);
    const card = buildDiff(x, g, en)!;
    expect(card.title).toBe("Add Zevulun as a person and assign to kitchen, today night?");
  });

  it.each(["put zebulun on gate", "assign Zebulun to the gate", "schedule zebulun at the gate"])("%s -> still BLOCKS, offer add first", (t) => {
    const x = resolveUtterance(t, g, en);
    expect([x.op?.type, x.outcome.type, x.outcome.type === "block" && x.outcome.offer?.op]).toEqual(["assign", "block", "add"]);
    expect(buildDiff(x, g, en)).toBeNull();
  });

  it("post only on the prior (not the roster) -> no combined card; generic add policy", () => {
    const x = resolveUtterance("add Zevulun to the warehouse", g, en);
    expect(x.op?.then).toBeUndefined();
    expect(x.outcome.type).toBe("ask");
  });

  it("X already on the roster -> plain assign (existing rule), not add_person", () => {
    const x = resolveUtterance("add Noa to the gate", g, en);
    expect([x.op?.type, x.op?.then]).toEqual(["assign", undefined]);
  });

  it("X close to a roster name -> did-you-mean, not a new person", () => {
    const x = resolveUtterance("add Jonathon to the gate", g, en);
    expect(x.op?.then).toBeUndefined();
    expect([x.outcome.type, "reason" in x.outcome && x.outcome.reason]).toEqual(["ask", "did_you_mean"]);
  });

  it("'add zebulun' alone still asks 'Is Zebulun a person?' (no post context)", () => {
    const x = resolveUtterance("add zebulun", g, en);
    expect([x.op?.type, "message" in x.outcome && x.outcome.message]).toEqual(["add", "Is Zebulun a person?"]);
  });

  it("new guy + 'only' -> add_person + post_allow on one card", () => {
    const x = resolveUtterance("new guy, Ido, kitchen only", g, en);
    const card = buildDiff(x, g, en)!;
    expect(card.lines.map((l) => l.changes[0].op)).toEqual(["add_person", "constraint"]);
  });
});

describe("dawn alias", () => {
  const noDawn = [["p_noa", "Noa"], ["p_eve", "Eve"]] as const;
  it("'dawn' is a morning alias when nobody is called Dawn", () => {
    const x = resolveUtterance("put Noa on the gate at dawn", gaz(roster24(), {}, noDawn), en);
    expect(x.spans.find((s) => s.kind === "slot")?.label).toBe("morning");
  });
  it("an exact roster person named Dawn beats the alias", () => {
    const x = resolveUtterance("put Dawn on the gate", gaz(roster24()), en);
    expect(x.spans.filter((s) => s.kind === "person").map((s) => s.id)).toEqual(["p_dawn"]);
    expect(x.spans.some((s) => s.kind === "slot")).toBe(false);
  });
});

describe("post rules have no time scope", () => {
  it("'daniel kitchen only' leaves an existing unavailability untouched", () => {
    const g0 = gaz(roster24());
    const rule: HarnessConstraint = { id: "c_n", personId: "p_daniel", kind: "unavailable", postIds: [], slotId: night(g0) };
    const g = gaz(roster24(), { constraints: [rule] });
    const x = resolveUtterance("daniel kitchen only", g, en);
    const ch = buildDiff(x, g, en)!.lines[0].changes[0];
    expect(ch).toEqual({ op: "constraint", personId: "p_daniel", kind: "post_allow", postIds: ["post_kitchen"], replaces: [] });
  });
  it("'kitchen only' replaces only an opposite post rule (asks first)", () => {
    const g = gaz(roster24(), { constraints: [{ id: "c_d", personId: "p_daniel", kind: "post_deny", postIds: ["post_kitchen"] }] });
    const x = resolveUtterance("daniel kitchen only", g, en);
    expect([x.outcome.type, "reason" in x.outcome && x.outcome.reason]).toEqual(["ask", "contradiction"]);
  });
});

describe("chat shorthand", () => {
  const g = gaz(roster24());
  it.each([["tmrw", "tomorrow"], ["tomorrow", "tomorrow"], ["today", "today"]])("'%s' -> day %s", (w, id) => {
    expect(resolveUtterance(`put noa on gate ${w}`, g, en).spans.find((s) => s.kind === "day")?.id).toBe(id);
  });
  it("'cant' = can not", () => {
    expect(resolveUtterance("daniel cant do nights", g, en).op).toMatchObject({ type: "constraint", kind: "unavailable" });
  });
  it("a comma ends an unknown name", () => {
    expect(resolveUtterance("new guy, Ido, kitchen only", g, en).spans.filter((s) => s.kind === "unknown").map((s) => s.label)).toEqual(["Ido"]);
  });
});
