import { applyCard, applyChanges } from "../../applyCard";
import { SUNDAY_NOON } from "../../__fixtures__/state";
import type { ShiftState } from "../../../stores/shiftStore";
import type { Card, ChatReply, Question } from "../../types";
import type { FormsDoc, PlannerAnswer, PlannerResponse } from "../contractTypes";
import { bareAnswer, createModelChatSession, type ModelChatDeps } from "../modelSession";
import { fakeEngine, recorded, roster24, roster7d, type FakeEngine, type Recorded } from "../__fixtures__/session-helpers";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

const key = (forms: FormsDoc, answers: PlannerAnswer[] = []) => JSON.stringify([forms, answers]);

/** An engine that knows the recorded sentences: text -> forms, (forms, answers) -> response. */
function engineFor(names: string[], extra: { parse?: Record<string, FormsDoc | null | Error>; plan?: (forms: FormsDoc, answers: PlannerAnswer[]) => PlannerResponse | Error | undefined } = {}): FakeEngine {
  const items: Recorded[] = names.map(recorded);
  const byText = new Map<string, FormsDoc>(items.map((r) => [r.text, r.forms]));
  const byForms = new Map<string, PlannerResponse>(items.map((r) => [key(r.forms, r.answers), r.response]));
  return fakeEngine({
    parse: (text) => (extra.parse && text in extra.parse ? extra.parse[text] : byText.get(text) ?? null),
    plan: (forms, answers) => extra.plan?.(forms, answers) ?? byForms.get(key(forms, answers)) ?? { kind: "refusal", reason: "invalid_forms", said: null },
  });
}

function setup(engine: FakeEngine, initial: ShiftState = roster7d(), language?: () => "he" | "en") {
  const box = { state: initial, writes: 0 };
  let n = 0;
  const deps: ModelChatDeps = {
    getState: () => box.state,
    setState: (update) => {
      const next = update(box.state);
      if (next !== box.state) box.writes++;
      box.state = next;
    },
    engine,
    ...(language ? { language } : {}),
    now: () => SUNDAY_NOON,
    newId: () => `id${++n}`,
  };
  return { box, session: createModelChatSession(deps) };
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
const codes = (replies: ChatReply[]) => replies.map((r) => (r.type === "notice" ? `${r.type}:${r.code}` : r.type));
const holder = (s: ShiftState, post: string, hourId: string) => {
  const r = s.rosters[0];
  return r.assignments[r.posts.findIndex((p) => p.id === post)][r.hours.findIndex((h) => h.id === hourId)];
};

const PUT_NOA = "put noa on gate sunday to thursday mornings";

describe("modelSession: a card", () => {
  it("text -> card -> Yes writes exactly the card", async () => {
    const engine = engineFor(["reply-assign-range"]);
    const { box, session } = setup(engine);
    const before = box.state;
    const replies = await session.send(PUT_NOA);
    const card = cardOf(replies);
    expect(box.writes).toBe(0);
    expect(session.waiting().card?.id).toBe(card.id);
    expect(engine.calls.parse).toHaveLength(1);
    expect(engine.calls.parse[0].fixture.waiting_card).toBeUndefined();
    expect(engine.calls.plan[0].answers).toEqual([]);

    expect(await session.decide(card.id, true)).toEqual([{ type: "notice", code: "applied", text: "Done." }]);
    expect(box.state).toEqual(applyCard(before, card));
    expect(box.writes).toBe(1);
    expect(session.waiting()).toEqual({});
  });

  it("No changes nothing", async () => {
    const { box, session } = setup(engineFor(["reply-assign-range"]));
    const card = cardOf(await session.send(PUT_NOA));
    expect(await session.decide(card.id, false)).toEqual([{ type: "notice", code: "cancelled", text: "Cancelled. Nothing was changed." }]);
    expect(box.writes).toBe(0);
    expect(session.waiting()).toEqual({});
  });

  it("a double Yes writes once", async () => {
    const { box, session } = setup(engineFor(["reply-assign-range"]));
    const card = cardOf(await session.send(PUT_NOA));
    const [a, b] = await Promise.all([session.decide(card.id, true), session.decide(card.id, true)]);
    expect(codes(a)).toEqual(["notice:applied"]);
    expect(b).toEqual([]);
    expect(box.writes).toBe(1);
  });

  it("a typed yes / no (English or Hebrew) is the card's button and never reaches the model", async () => {
    for (const [word, code] of [["yes", "applied"], ["Yes!", "applied"], ["כן", "applied"], ["no", "cancelled"], ["לא", "cancelled"]] as const) {
      const engine = engineFor(["reply-assign-range"]);
      const { box, session } = setup(engine);
      await session.send(PUT_NOA);
      expect(codes(await session.send(word))).toEqual([`notice:${code}`]);
      expect(engine.calls.parse).toHaveLength(1);
      expect(box.writes).toBe(code === "applied" ? 1 : 0);
    }
    expect(bareAnswer("yes but saturday")).toBeNull();
  });

  it("a blocked card cannot be confirmed", async () => {
    const { box, session } = setup(engineFor(["reply-blocked"]));
    const card = cardOf(await session.send("put eve on kitchen friday night"));
    expect(codes(await session.decide(card.id, true))).toEqual(["notice:not_understood", "card"]);
    expect(box.writes).toBe(0);
    expect(session.waiting().card?.id).toBe(card.id);
  });

  it("a stale card is planned again against the new roster and shown instead of written", async () => {
    const engine = engineFor(["reply-assign-range"]);
    const { box, session } = setup(engine);
    const card = cardOf(await session.send(PUT_NOA));
    // someone else edits the roster: Dawn on kitchen Saturday night
    box.state = applyChanges(box.state, [{ kind: "set_cell", rosterId: "roster-week", postId: "post_kitchen", hourId: "d6-h2", userId: "u_dawn" }]);
    const replies = await session.decide(card.id, true);
    expect(codes(replies)).toEqual(["notice:stale", "card"]);
    expect(box.writes).toBe(0);
    expect(engine.calls.parse).toHaveLength(1);
    const replan = engine.calls.plan[1];
    expect(replan.fixture.waiting_card).toBeUndefined();
    expect(replan.fixture.assignments).toContainEqual({ post: "post_kitchen", day: "saturday", shift: "22:00", person: "u_dawn" });
    expect(replan.forms).toEqual(recorded("reply-assign-range").forms);
    const fresh = cardOf(replies);
    expect(fresh.id).not.toBe(card.id);
    expect(codes(await session.decide(fresh.id, true))).toEqual(["notice:applied"]);
    expect(holder(box.state, "post_gate", "d0-h0")).toBe("u_noa");
    expect(holder(box.state, "post_kitchen", "d6-h2")).toBe("u_dawn");
  });
});

describe("modelSession: a waiting card and typed text (label guide section 9)", () => {
  async function waiting(name: string) {
    const engine = engineFor(["reply-assign-range", name]);
    const ctx = setup(engine);
    const card = cardOf(await ctx.session.send(PUT_NOA));
    const r = recorded(name);
    const replies = await ctx.session.send(r.text);
    // the model saw the waiting card's forms
    expect(engine.calls.parse[1].fixture.waiting_card).toEqual(recorded("reply-assign-range").forms);
    return { ...ctx, engine, card, replies };
  }

  it("replaced: an edit's card takes the old one's place", async () => {
    const { session, card, replies, box } = await waiting("session-wait-edit");
    expect(codes(replies)).toEqual(["card"]);
    const fresh = cardOf(replies);
    expect(fresh.id).not.toBe(card.id);
    expect(session.waiting().card?.id).toBe(fresh.id);
    expect(fresh.rows.map((r) => r.text)).toEqual([
      "Put Noa on gate: Sunday, Tuesday to Thursday and Saturday, morning",
      "Noa replaces Daniel on gate: Monday morning",
    ]);
    await session.send("yes");
    expect(holder(box.state, "post_gate", "d6-h0")).toBe("u_noa");
  });

  it("dropped: a new command's card drops the old one and says so", async () => {
    const { session, card, replies } = await waiting("session-wait-new");
    expect(codes(replies)).toEqual(["notice:dropped", "card"]);
    expect(session.waiting().card?.id).not.toBe(card.id);
    expect(session.waiting().card?.id).toBe(cardOf(replies).id);
  });

  it("kept: a question about the roster is answered and the card keeps waiting", async () => {
    const { session, card, replies } = await waiting("session-wait-query");
    expect(codes(replies)).toEqual(["answer"]);
    expect(session.waiting().card?.id).toBe(card.id);
  });

  it("still_waiting: nothing of the new command could be done; the app says the card still waits", async () => {
    const { session, card, replies } = await waiting("session-wait-still");
    expect(codes(replies)).toEqual(["notice:not_on_roster", "answer", "notice:info"]);
    expect(replies[2]).toEqual({ type: "notice", code: "info", text: "The card above is still waiting." });
    expect(session.waiting().card?.id).toBe(card.id);
  });

  it("an edit's question keeps the card; a bare yes then approves nothing", async () => {
    const { session, card, replies, box, engine } = await waiting("session-wait-edit-question");
    const q = questionOf(replies);
    expect(q.options).toEqual([]);
    expect(session.waiting()).toEqual({ card, question: q });
    expect(codes(await session.send("yes"))).toEqual(["notice:not_understood"]);
    expect(box.writes).toBe(0);
    expect(engine.calls.parse).toHaveLength(2);
    // the card's own button still works, and the question goes with it
    expect(codes(await session.decide(card.id, true))).toEqual(["notice:applied"]);
    expect(session.waiting()).toEqual({});
  });
});

describe("modelSession: questions", () => {
  it("a button re-plans the same forms with the answer, without the model, and shows a card", async () => {
    const engine = engineFor(["reply-offer-add", "reply-offer-add-answered"]);
    const { box, session } = setup(engine);
    const q = questionOf(await session.send("put ami on kitchen monday afternoon"));
    expect(session.waiting().question?.id).toBe(q.id);
    const replies = await session.choose(q.id, 0);
    expect(engine.calls.parse).toHaveLength(1);
    expect(engine.calls.plan[1].forms).toEqual(recorded("reply-offer-add").forms);
    expect(engine.calls.plan[1].answers).toEqual([{ reason: "offer_add", said: "ami", choice: { type: "create", name: "Ami" } }]);
    // the card also assigns (not only adds): it waits for Yes
    expect(box.writes).toBe(0);
    const card = cardOf(replies);
    expect(card.rows.map((r) => r.text)).toEqual(["Add person: Ami", "Put Ami on kitchen: Monday afternoon"]);
    expect(session.waiting()).toEqual({ card });
    await session.decide(card.id, true);
    expect(box.state.userShiftData[0].user.name).toBe("Ami");
  });

  it("a bare yes picks the one create choice of an offer to add", async () => {
    const engine = engineFor(["reply-offer-add", "reply-offer-add-answered"]);
    const { session } = setup(engine);
    await session.send("put ami on kitchen monday afternoon");
    expect(codes(await session.send("yes"))).toEqual(["card"]);
    expect(engine.calls.parse).toHaveLength(1);
  });

  it("a pairing button becomes one assignment per pair, planned without the model", async () => {
    const engine = engineFor(["reply-pairing"], { plan: (forms) => (forms.forms.length === 2 ? recorded("reply-replace").response : undefined) });
    const { session } = setup(engine);
    const q = questionOf(await session.send("noa and dawn on gate and kitchen tuesday afternoon"));
    await session.choose(q.id, 1);
    expect(engine.calls.parse).toHaveLength(1);
    const when = [{ days: ["tuesday"], shifts: ["afternoon"], from: null, until: null }];
    expect(engine.calls.plan[1].forms).toEqual({
      forms: [
        { form: "assign", who: [{ said: "noa" }], where: [{ said: "kitchen" }], when, except: [] },
        { form: "assign", who: [{ said: "dawn" }], where: [{ said: "gate" }], when, except: [] },
      ],
    });
  });

  it("a remove-scope button becomes the chosen form", async () => {
    const forms = { forms: [{ form: "clarify", said: "noa", why: "remove_scope", choices: ["from_roster", "from_shifts"] }] };
    const engine = engineFor([], {
      parse: { "remove noa": forms },
      plan: (f) => (JSON.stringify(f) === JSON.stringify(forms) ? { kind: "question", reason: "remove_scope", answer_mode: "choices", said: "noa", choices: [{ key: "from_roster" }, { key: "from_shifts" }] } : undefined),
    });
    const { session } = setup(engine);
    const q = questionOf(await session.send("remove noa"));
    await session.choose(q.id, 1);
    expect(engine.calls.plan[1].forms).toEqual({ forms: [{ form: "unassign", who: [{ said: "noa" }], where: [], when: [], except: [] }] });
  });

  it("a person-or-post button reads the sentence again with the answer in it", async () => {
    const forms = { forms: [{ form: "clarify", said: "noa", why: "person_or_post", choices: ["person", "post"] }] };
    const engine = engineFor([], {
      parse: { "remove noa": forms },
      plan: () => ({ kind: "question", reason: "person_or_post", answer_mode: "choices", said: "noa", choices: [{ key: "person" }, { key: "post" }] }),
    });
    const { session } = setup(engine);
    const q = questionOf(await session.send("remove noa"));
    await session.choose(q.id, 0);
    expect(engine.calls.parse.map((c) => c.text)).toEqual(["remove noa", "remove noa (noa is a person)"]);
  });

  it("a typed reply to a free-text create-or-reuse question is a text answer", async () => {
    const forms = { forms: [{ form: "ensure_person", name: { said: "אבי" }, store_as: "אבי" }] };
    const engine = engineFor([], {
      parse: { "add אבי": forms },
      plan: (_f, answers) => (answers.length ? recorded("reply-replace").response : { kind: "question", reason: "create_or_reuse", answer_mode: "free_text", said: "אבי", choices: [] }),
    });
    const { session } = setup(engine);
    const q = questionOf(await session.send("add אבי"));
    expect(q.options).toEqual([]);
    expect(codes(await session.send("Emmanuel"))).toEqual(["card"]);
    expect(engine.calls.parse).toHaveLength(1);
    expect(engine.calls.plan[1].answers).toEqual([{ reason: "create_or_reuse", said: "אבי", choice: { type: "text", text: "Emmanuel" } }]);
  });

  it("typed text with another question waiting is a new command, and the question is dropped", async () => {
    const engine = engineFor(["reply-offer-add", "reply-replace"]);
    const { session } = setup(engine);
    await session.send("put ami on kitchen monday afternoon");
    expect(codes(await session.send("put eve on gate monday morning"))).toEqual(["card"]);
    expect(session.waiting().question).toBeUndefined();
  });

  it("a question left by a new command re-plans without the dropped card", async () => {
    const offer = recorded("reply-offer-add");
    const withAbout: FormsDoc = { ...offer.forms, about_card: "new" };
    const engine = engineFor(["reply-assign-range"], {
      parse: { [offer.text]: withAbout },
      plan: (forms, answers) => {
        if (forms.about_card === "new") return { ...(offer.response as object), waiting_card: "dropped", tied_to: "new" } as PlannerResponse;
        if (answers.length) return recorded("reply-offer-add-answered").response;
        return undefined;
      },
    });
    const { session } = setup(engine);
    await session.send(PUT_NOA);
    const replies = await session.send(offer.text);
    expect(codes(replies)).toEqual(["notice:dropped", "question"]);
    expect(session.waiting().card).toBeUndefined();
    await session.choose(questionOf(replies).id, 0);
    const replan = engine.calls.plan[2];
    expect(replan.fixture.waiting_card).toBeUndefined();
    expect(replan.forms).toEqual(offer.forms);
  });
});

describe("modelSession: a tapped answer applies a safe card directly", () => {
  const ADD: FormsDoc = { forms: [{ form: "add", name: { said: "hamutal" } }] };
  const ASK: PlannerResponse = { kind: "question", reason: "person_or_post", answer_mode: "choices", said: "hamutal", choices: [{ key: "person" }, { key: "post" }] } as PlannerResponse;
  const cardResponse = (changes: unknown[], extra: Record<string, unknown> = {}) =>
    ({ kind: "card", changes, notes: [], not_done: [], blocked: [], confirmable: true, answers: [], ...extra }) as unknown as PlannerResponse;
  const ADD_PERSON = cardResponse([{ op: "add_person", key: "new:Hamutal", name: "Hamutal" }]);

  /** "add hamutal" -> the planner asks person or post -> the answer gives `answered`. */
  const engineAnswering = (answered: PlannerResponse) =>
    engineFor([], { parse: { "add hamutal": ADD }, plan: (forms, answers) => (JSON.stringify(forms) === JSON.stringify(ADD) ? (answers.length ? answered : ASK) : undefined) });

  it("a button answer whose card only adds a person: applied at once, the notice names it", async () => {
    const engine = engineAnswering(ADD_PERSON);
    const { box, session } = setup(engine);
    const q = questionOf(await session.send("add hamutal"));
    const replies = await session.choose(q.id, 0);
    expect(engine.calls.plan[1].answers).toEqual([{ reason: "person_or_post", said: "hamutal", choice: { type: "key", key: "person" } }]);
    expect(replies).toEqual([{ type: "notice", code: "applied", text: "Done: Add person: Hamutal" }]);
    expect(box.writes).toBe(1);
    expect(box.state.userShiftData[0].user.name).toBe("Hamutal");
    expect(session.waiting()).toEqual({});
  });

  it("names it in Hebrew", async () => {
    const engine = engineAnswering(cardResponse([{ op: "add_person", key: "new:חמוטל", name: "חמוטל" }]));
    const { box, session } = setup(engine, roster7d(), () => "he");
    const q = questionOf(await session.send("add hamutal"));
    expect(await session.choose(q.id, 0)).toEqual([{ type: "notice", code: "applied", text: "בוצע: הוספת איש צוות: חמוטל" }]);
    expect(box.state.userShiftData[0].user.name).toBe("חמוטל");
  });

  it("a card with several add rows joins their texts", async () => {
    const engine = engineAnswering(cardResponse([{ op: "add_person", key: "new:Hamutal", name: "Hamutal" }, { op: "add_post", key: "new:Parking", name: "Parking" }]));
    const { box, session } = setup(engine);
    const q = questionOf(await session.send("add hamutal"));
    expect(await session.choose(q.id, 0)).toEqual([{ type: "notice", code: "applied", text: "Done: Add person: Hamutal; Add post: Parking" }]);
    expect(box.writes).toBe(1);
  });

  it("a button answer whose card removes: the card is shown and waits for Yes", async () => {
    const { box, session } = setup(engineAnswering(recorded("reply-remove-person").response));
    const q = questionOf(await session.send("add hamutal"));
    const replies = await session.choose(q.id, 0);
    expect(codes(replies)).toEqual(["card"]);
    expect(box.writes).toBe(0);
    expect(session.waiting().card?.id).toBe(cardOf(replies).id);
  });

  it("a button answer whose card also assigns or carries availability: the card is shown", async () => {
    for (const name of ["reply-offer-add-answered", "reply-add-post-carry"]) {
      const { box, session } = setup(engineAnswering(recorded(name).response));
      const q = questionOf(await session.send("add hamutal"));
      expect(codes(await session.choose(q.id, 0))).toEqual(["card"]);
      expect(box.writes).toBe(0);
    }
  });

  it("a button answer whose card has a blocked row: the card is shown", async () => {
    const { box, session } = setup(engineAnswering(cardResponse([{ op: "add_person", key: "new:Hamutal", name: "Hamutal" }], { confirmable: false })));
    const q = questionOf(await session.send("add hamutal"));
    const replies = await session.choose(q.id, 0);
    expect(codes(replies)).toEqual(["card"]);
    expect(cardOf(replies).rows[0].blocked).toBeTruthy();
    expect(box.writes).toBe(0);
  });

  it("a button answer whose card runs the auto-assign: the card is shown", async () => {
    const { box, session } = setup(engineAnswering(cardResponse([{ op: "fill_roster" }])));
    const q = questionOf(await session.send("add hamutal"));
    expect(codes(await session.choose(q.id, 0))).toEqual(["card"]);
    expect(box.writes).toBe(0);
  });

  it("a typed reply to a question: the card is shown", async () => {
    const forms = { forms: [{ form: "ensure_person", name: { said: "hamutal" }, store_as: "Hamutal" }] };
    const engine = engineFor([], {
      parse: { "add hamutal": forms },
      plan: (_f, answers) => (answers.length ? ADD_PERSON : { kind: "question", reason: "create_or_reuse", answer_mode: "free_text", said: "hamutal", choices: [] }),
    });
    const { box, session } = setup(engine);
    await session.send("add hamutal");
    expect(codes(await session.send("Hamutal"))).toEqual(["card"]);
    expect(box.writes).toBe(0);
  });

  it("a typed bare yes picking the question's option: the card is shown", async () => {
    const engine = engineFor([], {
      parse: { "add hamutal": ADD },
      plan: (_f, answers) => (answers.length ? ADD_PERSON : ({ kind: "question", reason: "offer_add", answer_mode: "choices", choices: [{ create: "Hamutal" }], said: "hamutal" } as PlannerResponse)),
    });
    const { box, session } = setup(engine);
    await session.send("add hamutal");
    expect(codes(await session.send("yes"))).toEqual(["card"]);
    expect(box.writes).toBe(0);
  });

  it("a typed command with no question: the card is shown", async () => {
    const { box, session } = setup(engineFor([], { parse: { "add hamutal": ADD }, plan: () => ADD_PERSON }));
    expect(codes(await session.send("add hamutal"))).toEqual(["card"]);
    expect(box.writes).toBe(0);
  });

  it("another card waiting before the question: the new card is shown", async () => {
    const engine = engineFor(["reply-assign-range"], { parse: { "add hamutal": ADD }, plan: (forms, answers) => (forms.forms[0] && (forms.forms[0] as { form?: string }).form === "add" ? (answers.length ? ({ ...(ADD_PERSON as object), waiting_card: "replaced" } as PlannerResponse) : { ...(ASK as object), waiting_card: "kept" } as PlannerResponse) : undefined) });
    const { box, session } = setup(engine);
    const first = cardOf(await session.send(PUT_NOA));
    const q = questionOf(await session.send("add hamutal"));
    expect(session.waiting().card?.id).toBe(first.id);
    // the answer's card takes the waiting one's place, and waits for Yes
    const replies = await session.choose(q.id, 0);
    expect(codes(replies)).toEqual(["card"]);
    expect(session.waiting().card?.id).toBe(cardOf(replies).id);
    expect(box.writes).toBe(0);
  });

  it("the roster changes during the direct apply: the same as Yes on a stale card", async () => {
    /** A session whose next write lands after another edit made the card stale. */
    const racing = (engine: FakeEngine) => {
      const s = setup(engine);
      const r = s.box.state.rosters[0];
      let raced = false;
      const deps = {
        getState: () => s.box.state,
        setState: (update: (prev: ShiftState) => ShiftState) => {
          if (!raced) {
            raced = true;
            s.box.state = applyChanges(s.box.state, [{ kind: "set_cell", rosterId: r.id, postId: r.posts[0].id, hourId: r.hours[3].id, userId: s.box.state.userShiftData[0].user.id }]);
          }
          const next = update(s.box.state);
          if (next !== s.box.state) s.box.writes++;
          s.box.state = next;
        },
      };
      let n = 0;
      const session = createModelChatSession({ ...deps, engine, now: () => SUNDAY_NOON, newId: () => `id${++n}` });
      return { box: s.box, session };
    };
    const shape = (replies: ChatReply[]) => replies.map((x) => (x.type === "card" ? { card: x.card.rows.map((row) => row.text) } : x));

    const tapped = racing(engineAnswering(ADD_PERSON));
    const q = questionOf(await tapped.session.send("add hamutal"));
    const direct = await tapped.session.choose(q.id, 0);
    expect(codes(direct)).toEqual(["notice:stale", "card"]);
    expect(tapped.box.writes).toBe(0);
    expect(tapped.session.waiting().card).toBeDefined();

    // the same card from a typed command, whose Yes meets the same race
    const typed = racing(engineFor([], { parse: { "add hamutal": ADD }, plan: () => ADD_PERSON }));
    const card = cardOf(await typed.session.send("add hamutal"));
    const yes = await typed.session.decide(card.id, true);
    expect(shape(direct)).toEqual(shape(yes));
  });
});

describe("modelSession: failures", () => {
  it("engine not ready: a loading notice, no model call", async () => {
    const engine = engineFor(["reply-assign-range"]);
    engine.setStatus({ phase: "downloading", loadedBytes: 1, totalBytes: 10 });
    const { session } = setup(engine);
    expect(await session.send(PUT_NOA)).toEqual([{ type: "notice", code: "info", text: expect.stringContaining("still loading") }]);
    expect(engine.calls.parse).toHaveLength(0);
  });

  it("the model's output is not forms: didn't understand", async () => {
    const engine = engineFor([], { parse: { gibberish: null } });
    const { session } = setup(engine);
    expect(await session.send("gibberish")).toEqual([{ type: "notice", code: "not_understood", text: "I didn't understand that." }]);
    expect(engine.calls.plan).toHaveLength(0);
  });

  it("model or planner errors are notices, and a waiting card keeps waiting", async () => {
    const engine = engineFor(["reply-assign-range"], { parse: { boom: new Error("wasm crashed") }, plan: (f) => (JSON.stringify(f).includes("kaboom") ? new Error("planner crashed") : undefined) });
    const { session } = setup(engine);
    const card = cardOf(await session.send(PUT_NOA));
    expect(codes(await session.send("boom"))).toEqual(["notice:info", "notice:info"]);
    expect(session.waiting().card?.id).toBe(card.id);
    // a planner failure on a re-plan
    const fresh = setup(engineFor([], { parse: { x: { forms: ["kaboom"] } }, plan: () => new Error("planner crashed") }));
    expect(codes(await fresh.session.send("x"))).toEqual(["notice:info"]);
  });

  it("a response naming a cell the roster does not have is a notice, not a card", async () => {
    const engine = engineFor([], {
      parse: { odd: { forms: [] } },
      plan: () => ({ kind: "card", changes: [{ op: "set_cell", post: "post_gate", day: "monday", shift: "07:00", person: "u_noa" }], notes: [], not_done: [], blocked: [], confirmable: true, answers: [] }),
    });
    const { session } = setup(engine);
    expect(codes(await session.send("odd"))).toEqual(["notice:info"]);
    expect(session.waiting()).toEqual({});
  });
});

describe("modelSession: a typed reply finishes the sentence that asked", () => {
  const ASSIGN = { forms: [{ form: "assign", who: [{ said: "noa" }], where: [{ said: "gate" }], when: [], except: [] }] };
  const DONE_FORMS = { forms: [{ form: "assign", who: [{ said: "noa" }], where: [{ said: "gate" }], when: [{ days: ["monday"], shifts: ["morning"], from: null, until: null }], except: [] }] };
  const ask = (reason: string): PlannerResponse => ({ kind: "question", reason, answer_mode: "free_text", said: "put noa on gate", choices: [] });
  const tag = (forms: FormsDoc) => JSON.stringify(forms);

  function joinEngine(parse: Record<string, FormsDoc>, plan: (forms: FormsDoc) => PlannerResponse | undefined) {
    return engineFor(["reply-assign-range"], { parse, plan });
  }

  it("the joined sentence reaches the model; the replies never show it", async () => {
    const engine = joinEngine({ "put noa on gate": ASSIGN, "put noa on gate, monday morning": DONE_FORMS }, (f) =>
      tag(f) === tag(ASSIGN) ? ask("which_day_and_shift") : tag(f) === tag(DONE_FORMS) ? recorded("reply-replace").response : undefined,
    );
    const { session } = setup(engine);
    const q = questionOf(await session.send("put noa on gate"));
    expect(q.options).toEqual([]);
    const replies = await session.send("monday morning");
    expect(engine.calls.parse.map((c) => c.text)).toEqual(["put noa on gate", "put noa on gate, monday morning"]);
    expect(codes(replies)).toEqual(["card"]);
    // the joined sentence is internal (kept as the card's source text); nothing shown contains it
    const shown = replies.flatMap((r) => (r.type === "card" ? r.card.rows.flatMap((row) => [row.text, row.note ?? ""]) : r.type === "question" ? [r.question.text] : [r.text]));
    expect(shown.join("\n")).not.toContain("put noa on gate, monday morning");
    expect(engine.calls.parse[1].fixture.waiting_card).toBeUndefined();
  });

  it("a second typed-answer question joins onto the joined sentence", async () => {
    const SECOND = { forms: [{ form: "assign", who: [{ said: "noa" }], where: [{ said: "gate" }], when: [{ days: ["monday"], shifts: "all", from: "07:00", until: null }], except: [] }] };
    const engine = joinEngine({ "put noa on gate": ASSIGN, "put noa on gate, monday at 7": SECOND, "put noa on gate, monday at 7, morning": DONE_FORMS }, (f) =>
      tag(f) === tag(ASSIGN) ? ask("which_day_and_shift") : tag(f) === tag(SECOND) ? ask("no_shift_matches") : tag(f) === tag(DONE_FORMS) ? recorded("reply-replace").response : undefined,
    );
    const { session } = setup(engine);
    await session.send("put noa on gate");
    expect(codes(await session.send("monday at 7"))).toEqual(["question"]);
    expect(codes(await session.send("morning"))).toEqual(["card"]);
    expect(engine.calls.parse.map((c) => c.text)).toEqual(["put noa on gate", "put noa on gate, monday at 7", "put noa on gate, monday at 7, morning"]);
  });

  it("the joined sentence is read against the card that waited for the original one; its drop is not said twice", async () => {
    const NEW = { ...ASSIGN, about_card: "new" as const };
    const NEW_DONE = { ...DONE_FORMS, about_card: "new" as const };
    const engine = joinEngine({ "put noa on gate": NEW, "put noa on gate, monday morning": NEW_DONE }, (f) =>
      tag(f) === tag(NEW)
        ? { ...ask("which_day_and_shift"), waiting_card: "dropped", tied_to: "new" }
        : tag(f) === tag(NEW_DONE)
          ? ({ ...(recorded("reply-replace").response as object), waiting_card: "dropped" } as PlannerResponse)
          : undefined,
    );
    const { session } = setup(engine);
    await session.send(PUT_NOA);
    expect(codes(await session.send("put noa on gate"))).toEqual(["notice:dropped", "question"]);
    expect(session.waiting().card).toBeUndefined();
    expect(codes(await session.send("monday morning"))).toEqual(["card"]);
    expect(engine.calls.parse[2].fixture.waiting_card).toEqual(recorded("reply-assign-range").forms);
  });

  it("an edit's typed-answer question keeps the card and joins the reply to the edit", async () => {
    const engine = engineFor(["reply-assign-range", "session-wait-edit-question"]);
    const { session, box } = setup(engine);
    const card = cardOf(await session.send(PUT_NOA));
    await session.send("yes but change it");
    await session.send("make it saturday");
    expect(engine.calls.parse[2].text).toBe("yes but change it, make it saturday");
    expect(engine.calls.parse[2].fixture.waiting_card).toEqual(recorded("reply-assign-range").forms);
    expect(session.waiting().card?.id).toBe(card.id);
    expect(box.writes).toBe(0);
  });

  it("create_or_reuse still answers the planner, without the model", async () => {
    const forms = { forms: [{ form: "ensure_person", name: { said: "אבי" }, store_as: "אבי" }] };
    const engine = engineFor([], {
      parse: { "add אבי": forms },
      plan: (_f, answers) => (answers.length ? recorded("reply-replace").response : { kind: "question", reason: "create_or_reuse", answer_mode: "free_text", said: "אבי", choices: [] }),
    });
    const { session } = setup(engine);
    await session.send("add אבי");
    await session.send("Emmanuel");
    expect(engine.calls.parse.map((c) => c.text)).toEqual(["add אבי"]);
  });
});

describe("modelSession: which day and shift on a small roster", () => {
  const ASSIGN = { forms: [{ form: "assign", who: [{ said: "noa" }], where: [{ said: "gate" }], when: [], except: [] }] };
  const ask: PlannerResponse = { kind: "question", reason: "which_day_and_shift", answer_mode: "free_text", said: "put noa on gate", choices: [] };

  it("at most four slots: one button per slot; a button re-reads the joined sentence", async () => {
    const engine = engineFor([], { parse: { "put noa on gate": ASSIGN, "put noa on gate, night": ASSIGN }, plan: () => ask });
    const { session } = setup(engine, roster24());
    const q = questionOf(await session.send("put noa on gate"));
    expect(q.options.map((o) => o.label)).toEqual(["morning", "afternoon", "night"]);
    await session.choose(q.id, 2);
    expect(engine.calls.parse.map((c) => c.text)).toEqual(["put noa on gate", "put noa on gate, night"]);
  });

  it("a shift without a word label is its start time", async () => {
    const state = roster24();
    const roster = state.rosters[0];
    roster.hours = [{ id: "h1", value: "07:00" }, { id: "h2", value: "09:00" }, { id: "h3", value: "11:00" }, { id: "h4", value: "19:00" }];
    roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
    state.userShiftData = state.userShiftData.map((u) => ({ ...u, constraints: [] }));
    const engine = engineFor([], { parse: { "put noa on gate": ASSIGN }, plan: () => ask });
    const { session } = setup(engine, state);
    const q = questionOf(await session.send("put noa on gate"));
    expect(q.options).toHaveLength(4);
    expect(q.options.map((o) => o.label)).toContain("09:00");
  });

  it("more than four slots: a typed answer", async () => {
    const engine = engineFor([], { parse: { "put noa on gate": ASSIGN }, plan: () => ask });
    const { session } = setup(engine);
    expect(questionOf(await session.send("put noa on gate")).options).toEqual([]);
  });
});

describe("modelSession: the app's language", () => {
  it("is read at reply time: a switch applies to the next reply", async () => {
    let lang: "he" | "en" = "he";
    const engine = engineFor(["reply-assign-range"]);
    const { session } = setup(engine, roster7d(), () => lang);
    const card = cardOf(await session.send(PUT_NOA));
    expect(card.rows.map((r) => r.text)).toEqual(["שיבוץ: Noa ← gate, ראשון ושלישי עד חמישי, בוקר", "החלפה בעמדה gate: Noa במקום Daniel, שני, בוקר"]);
    lang = "en";
    expect(await session.send("gibberish")).toEqual([
      { type: "notice", code: "not_understood", text: "I didn't understand that." },
      { type: "notice", code: "info", text: "The card above is still waiting." },
    ]);
    lang = "he";
    expect(await session.decide(card.id, true)).toEqual([{ type: "notice", code: "applied", text: "בוצע." }]);
    engine.setStatus({ phase: "starting" });
    expect(await session.send(PUT_NOA)).toEqual([{ type: "notice", code: "info", text: "המודל עדיין נטען. אפשר לנסות שוב עוד רגע." }]);
  });

  it("is English when the app gives none", async () => {
    const { session } = setup(engineFor(["reply-assign-range"]));
    expect(cardOf(await session.send(PUT_NOA)).rows[0].text).toBe("Put Noa on gate: Sunday and Tuesday to Thursday, morning");
  });
});
