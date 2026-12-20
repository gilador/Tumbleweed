import { englishPack as en } from "../lang/en";
import { applyOpPolicy, resolveSpans, resolveUtterance } from "../resolver";
import type { SystemOne } from "../types";
import { gaz, roster24, POSTS } from "../__fixtures__/roster";

const brief = (s: SystemOne) => [s.kind, s.id, s.tier];
const spansOf = (t: string, g = gaz()) => resolveSpans(t, g, en);

describe("System One objects", () => {
  it("every span has {kind, id, label, score, tier, alts}", () => {
    for (const s of spansOf("put Noa on the gate in the morning on Friday")) {
      expect(s).toEqual(expect.objectContaining({ kind: expect.any(String), label: expect.any(String), score: expect.any(Number), tier: expect.any(String), alts: expect.any(Array) }));
      expect(["exact", "fuzzy", "prior", "ask", "block"]).toContain(s.tier);
    }
  });
  it("displays original casing, matches lowercase", () => {
    const [s] = spansOf("put NOA on the gate");
    expect(s.text).toBe("NOA");
    expect(s.label).toBe("Noa");
  });
});

describe("precedence 1: exact roster hit (beats jargon)", () => {
  it("Eve is a person and evening is a slot", () => {
    // "this evening" implies today since the chat-panel change, hence the trailing day span
    expect(spansOf("put Eve on the gate this evening").map(brief)).toEqual([["person", "p_eve", "exact"], ["post", "post_gate", "exact"], ["slot", "slot@17:00", "exact"], ["day", "today", "exact"]]);
  });
  it("Dawn and June are people", () => {
    expect(spansOf("Dawn can't work Friday")[0].id).toBe("p_dawn");
    expect(spansOf("assign June to the tower")[0].id).toBe("p_june");
  });
  it("Tower as a surname: longest match first, the post stays a post", () => {
    expect(spansOf("take Dana Tower off the tower").map(brief)).toEqual([["person", "p_dana", "exact"], ["post", "post_tower", "exact"]]);
  });
  it("a roster post on the prior is exact, not prior", () => {
    const [s] = spansOf("remove the gate");
    expect(s.tier).toBe("exact");
    expect(s.onPrior).toBe(true);
  });
  it("roster hit beats a slot word: a person named Night", () => {
    const g = gaz(roster24(), {}, [["p_night", "Night"]]);
    expect(spansOf("put Night on the gate", g)[0].kind).toBe("person");
  });
  it("roster slot label beats jargon (store slot named 'late night')", () => {
    const g = gaz(roster24(), { slots: [{ id: "slot:late", label: "late night", aliases: [], start: "23:00", end: "03:00", hourIds: [], source: "harness" }] });
    expect(spansOf("put Noa on the gate late night", g).map(brief)).toEqual([["person", "p_noa", "exact"], ["post", "post_gate", "exact"], ["slot", "slot:late", "exact"]]);
  });
  it("possessive stripped after the plain key misses", () => {
    expect(spansOf("is Noa's shift at the kitchen?").map(brief)).toEqual([["person", "p_noa", "exact"], ["post", "post_kitchen", "exact"]]);
  });
  it("never transforms a token that is already an exact roster hit", () => {
    const g = gaz(roster24(), {}, [["p_james", "James"], ["p_jamess", "James's"]]);
    expect(spansOf("put James's on the gate", g)[0].id).toBe("p_jamess");
  });
  it("multi-word posts: longest match first", () => {
    const g = gaz(roster24([], [...POSTS, ["post_main", "main gate"]]));
    expect(spansOf("put Noa on the main gate", g).map(brief)).toEqual([["person", "p_noa", "exact"], ["post", "post_main", "exact"]]);
  });
  it("on both lists: ask, showing the candidates", () => {
    const g = gaz(roster24([], [...POSTS, ["post_dawn", "Dawn"]]));
    const [s] = spansOf("put Dawn on the gate", g);
    expect(s.tier).toBe("ask");
    expect(s.alts.map((a) => a.kind).sort()).toEqual(["person", "post"]);
  });
  it("a post cue picks the post when a name is on both lists", () => {
    const g = gaz(roster24([], [...POSTS, ["post_dawn", "Dawn"]]));
    expect(spansOf("remove the post called Dawn", g)[0].id).toBe("post_dawn");
  });
});

describe("precedence 2: closed jargon", () => {
  it("days resolve to 0..6 and slot words to store slots", () => {
    expect(spansOf("Daniel at the tower Friday night").map(brief)).toEqual([["person", "p_daniel", "exact"], ["post", "post_tower", "exact"], ["day", "5", "exact"], ["slot", "slot@20:00", "exact"]]);
  });
  it("a slot word the store has no slot for is blocked, not invented", () => {
    const r = roster24();
    r.hours = [{ id: "h0", value: "06:00" }];
    r.endTime = "12:00";
    r.assignments = r.posts.map(() => [null]);
    const [, , s] = spansOf("put Noa on the gate tonight", gaz(r));
    expect(brief(s)).toEqual(["slot", null, "block"]);
  });
  it("cues are stripped and mark the next span", () => {
    const s = spansOf("add post called parking lot");
    expect(s).toHaveLength(1);
    expect(s[0]).toEqual(expect.objectContaining({ kind: "post", tier: "prior", cued: true, label: "parking lot" }));
  });
});

describe("precedence 3: fuzzy roster match", () => {
  it("did you mean…? for a typo", () => {
    const [s] = spansOf("Emanuel");
    expect(brief(s)).toEqual(["person", "p_emmanuel", "fuzzy"]);
    expect(s.message).toBe("Did you mean Emmanuel?");
  });
  it("jargon is tried before fuzzy: evening never fuzzes to Eve", () => {
    expect(spansOf("evening").map(brief)).toEqual([["slot", "slot@17:00", "exact"]]);
  });
  it("stop words never join a fuzzy window ('kitchen at' is not fuzzy kitchen)", () => {
    expect(spansOf("Noa kitchen at noon").map(brief)).toEqual([["person", "p_noa", "exact"], ["post", "post_kitchen", "exact"], ["slot", "slot@12:00", "exact"]]);
  });
  it("short names are exact-only", () => {
    expect(spansOf("put Eva on the gate")[0].kind).toBe("unknown");
  });
  it("a fuzzy tie asks with both candidates", () => {
    const g = gaz(roster24(), {}, [["a", "Daniela"], ["b", "Danielle"]]);
    const [s] = spansOf("put Daniell on the gate", g);
    expect(s.tier).toBe("ask");
    expect(s.alts.map((a) => a.label).sort()).toEqual(["Daniela", "Danielle"]);
  });
});

describe("precedence 4: post prior (hint only)", () => {
  it("prior spans have no id", () => {
    expect(spansOf("Noa on the warehouse").map(brief)).toEqual([["person", "p_noa", "exact"], ["post", null, "prior"]]);
  });
  it("multi-word prior beats a shorter roster-looking word", () => {
    expect(spansOf("create a new station named back gate").map(brief)).toEqual([["post", null, "prior"]]);
    expect(spansOf("assign Ofer to the guard tower").map((s) => s.label)).toEqual(["Ofer", "guard tower"]);
  });
});

describe("precedence 5: unknown spans", () => {
  it("contiguous content tokens form one unknown span, names intact", () => {
    const [s] = spansOf("new person: Anne-Marie O'Brien");
    expect(s).toEqual(expect.objectContaining({ kind: "unknown", id: null, label: "Anne-Marie O'Brien" }));
  });
});

describe("op-dependent unknown handling", () => {
  const g = gaz(roster24([["p_noa", "post_kitchen", "06:00"]]));
  const r = (t: string) => resolveUtterance(t, g, en);
  it("add: off roster and off prior -> 'Is X a person?' (lean person)", () => {
    const x = r("add Zebulun");
    expect(x.outcome).toEqual(expect.objectContaining({ type: "ask", reason: "is_person", message: "Is Zebulun a person?" }));
    expect(x.spans[0].alts.map((a) => a.kind)).toEqual(["person", "post"]);
    expect(x.spans[0].alts.every((a) => a.id === null)).toBe(true);
  });
  it("add: on the prior -> lean post and confirm", () => {
    const x = r("add parking lot");
    expect(x.outcome).toEqual(expect.objectContaining({ type: "ask", reason: "confirm_post" }));
    expect(x.spans[0].alts[0].kind).toBe("post");
  });
  it("add: already on the roster -> exists, no card, no person question", () => {
    expect(r("add kitchen").outcome).toEqual(expect.objectContaining({ type: "info", reason: "post_exists" }));
    expect(r("add Noa").outcome).toEqual(expect.objectContaining({ type: "info", reason: "person_exists" }));
  });
  it("enroll (explicit person) proceeds to an enroll card with a person lean", () => {
    const x = r("enroll Miriam");
    expect(x.outcome.type).toBe("proceed");
    expect(x.spans[0].alts[0]).toEqual({ kind: "person", id: null, label: "Miriam", score: 0.6 });
  });
  it.each(["put Zebulun on the gate", "take Zebulun off the gate", "Zebulun can't do gate", "remove Zebulun"])("%s -> block, offer to add first, nothing created", (t) => {
    const x = r(t);
    expect(x.outcome).toEqual(expect.objectContaining({ type: "block", reason: "not_on_roster", message: "Zebulun isn't on the roster — add it first?", offer: { op: "add", name: "Zebulun" } }));
    expect(x.spans.filter((s) => s.kind !== "op").every((s) => s.id !== null || s.tier === "block")).toBe(true);
  });
  it("a prior post is still blocked for assign / constraint / remove (prior never creates)", () => {
    expect(r("put Noa on the warehouse").outcome.type).toBe("block");
    expect(r("Noa can't do parking lot").outcome.type).toBe("block");
    expect(r("remove the parking lot").outcome.type).toBe("block");
  });
  it("fuzzy in a write -> ask 'did you mean' (never silently corrected)", () => {
    expect(r("put Emanuel on the tower").outcome).toEqual(expect.objectContaining({ type: "ask", reason: "did_you_mean", message: "Did you mean Emmanuel?" }));
  });
  it("the agent can pass its own op; the policy is the same", () => {
    const spans = resolveSpans("Zebulun gate", g, en);
    expect(applyOpPolicy({ type: "assign", cue: "agent" }, spans, g, en, "Zebulun gate").outcome.type).toBe("block");
    expect(applyOpPolicy({ type: "add", cue: "agent" }, resolveSpans("Zebulun", g, en), g, en, "Zebulun").outcome).toEqual(expect.objectContaining({ reason: "is_person" }));
  });
  it("query with an unknown never offers to create", () => {
    const x = r("when does Zebulun work?");
    expect(x.outcome).toEqual(expect.objectContaining({ type: "block" }));
    expect((x.outcome as { offer?: unknown }).offer).toBeUndefined();
  });
  it("assign with no post asks which post; add with no name asks", () => {
    expect(r("put Noa on").outcome).toEqual(expect.objectContaining({ type: "ask", reason: "which_post" }));
    expect(r("add").outcome).toEqual(expect.objectContaining({ type: "ask", reason: "add_what" }));
  });
  it("unrecognized utterances resolve spans but propose no op", () => {
    const x = r("Emanuel");
    expect(x.op).toBeNull();
    expect(x.outcome.type).toBe("unrecognized");
    expect(x.spans[0].tier).toBe("fuzzy");
  });
});
