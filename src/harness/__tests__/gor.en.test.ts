/**
 * Gor's 20 approved English commands (scripts/spike/data/gor-commands-en.jsonl): the INDEPENDENT
 * test set. Never train on it. One test per id, comparing the harness output (op, refs, tiers,
 * ask/block/card) to the label and its `expect` field. Roster: scripts/spike/data/roster-seed-gor.json.
 */
import * as fs from "fs";
import * as path from "path";
import { matchingConstraints } from "../constraints";
import { buildDiff, type Card } from "../diff";
import { englishPack as en } from "../lang/en";
import { resolveUtterance, type ResolveResult } from "../resolver";
import type { HarnessConstraint, SystemOne } from "../types";
import { gaz, roster7d } from "../__fixtures__/roster";

const DATA = path.resolve(__dirname, "../../../../../scripts/spike/data");
const rows: { id: string; text: string; ops: Record<string, unknown>[]; expect?: string }[] = fs
  .readFileSync(path.join(DATA, "gor-commands-en.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const seed = JSON.parse(fs.readFileSync(path.join(DATA, "roster-seed-gor.json"), "utf8"));
const PEOPLE = seed.people.map((p: { id: string; name: string }) => [p.id, p.name] as const);

function gazFor(id: string) {
  const r = roster7d(seed.assignments.map((a: { person: string; post: string; day: number; time: string }) => [a.person, a.post, a.day, a.time]));
  const g0 = gaz(r, {}, PEOPLE);
  const slotId = (s: string | undefined) => (s?.startsWith("SLOT:") ? g0.slots.find((x) => x.label === s.slice(5))!.id : s);
  const extras: HarnessConstraint[] = (seed.extras[id] ?? []).map(({ why: _w, ...c }: HarnessConstraint & { why: string }) => ({ ...c, slotId: slotId(c.slotId) }));
  return gaz(r, { constraints: extras }, PEOPLE);
}

const ents = (x: ResolveResult, kind: string) => x.spans.filter((s) => s.kind === kind);
const one = (x: ResolveResult, kind: string): SystemOne | undefined => ents(x, kind)[0];
const run = (id: string) => {
  const row = rows.find((r) => r.id === id)!;
  const g = gazFor(id);
  const x = resolveUtterance(row.text, g, en);
  return { row, g, x, card: buildDiff(x, g, en) as Card | null };
};

it("the file has Gor's 20 commands (g01-g21, no g12)", () => {
  expect(rows.map((r) => r.id)).toEqual(["g01", "g02", "g03", "g04", "g05", "g06", "g07", "g08", "g09", "g10", "g11", "g13", "g14", "g15", "g16", "g17", "g18", "g19", "g20", "g21"]);
});

describe("Gor's commands (harness level)", () => {
  it("g01 put noa on gate tmrw morning -> assign Noa gate, tomorrow, morning", () => {
    const { x, card } = run("g01");
    expect([x.op?.type, x.outcome.type, one(x, "person")?.id, one(x, "post")?.id, one(x, "day")?.id, one(x, "slot")?.label]).toEqual(["assign", "proceed", "p_noa", "post_gate", "tomorrow", "morning"]);
    expect(card!.lines.map((l) => [l.text, l.blocked])).toEqual([["Noa → gate, tomorrow morning", false]]);
  });

  it("g02 daniel cant do nights this week -> unavailable, night, this week", () => {
    const { x, card } = run("g02");
    expect([x.op?.type, x.op?.kind, x.outcome.type, one(x, "person")?.id, one(x, "slot")?.label, one(x, "day")?.id]).toEqual(["constraint", "unavailable", "proceed", "p_daniel", "night", "this_week"]);
    expect(card!.lines[0].changes[0]).toMatchObject({ op: "constraint", kind: "unavailable", personId: "p_daniel", day: "this_week" });
  });

  it("g03 swap jonathan and noa on friday -> swap; paired unassign+assign rows on one card", () => {
    const { x, card } = run("g03");
    expect([x.op?.type, x.outcome.type, ents(x, "person").map((s) => s.id), one(x, "day")?.id]).toEqual(["swap", "proceed", ["p_jonathan", "p_noa"], "5"]);
    expect(card!.requiresYes).toBe(true);
    expect(card!.lines.map((l) => [l.text, l.changes.map((c) => `${c.op}:${"personId" in c ? c.personId : ""}`), l.blocked])).toEqual([
      ["gate, morning: Jonathan → Noa", ["unassign:p_jonathan", "assign:p_noa"], false],
      ["tower, night: Noa → Jonathan", ["unassign:p_noa", "assign:p_jonathan"], false],
    ]);
  });

  it("g04 who's on the tower tonight? -> query tower, night, today", () => {
    const { x, card } = run("g04");
    expect([x.op?.type, x.outcome.type, one(x, "post")?.id, one(x, "slot")?.label, one(x, "day")?.id]).toEqual(["query", "proceed", "post_tower", "night", "today"]);
    expect(card).toBeNull(); // read-only
  });

  it("g05 new guy, ido, kitchen only -> ONE card: add_person Ido + post_allow kitchen", () => {
    const { x, card } = run("g05");
    expect([x.op?.type, x.op?.then?.type, x.op?.then?.kind, x.outcome.type]).toEqual(["add_person", "constraint", "post_allow", "proceed"]);
    expect(one(x, "unknown")!.label).toBe("ido"); // "guy" is not part of the name
    expect(card!.title).toBe("Add Ido as a person and kitchen only?");
    expect(card!.lines.map((l) => l.changes[0])).toEqual([
      { op: "add_person", name: "Ido", ref: "new:Ido" },
      { op: "constraint", personId: "new:Ido", kind: "post_allow", postIds: ["post_kitchen"], replaces: [] },
    ]);
  });

  it("g06 take emmanuel off kitchen sat -> unassign Emmanuel kitchen Saturday", () => {
    const { x } = run("g06");
    expect([x.op?.type, x.outcome.type, one(x, "person")?.id, one(x, "post")?.id, one(x, "day")?.id]).toEqual(["unassign", "proceed", "p_emmanuel", "post_kitchen", "6"]);
  });

  it("g07 eve and dawn on the gate evening shift -> 2 assigns; roster names beat evening/dawn", () => {
    const { x, card } = run("g07");
    expect([x.op?.type, x.outcome.type, ents(x, "person").map((s) => [s.id, s.tier]), one(x, "slot")?.label]).toEqual(["assign", "proceed", [["p_eve", "exact"], ["p_dawn", "exact"]], "evening"]);
    expect(ents(x, "slot")).toHaveLength(1); // Dawn did not become a morning slot
    expect(card!.lines.map((l) => l.text)).toEqual(["Eve → gate, evening", "Dawn → gate, evening"]);
  });

  it("g08 add a post called north fence -> add_post 'north fence' (one name, prior word kept)", () => {
    const { x, card } = run("g08");
    expect([x.op?.type, x.outcome.type, ents(x, "unknown").map((s) => s.label), one(x, "unknown")!.alts[0].kind]).toEqual(["add_post", "proceed", ["north fence"], "post"]);
    expect(card).toBeNull(); // add_post card: phase 2
  });

  it("g09 yonatan is out, remove him -> fuzzy did-you-mean Jonathan", () => {
    const { x } = run("g09");
    expect([x.op?.type, x.outcome.type, "reason" in x.outcome && x.outcome.reason, one(x, "person")?.id, one(x, "person")?.tier]).toEqual(["remove_person", "ask", "did_you_mean", "p_jonathan", "fuzzy"]);
    expect("message" in x.outcome && x.outcome.message).toBe("Did you mean Jonathan?");
  });

  it("g10 no more noon shift -> remove_slot noon", () => {
    const { x } = run("g10");
    expect([x.op?.type, x.outcome.type, one(x, "slot")?.label]).toEqual(["remove_slot", "proceed", "noon"]);
  });

  it("g11 noa can do gate again -> remove_constraint: Noa's gate deny", () => {
    const { x, g } = run("g11");
    expect([x.op?.type, x.outcome.type, one(x, "person")?.id, one(x, "post")?.id]).toEqual(["remove_constraint", "proceed", "p_noa", "post_gate"]);
    expect(matchingConstraints(g, { personId: "p_noa", postId: "post_gate" }).map((c) => c.kind)).toEqual(["post_deny"]);
  });

  it("g13 dana tower on kitchen tmrw -> assign Dana Tower (surname is not the post) kitchen tomorrow", () => {
    const { x } = run("g13");
    expect([x.op?.type, x.outcome.type, ents(x, "person").map((s) => s.id), ents(x, "post").map((s) => s.id), one(x, "day")?.id]).toEqual(["assign", "proceed", ["p_dana_tower"], ["post_kitchen"], "tomorrow"]);
  });

  it("g14 add evening shift -> ask from when to when", () => {
    const { x } = run("g14");
    expect([x.op?.type, x.outcome.type, "reason" in x.outcome && x.outcome.reason]).toEqual(["add_slot", "ask", "slot_hours"]);
    expect("message" in x.outcome && x.outcome.message).toBe("The evening shift: from when to when?");
  });

  it("g15 yes -> a card reply only; with no pending card it is not an op and writes nothing", () => {
    const { x, card } = run("g15");
    expect(en.replyKind("yes")).toBe("yes");
    expect([x.op, x.outcome.type, card]).toEqual([null, "unrecognized", null]);
  });

  it("g16 daniel kitchen only -> post_allow kitchen, no time scope, existing time rule untouched", () => {
    const { x, g, card } = run("g16");
    expect([x.op?.type, x.op?.kind, x.outcome.type, one(x, "person")?.id, one(x, "post")?.id]).toEqual(["constraint", "post_allow", "proceed", "p_daniel", "post_kitchen"]);
    expect(ents(x, "day").length + ents(x, "slot").length).toBe(0);
    const ch = card!.lines[0].changes[0];
    expect(ch).toEqual({ op: "constraint", personId: "p_daniel", kind: "post_allow", postIds: ["post_kitchen"], replaces: [] });
    expect(g.constraints.map((c) => c.id)).toEqual(["c_daniel_nights"]); // still there, not replaced
  });

  it("g17 remove noa -> ask roster vs just shifts (Noa has assignments)", () => {
    const { x } = run("g17");
    expect([x.op?.type, x.outcome.type, "reason" in x.outcome && x.outcome.reason]).toEqual(["remove_person", "ask", "remove_scope"]);
  });

  it("g18 add zebulun -> ask 'Is Zebulun a person?'", () => {
    const { x, card } = run("g18");
    expect([x.op?.type, x.outcome.type, "message" in x.outcome && x.outcome.message, card]).toEqual(["add", "ask", "Is Zebulun a person?", null]);
  });

  it("g19 put zebulun on gate -> BLOCK unknown person, offer add first; no create, no card", () => {
    const { x, card } = run("g19");
    expect([x.op?.type, x.outcome.type, "reason" in x.outcome && x.outcome.reason, x.outcome.type === "block" && x.outcome.offer]).toEqual(["assign", "block", "not_on_roster", { op: "add", name: "zebulun" }]);
    expect(card).toBeNull();
  });

  it("g20 show me who's free sunday -> availability query, Sunday", () => {
    const { x } = run("g20");
    expect([x.op?.type, x.op?.filter, x.outcome.type, one(x, "day")?.id]).toEqual(["query", "available", "proceed", "0"]);
  });

  it("g21 add zevulun to gate -> ONE card, 2 rows: add_person + assign; requires Yes", () => {
    const { x, card } = run("g21");
    expect([x.op?.type, x.op?.then?.type, x.outcome.type, one(x, "unknown")!.alts[0].kind, one(x, "post")?.id]).toEqual(["add_person", "assign", "proceed", "person", "post_gate"]);
    expect(card!.title).toBe("Add Zevulun as a person and assign to gate?");
    expect(card!.requiresYes).toBe(true);
    expect(card!.lines.map((l) => l.changes[0].op)).toEqual(["add_person", "assign"]);
    expect(card!.lines[1].changes[0]).toMatchObject({ personId: "new:Zevulun", postId: "post_gate" });
  });
});
