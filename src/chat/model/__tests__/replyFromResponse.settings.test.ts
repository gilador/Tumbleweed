/**
 * Contract version 1.2 settings on the card: set_hours, set_shifts, fill_roster, clear_roster, the
 * which_end question and the scoped_setting refusal. Cards are built from planner responses (the
 * planner passes these goals through as written) and applied with the app's own setting change.
 */
import { applyCard, applyChanges } from "../../applyCard";
import { SUNDAY_NOON } from "../../__fixtures__/state";
import type { ShiftState } from "../../../stores/shiftStore";
import type { Card, ChatReply } from "../../types";
import type { Change, PlannerResponse } from "../contractTypes";
import { fixtureFromStore } from "../fixtureFromStore";
import { replyFromResponse, type ModelReply } from "../replyFromResponse";
import { roster24, roster7d } from "../__fixtures__/session-helpers";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

/** The 24-hour roster cut to 09:00-17:00 in two shifts (3 posts, 6 staff), with Noa on gate in the first shift. */
function nineToFive(assigned = true): ShiftState {
  const s = roster24();
  const r = s.rosters[0];
  const cut = applyChanges(s, [{ kind: "set_shift_layout", rosterId: r.id, startTime: "09:00", endTime: "17:00", shifts: 2 }]);
  if (!assigned) return cut;
  const r2 = cut.rosters[0];
  return applyChanges(cut, [{ kind: "set_cell", rosterId: r2.id, postId: "post_gate", hourId: r2.hours[0].id, userId: "u_noa" }]);
}

function reply(state: ShiftState, changes: Change[], extra: Partial<Extract<PlannerResponse, { kind: "card" }>> = {}, language?: "he"): ModelReply {
  const { fixture, maps } = fixtureFromStore(state, SUNDAY_NOON);
  let n = 0;
  const response: PlannerResponse = { kind: "card", changes, notes: [], not_done: [], blocked: [], confirmable: true, answers: [], ...extra };
  return replyFromResponse(response, { state, fixture, maps, newId: () => `id${++n}`, sourceText: "text", ...(language ? { language } : {}) });
}

const texts = (r: ModelReply) => r.replies.map((x) => (x.type === "notice" ? x.text : x.type === "card" ? x.card.rows.map((row) => `${row.text} | ${[row.note, ...(row.details ?? []), row.warning].filter(Boolean).join(" ")}`).join("\n") : x.type === "question" ? x.question.text : x.text));
const card = (r: ModelReply): Card => {
  if (!r.card) throw new Error(`no card: ${JSON.stringify(texts(r))}`);
  return r.card;
};
const times = (s: ShiftState) => s.rosters[0].hours.map((h) => h.value);

describe("set_hours", () => {
  it("reads a bare time against the current hours, keeps the shift count, and applies the app's setting", () => {
    const state = nineToFive();
    const r = reply(state, [{ op: "set_hours", end: { bare: "10:00" } }]);
    const c = card(r);
    expect(c.rows).toHaveLength(1);
    expect(c.rows[0].text).toBe("Hours: 09:00–17:00 → 09:00–22:00");
    expect(c.rows[0].details).toContain("Shifts: 2 shifts a day of 4 h → 2 shifts a day of 6 h 30 min.");
    expect(c.rows[0].warning).toBeUndefined();
    expect(c.rows[0].changes).toEqual([{ kind: "set_shift_layout", rosterId: state.rosters[0].id, startTime: "09:00", endTime: "22:00", shifts: 2 }]);
    const after = applyCard(state, c);
    expect(after.rosters[0].startTime).toBe("09:00");
    expect(after.rosters[0].endTime).toBe("22:00");
    expect(times(after)).toEqual(["09:00", "15:30"]);
    expect(after.selectedShiftCount).toBe(2);
    // same number of shifts: the app keeps the assignments
    expect(after.rosters[0].assignments[0][0]).toBe("u_noa");
  });

  it("hours that no longer divide into the current count: the count changes and the assignments go", () => {
    const state = nineToFive();
    // 4 shifts on 09:00-17:00; 09:00-17:30 cannot be cut in 4 (the app's own levels): it gets the middle allowed count
    const four = applyChanges(state, [{ kind: "set_shift_layout", rosterId: state.rosters[0].id, startTime: "09:00", endTime: "17:00", shifts: 4 }]);
    const withNoa = applyChanges(four, [{ kind: "set_cell", rosterId: four.rosters[0].id, postId: "post_gate", hourId: four.rosters[0].hours[0].id, userId: "u_noa" }]);
    const c = card(reply(withNoa, [{ op: "set_hours", end: { later: "00:30" } }]));
    expect(c.rows[0].text).toBe("Hours: 09:00–17:00 → 09:00–17:30");
    expect(c.rows[0].details).toContain("Shifts: 4 shifts a day of 2 h → 2 shifts a day of 4 h 15 min.");
    expect(c.rows[0].warning).toBe("The 1 current assignment is cleared.");
    expect(c.rows[0].note).toBeUndefined();
    expect(c.rows[0].tone).toBe("warning");
    const after = applyCard(withNoa, c);
    expect(times(after)).toEqual(["09:00", "13:15"]);
    expect(after.rosters[0].assignments.flat().every((x) => x === null)).toBe(true);
  });

  it("says when the day runs past midnight", () => {
    const c = card(reply(nineToFive(), [{ op: "set_hours", end: "02:00" }]));
    expect(c.rows[0].text).toBe("Hours: 09:00–17:00 → 09:00–02:00");
    expect(c.rows[0].details).toContain("The day runs past midnight.");
  });

  it("refuses an impossible goal plainly, and keeps the rest of the card", () => {
    const r = reply(nineToFive(), [{ op: "set_hours", start: "18:00" }, { op: "clear_roster" }]);
    expect(card(r).rows.map((x) => x.text)).toEqual(["Clear every assignment"]);
    expect(texts(r)).toContain("Not done: changing the hours. The roster would start after it ends.");
    const alone = reply(nineToFive(), [{ op: "set_hours", end: { earlier: "08:00" } }]);
    expect(alone.card).toBeUndefined();
    expect(texts(alone)).toEqual(["Not done: changing the hours. The closing time would come at or before the opening time."]);
  });
});

describe("set_shifts", () => {
  it("easier: one step to more, shorter shifts, in staff terms, clearing the assignments", () => {
    const state = nineToFive();
    const c = card(reply(state, [{ op: "set_shifts", feel: "easier" }]));
    expect(c.rows[0].text).toBe("Shifts: 2 shifts a day of 4 h → 4 shifts a day of 2 h");
    expect(c.rows[0].details).toEqual(["Break between shifts: 4 h → 2 h.", "About 2 shifts per person a day."]);
    expect(c.rows[0].warning).toBe("The 1 current assignment is cleared.");
    const after = applyCard(state, c);
    expect(times(after)).toEqual(["09:00", "11:00", "13:00", "15:00"]);
    expect(after.selectedShiftCount).toBe(4);
    expect(after.rosters[0].assignments.flat().every((x) => x === null)).toBe(true);
    // availability grids follow the new hours
    expect(after.userShiftData[0].constraints[0]).toHaveLength(4);
  });

  it("a count the app does not allow: the closest, and the card says so", () => {
    const c = card(reply(nineToFive(false), [{ op: "set_shifts", count: 5 }]));
    expect(c.rows[0].text).toBe("Shifts: 2 shifts a day of 4 h → 4 shifts a day of 2 h");
    expect(c.rows[0].details!.slice(0, 2)).toEqual(["5 shifts don't divide the 8 h day evenly.", "This is the nearest the roster allows."]);
  });

  /** 08:00-18:00 in four shifts of 2 h 30 (3 posts, 6 staff), as seen in the app. */
  const eightToSix = (): ShiftState => {
    const s = roster24();
    return applyChanges(s, [{ kind: "set_shift_layout", rosterId: s.rosters[0].id, startTime: "08:00", endTime: "18:00", shifts: 4 }]);
  };

  it("a 4-8 shift in a 10-hour day: the nearest length, and the break named as not met", () => {
    const r = reply(eightToSix(), [{ op: "set_shifts", length: "04:00", min_break: "08:00" }]);
    const c = card(r);
    expect(c.rows[0].text).toBe("Shifts: 4 shifts a day of 2 h 30 min → 2 shifts a day of 5 h");
    expect(c.rows[0].details!.slice(0, 4)).toEqual([
      "4 h shifts don't divide the 10 h day evenly.",
      "At least 8 h off between shifts can't be promised: someone working twice in a day may get only 5 h off.",
      "This is the nearest the roster allows.",
      "Break between shifts: 2 h 30 min → 5 h.",
    ]);
    expect(c.rows[0].changes).toEqual([{ kind: "set_shift_layout", rosterId: "roster-day", startTime: "08:00", endTime: "18:00", shifts: 2 }]);
    const he = card(reply(eightToSix(), [{ op: "set_shifts", length: "04:00", min_break: "08:00" }], {}, "he"));
    expect(he.rows[0].details![0]).toBe("משמרות של 4 שעות לא מחלקות יום של 10 שעות באופן שווה.");
    expect(he.rows[0].details![2]).toBe("זה הכי קרוב שהסגל מאפשר.");
  });

  it("the nearest is the roster as it is: no card, the unmet parts in a plain line", () => {
    const s = eightToSix();
    const two = applyChanges(s, [{ kind: "set_shift_layout", rosterId: s.rosters[0].id, startTime: "08:00", endTime: "18:00", shifts: 2 }]);
    const r = reply(two, [{ op: "set_shifts", length: "04:00", min_break: "08:00" }]);
    expect(r.card).toBeUndefined();
    expect(texts(r)).toEqual([
      "Not done: changing the shifts. 4 h shifts don't divide the 10 h day evenly. At least 8 h off between shifts can't be promised: someone working twice in a day may get only 5 h off. The roster already has the nearest: 2 shifts a day of 5 h.",
    ]);
  });

  it("too few staff: the answer says the nearer layouts need more people", () => {
    // 2 posts, 2 staff: only one shift a day is covered
    const s = eightToSix();
    const r0 = s.rosters[0];
    const small = applyChanges(s, [
      { kind: "remove_post", rosterId: r0.id, postId: "post_kitchen" },
      ...["u_jonathan", "u_emmanuel", "u_eve", "u_dawn"].map((userId) => ({ kind: "remove_person" as const, userId })),
      { kind: "set_shift_layout", rosterId: r0.id, startTime: "08:00", endTime: "18:00", shifts: 1 },
    ]);
    expect(texts(reply(small, [{ op: "set_shifts", length: "04:00", min_break: "08:00" }]))).toEqual([
      "Not done: changing the shifts. 4 h shifts don't divide the 10 h day evenly. 2 shifts a day of 5 h would need 2 more staff. The roster already has the nearest: 1 shift a day of 10 h.",
    ]);
    expect(texts(reply(small, [{ op: "set_shifts", count: 4 }]))).toEqual([
      "Not done: changing the shifts. 4 shifts a day of 2 h 30 min would need 2 more staff. The roster already has the nearest: 1 shift a day of 10 h.",
    ]);
    expect(texts(reply(small, [{ op: "set_shifts", count: 4 }], {}, "he"))[0]).toContain("נדרשים עוד 2 אנשי צוות");
  });

  it("fewest: one shift a day names how many get none", () => {
    const c = card(reply(nineToFive(false), [{ op: "set_shifts", goal: "fewer" }]));
    expect(c.rows[0].text).toBe("Shifts: 2 shifts a day of 4 h → 1 shift a day of 8 h");
    expect(c.rows[0].details).toEqual(["One shift a day: nobody works twice in a day.", "About 1 shift per person a day.", "3 people get no shift."]);
  });

  it("a number the app has no setting for gets a plain line, not a silent drop", () => {
    const r = reply(nineToFive(), [{ op: "set_shifts", max_hours_each: "06:00" }]);
    expect(r.card).toBeUndefined();
    expect(texts(r)).toEqual(["Not done: changing the shifts. A limit on total hours per person isn't supported yet."]);
    const mixed = reply(nineToFive(false), [{ op: "set_shifts", max_length: "02:00", max_hours_each: "06:00" }]);
    expect(card(mixed).rows[0].text).toBe("Shifts: 2 shifts a day of 4 h → 4 shifts a day of 2 h");
    expect(texts(mixed)).toContain("Not done: changing the shifts. A limit on total hours per person isn't supported yet.");
  });

  it("already at the end, or nothing to change", () => {
    expect(texts(reply(nineToFive(), [{ op: "set_shifts", max_length: "05:00" }]))).toEqual(["Not done: changing the shifts. The shifts are already like that."]);
    const impossible = texts(reply(nineToFive(), [{ op: "set_shifts", max_length: "02:00", min_break: "03:00" }]));
    // contract version 1.5: work and rest said together are both named
    expect(impossible[0]).toMatch(/^Not done: changing the shifts\. Shifts of at most 2 h with at least 3 h off between them isn't possible on this roster\. The closest is \d+ shifts? a day of /);
  });

  it("looser asks which way, showing both outcomes in numbers", () => {
    const r = reply(nineToFive(), [{ op: "set_shifts", feel: "looser" }]);
    expect(r.card).toBeUndefined();
    expect(r.reason).toBe("feel_direction");
    expect(r.question?.text).toBe('"looser" could go either way. Which do you mean?');
    expect(r.question?.options.map((o) => o.label)).toEqual(["More, shorter shifts: 4 shifts a day of 2 h", "Fewer, longer shifts: 1 shift a day of 8 h"]);
    expect(r.choices).toEqual([{ key: "more" }, { key: "fewer" }]);
  });

  it("hours then shifts in one card: the shifts are cut from the new hours", () => {
    const state = nineToFive(false);
    const c = card(reply(state, [{ op: "set_hours", end: "21:00" }, { op: "set_shifts", goal: "more" }]));
    expect(c.rows.map((x) => x.text)).toEqual(["Hours: 09:00–17:00 → 09:00–21:00", "Shifts: 2 shifts a day of 6 h → 3 shifts a day of 4 h"]);
    const after = applyCard(state, c);
    expect(times(after)).toEqual(["09:00", "13:00", "17:00"]);
  });

  it("a weekly roster has one setting for the whole week", () => {
    const state = roster7d();
    const c = card(reply(state, [{ op: "set_shifts", goal: "fewer" }]));
    expect(c.rows[0].text).toBe("Shifts: 3 shifts a day of 8 h → 2 shifts a day of 12 h");
    expect(c.rows[0].details).toContain("About 7 shifts per person a week.");
    expect(c.rows[0].details).toContain("The same every day of the week.");
    const after = applyCard(state, c);
    expect(after.rosters[0].hours).toHaveLength(14);
    expect(after.rosters[0].hours.slice(0, 2).map((h) => h.value)).toEqual(["0·06:00", "0·18:00"]);
  });
});

describe("fill_roster and clear_roster", () => {
  it("in the planner's order: clear first, cells, settings, fill last", () => {
    const state = nineToFive();
    const r = state.rosters[0];
    const c = card(
      reply(state, [
        { op: "clear_roster" },
        { op: "set_cell", post: "post_tower", day: null, shift: "13:00", person: "u_daniel" },
        { op: "set_shifts", goal: "more" },
        { op: "fill_roster" },
      ]),
    );
    expect(c.rows.map((x) => x.text)).toEqual(["Clear every assignment", "Put Daniel on tower: noon", "Shifts: 2 shifts a day of 4 h → 4 shifts a day of 2 h", "Fill in the roster automatically"]);
    expect(c.rows[0].tone).toBe("destructive");
    expect(c.rows[0].details).toEqual(["People, posts and availability stay."]);
    // assignments are already cleared by the card: no "cleared" note on the shifts row
    expect(c.rows[2].warning).toBeUndefined();
    expect(c.rows[3].details).toEqual(["Every assignment is rebuilt, including the ones on this card."]);
    expect(c.rows[3].changes).toEqual([{ kind: "fill_roster", rosterId: r.id }]);
  });

  it("clear_roster clears every assignment as the roster's Clear does; people, posts and availability stay", () => {
    const state = nineToFive();
    const c = card(reply(state, [{ op: "clear_roster" }]));
    const after = applyCard(state, c);
    expect(after.rosters[0].assignments.flat().every((x) => x === null)).toBe(true);
    expect(after.rosters[0].manuallyEditedSlots).toEqual({});
    expect(after.rosters[0].posts).toEqual(state.rosters[0].posts);
    expect(after.userShiftData).toEqual(state.userShiftData);
  });

  it("applyCard does not run the auto-assign itself (the model session does)", () => {
    const state = nineToFive();
    const c = card(reply(state, [{ op: "fill_roster" }]));
    expect(c.rows[0].details).toEqual(["Every current assignment is replaced."]);
    expect(() => applyCard(state, c)).toThrow(/auto-assign/);
  });
});

describe("questions and refusals", () => {
  it("which_end: two buttons, start and end", () => {
    const state = nineToFive();
    const { fixture, maps } = fixtureFromStore(state, SUNDAY_NOON);
    const r = replyFromResponse({ kind: "question", reason: "which_end", answer_mode: "choices", choices: [{ key: "start" }, { key: "end" }], said: null }, { state, fixture, maps, newId: () => "q", sourceText: "add two hours" });
    expect(r.question?.text).toBe("Which end of the day should change: the start or the end?");
    expect(r.question?.options.map((o) => o.label)).toEqual(["The start", "The end"]);
  });

  it("scoped_setting: a plain refusal", () => {
    const state = nineToFive();
    const { fixture, maps } = fixtureFromStore(state, SUNDAY_NOON);
    const r = replyFromResponse({ kind: "refusal", reason: "scoped_setting", said: "go easier on maya" }, { state, fixture, maps, newId: () => "q", sourceText: "x" });
    expect(r.replies).toEqual([
      { type: "notice", code: "unsupported", text: "Hours and shifts are set for the whole roster. A setting for one person, post, day or part of the day isn't supported yet." },
    ] satisfies ChatReply[]);
  });

  it("Hebrew texts", () => {
    const c = card(reply(nineToFive(), [{ op: "set_shifts", feel: "easier" }], {}, "he"));
    expect(c.rows[0].text).toBe("משמרות: 2 משמרות ביום, 4 שעות כל אחת ← 4 משמרות ביום, שעתיים כל אחת");
    expect(c.rows[0].details).toContain("הפסקה בין משמרות: 4 שעות ← שעתיים.");
  });
});
