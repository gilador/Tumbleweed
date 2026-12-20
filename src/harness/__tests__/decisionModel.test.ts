import { leanSpan, questions, StubDecisionModel, verifyOp, DEFAULT_THRESHOLDS, type DecisionQuestion } from "../decisionModel";
import { englishPack as en } from "../lang/en";
import { modelState } from "../modelState";
import { resolveSpans, resolveUtterance } from "../resolver";
import type { SystemOne } from "../types";
import { gaz } from "../__fixtures__/roster";

const span: SystemOne = {
  kind: "unknown", id: null, label: "Zebulun", score: 0, tier: "ask", text: "Zebulun", start: 4, end: 11,
  alts: [{ kind: "person", id: null, label: "Zebulun", score: 0.6 }, { kind: "post", id: null, label: "Zebulun", score: 0.4 }],
};
const g = gaz();
const input = (text: string) => ({ text, spans: resolveSpans(text, g, en), pack: en });

describe("DecisionModel seam", () => {
  it("stub answers uniformly: nothing clears a threshold", async () => {
    const m = new StubDecisionModel();
    const a = await m.decide("x", { q: { type: "choice", instructions: "?", options: { a: "", b: "", c: "" } }, y: { type: "yesno", instructions: "?" } });
    expect(a.q.probabilities).toEqual({ a: 1 / 3, b: 1 / 3, c: 1 / 3 });
    expect(a.y.confidence).toBe(0.5);
  });

  it("Laya may ASK, never veto: a low op score becomes an ask, a high one proceeds", async () => {
    const low = new StubDecisionModel(() => ({ A: 0.01, B: 0.99 }));
    const mid = new StubDecisionModel(() => ({ A: 0.6, B: 0.4 }));
    const high = new StubDecisionModel(() => ({ A: 0.99, B: 0.01 }));
    const x = input("put Noa on the gate");
    expect(await verifyOp(low, x, "assign Noa to the gate post")).toEqual({ action: "ask", pYes: 0.01 });
    expect((await verifyOp(mid, x, "assign Noa to the gate post")).action).toBe("ask");
    expect((await verifyOp(high, x, "assign Noa to the gate post")).action).toBe("proceed");
    // there is no reject outcome at all
    for (const p of [0, 0.001, 0.05, 0.5]) {
      const m = new StubDecisionModel(() => ({ A: p, B: 1 - p }));
      expect(["proceed", "ask"]).toContain((await verifyOp(m, x, "assign Noa to the gate post")).action);
    }
    expect(DEFAULT_THRESHOLDS.opVerifyProceed).toBeGreaterThan(0.5);
  });

  it("verifyOp does not block when the model is not ready (template mode)", async () => {
    const m = new StubDecisionModel();
    m.ready = () => false;
    expect(await verifyOp(m, input("x"), "y")).toEqual({ action: "proceed", pYes: null });
  });

  it("op question wording allows other ops in the same command", () => {
    const q = questions.opVerify("assign Eve to the gate post") as Extract<DecisionQuestion, { type: "choice" }>;
    expect(q.instructions).toBe("Is this ONE of the things the command asks for: to assign Eve to the gate post? (the command may ask for other things too)");
    expect(Object.keys(q.options)).toEqual(["A", "B"]);
  });

  it("the model sees resolved names recased, not bare lowercase", async () => {
    const seen: string[] = [];
    const m = new StubDecisionModel((state) => (seen.push(state), { A: 1, B: 0 }));
    await verifyOp(m, input("eve and dawn on the gate evening shift"), "assign Eve to the gate post in the evening shift");
    expect(seen).toEqual(["Eve and Dawn on the gate evening shift"]);
  });

  it("leanSpan only re-orders the alts the harness offered; never adds or picks an id", async () => {
    const post = new StubDecisionModel(() => ({ person: 0.01, post: 0.99 }));
    const out = await leanSpan(post, { text: "add Zebulun", spans: [], pack: en }, span);
    expect(out.alts.map((a) => a.kind)).toEqual(["post", "person"]);
    expect(out.alts).toHaveLength(2);
    expect(out.id).toBeNull();
    expect(out.tier).toBe("ask");
  });

  it("leanSpan keeps the rule order when the model is unsure", async () => {
    const unsure = new StubDecisionModel(() => ({ person: 0.45, post: 0.55 }));
    expect((await leanSpan(unsure, { text: "add Zebulun", spans: [], pack: en }, span)).alts[0].kind).toBe("person");
  });

  it("leanSpan asks about the title-cased candidate name", async () => {
    const asked: string[] = [];
    const m = new StubDecisionModel((state, _q, q) => (asked.push(state + " | " + q.instructions), { person: 0.5, post: 0.5 }));
    const x = resolveUtterance("add zebulun", g, en);
    const unknown = x.spans.find((s) => s.kind === "unknown")!;
    await leanSpan(m, { text: x.text, spans: x.spans, pack: en }, unknown);
    expect(asked).toEqual(['add Zebulun | In this roster command, what is "Zebulun"?']);
  });
});

describe("modelState (casing only)", () => {
  const st = (t: string) => modelState(t, resolveSpans(t, g, en), en).state;
  it.each([
    ["eve and dawn on the gate evening shift", "Eve and Dawn on the gate evening shift"],
    ["dana tower on kitchen tmrw", "Dana Tower on kitchen tmrw"],
    ["put zebulun on gate", "put Zebulun on gate"],
    ["yonatan is out, remove him", "Yonatan is out, remove him"], // fuzzy: title case, spelling kept
    ["is noa's shift at the kitchen?", "is Noa's shift at the kitchen?"],
    ["NOA on GATE", "Noa on gate"], // roster casing wins for exact hits
    ["add a post called north fence", "add a post called North Fence"],
    ["noa can't do parking lot", "Noa can't do parking lot"], // prior-only post: untouched
  ])("%s -> %s", (a, b) => expect(st(a)).toBe(b));
  it("never changes anything but the casing of resolved spans", () => {
    for (const t of ["put noa on gate tmrw morning", "who's on the tower tonight?", "new guy, ido, kitchen only", "swap jonathan and noa on friday"]) {
      expect(st(t).toLowerCase()).toBe(t.toLowerCase());
    }
  });
});
