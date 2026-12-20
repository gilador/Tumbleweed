// Phase 2 proposer grounding layer: IR -> canonical clauses -> rule planner + guards.
import { englishPack } from "../lang/en";
import { planFromIr, renderClause, parseIr, type Ir } from "../proposer";
import { fx } from "../__fixtures__/planFixture";

const P = (text: string, ir: Ir, f = fx()) => planFromIr(text, ir, f, englishPack, "t");
const assign = (who: string[], post: string[], day: string[], shift: string[]) => ({ op: "assign" as const, who, post, day, shift, hours: "" });

describe("proposer IR grounding", () => {
  test("renders canonical clauses", () => {
    expect(renderClause(assign(["Cal"], ["dock"], ["tuesday"], ["morning"]))).toEqual(["put Cal on the dock tuesday morning"]);
    expect(renderClause({ op: "unassign", who: [], post: ["gate"], day: ["monday"], shift: [], except: ["Ben"] })).toEqual(["clear the gate monday except Ben"]);
    expect(renderClause({ op: "unsupported", text: "email the team" })).toBeNull();
  });
  test("a clean IR becomes a card with expanded ids", () => {
    const p = P("cal on the dock tuesday morning", { reply: "none", clauses: [assign(["Cal"], ["dock"], ["tuesday"], ["morning"])] });
    expect(p.outcome).toBe("card");
    expect(p.ops).toEqual([expect.objectContaining({ type: "assign", personId: "p_cal", postId: "q_dock", date: "2026-10-13", slotId: "s_am" })]);
  });
  test("an entity the user never named is an ask (no invented people)", () => {
    const p = P("put cal on the dock tuesday morning", { reply: "none", clauses: [assign(["Cal"], ["dock"], ["tuesday"], ["morning"]), assign(["Dov"], ["gate"], ["tuesday"], ["night"])] });
    expect(p.outcome).toBe("ask");
  });
  test("a named entity no clause uses is an ask (no silent drop)", () => {
    const p = P("cal on the dock tuesday morning and dov on the gate", { reply: "none", clauses: [assign(["Cal"], ["dock"], ["tuesday"], ["morning"])] });
    expect(p.outcome).toBe("ask");
  });
  test("words a correction replaced are not counted as dropped", () => {
    const p = P("cal on the dock tuesday morning, no wait, the gate", { reply: "none", clauses: [assign(["Cal"], ["gate"], ["tuesday"], ["morning"])] });
    expect(p.outcome).toBe("card");
  });
  test("a day slot that names a post is malformed -> ask", () => {
    const p = P("cal on the dock tuesday morning", { reply: "none", clauses: [assign(["Cal"], ["dock"], ["tower"], ["morning"])] });
    expect(p.outcome).toBe("ask");
  });
  test("v2 source guard: a clause quoting words not in the message is dropped -> ask", () => {
    const ir = { reply: "none", clauses: [{ src: "cal on the dock tuesday morning", ...assign(["Cal"], ["dock"], ["tuesday"], ["morning"]) }, { op: "post_deny", src: "never send cal to the tower", who: ["Cal"], post: ["tower"] }] } as unknown as Ir;
    expect(P("cal on the dock tuesday morning", ir).outcome).toBe("ask");
  });
  test("v2 source guard: one quote cannot carry two kinds of action", () => {
    const ir = { reply: "none", clauses: [{ src: "cal on the dock tuesday morning", ...assign(["Cal"], ["dock"], ["tuesday"], ["morning"]) }, { op: "unavailable", src: "cal on the dock tuesday morning", who: ["Cal"], day: ["tuesday"], shift: [], hours: "", only: false, every: false }] } as unknown as Ir;
    expect(P("cal on the dock tuesday morning", ir).outcome).toBe("ask");
  });
  test("an edit to a pending card is card_reply other plus the edited ops", () => {
    const f = fx({ pending: { cardId: "c1", rosterVersion: 1, ops: [{ type: "assign", personId: "p_cal", postId: "q_dock", date: "2026-10-13", slotId: "s_am" }] } });
    const p = P("no, make it wednesday", { reply: "edit", clauses: [assign(["Cal"], ["dock"], ["wednesday"], ["morning"])] }, f);
    expect(p.ops[0]).toMatchObject({ type: "card_reply", answer: "other" });
    expect(p.ops).toContainEqual(expect.objectContaining({ type: "assign", personId: "p_cal", date: "2026-10-14" }));
  });
  test("only-unsupported abstains; unsupported next to a write asks", () => {
    expect(P("email the team", { reply: "none", clauses: [{ op: "unsupported", text: "email the team" }] }).outcome).toBe("abstain");
    expect(P("cal on the dock tuesday morning and email the team", { reply: "none", clauses: [assign(["Cal"], ["dock"], ["tuesday"], ["morning"]), { op: "unsupported", text: "email the team" }] }).outcome).toBe("ask");
  });
  test("parseIr is lenient about wrapping text", () => {
    expect(parseIr('x {"reply":"none","clauses":[]} y')).toEqual({ reply: "none", clauses: [] });
    expect(parseIr("nope")).toBeNull();
  });
});
