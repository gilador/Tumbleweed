/**
 * Contract version 1.2 in the model session: the which_end answer goes back to the planner, the
 * app's own feel_direction question rewrites the feeling as a direction, and a fill_roster card runs
 * the auto-assign before anything is written.
 */
// the solver's loader cannot be loaded here; the app's own auto-assign stops before it when people are missing
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../../service/highsLoader", () => ({ getHighs: jest.fn(), resetHighs: jest.fn() }));

import { applyChanges } from "../../applyCard";
import { optimizationSignatureOf } from "../../layoutWarning";
import { SUNDAY_NOON } from "../../__fixtures__/state";
import type { ShiftState } from "../../../stores/shiftStore";
import type { AutoAssignResult } from "../../../service/autoAssign";
import type { Card, ChatReply, Question } from "../../types";
import type { FormsDoc, PlannerAnswer, PlannerResponse } from "../contractTypes";
import { createModelChatSession, feelAsGoal, type ModelChatDeps } from "../modelSession";
import { fakeEngine, roster24 } from "../__fixtures__/session-helpers";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

const cardResponse = (changes: Extract<PlannerResponse, { kind: "card" }>["changes"]): PlannerResponse => ({ kind: "card", changes, notes: [], not_done: [], blocked: [], confirmable: true, answers: [] });

function nineToFive(): ShiftState {
  const s = roster24();
  const cut = applyChanges(s, [{ kind: "set_shift_layout", rosterId: s.rosters[0].id, startTime: "09:00", endTime: "17:00", shifts: 2 }]);
  const r = cut.rosters[0];
  return applyChanges(cut, [{ kind: "set_cell", rosterId: r.id, postId: "post_gate", hourId: r.hours[0].id, userId: "u_noa" }]);
}

function setup(parse: Record<string, FormsDoc>, plan: (forms: FormsDoc, answers: PlannerAnswer[]) => PlannerResponse, autoAssign?: ModelChatDeps["autoAssign"], language: "he" | "en" = "en") {
  const box = { state: nineToFive() };
  let n = 0;
  const engine = fakeEngine({ parse: (text) => parse[text] ?? null, plan });
  const session = createModelChatSession({
    getState: () => box.state,
    setState: (update) => {
      box.state = update(box.state);
    },
    engine,
    now: () => SUNDAY_NOON,
    newId: () => `id${++n}`,
    language: () => language,
    ...(autoAssign ? { autoAssign } : {}),
  });
  return { box, engine, session };
}

const cardOf = (replies: ChatReply[]): Card => {
  const r = replies.find((x) => x.type === "card");
  if (r?.type !== "card") throw new Error(`expected a card, got ${JSON.stringify(replies)}`);
  return r.card;
};
const questionOf = (replies: ChatReply[]): Question => {
  const r = replies.find((x) => x.type === "question");
  if (r?.type !== "question") throw new Error(`expected a question, got ${JSON.stringify(replies)}`);
  return r.question;
};
const noticeTexts = (replies: ChatReply[]) => replies.flatMap((r) => (r.type === "notice" ? [r.text] : []));

describe("which_end", () => {
  const LONGER: FormsDoc = { forms: [{ form: "set_hours", longer: "02:00" }] };
  it("a button sends the planner the key answer, and the card it plans is applied on Yes", async () => {
    const { box, engine, session } = setup({ "add two hours": LONGER }, (_forms, answers) => {
      const a = answers.find((x) => x.reason === "which_end");
      if (!a) return { kind: "question", reason: "which_end", answer_mode: "choices", choices: [{ key: "start" }, { key: "end" }], said: null };
      return cardResponse([{ op: "set_hours", end: { later: "02:00" } }]);
    });
    const q = questionOf(await session.send("add two hours"));
    expect(q.options.map((o) => o.label)).toEqual(["The start", "The end"]);
    const c = cardOf(await session.choose(q.id, 1));
    expect(engine.calls.plan[1].answers).toEqual([{ reason: "which_end", said: "", choice: { type: "key", key: "end" } }]);
    expect(c.rows[0].text).toBe("Hours: 09:00–17:00 → 09:00–19:00");
    expect(noticeTexts(await session.decide(c.id, true))).toEqual(["Done."]);
    expect(box.state.rosters[0].endTime).toBe("19:00");
  });
});

describe("feel_direction (the app's own question)", () => {
  it("rewrites the feeling as a direction and plans again", async () => {
    const LOOSER: FormsDoc = { forms: [{ form: "set_shifts", feel: "looser" }] };
    const { engine, session } = setup({ "make it looser": LOOSER }, (forms) => cardResponse([{ op: "set_shifts", ...(forms.forms[0] as object) } as never]));
    const q = questionOf(await session.send("make it looser"));
    expect(q.options).toHaveLength(2);
    const c = cardOf(await session.choose(q.id, 1));
    expect(engine.calls.plan[1].forms).toEqual({ forms: [{ form: "set_shifts", goal: "fewer" }] });
    expect(c.rows[0].text).toBe("Shifts: 2 shifts a day of 4 h → 1 shift a day of 8 h");
  });

  it("keeps max", () => {
    expect(feelAsGoal({ forms: [{ form: "assign" }, { form: "set_shifts", feel: "tighter", max: true }] }, "more")).toEqual({ forms: [{ form: "assign" }, { form: "set_shifts", goal: "more", max: true }] });
  });
});

describe("fill_roster", () => {
  const REDO: FormsDoc = { forms: [{ form: "clear_roster" }, { form: "fill_roster" }] };
  const plan = () => cardResponse([{ op: "clear_roster" }, { op: "fill_roster" }]);

  it("runs the auto-assign on the roster the card's other changes leave, then writes everything at once", async () => {
    const seen: ShiftState[] = [];
    const autoAssign = async (state: ShiftState): Promise<AutoAssignResult> => {
      seen.push(state);
      const r = state.rosters[0];
      return { ok: true, assignments: r.posts.map((_, p) => r.hours.map((_, h) => (p === 1 && h === 1 ? "u_dawn" : null))) };
    };
    const { box, session } = setup({ "redo it": REDO }, plan, autoAssign);
    const c = cardOf(await session.send("redo it"));
    expect(c.rows.map((r) => r.text)).toEqual(["Clear every assignment", "Fill in the roster automatically"]);
    expect(noticeTexts(await session.decide(c.id, true))).toEqual(["Done."]);
    // the auto-assign saw the roster already cleared
    expect(seen[0].rosters[0].assignments.flat().every((x) => x === null)).toBe(true);
    expect(box.state.rosters[0].assignments).toEqual([
      [null, null],
      [null, "u_dawn"],
      [null, null],
    ]);
    // the saved signature is the one of the filled roster, so the schedule counts as optimal
    expect(box.state.optimizationSignature).toBe(optimizationSignatureOf(box.state));
    expect(session.waiting().card).toBeUndefined();
  });

  it("a failed auto-assign shows the app's message and changes nothing", async () => {
    const { box, session } = setup({ "redo it": REDO }, plan, async () => ({ ok: false, reason: "needs_staff", count: 2 }));
    const before = box.state;
    const c = cardOf(await session.send("redo it"));
    expect(noticeTexts(await session.decide(c.id, true))).toEqual(["Not enough staff to cover all shifts: 2 more needed. Nothing was changed."]);
    expect(box.state).toBe(before);
  });

  describe("too few qualified people", () => {
    /** The notice after Yes, for a result of the auto-assign (or the app's own auto-assign when none is given). */
    const failed = async (language: "he" | "en", result?: AutoAssignResult, change: (s: ShiftState) => ShiftState = (s) => s) => {
      const { box, session } = setup({ "redo it": REDO }, plan, result && (async () => result), language);
      const s = box.state;
      box.state = change({ ...s, qualifications: [{ id: "q-bar", name: "barman" }] });
      const before = box.state;
      const c = cardOf(await session.send("redo it"));
      const texts = noticeTexts(await session.decide(c.id, true));
      expect(box.state).toBe(before);
      return texts;
    };
    const holders = (qualificationId: string) => ({ kind: "qualification" as const, qualificationId, missing: 2 });

    it("names the qualification and how many are missing, whichever the reason", async () => {
      const infeasible: AutoAssignResult = { ok: false, reason: "infeasible", slots: [], shortfall: holders("q-bar") };
      expect(await failed("en", infeasible)).toEqual(['Missing people qualified as "\u2068barman\u2069": 2. Nothing was changed.']);
      expect(await failed("he", infeasible)).toEqual(["חסרים בעלי הסמכה ״\u2068barman\u2069״: 2. דבר לא השתנה."]);
      expect(await failed("en", { ok: false, reason: "needs_staff", count: 1, shortfall: holders("q-bar") })).toEqual(['Missing people qualified as "\u2068barman\u2069": 2. Nothing was changed.']);
    });

    it("a qualification the team's list does not have", async () => {
      const result: AutoAssignResult = { ok: false, reason: "infeasible", slots: [], shortfall: holders("q-gone") };
      expect(await failed("en", result)).toEqual(['Missing people qualified as "\u2068Unknown qualification\u2069": 2. Nothing was changed.']);
      expect(await failed("he", result)).toEqual(["חסרים בעלי הסמכה ״\u2068הסמכה לא מזוהה\u2069״: 2. דבר לא השתנה."]);
    });

    it("names the posts when no single qualification explains it", async () => {
      const result: AutoAssignResult = { ok: false, reason: "infeasible", slots: [], shortfall: { kind: "posts", postIds: ["post_gate", "post_kitchen"], missing: 1 } };
      expect(await failed("en", result)).toEqual(["Not enough qualified staff for: \u2068gate, kitchen\u2069. Missing: 1. Nothing was changed."]);
      expect(await failed("he", result)).toEqual(["אין מספיק אנשי צוות מוסמכים לעמדות: \u2068gate, kitchen\u2069. חסרים: 1. דבר לא השתנה."]);
    });

    it("from the app's own auto-assign, on a roster whose post nobody is qualified for", async () => {
      const requiring = (s: ShiftState): ShiftState => ({
        ...s,
        rosters: s.rosters.map((r) => ({ ...r, posts: r.posts.map((p) => (p.id === "post_gate" ? { ...p, requirements: [{ qualificationId: "q-bar", level: "required" as const }] } : p)) })),
      });
      expect(await failed("en", undefined, requiring)).toEqual(['Missing people qualified as "\u2068barman\u2069": 2. Nothing was changed.']);
    });

    it("no shortfall: the texts are the ones without the feature", async () => {
      const slots: AutoAssignResult = { ok: false, reason: "infeasible", slots: ["gate 09:00"] };
      expect(await failed("en", slots)).toEqual([
        "Not enough staff to cover all shifts. Try adding more staff, reducing posts, or adjusting availability. Problem time slots: gate 09:00. Nothing was changed.",
      ]);
      expect(await failed("he", slots)).toEqual(["אין מספיק אנשי צוות לכיסוי כל המשמרות. נסה להוסיף צוות, להפחית עמדות, או לעדכן זמינות. משבצות זמן בעייתיות: gate 09:00. דבר לא השתנה."]);
      expect(await failed("he", { ok: false, reason: "needs_staff", count: 2 })).toEqual(["אין מספיק אנשי צוות לכיסוי כל המשמרות: חסרים עוד 2. דבר לא השתנה."]);
      expect(await failed("en", { ok: false, reason: "error" })).toEqual(["An unexpected error occurred during optimization. Please try again. Nothing was changed."]);
    });
  });

  it("the roster changing during the auto-assign makes the card stale, nothing written", async () => {
    let poke: () => void = () => undefined;
    const autoAssign = async (state: ShiftState): Promise<AutoAssignResult> => {
      poke();
      const r = state.rosters[0];
      return { ok: true, assignments: r.posts.map(() => r.hours.map(() => null)) };
    };
    const { box, session } = setup({ "redo it": REDO }, plan, autoAssign);
    const c = cardOf(await session.send("redo it"));
    poke = () => {
      box.state = applyChanges(box.state, [{ kind: "set_cell", rosterId: box.state.rosters[0].id, postId: "post_tower", hourId: box.state.rosters[0].hours[1].id, userId: "u_eve" }]);
    };
    const replies = await session.decide(c.id, true);
    expect(replies[0]).toMatchObject({ type: "notice", code: "stale" });
    expect(box.state.rosters[0].assignments[1][1]).toBe("u_eve");
    expect(box.state.rosters[0].assignments[0][0]).toBe("u_noa");
  });
});
