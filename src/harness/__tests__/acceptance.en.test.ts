/**
 * English acceptance lines (spec) that can be checked at the resolver level. Lines that need the
 * graph, cards, apply or the UI (multi-op card, stale approval, double-tap, reload, offline,
 * network audit) are phase 2-4 and are listed as todo.
 */
import { checkAssignment, matchingConstraints } from "../constraints";
import { dependentsOf } from "../gazetteer";
import { englishPack as en } from "../lang/en";
import { resolveUtterance } from "../resolver";
import type { HarnessConstraint, SystemOne } from "../types";
import { gaz, roster24, roster7d } from "../__fixtures__/roster";

const ent = (spans: SystemOne[], kind: string) => spans.find((s) => s.kind === kind);

describe("English acceptance (resolver level)", () => {
  const base = gaz(roster24([["p_noa", "post_kitchen", "06:00"], ["p_daniel", "post_tower", "20:00"], ["p_jonathan", "post_gate", "12:00"]]));
  const r = (t: string, g = base) => resolveUtterance(t, g, en);

  it("put Noa on the gate in the morning -> card 'Noa → gate, morning'", () => {
    const x = r("put Noa on the gate in the morning");
    expect(x.op?.type).toBe("assign");
    expect(x.outcome.type).toBe("proceed");
    const card = en.render("card_assign", { person: ent(x.spans, "person")!.label, post: ent(x.spans, "post")!.label, when: ent(x.spans, "slot")!.label });
    expect(card).toBe("Noa → gate, morning");
  });

  it("Daniel at the tower at night -> card for tower, night", () => {
    const x = r("Daniel at the tower at night");
    expect([x.op?.type, ent(x.spans, "post")!.id, ent(x.spans, "slot")!.label]).toEqual(["assign", "post_tower", "night"]);
  });

  it("put Eve on the gate this evening -> Eve is a person and evening is a slot", () => {
    const x = r("put Eve on the gate this evening");
    expect(ent(x.spans, "person")!.id).toBe("p_eve");
    expect(ent(x.spans, "slot")!.label).toBe("evening");
  });

  it("is Noa's shift at the kitchen? -> possessive stripped; read-only query", () => {
    const x = r("is Noa's shift at the kitchen?");
    expect(x.op?.type).toBe("query");
    expect(ent(x.spans, "person")!.id).toBe("p_noa");
  });

  it("Daniel can't work Friday -> constraint card; Friday night blocked, Thursday night not (overnight rule)", () => {
    const x = r("Daniel can't work Friday");
    expect([x.op?.type, x.op?.kind, ent(x.spans, "day")!.id]).toEqual(["constraint", "unavailable", "5"]);
    const c: HarnessConstraint = { id: "c", personId: "p_daniel", kind: "unavailable", postIds: [], day: 5 };
    const g = gaz(roster7d(), { constraints: [c] });
    // Friday 20:00 -> Saturday 06:00 belongs to Friday
    expect(checkAssignment(g, en, { personId: "p_daniel", postId: "post_tower", slotId: "slot@20:00", day: 5 })).toHaveLength(1);
    // Thursday night runs into Friday morning but belongs to Thursday
    expect(checkAssignment(g, en, { personId: "p_daniel", postId: "post_tower", slotId: "slot@20:00", day: 4 })).toHaveLength(0);
  });

  it("Noa can do kitchen only -> post_allow {kitchen}; then put Noa on the gate -> blocked 'Noa: kitchen only'", () => {
    const x = r("Noa can do kitchen only");
    expect([x.op?.type, x.op?.kind, ent(x.spans, "post")!.id]).toEqual(["constraint", "post_allow", "post_kitchen"]);
    const g = gaz(roster24(), { constraints: [{ id: "c", personId: "p_noa", kind: "post_allow", postIds: ["post_kitchen"] }] });
    expect(r("put Noa on the gate", g).outcome.type).toBe("proceed"); // resolves; build_diff blocks:
    expect(checkAssignment(g, en, { personId: "p_noa", postId: "post_gate" }).map((v) => v.reason)).toEqual(["Noa: kitchen only"]);
  });

  it("Jonathan can't do gate -> post_deny; gate blocked, tower allowed", () => {
    const x = r("Jonathan can't do gate");
    expect([x.op?.type, x.op?.kind]).toEqual(["constraint", "post_deny"]);
    const g = gaz(roster24(), { constraints: [{ id: "c", personId: "p_jonathan", kind: "post_deny", postIds: ["post_gate"] }] });
    expect(checkAssignment(g, en, { personId: "p_jonathan", postId: "post_gate" })).toHaveLength(1);
    expect(checkAssignment(g, en, { personId: "p_jonathan", postId: "post_tower" })).toHaveLength(0);
  });

  it("Daniel can't do tower on Friday nights -> post_deny scoped to Friday, night", () => {
    const x = r("Daniel can't do tower on Friday nights");
    expect([x.op?.type, x.op?.kind, ent(x.spans, "post")!.id, ent(x.spans, "day")!.id, ent(x.spans, "slot")!.label]).toEqual(["constraint", "post_deny", "post_tower", "5", "night"]);
  });

  it("Noa can't do parking lot (not a post) -> blocked as unknown post; nothing created", () => {
    const x = r("Noa can't do parking lot");
    expect(x.outcome).toEqual(expect.objectContaining({ type: "block", reason: "not_on_roster" }));
    expect(ent(x.spans, "post")!.id).toBeNull();
  });

  it("Noa can only do gate while assigned to the kitchen -> the existing assignment conflicts", () => {
    const x = r("Noa can only do gate");
    expect([x.op?.type, x.op?.kind]).toEqual(["constraint", "post_allow"]);
    const proposed: HarnessConstraint = { id: "new", personId: "p_noa", kind: "post_allow", postIds: ["post_gate"] };
    const g = { ...base, constraints: [proposed] };
    const conflicts = base.assignments.filter((a) => a.personId === "p_noa" && checkAssignment(g, en, a).length);
    expect(conflicts.map((a) => a.postId)).toEqual(["post_kitchen"]); // card offers an optional unassign row
  });

  it("Noa can do the gate again -> constraint-removal", () => {
    expect(r("Noa can do the gate again").op?.type).toBe("remove_constraint");
  });

  it("add kitchen -> 'post already exists'; no card, no person question", () => {
    expect(r("add kitchen").outcome).toMatchObject({ type: "info", reason: "post_exists", message: "The post kitchen already exists." });
  });

  it("add parking lot / add post called parking lot -> add-post card", () => {
    expect(r("add parking lot").outcome).toEqual(expect.objectContaining({ type: "ask", reason: "confirm_post", message: "Add parking lot as a post?" }));
    const y = r("add post called parking lot");
    expect([y.op?.type, y.outcome.type, y.spans[0].alts[0].kind]).toEqual(["add_post", "proceed", "post"]);
  });

  it("add Zebulun -> 'Is Zebulun a person?' (Yes enrolls, No -> add-post card)", () => {
    const x = r("add Zebulun");
    expect(x.outcome).toEqual(expect.objectContaining({ reason: "is_person", options: ["yes", "no"] }));
    expect(x.spans[0].alts.map((a) => a.kind)).toEqual(["person", "post"]);
  });

  it("put Zebulun on the gate (not enrolled) -> blocked, offer to add first", () => {
    expect(r("put Zebulun on the gate").outcome).toEqual(expect.objectContaining({ type: "block", offer: { op: "add", name: "Zebulun" } }));
  });

  it("add a post -> fail-closed 'which post?'", () => {
    expect(r("add a post").outcome).toEqual(expect.objectContaining({ type: "ask", reason: "which_post", message: "Which post?" }));
  });

  it("remove Jonathan from the roster -> remove-person card lists his assignments and constraints", () => {
    const g = { ...base, constraints: [{ id: "c", personId: "p_jonathan", kind: "post_deny" as const, postIds: ["post_gate"] }] };
    const x = r("remove Jonathan from the roster", g);
    expect([x.op?.type, x.outcome.type]).toEqual(["remove_person", "proceed"]);
    const d = dependentsOf(g, { kind: "person", id: "p_jonathan" });
    expect([d.assignments.length, d.constraints.length]).toEqual([1, 1]);
  });

  it("remove Noa (she has shifts) -> asks roster or shifts; no write", () => {
    expect(r("remove Noa").outcome).toEqual(expect.objectContaining({ type: "ask", reason: "remove_scope", message: "Remove Noa from the roster, or just from their shifts?" }));
  });

  it("remove Eve (no shifts) -> remove-person card, no scope question", () => {
    expect([r("remove Eve").op?.type, r("remove Eve").outcome.type]).toEqual(["remove_person", "proceed"]);
  });

  it("remove Noa from the gate -> unassign; Noa stays on the roster", () => {
    expect(r("remove Noa from the gate").op?.type).toBe("unassign");
  });

  it("remove Zebulun (unknown) -> blocked", () => {
    expect(r("remove Zebulun").outcome.type).toBe("block");
  });

  it("Jonathan can do gate again -> remove-constraint for his gate deny", () => {
    const g = { ...base, constraints: [{ id: "deny", personId: "p_jonathan", kind: "post_deny" as const, postIds: ["post_gate"] }] };
    const x = r("Jonathan can do gate again", g);
    expect(x.op?.type).toBe("remove_constraint");
    expect(matchingConstraints(g, { personId: ent(x.spans, "person")!.id!, postId: ent(x.spans, "post")!.id }).map((c) => c.id)).toEqual(["deny"]);
  });

  it("remove the tower -> remove-post card lists Daniel's tower assignment", () => {
    const x = r("remove the tower");
    expect([x.op?.type, x.outcome.type]).toEqual(["remove_post", "proceed"]);
    expect(dependentsOf(base, { kind: "post", id: "post_tower" }).assignments.map((a) => a.personId)).toEqual(["p_daniel"]);
  });

  it("remove the parking lot (not a post) -> blocked", () => {
    expect(r("remove the parking lot").outcome.type).toBe("block");
  });

  it("add a shift called late night from 23:00 to 03:00 -> add-slot card; afterwards the new slot resolves", () => {
    const x = r("add a shift called late night from 23:00 to 03:00");
    expect(x.op?.type).toBe("add_slot");
    expect(x.slot).toEqual({ label: "late night", start: "23:00", end: "03:00" });
    // it overlaps the default night slot, so the card shows the overlap and asks
    expect(x.outcome).toEqual(expect.objectContaining({ type: "ask", reason: "slot_overlap", message: "late night overlaps night. Add it anyway?" }));
    const after = gaz(roster24(), { slots: [{ id: "slot:late", label: "late night", aliases: [], start: "23:00", end: "03:00", hourIds: [], source: "harness" }] });
    expect(ent(r("put Noa on the gate late night", after).spans, "slot")!.id).toBe("slot:late");
  });

  it("add an evening shift -> asks from when to when; no write", () => {
    const x = r("add an evening shift");
    expect(x.outcome).toEqual(expect.objectContaining({ type: "ask", reason: "slot_hours", message: "The evening shift: from when to when?" }));
  });

  it("add a shift 10:00–13:00 called brunch -> warns it overlaps morning and noon, and asks", () => {
    const x = r("add a shift 10:00–13:00 called brunch");
    expect(x.slot).toEqual({ label: "brunch", start: "10:00", end: "13:00" });
    expect(x.outcome).toEqual(expect.objectContaining({ reason: "slot_overlap", message: "brunch overlaps morning and noon. Add it anyway?" }));
  });

  it("a non-overlapping, non-colliding new slot proceeds; a slot label equal to a person asks", () => {
    const empty = gaz(roster24(), {}, [["p_noa", "Noa"]]);
    const r0 = roster24();
    r0.hours = [{ id: "h0", value: "06:00" }];
    r0.endTime = "12:00";
    r0.assignments = r0.posts.map(() => [null]);
    expect(r("add a shift called swing from 14:00 to 18:00", gaz(r0)).outcome.type).toBe("proceed");
    expect(r("add a shift called Noa from 14:00 to 18:00", empty).outcome).toEqual(expect.objectContaining({ reason: "label_collision" }));
  });

  it("remove the noon shift -> remove-slot card lists assignments and constraints using noon", () => {
    const g = { ...base, constraints: [{ id: "u", personId: "p_eve", kind: "unavailable" as const, postIds: [], slotId: "slot@12:00" }] };
    const x = r("remove the noon shift", g);
    expect([x.op?.type, ent(x.spans, "slot")!.id, x.outcome.type]).toEqual(["remove_slot", "slot@12:00", "proceed"]);
    const d = dependentsOf(g, { kind: "slot", id: "slot@12:00" });
    expect([d.assignments.map((a) => a.personId), d.constraints.map((c) => c.id)]).toEqual([["p_jonathan"], ["u"]]);
  });

  it("remove the gate while it is Noa's only allowed post -> asks what to do with 'gate only'", () => {
    const g = { ...base, constraints: [{ id: "a", personId: "p_noa", kind: "post_allow" as const, postIds: ["post_gate"] }] };
    expect(r("remove the gate", g).outcome).toEqual(expect.objectContaining({ type: "ask", reason: "allow_list_empties" }));
  });

  it("Emanuel -> 'did you mean Emmanuel?'", () => {
    expect(r("Emanuel").spans[0].message).toBe("Did you mean Emmanuel?");
  });

  it("a new allow that contradicts an existing deny asks; it does not merge", () => {
    const g = { ...base, constraints: [{ id: "d", personId: "p_noa", kind: "post_deny" as const, postIds: ["post_gate"] }] };
    expect(r("Noa can only do gate", g).outcome).toEqual(expect.objectContaining({ type: "ask", reason: "contradiction" }));
  });

  it.todo("3-op utterance with one unknown -> one card, 3 rows, 1 blocked, Apply disabled (phase 2 build_diff)");
  it.todo("approval after a roster edit in the normal UI -> rejected, re-proposed (phase 2 apply)");
  it.todo("double-tap on Yes -> applied once (phase 2 apply idempotency)");
  it.todo("reload during a confirm -> card persists (phase 2 IndexedDB checkpoint)");
  it.todo("model load fails / offline before caching -> clear message, normal UI works (phase 3)");
  it.todo("network audit -> no roster or chat data leaves the device (phase 4)");
});
