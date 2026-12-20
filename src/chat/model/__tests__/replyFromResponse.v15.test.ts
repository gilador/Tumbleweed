/**
 * Contract version 1.5 on the card: `rename` (a person or a post, the same entry under a new name), the
 * `workload` answer, and a `set_shifts` that says work and rest together (both numbers on the card).
 */
import { applyCard, applyChanges, InvalidChangeError } from "../../applyCard";
import { SUNDAY_NOON } from "../../__fixtures__/state";
import type { ShiftState } from "../../../stores/shiftStore";
import type { Card, ChatReply } from "../../types";
import type { AnswerBlock, Change, FormsDoc, PlannerAnswer, PlannerResponse, WorkloadAnswer } from "../contractTypes";
import { fixtureFromStore } from "../fixtureFromStore";
import { createModelChatSession, type ModelChatDeps } from "../modelSession";
import { replyFromResponse, type ModelReply } from "../replyFromResponse";
import { fakeEngine, roster24, roster7d } from "../__fixtures__/session-helpers";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

function reply(state: ShiftState, response: PlannerResponse, language?: "he"): ModelReply {
  const { fixture, maps } = fixtureFromStore(state, SUNDAY_NOON);
  let n = 0;
  return replyFromResponse(response, { state, fixture, maps, newId: () => `id${++n}`, sourceText: "text", ...(language ? { language } : {}) });
}
const cardResponse = (changes: Change[], extra: Partial<Extract<PlannerResponse, { kind: "card" }>> = {}): PlannerResponse => ({
  kind: "card",
  changes,
  notes: [],
  not_done: [],
  blocked: [],
  confirmable: true,
  answers: [],
  ...extra,
});
const texts = (r: ModelReply) =>
  r.replies.map((x: ChatReply) =>
    x.type === "notice" ? x.text : x.type === "card" ? x.card.rows.map((row) => [row.text, row.note, ...(row.details ?? []), row.warning].filter(Boolean).join(" | ")).join("\n") : x.type === "question" ? x.question.text : x.text,
  );
const card = (r: ModelReply): Card => {
  if (!r.card) throw new Error(`no card: ${JSON.stringify(texts(r))}`);
  return r.card;
};
const userName = (s: ShiftState, id: string) => s.userShiftData.find((u) => u.user.id === id)?.user.name;

describe("rename", () => {
  it("a person: one row, the same entry under the new name; shifts and availability stay", () => {
    const state = roster7d();
    const c = card(reply(state, cardResponse([{ op: "rename_person", person: "u_eve", name: "Evelyn" }])));
    expect(c.rows.map((r) => r.text)).toEqual(["Rename: Eve → Evelyn"]);
    expect(c.rows[0].changes).toEqual([{ kind: "rename_person", userId: "u_eve", name: "Evelyn" }]);
    const after = applyCard(state, c);
    expect(userName(after, "u_eve")).toBe("Evelyn");
    expect(after.userShiftData.map((u) => u.user.id)).toEqual(state.userShiftData.map((u) => u.user.id));
    const eve = (s: ShiftState) => s.userShiftData.find((u) => u.user.id === "u_eve")!;
    expect(eve(after).constraints).toEqual(eve(state).constraints);
    expect(eve(after).constraintsByRoster).toEqual(eve(state).constraintsByRoster);
    expect(after.rosters).toEqual(state.rosters);
  });

  it("a post: renamed in its roster, its assignments untouched", () => {
    const state = roster7d();
    const c = card(reply(state, cardResponse([{ op: "rename_post", post: "post_gate", name: "Main Gate" }])));
    expect(c.rows.map((r) => r.text)).toEqual(["Rename: gate → Main Gate"]);
    const after = applyCard(state, c);
    const r0 = state.rosters[0];
    const r1 = after.rosters[0];
    expect(r1.posts.map((p) => p.value)).toEqual(["Main Gate", "tower", "kitchen"]);
    expect(r1.posts.map((p) => p.id)).toEqual(r0.posts.map((p) => p.id));
    expect(r1.assignments).toEqual(r0.assignments);
    expect(after.userShiftData).toEqual(state.userShiftData);
  });

  it("the card's other rows use the new name", () => {
    const state = roster7d();
    const c = card(
      reply(
        state,
        cardResponse([
          { op: "rename_person", person: "u_eve", name: "Evelyn" },
          { op: "set_cell", post: "post_kitchen", day: "monday", shift: "14:00", person: "u_eve" },
        ]),
      ),
    );
    expect(c.rows.map((r) => r.text)).toEqual(["Rename: Eve → Evelyn", "Put Evelyn on kitchen: Monday afternoon"]);
  });

  it("Hebrew row, and a not-done line", () => {
    const state = roster7d();
    expect(card(reply(state, cardResponse([{ op: "rename_person", person: "u_noa", name: "נועה" }]), "he")).rows[0].text).toBe("שינוי שם: Noa ← נועה");
    const r = reply(state, { kind: "answer", answers: [], notes: [], not_done: [{ action: "rename", target: { people: ["Avi"], posts: [] }, why: "not_on_roster", said: null }] });
    expect(texts(r)).toEqual(["Not done: renaming Avi. Avi isn't on the roster."]);
  });

  it("works on a roster without hours", () => {
    const empty: ShiftState = { ...roster24(), rosters: roster24().rosters.map((r) => ({ ...r, posts: [], assignments: [] })) };
    const r = reply(empty, cardResponse([{ op: "rename_person", person: "u_noa", name: "Noga" }]));
    expect(card(r).rows[0].text).toBe("Rename: Noa → Noga");
  });

  it("apply refuses an unknown entry or an empty name", () => {
    const state = roster7d();
    expect(() => applyChanges(state, [{ kind: "rename_person", userId: "nobody", name: "X" }])).toThrow(InvalidChangeError);
    expect(() => applyChanges(state, [{ kind: "rename_person", userId: "u_noa", name: " " }])).toThrow(InvalidChangeError);
    expect(() => applyChanges(state, [{ kind: "rename_post", rosterId: state.rosters[0].id, postId: "nope", name: "X" }])).toThrow(InvalidChangeError);
  });
});

describe("workload", () => {
  const answer = (w: Omit<WorkloadAnswer, "query" | "on" | "posts" | "slots"> & Partial<WorkloadAnswer>, language?: "he") =>
    texts(
      reply(
        roster7d(),
        { kind: "answer", answers: [{ query: "workload", on: "roster", posts: null, slots: null, ...w } as unknown as AnswerBlock], notes: [], not_done: [] },
        language,
      ),
    )[0];

  it("most and fewest, ties sharing one entry, zero as no shifts", () => {
    expect(answer({ rank: "most", rows: [{ person: "u_daniel", shifts: 6, hours: 48 }] })).toBe("Most: Daniel, 6 shifts (48 h).");
    expect(
      answer({
        rank: "fewest",
        rows: [
          { person: "u_eve", shifts: 0, hours: 0 },
          { person: "u_dawn", shifts: 0, hours: 0 },
        ],
      }),
    ).toBe("Fewest: Eve and Dawn, no shifts.");
  });

  it("both ends in one line, and an even split", () => {
    expect(
      answer({
        rank: "both",
        rows: [
          { person: "u_daniel", shifts: 6, hours: 24, end: "most" },
          { person: "u_eve", shifts: 2, hours: 8, end: "fewest" },
          { person: "u_dawn", shifts: 2, hours: 8, end: "fewest" },
        ],
      }),
    ).toBe("Most: Daniel, 6 shifts (24 h). Fewest: Eve and Dawn, 2 shifts (8 h).");
    expect(
      answer({
        rank: "both",
        rows: [
          { person: "u_daniel", shifts: 1, hours: 8, end: "most" },
          { person: "u_noa", shifts: 1, hours: 8, end: "most" },
          { person: "u_daniel", shifts: 1, hours: 8, end: "fewest" },
          { person: "u_noa", shifts: 1, hours: 8, end: "fewest" },
        ],
      }),
    ).toBe("Everyone has the same: 1 shift (8 h).");
  });

  it("all: one line per person in the planner's order; the scope named; nobody assigned", () => {
    expect(
      answer({
        rank: "all",
        posts: ["post_gate"],
        slots: [{ day: "saturday", shift: "06:00" }, { day: "saturday", shift: "14:00" }, { day: "saturday", shift: "22:00" }],
        rows: [
          { person: "u_daniel", shifts: 2, hours: 16 },
          { person: "u_noa", shifts: 1, hours: 7.5 },
        ],
      }),
    ).toBe("For gate, Saturday (all shifts):\nShifts per person:\nDaniel: 2 shifts (16 h)\nNoa: 1 shift (7 h 30 min)");
    expect(answer({ rank: "most", rows: [] })).toBe("Nobody is assigned yet.");
  });

  it("Hebrew", () => {
    expect(answer({ rank: "most", rows: [{ person: "u_daniel", shifts: 6, hours: 48 }] }, "he")).toBe("הכי הרבה: Daniel: 6 משמרות (48 שעות).");
    expect(answer({ rank: "fewest", rows: [{ person: "u_eve", shifts: 0, hours: 0 }] }, "he")).toBe("הכי מעט: Eve: בלי משמרות.");
  });

  it("with a card, it says which roster it reads", () => {
    const r = reply(
      roster7d(),
      cardResponse([{ op: "rename_person", person: "u_eve", name: "Evelyn" }], {
        answers: [{ query: "workload", on: "card", rank: "most", posts: null, slots: null, rows: [{ person: "u_daniel", shifts: 1, hours: 8 }] } as unknown as AnswerBlock],
      }),
    );
    expect(texts(r)[1]).toBe("If you confirm the card:\nMost: Daniel, 1 shift (8 h).");
  });
});

describe("set_shifts with work and rest together", () => {
  /** The 24-hour roster cut to 09:00-17:00 in two shifts (3 posts, 6 staff). */
  const nineToFive = (): ShiftState => {
    const s = roster24();
    return applyChanges(s, [{ kind: "set_shift_layout", rosterId: s.rosters[0].id, startTime: "09:00", endTime: "17:00", shifts: 2 }]);
  };

  it("both numbers on the card: the shift length in the row, the break in the details", () => {
    const c = card(reply(nineToFive(), cardResponse([{ op: "set_shifts", length: "02:00", min_break: "02:00" }])));
    expect(c.rows[0].text).toBe("Shifts: 2 shifts a day of 4 h → 4 shifts a day of 2 h");
    expect(c.rows[0].details).toContain("Break between shifts: 4 h → 2 h.");
  });

  it("not possible as asked: the closest, naming both numbers", () => {
    const c = card(reply(nineToFive(), cardResponse([{ op: "set_shifts", length: "01:00", min_break: "02:00" }])));
    expect(c.rows[0].text).toBe("Shifts: 2 shifts a day of 4 h → 4 shifts a day of 2 h");
    expect(c.rows[0].details!.slice(0, 2)).toEqual(["1 h shifts would leave only 1 h off between them.", "This is the nearest the roster allows."]);
    expect(c.rows[0].details).toContain("Break between shifts: 4 h → 2 h.");
    const he = card(reply(nineToFive(), cardResponse([{ op: "set_shifts", length: "01:00", min_break: "02:00" }]), "he"));
    expect(he.rows[0].details![0]).toBe("משמרות של שעה היו משאירות רק שעה מנוחה בין משמרות.");
    // the closest is what the roster has now: a plain line saying what cannot be met
    expect(texts(reply(nineToFive(), cardResponse([{ op: "set_shifts", length: "02:00", min_break: "04:00" }])))).toEqual([
      "Not done: changing the shifts. 2 h shifts would leave only 2 h off between them. The roster already has the nearest: 2 shifts a day of 4 h.",
    ]);
  });

  it("no count meets the bounds: a not-done line naming both numbers and the closest", () => {
    const r = texts(reply(nineToFive(), cardResponse([{ op: "set_shifts", max_length: "02:00", min_break: "03:00" }])));
    expect(r[0]).toMatch(/^Not done: changing the shifts\. Shifts of at most 2 h with at least 3 h off between them isn't possible on this roster\. The closest is \d+ shifts? a day of /);
  });
});

describe("a person-or-post question the planner asks (rename)", () => {
  it("is answered to the planner, not read again", async () => {
    const forms: FormsDoc = { forms: [{ form: "rename", name: { said: "gate" }, store_as: "Main Gate" }] };
    const engine = fakeEngine({
      parse: () => forms,
      plan: (_f, answers: PlannerAnswer[]) =>
        answers.length
          ? cardResponse([{ op: "rename_post", post: "post_gate", name: "Main Gate" }])
          : { kind: "question", reason: "person_or_post", answer_mode: "choices", said: "gate", choices: [{ key: "person" }, { key: "post" }] },
    });
    const box = { state: roster7d() };
    let n = 0;
    const deps: ModelChatDeps = {
      getState: () => box.state,
      setState: (update) => {
        box.state = update(box.state);
      },
      engine,
      now: () => SUNDAY_NOON,
      newId: () => `id${++n}`,
    };
    const session = createModelChatSession(deps);
    const first = await session.send("rename gate to Main Gate");
    const q = first.find((x) => x.type === "question");
    if (q?.type !== "question") throw new Error("expected a question");
    const out = await session.choose(q.question.id, 1);
    expect(engine.calls.parse).toHaveLength(1);
    expect(engine.calls.plan[1].answers).toEqual([{ reason: "person_or_post", said: "gate", choice: { type: "key", key: "post" } }]);
    expect(out.some((x) => x.type === "card")).toBe(true);
  });
});
