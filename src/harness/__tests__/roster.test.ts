/** Phase 1 transactions (plan/roster.ts): card builder diff, confirm, rollback, idempotency, undo. */
import { buildCard, buildUndoCard, confirm, factKey, rosterFromFixture, type EvalPlan, type RosterState } from "../plan";
import { fx } from "../__fixtures__/planFixture";

const card = (ops: EvalPlan["ops"]): EvalPlan => ({ schema: "tw-plan/0.1", id: "x", outcome: "card", ops });
const ok = <T>(r: { ok: true; value: T } | { ok: false; error: string }): T => { if (!r.ok) throw new Error(r.error); return r.value; };
const asg = { type: "assign" as const, personId: "p_cal", postId: "q_dock", date: "2026-10-13", slotId: "s_am" };
const has = (s: RosterState, k: string) => s.facts.has(k);

describe("card builder", () => {
  it("diff is tied to the roster version and changes nothing until confirmed", () => {
    const s = rosterFromFixture(fx());
    const c = ok(buildCard(s, card([asg])));
    expect(c.baseVersion).toBe(1);
    expect(c.diff.added.map(factKey)).toEqual(["asg|p_cal|q_dock|2026-10-13|s_am"]);
    expect(has(s, "asg|p_cal|q_dock|2026-10-13|s_am")).toBe(false);
  });
  it("staffing is applied by the builder (null = every post / weekday / slot)", () => {
    const s = rosterFromFixture(fx());
    const c = ok(buildCard(s, card([{ type: "staffing", action: "set", postId: "q_gate", weekdays: null, slotIds: null, count: 2 }])));
    expect(c.diff.added).toHaveLength(7 * 3);
    expect(c.diff.added.every((f) => f.t === "staff" && f.count === 2)).toBe(true);
    const all = ok(buildCard(s, card([{ type: "staffing", action: "set", postId: null, weekdays: [6], slotIds: ["s_nt"], count: 1 }])));
    expect(all.diff.added).toHaveLength(3);
  });
  it("an op that cannot apply is refused, not half-built", () => {
    const s = rosterFromFixture(fx());
    const r = buildCard(s, card([asg, { type: "unassign", personId: "p_cal", postId: "q_gate", date: "2026-10-12", slotId: "s_am" }]));
    expect(r.ok).toBe(false);
  });
  it("an empty card is refused", () => {
    const s = rosterFromFixture(fx());
    expect(buildCard(s, card([{ type: "assign", personId: "p_ada", postId: "q_gate", date: "2026-10-12", slotId: "s_am" }])).ok).toBe(false);
  });
});

describe("confirm", () => {
  it("applies, bumps the version, stores the preimage", () => {
    const s = rosterFromFixture(fx());
    const c = ok(buildCard(s, card([asg, { type: "unassign", personId: "p_ada", postId: "q_gate", date: "2026-10-12", slotId: "s_am" }])));
    const r = ok(confirm(s, c));
    expect(r.state.version).toBe(2);
    expect(r.tx.added.map(factKey)).toEqual(["asg|p_cal|q_dock|2026-10-13|s_am"]);
    expect(r.tx.removed.map(factKey)).toEqual(["asg|p_ada|q_gate|2026-10-12|s_am"]);
    expect(has(s, "asg|p_cal|q_dock|2026-10-13|s_am")).toBe(false); // the old state is untouched
  });
  it("is idempotent: a second Yes on the same card changes nothing", () => {
    const s = rosterFromFixture(fx());
    const c = ok(buildCard(s, card([asg])));
    const r1 = ok(confirm(s, c));
    const r2 = ok(confirm(r1.state, c));
    expect(r2.replayed).toBe(true);
    expect(r2.state.version).toBe(2);
    expect(r2.state.history).toHaveLength(1);
  });
  it("revalidates at apply: a stale card whose diff changed is refused (roster unchanged)", () => {
    const s = rosterFromFixture(fx());
    const stale = ok(buildCard(s, card([{ type: "unassign_match", personId: "p_ada", postId: null, date: null, slotId: null }])));
    // meanwhile Ada gets one more shift: the same op would now remove 3 cells, the card showed 2
    const s2 = ok(confirm(s, ok(buildCard(s, card([{ type: "assign", personId: "p_ada", postId: "q_tower", date: "2026-10-15", slotId: "s_nt" }]))))).state;
    const r = confirm(s2, stale);
    expect(r.ok).toBe(false);
    expect(s2.version).toBe(2);
  });
  it("a stale card with the same diff still applies", () => {
    const s = rosterFromFixture(fx());
    const c = ok(buildCard(s, card([asg])));
    const s2 = ok(confirm(s, ok(buildCard(s, card([{ type: "assign", personId: "p_dov", postId: "q_tower", date: "2026-10-15", slotId: "s_nt" }]))))).state;
    expect(ok(confirm(s2, c)).state.version).toBe(3);
  });
  it("rolls back when an op fails at apply", () => {
    const s = rosterFromFixture(fx());
    const c = ok(buildCard(s, card([{ type: "unassign", personId: "p_ben", postId: "q_gate", date: "2026-10-12", slotId: "s_pm" }])));
    const s2 = ok(confirm(s, ok(buildCard(s, card([{ type: "remove_person", personId: "p_ben" }]))))).state;
    const r = confirm(s2, c);
    expect(r.ok).toBe(false);
    expect(s2.version).toBe(2);
    expect(s2.history).toHaveLength(1);
  });
});

describe("undo", () => {
  const two = () => {
    const s0 = rosterFromFixture(fx());
    const s1 = ok(confirm(s0, ok(buildCard(s0, card([asg]))))).state;
    const s2 = ok(confirm(s1, ok(buildCard(s1, card([{ type: "constraint", action: "add", kind: "post_deny", personId: "p_dov", postIds: ["q_dock"] }]))))).state;
    return { s0, s1, s2 };
  };
  it("is the inverse of the last committed transaction, as a card (nothing changes before Yes)", () => {
    const { s2 } = two();
    const u = ok(buildUndoCard(s2));
    expect(u.kind).toBe("undo");
    expect(u.diff.removed.map(factKey)).toEqual(["deny|p_dov|q_dock"]);
    expect(has(s2, "deny|p_dov|q_dock")).toBe(true);
    const r = ok(confirm(s2, u));
    expect(has(r.state, "deny|p_dov|q_dock")).toBe(false);
    expect(r.state.version).toBe(4);
    expect(r.state.history.find((t) => t.txId === "tx-3")?.undone).toBe(true);
    expect(r.tx).toMatchObject({ kind: "undo", target: "tx-3" });
  });
  it("repeated undo walks back: the second undo targets the earlier change", () => {
    const { s2 } = two();
    const s3 = ok(confirm(s2, ok(buildUndoCard(s2)))).state;
    const u2 = ok(buildUndoCard(s3));
    expect(u2.diff.removed.map(factKey)).toEqual(["asg|p_cal|q_dock|2026-10-13|s_am"]);
    const s4 = ok(confirm(s3, u2)).state;
    expect(buildUndoCard(s4).ok).toBe(false); // nothing left
  });
  it("undo the last two at once", () => {
    const { s0, s2 } = two();
    const r = ok(confirm(s2, ok(buildUndoCard(s2, 2)))).state;
    expect([...r.facts.keys()].sort()).toEqual([...s0.facts.keys()].sort());
  });
  it("conflict: the facts changed outside the transaction log (e.g. a grid edit) -> refused", () => {
    const { s1 } = two();
    const edited: RosterState = { ...s1, facts: new Map(s1.facts) };
    edited.facts.delete("asg|p_cal|q_dock|2026-10-13|s_am");
    const r = buildUndoCard(edited);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/conflict/);
  });
  it("undo after an unassign restores the cell", () => {
    const { s1 } = two();
    const s2 = ok(confirm(s1, ok(buildCard(s1, card([{ ...asg, type: "unassign" }]))))).state;
    const r = ok(confirm(s2, ok(buildUndoCard(s2)))).state;
    expect(has(r, "asg|p_cal|q_dock|2026-10-13|s_am")).toBe(true);
  });
  it("undo is idempotent too", () => {
    const { s2 } = two();
    const u = ok(buildUndoCard(s2));
    const r1 = ok(confirm(s2, u));
    expect(ok(confirm(r1.state, u)).replayed).toBe(true);
  });
});
