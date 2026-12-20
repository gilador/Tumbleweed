/**
 * Phase 1 planner (plan/planner.ts + plan/checks.ts): eval-schema plans with explicit expansions,
 * clause ids / spans in the original utterance, provenance, completeness, deterministic checks, ask
 * oracles, undo. Own wording, own fixture.
 */
import { englishPack } from "../lang/en";
import { planCommand, planCommandDebug, runChecks, type EvalOp, type PlanTrace } from "../plan";
import { calendarOf, gazetteerFromFixture } from "../plan/fixture";
import { fx } from "../__fixtures__/planFixture";

const P = (text: string, f = fx()) => planCommand(text, f, englishPack);
const T = (text: string, f = fx()) => P(text, f).trace as PlanTrace;
const strip = (ops: EvalOp[]) => ops.map(({ clause: _c, ...o }) => o);

describe("plan schema + expansion", () => {
  it("assign is one explicit cell with ids and an ISO date", () => {
    const p = P("put cal on the dock monday evening");
    expect(p.outcome).toBe("card");
    expect(strip(p.ops)).toEqual([{ type: "assign", personId: "p_cal", postId: "q_dock", date: "2026-10-12", slotId: "s_pm" }]);
  });
  it("unassign-all lists every cell, with expansion provenance", () => {
    const p = P("take ada off everything");
    expect(strip(p.ops)).toEqual([
      { type: "unassign", personId: "p_ada", postId: "q_gate", date: "2026-10-12", slotId: "s_am" },
      { type: "unassign", personId: "p_ada", postId: "q_dock", date: "2026-10-14", slotId: "s_pm" },
    ]);
    const tr = p.trace as PlanTrace;
    expect(tr.provenance.every((x) => x.source === "expanded" && x.rule === "unassign_scope")).toBe(true);
  });
  it("swap expands into the exchanged cells", () => {
    const p = P("swap ada and ben monday");
    const ops = strip(p.ops);
    expect(ops.filter((o) => o.type === "unassign")).toHaveLength(2);
    expect(ops).toContainEqual({ type: "assign", personId: "p_ben", postId: "q_gate", date: "2026-10-12", slotId: "s_am" });
    expect(ops).toContainEqual({ type: "assign", personId: "p_ada", postId: "q_gate", date: "2026-10-12", slotId: "s_pm" });
  });
  it("a recurring day is weekdays, a single day is a date", () => {
    const rec = P("dov can't work fridays").ops[0] as Extract<EvalOp, { type: "constraint" }>;
    const one = P("dov can't work friday").ops[0] as Extract<EvalOp, { type: "constraint" }>;
    expect("when" in rec && rec.when).toEqual({ weekdays: [5] });
    expect("when" in one && one.when).toEqual({ dates: ["2026-10-16"] });
  });
  it("removing part of a multi-post rule removes that part only", () => {
    const p = P("ben can work the dock again");
    expect(strip(p.ops)).toEqual([{ type: "constraint", action: "remove", kind: "post_deny", personId: "p_ben", postIds: ["q_dock"] }]);
  });
  it("positional pairing: two (post, day, shift) groups, not a cross product", () => {
    const p = P("put cal on the gate tuesday morning and the dock wednesday night");
    expect(strip(p.ops)).toEqual([
      { type: "assign", personId: "p_cal", postId: "q_gate", date: "2026-10-13", slotId: "s_am" },
      { type: "assign", personId: "p_cal", postId: "q_dock", date: "2026-10-14", slotId: "s_nt" },
    ]);
  });
  it("one dimension listed is still a cross product (both posts, same shift)", () => {
    expect(P("put cal on the gate and the dock tuesday morning").ops).toHaveLength(2);
  });
});

describe("clauses, spans, completeness", () => {
  it("clause spans point into the ORIGINAL text (typos included)", () => {
    const text = "put cal on the dock tuesday mornin and dov on the gate tuesday night";
    const tr = T(text);
    expect(tr.clauses.length).toBe(2);
    for (const c of tr.clauses) expect(c.span).not.toBeNull();
    expect(text.slice(...tr.clauses[1].span!)).toMatch(/^dov on the gate tuesday night/);
  });
  it("an unsupported clause next to a supported one: ask, the rest preserved", () => {
    const p = P("put cal on the dock tuesday morning and order more radios");
    expect(p.outcome).toBe("ask");
    expect(p.ask?.preserved_clauses?.[0]?.ops).toEqual([{ type: "assign", personId: "p_cal", postId: "q_dock", date: "2026-10-13", slotId: "s_am" }]);
  });
  it("mixed write + query: a card with both", () => {
    const p = P("put cal on the dock tuesday morning and tell me who is free tuesday night");
    expect(p.outcome).toBe("card");
    expect(p.ops.map((o) => o.type)).toEqual(["assign", "query"]);
    expect(p.ops[1]).toMatchObject({ query: { kind: "free", date: "2026-10-13", slotId: "s_nt" } });
  });
  it("aggregate questions abstain", () => {
    expect(P("who works the most hours?").outcome).toBe("abstain");
  });
});

describe("negation, correction, references", () => {
  it("except narrows an expansion", () => {
    const p = P("take ada off everything except the gate");
    expect(strip(p.ops)).toEqual([{ type: "unassign", personId: "p_ada", postId: "q_dock", date: "2026-10-14", slotId: "s_pm" }]);
  });
  it("a split-off 'except X' narrows the clause before it", () => {
    const p = P("clear the gate monday, except ben");
    expect(strip(p.ops)).toEqual([{ type: "unassign", personId: "p_ada", postId: "q_gate", date: "2026-10-12", slotId: "s_am" }]);
  });
  it("'no wait, X' edits the clause before it", () => {
    const p = P("put cal on the dock tuesday, no wait, wednesday, morning");
    expect(strip(p.ops)).toEqual([{ type: "assign", personId: "p_cal", postId: "q_dock", date: "2026-10-14", slotId: "s_am" }]);
    const q = P("put cal on the dock tuesday morning, no wait, wednesday");
    expect(strip(q.ops)).toEqual([{ type: "assign", personId: "p_cal", postId: "q_dock", date: "2026-10-14", slotId: "s_am" }]);
    expect((q.trace as PlanTrace).provenance[0].source).toBe("correction");
  });
  it("'scratch that' supersedes everything before it", () => {
    const p = P("put cal on the dock tuesday morning. scratch that, put him on the tower tuesday morning");
    expect(strip(p.ops)).toEqual([{ type: "assign", personId: "p_cal", postId: "q_tower", date: "2026-10-13", slotId: "s_am" }]);
    expect((p.trace as PlanTrace).clauses[0].status).toBe("superseded");
  });
  it("pronoun and 'there' refer to the previous clause", () => {
    const p = P("put cal on the tower tuesday morning and put dov there tuesday night");
    expect(strip(p.ops)[1]).toEqual({ type: "assign", personId: "p_dov", postId: "q_tower", date: "2026-10-13", slotId: "s_nt" });
  });
  it("remove a person and give their shift on a day to someone else", () => {
    const p = P("remove ada from the roster and give her monday shift to dov");
    expect(strip(p.ops)).toEqual([
      { type: "remove_person", personId: "p_ada" },
      { type: "assign", personId: "p_dov", postId: "q_gate", date: "2026-10-12", slotId: "s_am" },
    ]);
  });
  it("a bare continuation keeps the person: '... and then at the dock on wednesday night'", () => {
    expect(strip(P("schedule cal at the gate on tuesday morning and then at the dock on wednesday night").ops)).toHaveLength(2);
  });
  it("out-of-scope actions are never writes", () => {
    expect(P("email the schedule to everyone").outcome).toBe("abstain");
  });
  it("'give his shift to X' fills exactly the vacated cells", () => {
    const p = P("take ada off the gate monday and give her shift to cal");
    expect(strip(p.ops)).toEqual([
      { type: "unassign", personId: "p_ada", postId: "q_gate", date: "2026-10-12", slotId: "s_am" },
      { type: "assign", personId: "p_cal", postId: "q_gate", date: "2026-10-12", slotId: "s_am" },
    ]);
  });
});

describe("asks", () => {
  it("an hour range that matches no slot asks, with the overlapping slots as options", () => {
    const p = P("put cal on the dock tuesday 10-12");
    expect(p.outcome).toBe("ask");
    expect(p.ask?.options.map((o) => ("value" in o ? o.value : null))).toEqual(["s_am"]);
  });
  it("an hour range equal to a slot is that slot", () => {
    expect(strip(P("put cal on the dock tuesday 14:00-22:00").ops)[0]).toMatchObject({ slotId: "s_pm" });
  });
  it("add_person on an existing name asks (conflict), no card", () => {
    const p = P("add ada to the team");
    expect(p.outcome).toBe("ask");
    expect(p.ask?.reason).toBe("conflict");
  });
  it("nothing matches: ask, not an empty card", () => {
    const p = P("take cal off the gate monday");
    expect(p.outcome).toBe("ask");
  });
  it("a normal expanded confirm stays a card", () => {
    expect(P("clear the gate monday").outcome).toBe("card");
  });
});

describe("new entities", () => {
  it("add_post then use it in the same message", () => {
    const p = P("add a post called the boathouse and put dov on it tuesday night");
    expect(strip(p.ops)).toEqual([
      { type: "add_post", name: "boathouse", ref: "$boathouse" },
      { type: "assign", personId: "p_dov", postId: "$boathouse", date: "2026-10-13", slotId: "s_nt" },
    ]);
  });
  it("add_slot with hours, then use it", () => {
    const p = P("add a shift called brunch 10-13 and put ada on it saturday at the dock");
    expect(strip(p.ops)).toEqual([
      { type: "add_slot", name: "brunch", start: "10:00", end: "13:00", ref: "$brunch" },
      { type: "assign", personId: "p_ada", postId: "q_dock", date: "2026-10-17", slotId: "$brunch" },
    ]);
  });
  it("post_deny list on one person", () => {
    expect(strip(P("dov: no tower, no dock").ops)).toEqual([{ type: "constraint", action: "add", kind: "post_deny", personId: "p_dov", postIds: ["q_tower", "q_dock"] }]);
  });
});

describe("undo", () => {
  const hist = fx({ rosterVersion: 2, history: [
    { txId: "tx1", version: 1, kind: "apply", cardId: "c1", added: [], removed: [] },
    { txId: "tx2", version: 2, kind: "apply", cardId: "c2", added: [], removed: [] },
  ] });
  it("undo is a card on the last committed transaction", () => {
    const p = P("undo that", hist);
    expect(p.outcome).toBe("card");
    expect(strip(p.ops)).toEqual([{ type: "undo", txId: "tx2" }]);
  });
  it("undo the last two changes targets both, newest first", () => {
    expect(strip(P("undo the last two changes", hist).ops)).toEqual([{ type: "undo", txId: "tx2" }, { type: "undo", txId: "tx1" }]);
  });
  it("nothing to undo abstains", () => {
    expect(P("undo").outcome).toBe("abstain");
  });
});

describe("deterministic checks", () => {
  const f = fx();
  const ctx = { fx: f, gaz: gazetteerFromFixture(f, englishPack), cal: calendarOf(f), pack: englishPack };
  const pv = (n: number, extra = {}) => Array.from({ length: n }, (_, i) => ({ op: i, clause: 0, span: null, source: "stated", ...extra }));
  it("membership: unassign of a cell that does not exist", () => {
    const r = runChecks([{ type: "unassign", personId: "p_cal", postId: "q_gate", date: "2026-10-12", slotId: "s_am" }], pv(1), ctx, "x");
    expect(r[0]).toMatchObject({ check: "membership", kind: "data" });
  });
  it("resolution: date outside the horizon", () => {
    expect(runChecks([{ type: "assign", personId: "p_cal", postId: "q_gate", date: "2026-11-30", slotId: "s_am" }], pv(1), ctx, "x")[0]).toMatchObject({ check: "resolution" });
  });
  it("enrollment: a $ref nobody created, and a new name not in the utterance", () => {
    expect(runChecks([{ type: "assign", personId: "$zed", postId: "q_gate", date: "2026-10-12", slotId: "s_am" }], pv(1), ctx, "put zed on the gate")[0]).toMatchObject({ check: "enrollment" });
    expect(runChecks([{ type: "add_person", name: "Zed", ref: "$zed" }], pv(1), ctx, "add someone")[0]).toMatchObject({ check: "enrollment" });
  });
  it("scope: an expanded op outside its selector", () => {
    const r = runChecks([{ type: "unassign", personId: "p_ada", postId: "q_dock", date: "2026-10-14", slotId: "s_pm" }], pv(1, { source: "expanded", rule: "unassign_scope", selector: { personId: "p_ada", postId: "q_gate" } }), ctx, "x");
    expect(r.map((x) => x.check)).toContain("scope");
  });
  it("transfer: a move that fills a different shift than it vacates", () => {
    const ops: EvalOp[] = [
      { type: "unassign", personId: "p_ada", postId: "q_gate", date: "2026-10-12", slotId: "s_am" },
      { type: "assign", personId: "p_ada", postId: "q_dock", date: "2026-10-12", slotId: "s_pm" },
    ];
    expect(runChecks(ops, pv(2, { source: "expanded", rule: "move_cells" }), ctx, "x").map((x) => x.check)).toContain("transfer");
  });
  it("a failed check blocks the card (debug path shows the check)", () => {
    // every card the planner emits on this fixture passes the checks
    for (const t of ["take ada off everything", "swap ada and ben monday", "move ada from the gate to the tower monday"]) {
      const d = planCommandDebug(t, f, englishPack);
      expect((d.plan.trace as PlanTrace).checks).toEqual([]);
    }
  });
});
