import { applyCard, BlockedCardError } from "../../applyCard";
import { SUNDAY_NOON } from "../../__fixtures__/state";
import type { ShiftState } from "../../../stores/shiftStore";
import type { Card, ChatReply, StoreChange } from "../../types";
import type { Change, Note, PlannerResponse } from "../contractTypes";
import { fixtureFromStore } from "../fixtureFromStore";
import { replyFromResponse, UnrepresentableChangeError, type ModelReply } from "../replyFromResponse";
import { recorded, roster24, roster7d } from "../__fixtures__/session-helpers";
import { createEmptyRoster, type PostRequirement } from "../../../models";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

function render(response: PlannerResponse, state: ShiftState = roster7d(), text = "cmd"): ModelReply {
  const { fixture, maps } = fixtureFromStore(state, SUNDAY_NOON);
  let n = 0;
  return replyFromResponse(response, { state, fixture, maps, newId: () => `id${++n}`, sourceText: text });
}
const fromRecorded = (name: string) => {
  const r = recorded(name);
  const state = r.roster === "7d" ? roster7d() : roster24();
  return { state, out: render(r.response, state, r.text) };
};
const rowsOf = (out: ModelReply) => out.card!.rows.map((r) => r.text);
const notices = (out: ModelReply) => out.replies.flatMap((r) => (r.type === "notice" ? [r.text] : []));
type CardResponse = Extract<PlannerResponse, { kind: "card" }>;
const card = (over: Partial<CardResponse>): PlannerResponse => ({
  kind: "card",
  changes: [],
  notes: [],
  not_done: [],
  blocked: [],
  confirmable: true,
  answers: [],
  ...over,
});
const holder = (s: ShiftState, post: string, hourId: string) => {
  const r = s.rosters[0];
  return r.assignments[r.posts.findIndex((p) => p.id === post)][r.hours.findIndex((h) => h.id === hourId)];
};

/** The 7-day roster with the team's list, one post's requirements and people's qualifications. */
function qualified(postId: string, requirements: PostRequirement[], held: Record<string, string[]> = {}): ShiftState {
  const s = roster7d();
  return {
    ...s,
    qualifications: [{ id: "q-bar", name: "barman" }, { id: "q-car", name: "driver" }],
    rosters: s.rosters.map((r) => ({ ...r, posts: r.posts.map((p) => (p.id === postId ? { ...p, requirements } : p)) })),
    userShiftData: s.userShiftData.map((u) => (held[u.user.id] ? { ...u, user: { ...u.user, qualificationIds: held[u.user.id] } } : u)),
  };
}
const BAR: PostRequirement[] = [{ qualificationId: "q-bar", level: "required" }];
const cell = (post: string, day: string, shift: string, person: string | null): Change => ({ op: "set_cell", post, day, shift, person });
const blockedOf = (out: ModelReply) => out.card!.rows.map((r) => [r.text, r.blocked]);

describe("replyFromResponse: a post that requires a qualification", () => {
  it("blocks an assign, though the planner calls the card confirmable", () => {
    const state = qualified("post_kitchen", BAR);
    const out = render(card({ changes: [cell("post_kitchen", "thursday", "22:00", "u_eve")] }), state);
    expect(blockedOf(out)).toEqual([["Put Eve on kitchen: Thursday night", "Eve is not qualified there, missing: barman."]]);
    expect(out.card!.rows[0].changes.map((c) => c.kind)).toEqual(["set_cell"]);
    expect(() => applyCard(state, out.card!)).toThrow(BlockedCardError);
  });

  it("does not block a person who holds it, or taking someone off", () => {
    const state = qualified("post_gate", BAR, { u_noa: ["q-bar"] });
    const out = render(card({ changes: [cell("post_gate", "sunday", "06:00", "u_noa"), cell("post_gate", "monday", "06:00", null)] }), state);
    expect(out.card!.rows.map((r) => r.blocked)).toEqual([undefined, undefined]);
  });

  it("blocks a replace", () => {
    const r = recorded("reply-replace");
    expect(blockedOf(render(r.response, qualified("post_gate", BAR, { u_daniel: ["q-bar"] })))).toEqual([["Eve replaces Daniel on gate: Monday morning", "Eve is not qualified there, missing: barman."]]);
  });

  it("blocks a swap whichever of the two would land on the post", () => {
    const { response } = recorded("reply-swap");
    expect(blockedOf(render(response, qualified("post_gate", BAR, { u_daniel: ["q-bar"] })))).toEqual([
      ["Noa replaces Daniel on gate: Monday morning", "Noa is not qualified there, missing: barman."],
      ["Daniel replaces Noa on tower: Monday morning", undefined],
    ]);
    expect(blockedOf(render(response, qualified("post_tower", BAR, { u_noa: ["q-bar"] })))).toEqual([
      ["Noa replaces Daniel on gate: Monday morning", undefined],
      ["Daniel replaces Noa on tower: Monday morning", "Daniel is not qualified there, missing: barman."],
    ]);
  });

  it("names every missing qualification, and one the team's list does not have", () => {
    const all: PostRequirement[] = [...BAR, { qualificationId: "q-car", level: "required" }, { qualificationId: "q-gone", level: "required" }];
    const out = render(card({ changes: [cell("post_kitchen", "thursday", "22:00", "u_eve")] }), qualified("post_kitchen", all));
    expect(out.card!.rows[0].blocked).toBe("Eve is not qualified there, missing: barman, driver and Unknown qualification.");
  });

  it("cells blocked for both reasons group apart from cells blocked for one", () => {
    const changes = [cell("post_kitchen", "thursday", "22:00", "u_eve"), cell("post_kitchen", "friday", "22:00", "u_eve")];
    const blocked = [{ post: "post_kitchen", day: "friday", shift: "22:00", person: "u_eve" }];
    expect(blockedOf(render(card({ changes, blocked, confirmable: false }), qualified("post_kitchen", BAR)))).toEqual([
      ["Put Eve on kitchen: Thursday night", "Eve is not qualified there, missing: barman."],
      ["Put Eve on kitchen: Friday night", "Eve is marked unavailable there (Friday night). Eve is not qualified there, missing: barman."],
    ]);
  });

  it("a person the same card adds holds no qualification", () => {
    const { response } = recorded("reply-offer-add-answered");
    expect(blockedOf(render(response, qualified("post_kitchen", BAR)))).toEqual([
      ["Add person: Ami", undefined],
      ["Put Ami on kitchen: Monday afternoon", "Ami is not qualified there, missing: barman."],
    ]);
  });

  it("an answer beside the blocked card does not promise it can be confirmed", () => {
    const out = (state: ShiftState) =>
      render(
        card({
          changes: [cell("post_kitchen", "tuesday", "06:00", "u_dawn")],
          answers: [{ query: "who_is_on", on: "card", rows: [{ post: "post_kitchen", day: "tuesday", shift: "06:00", person: "u_dawn" }] }],
        }),
        state,
      ).replies.flatMap((r) => (r.type === "answer" ? [r.text] : []));
    expect(out(qualified("post_kitchen", BAR))).toEqual(["With the card's changes (it can't be confirmed as it is):\nTuesday: morning: Dawn (kitchen)"]);
    expect(out(qualified("post_kitchen", BAR, { u_dawn: ["q-bar"] }))).toEqual(["If you confirm the card:\nTuesday: morning: Dawn (kitchen)"]);
    expect(out(roster7d())).toEqual(["If you confirm the card:\nTuesday: morning: Dawn (kitchen)"]);
  });

  it("the planner is not told: no cell becomes unavailable", () => {
    expect(fixtureFromStore(qualified("post_kitchen", BAR), SUNDAY_NOON).fixture).toEqual(fixtureFromStore(roster7d(), SUNDAY_NOON).fixture);
  });

  it.each([
    ["no requirements", []],
    ["a preferred one", [{ qualificationId: "q-bar", level: "preferred" }]],
  ] as [string, PostRequirement[]][])("%s: the same rows as without the feature", (_, requirements) => {
    const state = qualified("post_kitchen", requirements, { u_noa: ["q-bar"] });
    for (const name of ["reply-assign-range", "reply-blocked", "reply-swap", "reply-replace", "reply-offer-add-answered"]) {
      const { response } = recorded(name);
      expect(render(response, state).card!.rows).toEqual(render(response).card!.rows);
    }
    expect(blockedOf(render(recorded("reply-blocked").response, state))).toEqual([["Put Eve on kitchen: Friday night", "Eve is marked unavailable there (Friday night)."]]);
  });
});

describe("replyFromResponse: cards", () => {
  it("groups an assignment over a day range into one row, and splits off the replacement", () => {
    const { state, out } = fromRecorded("reply-assign-range");
    expect(rowsOf(out)).toEqual(["Put Noa on gate: Sunday and Tuesday to Thursday, morning", "Noa replaces Daniel on gate: Monday morning"]);
    const [put, replace] = out.card!.rows;
    expect(put.tone).toBe("normal");
    expect(replace.tone).toBe("warning");
    expect(replace.note).toBe("Noa is also on tower then (Monday morning).");
    expect(out.replies).toEqual([{ type: "card", card: out.card }]);
    // applying writes exactly the five gate cells
    const after = applyCard(state, out.card!);
    for (const d of [0, 1, 2, 3, 4]) expect(holder(after, "post_gate", `d${d}-h0`)).toBe("u_noa");
    expect(holder(after, "post_tower", "d1-h0")).toBe("u_noa");
    expect(holder(after, "post_gate", "d5-h0")).toBeNull();
  });

  it("a time rule over a whole day reads as a person rule, as one row of every closed cell", () => {
    const { state, out } = fromRecorded("reply-cant-work");
    expect(rowsOf(out)).toEqual(["Noa can't work: Friday (all shifts)"]);
    expect(out.card!.rows[0].changes).toHaveLength(9);
    const after = applyCard(state, out.card!);
    const noa = after.userShiftData.find((u) => u.user.id === "u_noa")!;
    const closed = noa.constraints.flatMap((row) => row.filter((c) => !c.availability).map((c) => c.hourID));
    expect(new Set(closed)).toEqual(new Set(["d5-h0", "d5-h1", "d5-h2"]));
  });

  it("a blocked cell is a blocked row (the card cannot be confirmed)", () => {
    const { out } = fromRecorded("reply-blocked");
    expect(out.card!.rows).toEqual([
      expect.objectContaining({ text: "Put Eve on kitchen: Friday night", blocked: "Eve is marked unavailable there (Friday night)." }),
    ]);
  });

  it("splits blocked cells of one assignment from the others", () => {
    const out = render(
      card({
        changes: [
          { op: "set_cell", post: "post_kitchen", day: "thursday", shift: "22:00", person: "u_eve" },
          { op: "set_cell", post: "post_kitchen", day: "friday", shift: "22:00", person: "u_eve" },
        ],
        blocked: [{ post: "post_kitchen", day: "friday", shift: "22:00", person: "u_eve" }],
        confirmable: false,
      }),
    );
    expect(out.card!.rows.map((r) => [r.text, !!r.blocked])).toEqual([
      ["Put Eve on kitchen: Thursday night", false],
      ["Put Eve on kitchen: Friday night", true],
    ]);
  });

  it("new entries get real ids, and later changes use them", () => {
    const { state, out } = fromRecorded("reply-offer-add-answered");
    expect(rowsOf(out)).toEqual(["Add person: Ami", "Put Ami on kitchen: Monday afternoon"]);
    const [add, put] = out.card!.rows.map((r) => r.changes);
    const ami = (add[0] as Extract<StoreChange, { kind: "add_person" }>).userId;
    expect(ami).toMatch(/^worker-id\d+$/);
    expect(put).toEqual([{ kind: "set_cell", rosterId: "roster-week", postId: "post_kitchen", hourId: "d1-h1", userId: ami }]);
    const after = applyCard(state, out.card!);
    expect(after.userShiftData.find((u) => u.user.id === ami)?.user.name).toBe("Ami");
    expect(holder(after, "post_kitchen", "d1-h1")).toBe(ami);
  });

  it("a new post carries a standing time rule: its own row after the post", () => {
    const { state, out } = fromRecorded("reply-add-post-carry");
    expect(rowsOf(out)).toEqual(["Add post: Parking", "Eve stays unavailable on Parking: Friday (all shifts)"]);
    const postId = (out.card!.rows[0].changes[0] as Extract<StoreChange, { kind: "add_post" }>).postId;
    expect(postId).toMatch(/^post-id\d+$/);
    const after = applyCard(state, out.card!);
    const roster = after.rosters[0];
    const p = roster.posts.findIndex((x) => x.id === postId);
    const eve = after.userShiftData.find((u) => u.user.id === "u_eve")!;
    expect(eve.constraints[p].filter((c) => !c.availability).map((c) => c.hourID)).toEqual(["d5-h0", "d5-h1", "d5-h2"]);
  });

  it("removing a person clears their cells in every roster, then removes them (destructive)", () => {
    const { state, out } = fromRecorded("reply-remove-person");
    expect(out.card!.rows).toEqual([
      expect.objectContaining({ text: "Remove person: Daniel", tone: "destructive", warning: "Daniel's 1 shift is cleared with them." }),
    ]);
    const after = applyCard(state, out.card!);
    expect(after.userShiftData.some((u) => u.user.id === "u_daniel")).toBe(false);
    expect(holder(after, "post_gate", "d1-h0")).toBeNull();
  });

  it("removing a person does not clear a cell the same card gives to someone else", () => {
    const state = roster7d();
    const out = render(
      card({
        changes: [
          { op: "set_cell", post: "post_gate", day: "monday", shift: "06:00", person: "u_dawn" },
          { op: "remove_person", person: "u_daniel" },
        ],
      }),
      state,
    );
    expect(rowsOf(out)).toEqual(["Dawn replaces Daniel on gate: Monday morning", "Remove person: Daniel"]);
    expect(holder(applyCard(state, out.card!), "post_gate", "d1-h0")).toBe("u_dawn");
  });

  it("removing a post is destructive and says what goes with it", () => {
    const state = roster7d();
    const out = render(card({ changes: [{ op: "remove_post", post: "post_gate" }] }), state);
    expect(out.card!.rows).toEqual([expect.objectContaining({ text: "Remove post: gate", tone: "destructive", warning: "1 assignment on it goes with it." })]);
    expect(applyCard(state, out.card!).rosters[0].posts.map((p) => p.id)).toEqual(["post_tower", "post_kitchen"]);
  });

  it("additions come first and removals last, whatever the planner's order", () => {
    const out = render(
      card({
        changes: [
          { op: "remove_post", post: "post_kitchen" },
          { op: "set_cell", post: "new:Annex", day: "monday", shift: "06:00", person: "u_dawn" },
          { op: "add_post", key: "new:Annex", name: "Annex" },
        ],
      }),
    );
    expect(rowsOf(out)).toEqual(["Add post: Annex", "Put Dawn on Annex: Monday morning", "Remove post: kitchen"]);
  });

  it("taking someone off is destructive; swaps read as two replacements without a warning", () => {
    const off = render(card({ changes: [{ op: "set_cell", post: "post_gate", day: "monday", shift: "06:00", person: null }] }));
    expect(off.card!.rows).toEqual([expect.objectContaining({ text: "Take Daniel off gate: Monday morning", tone: "destructive" })]);
    const { out } = fromRecorded("reply-swap");
    expect(out.card!.rows.map((r) => [r.text, r.tone])).toEqual([
      ["Noa replaces Daniel on gate: Monday morning", "normal"],
      ["Daniel replaces Noa on tower: Monday morning", "normal"],
    ]);
  });

  it("availability opened and post rules read as such", () => {
    const out = render(
      card({
        changes: [
          { op: "set_availability", person: "u_eve", post: "post_gate", day: "friday", shift: "06:00", available: true },
          { op: "set_availability", person: "u_eve", post: "post_tower", day: "friday", shift: "06:00", available: true },
          { op: "set_availability", person: "u_eve", post: "post_kitchen", day: "friday", shift: "06:00", available: true },
          { op: "set_availability", person: "u_eve", post: "post_kitchen", day: "friday", shift: "14:00", available: true },
          { op: "set_availability", person: "u_noa", post: "post_kitchen", day: "sunday", shift: "06:00", available: false },
          { op: "set_availability", person: "u_noa", post: "post_kitchen", day: "monday", shift: "06:00", available: false },
        ],
      }),
    );
    expect(rowsOf(out)).toEqual(["Eve can work again: Friday morning", "Eve can do kitchen again: Friday afternoon", "Noa can't do kitchen: Sunday and Monday, morning"]);
  });

  it("a whole week of a rule reads as the whole week", () => {
    const state = roster7d();
    const { fixture } = fixtureFromStore(state, SUNDAY_NOON);
    const changes = fixture.shifts.flatMap((s) =>
      ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((day) => ({ op: "set_availability" as const, person: "u_dawn", post: "post_kitchen", day, shift: s.start, available: false })),
    );
    expect(rowsOf(render(card({ changes }), state))).toEqual(["Dawn can't do kitchen: the whole week"]);
  });

  it("24-hour rosters name shifts only", () => {
    const { state, out } = fromRecorded("reply-24h");
    expect(rowsOf(out)).toEqual(["Put Noa on gate: night"]);
    const hour = state.rosters[0].hours.find((h) => h.value === "22:00")!;
    expect(out.card!.rows[0].changes).toEqual([{ kind: "set_cell", rosterId: "roster-day", postId: "post_gate", hourId: hour.id, userId: "u_noa" }]);
  });

  it("throws when a change names a cell the roster does not have", () => {
    expect(() => render(card({ changes: [{ op: "set_cell", post: "post_gate", day: "monday", shift: "07:00", person: "u_noa" }] }))).toThrow(UnrepresentableChangeError);
  });

  it("keeps the store fingerprint and the source text on the card", () => {
    const { out } = fromRecorded("reply-replace");
    const c: Card = out.card!;
    expect(c.sourceText).toBe("put eve on gate monday morning");
    expect(c.ops).toEqual([]);
    expect(c.fingerprint).toEqual(expect.any(String));
  });
});

describe("replyFromResponse: notes", () => {
  const PUT_DAWN = { op: "set_cell" as const, post: "post_kitchen", day: "tuesday", shift: "06:00", person: "u_dawn" };
  const noteOn = (notes: Note[], changes: Change[] = [PUT_DAWN]) => render(card({ changes, notes })).card!.rows;

  it("replaces: a warning, also when the row did not show the replacement", () => {
    const rows = noteOn([{ key: "replaces", post: "post_kitchen", day: "tuesday", shift: "06:00", person: "u_jonathan", by: "u_dawn" }]);
    expect(rows[0].tone).toBe("warning");
    expect(rows[0].note).toBe("Dawn replaces Jonathan on kitchen: Tuesday morning.");
  });

  it("also_on, still_holds, skipped, read_as", () => {
    expect(fromRecorded("reply-assign-range").out.card!.rows[1].note).toBe("Noa is also on tower then (Monday morning).");
    expect(fromRecorded("reply-still-holds").out.card!.rows).toEqual([
      expect.objectContaining({ text: "Daniel can't work: Monday (all shifts)", note: "Daniel still has 1 shift in that time. They are not removed." }),
    ]);
    expect(fromRecorded("reply-skipped").out.card!.rows).toEqual([
      expect.objectContaining({ text: "Put Dawn on kitchen: Sunday to Thursday and Saturday (all shifts)", note: "Skipped: Friday (all shifts)." }),
    ]);
    expect(fromRecorded("reply-read-as").out.card!.rows[0].note).toBe('Read "jonatan" as Jonathan.');
  });

  it("still_unavailable (post, day and shift), ambiguous_rule", () => {
    const open = { op: "set_availability" as const, person: "u_eve", post: "post_gate", day: "friday", shift: "06:00", available: true };
    const rows = noteOn(
      [
        { key: "still_unavailable", person: "u_eve", post: "post_kitchen", day: null, shift: null },
        { key: "still_unavailable", person: "u_eve", post: null, day: "saturday", shift: null },
        { key: "still_unavailable", person: "u_eve", post: null, day: null, shift: "22:00" },
        { key: "ambiguous_rule", person: "u_eve" },
      ],
      [open],
    );
    expect(rows[0].text).toBe("Eve can do gate again: Friday morning");
    expect(rows[0].note).toBe(
      "Still can't do: kitchen. Still unavailable: Saturday. Still unavailable: night shifts. Eve was unavailable everywhere, so I can't tell which restriction you meant. Only the hours you named are reopened.",
    );
  });

  it("similar_exists on the add row; an unknown note key still shows", () => {
    const rows = noteOn(
      [
        { key: "similar_exists", new: "new:Emanuel", similar: ["u_emmanuel"] },
        { key: "brand_new_note" },
      ],
      [{ op: "add_person", key: "new:Emanuel", name: "Emanuel" }],
    );
    expect(rows).toEqual([expect.objectContaining({ text: "Add person: Emanuel", note: "A similar name is already on the roster: Emmanuel. Note: brand_new_note." })]);
  });
});

describe("replyFromResponse: not done, answers, questions, refusals", () => {
  it("not_done lines are notices after the card", () => {
    const { out } = fromRecorded("reply-not-done");
    expect(out.replies.map((r) => r.type)).toEqual(["card", "notice"]);
    expect(notices(out)).toEqual(["Not done: taking Zebulun off tower. Zebulun isn't on the roster."]);
    const ns = fromRecorded("reply-not-supported").out;
    expect(notices(ns)).toEqual(['Not done: "create a night shift from 23:00 to 03:00". Named shifts with their own hours aren\'t supported yet.']);
  });

  it("every why key has a sentence; unknown ones fall back to the words said", () => {
    const whys = ["not_on_roster", "already_on_roster", "nothing_to_do", "no_days", "no_such_shift", "no_feasible_pairing", "two_in_one_shift", "scoped_post_rule", "custom_shift", "outside_period", "move", "condition", "other"];
    const lines = whys.map((why) => ({ action: "assign", target: { people: ["u_noa"], posts: ["post_gate"] }, why, said: null }));
    const out = render(card({ changes: [], not_done: [...lines, { action: "not_supported", target: {}, why: "mystery", said: "fly to the moon" }], confirmable: false }));
    const texts = notices(out);
    expect(out.card).toBeUndefined();
    expect(texts).toHaveLength(whys.length + 1);
    expect(new Set(texts).size).toBe(texts.length);
    texts.slice(0, -1).forEach((t) => expect(t).toMatch(/^Not done: putting Noa on gate\. \S/));
    expect(texts[texts.length - 1]).toBe('Not done: "fly to the moon". I couldn\'t do "fly to the moon".');
    const contested = render(
      card({ not_done: [{ action: "assign", target: { people: ["u_noa", "u_eve"], posts: ["post_tower"] }, why: "two_in_one_shift", said: null, cells: [{ post: "post_tower", day: "monday", shift: "06:00" }] }] }),
    );
    expect(notices(contested)).toEqual(["Not done: putting Noa and Eve on tower. A post holds one person per shift, and this would put two people in tower, Monday morning. Whoever holds it now stays."]);
  });

  it("a card that cannot be confirmed with no changes shows only the notices", () => {
    const out = render(card({ changes: [], confirmable: false, not_done: [{ action: "unassign", target: { people: "all" }, why: "nothing_to_do", said: null }] }));
    expect(out.card).toBeUndefined();
    expect(out.replies).toEqual([{ type: "notice", code: "info", text: "Not done: taking everyone off their shifts. Nothing would change." }]);
  });

  it("answers: names, grouped by day", () => {
    const { out } = fromRecorded("reply-answer");
    expect(out.replies).toEqual([{ type: "answer", text: "Monday: morning: Daniel (gate), Noa (tower)" }]);
    const free = render({
      kind: "answer",
      notes: [],
      not_done: [],
      answers: [
        {
          query: "who_is_free",
          on: "roster",
          rows: [
            { post: null, day: "tuesday", shift: "14:00", person: "u_noa" },
            { post: null, day: "monday", shift: "06:00", person: "u_dawn" },
            { post: null, day: "monday", shift: "06:00", person: "u_eve" },
            { post: null, day: "monday", shift: "22:00", person: "u_eve" },
          ],
        },
        { query: "shifts_of", on: "roster", rows: [{ post: "post_tower", day: "monday", shift: "06:00", person: "u_noa" }] },
        { query: "who_is_on", on: "roster", rows: [] },
      ],
    });
    expect(free.replies).toEqual([
      { type: "answer", text: "Monday: morning: Dawn, Eve; night: Eve\nTuesday: afternoon: Noa" },
      { type: "answer", text: "Monday: tower morning" },
      { type: "answer", text: "Nobody is on a shift there." },
    ]);
  });

  it("answers that come with a card say which roster they are about", () => {
    const out = render(card({ changes: [{ op: "set_cell", post: "post_kitchen", day: "monday", shift: "06:00", person: "u_dawn" }], answers: [{ query: "who_is_on", on: "card", rows: [{ post: "post_kitchen", day: "monday", shift: "06:00", person: "u_dawn" }] }] }));
    expect(out.replies.map((r) => r.type)).toEqual(["card", "answer"]);
    expect((out.replies[1] as Extract<ChatReply, { type: "answer" }>).text).toBe("If you confirm the card:\nMonday: morning: Dawn (kitchen)");
  });

  it("questions: one button per choice", () => {
    const offer = fromRecorded("reply-offer-add").out;
    expect(offer.question).toEqual(expect.objectContaining({ text: "Ami isn't on the roster. Add them?", yes: 0 }));
    expect(offer.question!.options.map((o) => o.label)).toEqual(["Add Ami"]);
    const pairing = fromRecorded("reply-pairing").out;
    expect(pairing.question!.options.map((o) => o.label)).toEqual(["Noa on gate, Dawn on kitchen", "Noa on kitchen, Dawn on gate"]);
    expect(pairing.choices).toHaveLength(2);
    const which = render({ kind: "question", reason: "create_or_reuse", answer_mode: "choices", said: "emanuel", choices: [{ create: "Emanuel" }, { use: "u_emmanuel" }] });
    expect(which.question!.options.map((o) => o.label)).toEqual(["Add Emanuel", "Emmanuel"]);
    const keys = render({ kind: "question", reason: "remove_scope", answer_mode: "choices", said: "noa", choices: [{ key: "from_roster" }, { key: "from_shifts" }] });
    expect(keys.question!.options.map((o) => o.label)).toEqual(["From the roster", "Only from their shifts"]);
    const slot = render({ kind: "question", reason: "which_day_and_shift", answer_mode: "choices", said: "tonight", choices: [{ slot: { day: null, shift: "22:00" } }] }, roster24());
    expect(slot.question!.options.map((o) => o.label)).toEqual(["night (22:00)"]);
  });

  it("every question reason has its own sentence; free text questions have no buttons", () => {
    const reasons = ["person_or_post", "remove_scope", "pairing", "no_referent", "contradiction", "time_unplaceable", "which_action", "which_person", "which_post", "offer_add", "create_or_reuse", "which_day_and_shift", "no_shift_matches", "day_outside_period"];
    const texts = reasons.map((reason) => {
      const out = render({ kind: "question", reason, answer_mode: "free_text", said: "dana", choices: [] });
      expect(out.question!.options).toEqual([]);
      return out.question!.text;
    });
    expect(new Set(texts).size).toBe(reasons.length);
    expect(texts[reasons.indexOf("no_shift_matches")]).toContain("morning, afternoon and night");
    expect(texts[reasons.indexOf("create_or_reuse")]).toContain("Type");
  });

  it("refusals: a plain sentence", () => {
    expect(fromRecorded("reply-nothing-to-do").out.replies).toEqual([{ type: "notice", code: "info", text: "Nothing to change: the roster already looks like that." }]);
    expect(render({ kind: "refusal", reason: "invalid_forms", said: null }).replies).toEqual([{ type: "notice", code: "not_understood", text: "I didn't understand that." }]);
    expect(render({ kind: "refusal", reason: "not_on_roster", said: "zebulun" }).replies).toEqual([{ type: "notice", code: "not_on_roster", text: "Zebulun isn't on the roster." }]);
    expect(render({ kind: "refusal", reason: "custom_shift", said: "a shift called late" }).replies[0]).toEqual(expect.objectContaining({ code: "unsupported" }));
    expect(render({ kind: "refusal", reason: "no_days", said: null }).replies[0]).toEqual(expect.objectContaining({ code: "no_days" }));
  });
});

describe("replyFromResponse: a roster without hours, people or posts", () => {
  const empty = (): ShiftState => {
    const s = roster7d();
    const roster = createEmptyRoster("blank", "roster-blank");
    return { ...s, rosters: [roster], activeRosterId: roster.id, userShiftData: [] };
  };

  it("adding a person or a post still works", () => {
    const state = empty();
    const out = render(card({ changes: [{ op: "add_person", key: "new:Ami", name: "Ami" }, { op: "add_post", key: "new:Gate", name: "Gate" }] }), state);
    expect(rowsOf(out)).toEqual(["Add person: Ami", "Add post: Gate"]);
    const after = applyCard(state, out.card!);
    expect(after.userShiftData.map((u) => u.user.name)).toEqual(["Ami"]);
    expect(after.rosters[0].posts.map((p) => p.value)).toEqual(["Gate"]);
  });

  it("anything else says to set the roster up first", () => {
    const state = { ...roster7d(), userShiftData: [] };
    const out = render(card({ changes: [{ op: "set_cell", post: "post_gate", day: "monday", shift: "06:00", person: "u_noa" }] }), state);
    expect(out.replies).toEqual([{ type: "notice", code: "empty_roster", text: "Add people, posts and shifts first." }]);
    expect(render({ kind: "question", reason: "offer_add", answer_mode: "choices", said: "ami", choices: [{ create: "Ami" }] }, state).replies[0]).toEqual(
      expect.objectContaining({ code: "empty_roster" }),
    );
  });
});
