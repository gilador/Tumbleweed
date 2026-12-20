import { SUNDAY_NOON, seedState24, seedState7d } from "../__fixtures__/state";
import * as applyCardModule from "../applyCard";
import { applyChanges } from "../applyCard";
import { createChatGraph } from "../graph";
import { createChatSession, rulesParser, type ChatDeps, type ChatReply, type Parser } from "../index";
import type { ShiftState } from "../../stores/shiftStore";
import type { Card, Question } from "../types";
import { computeLevels } from "../../service/shiftLevels";
import { generateDynamicHours, generateWeeklyDynamicHours, getDefaultConstraints } from "../../service/shiftManagerUtils";

jest.spyOn(console, "log").mockImplementation(() => {});

/** deps over a local state variable; `writes` counts setState calls that changed the state. */
function setup(initial: ShiftState = seedState7d(), parser: Parser = rulesParser) {
  const box = { state: initial, writes: 0 };
  let n = 0;
  const deps: ChatDeps = {
    getState: () => box.state,
    setState: (update) => {
      const next = update(box.state);
      if (next !== box.state) box.writes++;
      box.state = next;
    },
    parser,
    now: () => SUNDAY_NOON,
    newId: () => `id${++n}`,
  };
  return { box, deps, session: createChatSession(deps) };
}

/** Who holds `post` on `dayIndex` at `time` in the active roster. */
function holder(state: ShiftState, post: string, dayIndex: number, time: string): string | null {
  const roster = state.rosters[0];
  const perDay = roster.hours.length / 7;
  const p = roster.posts.findIndex((x) => x.value === post);
  const h = roster.hours.findIndex((x, i) => Math.floor(i / perDay) === dayIndex && x.value.endsWith(`·${time}`));
  return roster.assignments[p][h];
}

const cardOf = (r: ChatReply | undefined): Card => {
  if (r?.type !== "card") throw new Error(`expected a card, got ${JSON.stringify(r)}`);
  return r.card;
};
const questionOf = (r: ChatReply | undefined): Question => {
  if (r?.type !== "question") throw new Error(`expected a question, got ${JSON.stringify(r)}`);
  return r.question;
};

const DONE: ChatReply = { type: "notice", code: "applied", text: "Done." };
const CANCELLED: ChatReply = { type: "notice", code: "cancelled", text: "Cancelled. Nothing was changed." };
const PUT_NOA = "put Noa on gate sunday morning";

describe("ChatSession: a waiting card", () => {
  it("pauses before apply: nothing is written until Yes", async () => {
    const { box, session } = setup();
    const before = box.state;
    const [reply] = await session.send(PUT_NOA);
    const card = cardOf(reply);
    expect(card.rows.map((r) => r.text)).toEqual(["Noa → gate, Sunday morning"]);
    expect(box.state).toBe(before);
    expect(session.waiting().card?.id).toBe(card.id);

    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
    expect(session.waiting()).toEqual({});
  });

  it("the graph itself stops before the apply node and resumes after the decision is recorded", async () => {
    const { box, deps } = setup();
    const graph = createChatGraph(deps);
    const config = { configurable: { thread_id: "t" } };
    await graph.invoke({ input: { kind: "text", text: PUT_NOA }, replies: null }, config);
    const paused = await graph.getState(config);
    expect(paused.next).toEqual(["apply"]);
    expect(paused.values.card).toBeTruthy();
    expect(holder(box.state, "gate", 0, "06:00")).toBeNull();

    await graph.updateState(config, { decision: "yes", replies: null });
    const done = await graph.invoke(null, config);
    expect(done.replies).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
    expect((await graph.getState(config)).next).toEqual([]);
  });

  it("a second Yes for the same card writes nothing and returns nothing", async () => {
    const { box, session } = setup();
    const card = cardOf((await session.send(PUT_NOA))[0]);
    const [first, second] = await Promise.all([session.decide(card.id, true), session.decide(card.id, true)]);
    expect(first).toEqual([DONE]);
    expect(second).toEqual([]);
    const after = box.state;
    expect(await session.decide(card.id, true)).toEqual([]);
    expect(box.state).toBe(after);
    expect(box.writes).toBe(1);
  });

  it("a typed yes applies the card", async () => {
    const { box, session } = setup();
    await session.send(PUT_NOA);
    expect(await session.send("yes")).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
  });

  it("No (button or typed) cancels and writes nothing", async () => {
    const { box, session } = setup();
    const before = box.state;
    const card = cardOf((await session.send(PUT_NOA))[0]);
    expect(await session.decide(card.id, false)).toEqual([CANCELLED]);
    expect(session.waiting()).toEqual({});

    await session.send(PUT_NOA);
    expect(await session.send("no")).toEqual([CANCELLED]);
    expect(box.state).toBe(before);
    expect(box.writes).toBe(0);
  });

  it("an edit discards the old card and returns a new one, writing nothing", async () => {
    const { box, session } = setup();
    const before = box.state;
    const old = cardOf((await session.send(PUT_NOA))[0]);
    const replies = await session.send("yes but saturday");
    expect(replies).toHaveLength(1);
    const card = cardOf(replies[0]);
    expect(card.id).not.toBe(old.id);
    expect(card.rows.map((r) => r.text)).toEqual(["Noa → gate, Saturday morning"]);
    expect(box.state).toBe(before);
    expect(session.waiting().card?.id).toBe(card.id);
    expect(await session.decide(old.id, true)).toEqual([]);
    expect(box.state).toBe(before);
  });

  it("'yes and also add Ben' applies the card, then asks about Ben in the same reply list", async () => {
    const { box, session } = setup();
    await session.send(PUT_NOA);
    const replies = await session.send("yes and also add Ben");
    expect(replies[0]).toEqual(DONE);
    const q = questionOf(replies[1]);
    expect(q.text).toBe("Is Ben a person or a post?");
    expect(replies).toHaveLength(2);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
    expect(session.waiting()).toEqual({ question: q });
  });

  it("'no, and also add Ben' cancels the card, then asks about Ben", async () => {
    const { box, session } = setup();
    const before = box.state;
    await session.send(PUT_NOA);
    const replies = await session.send("no, and also add Ben");
    expect(replies[0]).toEqual(CANCELLED);
    expect(questionOf(replies[1]).text).toBe("Is Ben a person or a post?");
    expect(replies).toHaveLength(2);
    expect(box.state).toBe(before);
  });

  it("an edit that needs a question keeps the old card waiting", async () => {
    const { box, session } = setup();
    const before = box.state;
    const old = cardOf((await session.send(PUT_NOA))[0]);
    const [reply] = await session.send("yes but change it");
    expect(reply.type).toBe("question");
    expect(session.waiting().card).toEqual(old);
    expect(box.state).toBe(before);
    expect(await session.decide(old.id, true)).toEqual([DONE]);
  });

  it("a bare yes while a card and a yes/no-less question wait does nothing to the card", async () => {
    const { box, session } = setup();
    const before = box.state;
    const card = cardOf((await session.send(PUT_NOA))[0]);
    const q = questionOf((await session.send("yes but change it"))[0]);
    expect(q.yes).toBeUndefined();
    const ANSWER_FIRST: ChatReply = { type: "notice", code: "not_understood", text: "Answer the question above, or use the card's Yes or No." };
    expect(await session.send("yes")).toEqual([ANSWER_FIRST]);
    expect(await session.send("no")).toEqual([ANSWER_FIRST]);
    expect(box.state).toBe(before);
    expect(session.waiting()).toEqual({ card, question: q });
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
  });

  it("text that is not understood keeps the waiting card", async () => {
    const { box, session } = setup();
    const card = cardOf((await session.send(PUT_NOA))[0]);
    const replies = await session.send("blah blah");
    expect(replies).toEqual([
      expect.objectContaining({ type: "notice", code: "not_understood" }),
      { type: "notice", code: "info", text: "The card above is still waiting." },
    ]);
    expect(session.waiting()).toEqual({ card });
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
  });

  it("'yes and also <query>' answers on the roster after the card is applied", async () => {
    const { session } = setup();
    await session.send(PUT_NOA);
    expect(await session.send("yes and also who is on gate sunday")).toEqual([DONE, { type: "answer", text: "Sunday morning: Noa" }]);
  });

  it("an unexpected error during Yes leaves the store and the card as they were, and Yes works again", async () => {
    const { box, session } = setup();
    const before = box.state;
    const card = cardOf((await session.send(PUT_NOA))[0]);
    const spy = jest.spyOn(applyCardModule, "applyCard").mockImplementationOnce(() => {
      throw new Error("boom");
    });
    await expect(session.decide(card.id, true)).rejects.toThrow("boom");
    spy.mockRestore();
    expect(box.state).toBe(before);
    expect(session.waiting()).toEqual({ card });
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
  });

  it("an unexpected error on a typed yes: the card still waits and a typed yes works again", async () => {
    const { box, session } = setup();
    const card = cardOf((await session.send(PUT_NOA))[0]);
    const spy = jest.spyOn(applyCardModule, "applyCard").mockImplementationOnce(() => {
      throw new Error("boom");
    });
    await expect(session.send("yes")).rejects.toThrow("boom");
    spy.mockRestore();
    expect(session.waiting()).toEqual({ card });
    expect(await session.send("yes")).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
  });

  it("a card the writer rejects (InvalidChangeError) is handled like a stale card: rebuilt and proposed again", async () => {
    const { box, session } = setup();
    const before = box.state;
    const card = cardOf((await session.send(PUT_NOA))[0]);
    const spy = jest.spyOn(applyCardModule, "applyCard").mockImplementationOnce(() => {
      throw new applyCardModule.InvalidChangeError("No post post_gate in roster roster-week");
    });
    const replies = await session.decide(card.id, true);
    spy.mockRestore();
    expect(replies[0]).toEqual({ type: "notice", code: "stale", text: "The roster changed. Here is the updated card." });
    const fresh = cardOf(replies[1]);
    expect(replies).toHaveLength(2);
    expect(fresh.id).not.toBe(card.id);
    expect(box.state).toBe(before);
    expect(session.waiting()).toEqual({ card: fresh });
    expect(await session.decide(card.id, true)).toEqual([]);
    expect(await session.decide(fresh.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
  });

  it("a rejected card never stays live: a typed yes gets the rebuilt card, not the old one", async () => {
    const { session } = setup();
    const card = cardOf((await session.send(PUT_NOA))[0]);
    const spy = jest.spyOn(applyCardModule, "applyCard").mockImplementation(() => {
      throw new applyCardModule.InvalidChangeError("rejected");
    });
    const replies = await session.send("yes");
    spy.mockRestore();
    expect(replies[0]).toMatchObject({ type: "notice", code: "stale" });
    expect(session.waiting().card?.id).not.toBe(card.id);
  });

  it("a query while a card waits is answered and the card stays", async () => {
    const { box, session } = setup(seedState7d({ assign: [["Daniel", "gate", 1, "06:00"]] }));
    const before = box.state;
    const card = cardOf((await session.send(PUT_NOA))[0]);
    expect(await session.send("who is on the gate monday")).toEqual([{ type: "answer", text: "Monday morning: Daniel" }]);
    expect(session.waiting().card).toEqual(card);
    expect(box.state).toBe(before);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
  });

  it("an unrelated command drops the card, says so, and handles the new command", async () => {
    const { box, session } = setup();
    const before = box.state;
    const old = cardOf((await session.send(PUT_NOA))[0]);
    const replies = await session.send("put Daniel on tower monday morning");
    expect(replies[0]).toEqual({ type: "notice", code: "dropped", text: "Dropped the previous card." });
    const card = cardOf(replies[1]);
    expect(card.rows.map((r) => r.text)).toEqual(["Daniel → tower, Monday morning"]);
    expect(replies).toHaveLength(2);
    expect(session.waiting().card?.id).toBe(card.id);
    expect(await session.decide(old.id, true)).toEqual([]);
    expect(box.state).toBe(before);
  });

  it("a stale card is not applied: it is rebuilt from its operations and proposed again", async () => {
    const { box, session } = setup();
    const old = cardOf((await session.send(PUT_NOA))[0]);
    const roster = box.state.rosters[0];
    // someone edits the grid by hand while the card waits
    const perDay = roster.hours.length / 7;
    const h = roster.hours.findIndex((x, i) => Math.floor(i / perDay) === 1 && x.value.endsWith("·06:00"));
    box.state = applyChanges(box.state, [{ kind: "set_cell", rosterId: roster.id, postId: "post_tower", hourId: roster.hours[h].id, userId: "u_daniel" }]);
    const edited = box.state;

    const replies = await session.decide(old.id, true);
    expect(replies[0]).toEqual({ type: "notice", code: "stale", text: "The roster changed. Here is the updated card." });
    const fresh = cardOf(replies[1]);
    expect(replies).toHaveLength(2);
    expect(fresh.id).not.toBe(old.id);
    expect(fresh.sourceText).toBe(PUT_NOA);
    expect(fresh.fingerprint).not.toBe(old.fingerprint);
    expect(box.state).toBe(edited);
    expect(session.waiting().card?.id).toBe(fresh.id);

    expect(await session.decide(fresh.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
    expect(holder(box.state, "tower", 1, "06:00")).toBe("u_daniel");
  });

  const withRoster = (state: ShiftState, edit: Partial<ShiftState["rosters"][number]>): ShiftState => ({
    ...state,
    rosters: state.rosters.map((r) => (r.id === state.activeRosterId ? { ...r, ...edit } : r)),
  });
  it.each<[string, (s: ShiftState) => ShiftState]>([
    ["the roster's start date", (s) => withRoster(s, { startDate: "2026-12-07" })],
    ["the roster's schedule mode", (s) => withRoster(s, { scheduleMode: "24h" })],
    ["the roster's start time", (s) => withRoster(s, { startTime: "07:00" })],
    ["the roster's end time", (s) => withRoster(s, { endTime: "07:00" })],
    ["the selected shift count", (s) => ({ ...s, selectedShiftCount: 4 })],
    ["the optimisation signature", (s) => ({ ...s, optimizationSignature: "optimised" })],
  ])("a change to %s makes a waiting card stale", async (_, edit) => {
    const { box, session } = setup();
    const card = cardOf((await session.send(PUT_NOA))[0]);
    box.state = edit(box.state);
    const edited = box.state;
    const replies = await session.decide(card.id, true);
    expect(replies[0]).toEqual({ type: "notice", code: "stale", text: "The roster changed. Here is the updated card." });
    expect(box.state).toBe(edited);
  });

  const handEdit = (box: { state: ShiftState }) => {
    const roster = box.state.rosters[0];
    const perDay = roster.hours.length / 7;
    const h = roster.hours.findIndex((x, i) => Math.floor(i / perDay) === 1 && x.value.endsWith("·06:00"));
    box.state = applyChanges(box.state, [{ kind: "set_cell", rosterId: roster.id, postId: "post_tower", hourId: roster.hours[h].id, userId: "u_daniel" }]);
  };
  const STALE: ChatReply = { type: "notice", code: "stale", text: "The roster changed. Here is the updated card." };

  it("a stale edited card is rebuilt from its operations, keeping the edit", async () => {
    const { box, session } = setup();
    await session.send("put Noa on gate friday morning");
    const edited = cardOf((await session.send("yes but saturday"))[0]);
    expect(edited.rows.map((r) => r.text)).toEqual(["Noa → gate, Saturday morning"]);
    handEdit(box);
    const replies = await session.decide(edited.id, true);
    expect(replies[0]).toEqual(STALE);
    const fresh = cardOf(replies[1]);
    expect(fresh.rows.map((r) => r.text)).toEqual(["Noa → gate, Saturday morning"]);
    expect(replies).toHaveLength(2);
    expect(session.waiting()).toEqual({ card: fresh });
    expect(await session.decide(fresh.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 6, "06:00")).toBe("u_noa");
  });

  it("a stale card that can no longer be built: stale, then the refusal, and nothing waits", async () => {
    const { box, session } = setup();
    const card = cardOf((await session.send("remove post kitchen"))[0]);
    box.state = applyChanges(box.state, [{ kind: "remove_post", rosterId: box.state.rosters[0].id, postId: "post_kitchen" }]);
    const edited = box.state;
    const replies = await session.decide(card.id, true);
    expect(replies[0]).toEqual(STALE);
    expect(replies[1].type).toBe("notice");
    expect(replies).toHaveLength(2);
    expect(session.waiting()).toEqual({});
    expect(box.state).toBe(edited);
  });

  it("stale on 'yes and also add Ben': the rest is not run, and the reply says so", async () => {
    const { box, session } = setup();
    await session.send(PUT_NOA);
    handEdit(box);
    const edited = box.state;
    const replies = await session.send("yes and also add Ben");
    expect(replies[0]).toEqual(STALE);
    const fresh = cardOf(replies[1]);
    expect(replies[2]).toEqual({ type: "notice", code: "dropped", text: "I didn't run the rest of your message. Answer the card, then send it again." });
    expect(replies).toHaveLength(3);
    expect(session.waiting()).toEqual({ card: fresh });
    expect(box.state).toBe(edited);
  });

  it("refuses Yes on a card with a blocked row and keeps the card", async () => {
    const { box, session } = setup();
    await session.send("Noa can't work sunday");
    expect(await session.send("yes")).toEqual([DONE]);
    const card = cardOf((await session.send(PUT_NOA))[0]);
    expect(card.rows[0].blocked).toBeTruthy();
    const before = box.state;
    const blockedNotice: ChatReply = { type: "notice", code: "not_understood", text: "Fix or remove the blocked row first." };
    expect(await session.decide(card.id, true)).toEqual([blockedNotice, { type: "card", card }]);
    expect(await session.send("yes")).toEqual([blockedNotice, { type: "card", card }]);
    expect(box.state).toBe(before);
    expect(session.waiting().card).toEqual(card);
    expect(await session.decide(card.id, false)).toEqual([CANCELLED]);
  });
});

describe("ChatSession: a waiting question", () => {
  const DID_YOU_MEAN = "put Emanuel on gate sunday morning";

  it("choose runs the option's command", async () => {
    const { box, session } = setup();
    const q = questionOf((await session.send("add Zed"))[0]);
    expect(session.waiting().question).toEqual(q);
    expect(await session.choose(q.id, 0)).toEqual([{ type: "notice", code: "applied", text: "Added person: Zed." }]);
    expect(session.waiting()).toEqual({});
    expect(box.state.userShiftData.some((u) => u.user.name === "Zed")).toBe(true);
  });

  it("an option with an empty command is cancelled and nothing is sent to the parser", async () => {
    const parse = jest.fn(rulesParser.parse);
    const { session } = setup(seedState7d(), { parse });
    const q = questionOf((await session.send(DID_YOU_MEAN))[0]);
    expect(q.options[1].command).toBe("");
    parse.mockClear();
    expect(await session.choose(q.id, 1)).toEqual([CANCELLED]);
    expect(parse).not.toHaveBeenCalled();
    expect(session.waiting()).toEqual({});
  });

  it("choose for a question that is not waiting returns nothing", async () => {
    const { session } = setup();
    const q = questionOf((await session.send("add Zed"))[0]);
    expect(await session.choose("nope", 0)).toEqual([]);
    expect(await session.choose(q.id, 5)).toEqual([]);
    expect(session.waiting().question).toEqual(q);
  });

  it("a typed yes picks the question's yes option", async () => {
    const { box, session: s } = setup();
    await s.send(DID_YOU_MEAN);
    expect(await s.send("yes")).toEqual([{ type: "notice", code: "applied", text: "Done: Emmanuel → gate, Sunday morning." }]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_emmanuel");
    expect(s.waiting()).toEqual({});
  });

  it("a typed no picks the question's no option", async () => {
    const { session } = setup();
    await session.send(DID_YOU_MEAN);
    expect(await session.send("no")).toEqual([CANCELLED]);
    expect(session.waiting()).toEqual({});
  });

  it("any other text is a new message and the question is dropped", async () => {
    const { session } = setup();
    await session.send(DID_YOU_MEAN);
    const card = cardOf((await session.send(PUT_NOA))[0]);
    expect(session.waiting()).toEqual({ card });
  });

  it("a typed yes to a question without a yes option is a new message", async () => {
    const { session } = setup();
    await session.send("add Zed");
    const [reply] = await session.send("yes");
    expect(reply).toMatchObject({ type: "notice", code: "not_understood" });
    expect(session.waiting()).toEqual({});
  });
});

describe("ChatSession: messages", () => {
  it("whitespace-only text returns nothing and keeps what waits", async () => {
    const { session } = setup();
    const card = cardOf((await session.send(PUT_NOA))[0]);
    expect(await session.send("   \n\t ")).toEqual([]);
    expect(session.waiting()).toEqual({ card });
  });

  const EMPTY: ChatReply = { type: "notice", code: "empty_roster", text: "Add people, posts and shifts first." };

  it("no people: a write command gets the empty-roster notice", async () => {
    const state = { ...seedState7d(), userShiftData: [] };
    const { box, session } = setup(state);
    expect(await session.send("remove post gate")).toEqual([EMPTY]);
    expect(box.state).toBe(state);
  });

  it("no posts: a write command gets the empty-roster notice", async () => {
    const seed = seedState7d();
    const roster = { ...seed.rosters[0], posts: [], assignments: [] };
    const { session } = setup({ ...seed, rosters: [roster], userShiftData: seed.userShiftData.map((u) => ({ ...u, constraints: [] })) });
    expect(await session.send("remove person Noa")).toEqual([EMPTY]);
  });

  it("no hours: a write command gets the empty-roster notice", async () => {
    const seed = seedState7d();
    const roster = { ...seed.rosters[0], hours: [], assignments: seed.rosters[0].posts.map(() => []) };
    const { session } = setup({ ...seed, rosters: [roster], userShiftData: seed.userShiftData.map((u) => ({ ...u, constraints: [] })) });
    expect(await session.send("remove post gate")).toEqual([EMPTY]);
  });

  it("no people and no posts: adding a post or a person still works; other writes get the notice", async () => {
    const seed = seedState7d();
    const state = { ...seed, userShiftData: [], rosters: [{ ...seed.rosters[0], posts: [], assignments: [] }] };
    const { box, session } = setup(state);
    const post = cardOf((await session.send("add post gate"))[0]);
    expect(post.rows.map((r) => r.text)).toEqual(["Add post: gate"]);
    expect(await session.decide(post.id, false)).toEqual([CANCELLED]);
    const ben = cardOf((await session.send("add person Ben"))[0]);
    expect(ben.rows[0].text).toBe("Add person: Ben");
    expect(await session.decide(ben.id, false)).toEqual([CANCELLED]);
    expect(await session.send("put Noa on gate")).toEqual([EMPTY]);
    expect(box.state).toBe(state);
  });

  it("posts and people but no hours: adding a person works; other writes get the notice", async () => {
    const seed = seedState7d();
    const roster = { ...seed.rosters[0], hours: [], assignments: seed.rosters[0].posts.map(() => []) };
    const { session } = setup({ ...seed, rosters: [roster], userShiftData: seed.userShiftData.map((u) => ({ ...u, constraints: [] })) });
    const ben = cardOf((await session.send("add person Ben"))[0]);
    expect(ben.rows[0].text).toBe("Add person: Ben");
    expect(await session.decide(ben.id, false)).toEqual([CANCELLED]);
    expect(await session.send("put Noa on gate")).toEqual([EMPTY]);
  });

  it("passes today from the view to the parser", async () => {
    const parse = jest.fn(rulesParser.parse);
    await setup(seedState7d(), { parse }).session.send("who is on the gate today");
    expect(parse.mock.calls.every(([, , opts]) => opts.today === 0)).toBe(true);

    parse.mockClear();
    await setup(seedState7d({ startDate: "2027-03-07" }), { parse }).session.send("who is on the gate today");
    expect(parse).toHaveBeenCalled();
    expect(parse.mock.calls.every(([, , opts]) => opts.today === undefined)).toBe(true);
  });

  it("a query-only message is answered", async () => {
    const { session } = setup(seedState7d({ assign: [["Daniel", "gate", 1, "06:00"]] }));
    expect(await session.send("who is on the gate monday")).toEqual([{ type: "answer", text: "Monday morning: Daniel" }]);
    expect(session.waiting()).toEqual({});
  });

  it("a query that cannot be answered gets the cannot-answer notice", async () => {
    const { session } = setup();
    expect(await session.send("who has conflicts")).toEqual([{ type: "notice", code: "cannot_answer", text: "I can't answer that yet." }]);
  });

  it("a write and a query: the card, then the answer on the roster as the card would leave it", async () => {
    const { box, session } = setup();
    const before = box.state;
    const replies = await session.send("put Noa on gate sunday morning and who is on gate sunday");
    expect(cardOf(replies[0]).rows.map((r) => r.text)).toEqual(["Noa → gate, Sunday morning"]);
    expect(replies[1]).toEqual({ type: "answer", text: "Sunday morning: Noa" });
    expect(replies).toHaveLength(2);
    expect(box.state).toBe(before);
  });

  it("a refused card becomes a notice with the refusal's code and text", async () => {
    const { session } = setup(seedState24());
    const [reply] = await session.send("put Noa on gate tomorrow morning");
    expect(reply).toMatchObject({ type: "notice", code: "no_days" });
    expect(session.waiting()).toEqual({});
  });

  it("a 5,000-character message returns one notice and does not throw", async () => {
    const { session } = setup();
    const text = "blah ".repeat(1000);
    expect(text).toHaveLength(5000);
    const replies = await session.send(text);
    expect(replies).toHaveLength(1);
    expect(replies[0].type).toBe("notice");
  });
});

describe("ChatSession: the person-or-post button confirms", () => {
  const pick = (q: Question, label: string) => q.options.findIndex((o) => o.label === label);
  const hasPerson = (state: ShiftState, name: string) => state.userShiftData.some((u) => u.user.name === name);

  it("Add as person adds at once: one applied notice, nothing waiting", async () => {
    const { box, session } = setup();
    const q = questionOf((await session.send("add Zebulun"))[0]);
    expect(q.options.map((o) => o.label)).toEqual(["Add as person", "Add as post", "Cancel"]);
    expect(await session.choose(q.id, pick(q, "Add as person"))).toEqual([{ type: "notice", code: "applied", text: "Added person: Zebulun." }]);
    expect(hasPerson(box.state, "Zebulun")).toBe(true);
    expect(session.waiting()).toEqual({});
  });

  it("Add as post adds at once", async () => {
    const { box, session } = setup();
    const q = questionOf((await session.send("add Zebulun"))[0]);
    expect(await session.choose(q.id, pick(q, "Add as post"))).toEqual([{ type: "notice", code: "applied", text: "Added post: zebulun." }]);
    expect(box.state.rosters[0].posts.some((p) => p.value === "zebulun")).toBe(true);
    expect(session.waiting()).toEqual({});
  });

  it("Cancel drops the question and changes nothing", async () => {
    const { box, session } = setup();
    const before = box.state;
    const q = questionOf((await session.send("add Zebulun"))[0]);
    expect(await session.choose(q.id, pick(q, "Cancel"))).toEqual([CANCELLED]);
    expect(box.state).toBe(before);
    expect(session.waiting()).toEqual({});
  });

  it("where the add re-cuts the shifts, the card with the warning is shown and nothing is written", async () => {
    // 5 people cannot staff 3 posts in 3 shifts (two crews of 3), 6 can: adding one person changes the layout
    const feasible = computeLevels(24, 3, 5).filter((l) => l.feasible);
    const shifts = (feasible.find((l) => l.shifts === seedState24({ people: 5 }).selectedShiftCount) ?? feasible[Math.floor(feasible.length / 2)]).shifts;
    const state = seedState24({ people: 5 });
    const roster = state.rosters[0];
    roster.hours = generateDynamicHours("06:00", "06:00", roster.posts.length, 5, shifts);
    roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
    const { box, session } = setup(state);
    const q = questionOf((await session.send("add Ben"))[0]);
    const replies = await session.choose(q.id, pick(q, "Add as person"));
    const card = cardOf(replies[0]);
    expect(replies).toHaveLength(1);
    expect(card.rows[card.rows.length - 1].tone).toBe("warning");
    expect(box.state).toBe(state);
    expect(session.waiting().card?.id).toBe(card.id);
  });

  it.each(["add Tom and Jerry", "add Ben, Zed", "add Zed and put Noa on gate"])("%s: the button shows the card and writes nothing", async (text) => {
    const { box, session } = setup();
    const before = box.state;
    const q = questionOf((await session.send(text))[0]);
    expect(q.text).toContain("I'll handle only this part. Send the rest again afterwards.");
    const replies = await session.choose(q.id, pick(q, "Add as person"));
    expect(replies).toHaveLength(1);
    expect(cardOf(replies[0]).rows).toHaveLength(1);
    expect(box.state).toBe(before);
    expect(session.waiting().card).toBeDefined();
  });

  it("plain add Zed is unchanged: no extra sentence, confirming options", async () => {
    const { session } = setup();
    const q = questionOf((await session.send("add Zed"))[0]);
    expect(q.text).toBe("Is Zed a person or a post?");
    expect(q.options.map((o) => !!o.confirms)).toEqual([true, true, false]);
  });

  it("a run that threw after a confirming choice leaves nothing that auto-applies the next card", async () => {
    let boom = false;
    const parser: Parser = { parse: (...args) => { if (boom) { boom = false; throw new Error("parser failed"); } return rulesParser.parse(...args); } };
    const { box, session } = setup(seedState7d(), parser);
    const q = questionOf((await session.send("add Zed"))[0]);
    boom = true;
    await expect(session.choose(q.id, pick(q, "Add as person"))).rejects.toThrow("parser failed");
    const before = box.state;
    const replies = await session.send(PUT_NOA);
    cardOf(replies[0]);
    expect(box.state).toBe(before);
    expect(session.waiting().card).toBeDefined();
  });
});

describe("ChatSession: an answer to a question is the confirmation", () => {
  const withDanas = (): ShiftState => {
    const state = seedState7d();
    const base = state.userShiftData[0].constraints;
    return {
      ...state,
      userShiftData: [
        ...state.userShiftData,
        { user: { id: "u_dt", name: "Dana Tower" }, constraints: base, totalAssignments: 0 },
        { user: { id: "u_dl", name: "Dana Levi" }, constraints: base, totalAssignments: 0 },
      ],
    };
  };
  const sixShifts = (): ShiftState => {
    const state = seedState7d();
    const roster = state.rosters[0];
    roster.hours = generateWeeklyDynamicHours("06:00", "06:00", roster.posts.length, state.userShiftData.length, 6);
    roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
    state.userShiftData = state.userShiftData.map((u) => ({ ...u, constraints: getDefaultConstraints(roster.posts, roster.hours) }));
    return state;
  };
  const pick = (q: Question, label: string) => q.options.findIndex((o) => o.label === label);
  const applied = (text: string): ChatReply[] => [{ type: "notice", code: "applied", text }];
  const hasPost = (state: ShiftState, name: string) => state.rosters[0].posts.some((p) => p.value === name);

  it("confirm-post: Yes adds the post at once; so does a typed yes", async () => {
    for (const answer of ["button", "typed"]) {
      const { box, session } = setup();
      const q = questionOf((await session.send("add parking lot"))[0]);
      expect(hasPost(box.state, "parking lot")).toBe(false);
      const replies = answer === "button" ? await session.choose(q.id, q.yes!) : await session.send("yes");
      expect(replies).toEqual(applied("Added post: parking lot."));
      expect(hasPost(box.state, "parking lot")).toBe(true);
      expect(session.waiting()).toEqual({});
    }
  });

  it("did-you-mean: Yes applies the corrected assignment at once", async () => {
    const { box, session } = setup();
    const q = questionOf((await session.send("put Emanuel on gate sunday morning"))[0]);
    expect(await session.choose(q.id, q.yes!)).toEqual(applied("Done: Emmanuel → gate, Sunday morning."));
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_emmanuel");
    expect(session.waiting()).toEqual({});
  });

  it("did-you-mean where the cell is taken: the card with the replace note waits, nothing written until Yes", async () => {
    const { box, session } = setup(seedState7d({ assign: [["Noa", "gate", 0, "06:00"]] }));
    const q = questionOf((await session.send("put Emanuel on gate sunday morning"))[0]);
    const before = box.state;
    const card = cardOf((await session.choose(q.id, q.yes!))[0]);
    expect(JSON.stringify(card.rows[0])).toMatch(/replaces Noa/);
    expect(box.state).toBe(before);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_emmanuel");
  });

  it("which-person: the pick applies at once", async () => {
    const { box, session } = setup(withDanas());
    const q = questionOf((await session.send("put Dana on gate sunday morning"))[0]);
    expect(await session.choose(q.id, pick(q, "Dana Levi"))).toEqual(applied("Done: Dana Levi → gate, Sunday morning."));
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_dl");
  });

  it("which-shift: the pick applies at once", async () => {
    const { box, session } = setup(sixShifts());
    const q = questionOf((await session.send("put Noa on gate sunday night"))[0]);
    const replies = await session.choose(q.id, pick(q, "22:00"));
    expect(replies).toEqual(applied("Done: Noa → gate, Sunday 22:00."));
    expect(box.state.rosters[0].assignments.flat().filter((x) => x === "u_noa")).toHaveLength(1);
  });

  it("the add-missing-person offer adds directly, then continues with the typed command as a card", async () => {
    const { box, session } = setup();
    const q = questionOf((await session.send("put Zebulun on the gate sunday morning"))[0]);
    const replies = await session.choose(q.id, 0);
    expect(replies).toHaveLength(2);
    expect(replies[0]).toEqual(applied("Added person: Zebulun.")[0]);
    const card = cardOf(replies[1]);
    expect(card.rows.map((r) => r.text)).toEqual(["Zebulun → gate, Sunday morning"]);
    expect(box.state.userShiftData.some((u) => u.user.name === "Zebulun")).toBe(true);
    expect(holder(box.state, "gate", 0, "06:00")).toBeNull(); // the assignment is not auto-applied
    expect(session.waiting().card?.id).toBe(card.id);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    const zebulun = box.state.userShiftData.find((u) => u.user.name === "Zebulun")!.user.id;
    expect(holder(box.state, "gate", 0, "06:00")).toBe(zebulun);
  });

  it("the continued command is not resent: a second missing name gives its own offer", async () => {
    const { session } = setup();
    const q = questionOf((await session.send("put Zebulun on the gate sunday morning and put Quill on tower sunday morning"))[0]);
    expect(q.options.some((o) => o.confirms)).toBe(false);
  });

  it("where adding the person needs a card (shift re-cut), no resend: the card, then 'send your command again'", async () => {
    const feasible = computeLevels(24, 3, 5).filter((l) => l.feasible);
    const shifts = (feasible.find((l) => l.shifts === seedState24({ people: 5 }).selectedShiftCount) ?? feasible[Math.floor(feasible.length / 2)]).shifts;
    const state = seedState24({ people: 5 });
    const roster = state.rosters[0];
    roster.hours = generateDynamicHours("06:00", "06:00", roster.posts.length, 5, shifts);
    roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
    const { box, session } = setup(state);
    const q = questionOf((await session.send("put Zebulun on the gate"))[0]);
    const replies = await session.choose(q.id, 0);
    expect(replies).toHaveLength(2);
    expect(cardOf(replies[0]).rows[cardOf(replies[0]).rows.length - 1].tone).toBe("warning");
    expect(replies[1]).toEqual({ type: "notice", code: "info", text: "After that, send your command again." });
    expect(box.state).toBe(state);
  });

  it("ambiguous remove: Roster shows the destructive card, nothing written until Yes", async () => {
    const { box, session } = setup(seedState7d({ assign: [["Noa", "gate", 1, "06:00"]] }));
    const q = questionOf((await session.send("remove Noa"))[0]);
    const before = box.state;
    const card = cardOf((await session.choose(q.id, pick(q, "Roster")))[0]);
    expect(card.rows.some((r) => r.tone === "destructive")).toBe(true);
    expect(box.state).toBe(before);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(box.state.userShiftData.some((u) => u.user.id === "u_noa")).toBe(false);
  });

  it("ambiguous remove: Shifts only has destructive unassign rows, so the card waits too", async () => {
    const { box, session } = setup(seedState7d({ assign: [["Noa", "gate", 1, "06:00"]] }));
    const q = questionOf((await session.send("remove Noa"))[0]);
    const before = box.state;
    const card = cardOf((await session.choose(q.id, pick(q, "Shifts only")))[0]);
    expect(card.rows.every((r) => r.tone === "destructive")).toBe(true);
    expect(box.state).toBe(before);
  });

  it("a multi-part message: the buttons of a partial question show the card (confirm-post, remove, offer)", async () => {
    for (const [text, label] of [
      ["add parking lot and add Ben", "Yes"],
      ["put Zebulun on the gate and put Noa on tower sunday morning", "Add Zebulun"],
    ] as const) {
      const { box, session } = setup();
      const before = box.state;
      const q = questionOf((await session.send(text))[0]);
      expect(q.text).toContain("I'll handle only this part. Send the rest again afterwards.");
      expect(q.options.some((o) => o.confirms)).toBe(false);
      cardOf((await session.choose(q.id, pick(q, label)))[0]);
      expect(box.state).toBe(before);
    }
  });

  it("a multi-row answer applies all rows at once and lists them", async () => {
    const { box, session } = setup();
    const q = questionOf((await session.send("put Emanuel on gate monday to friday morning"))[0]);
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
    expect(await session.choose(q.id, q.yes!)).toEqual(applied(`Done: ${days.map((d) => `Emmanuel → gate, ${d} morning`).join("; ")}.`));
    for (let d = 1; d <= 5; d++) expect(holder(box.state, "gate", d, "06:00")).toBe("u_emmanuel");
    expect(session.waiting()).toEqual({});
  });

  it("the resend is bounded: the parser runs once more, and the re-run's card waits", async () => {
    const parse = jest.fn(rulesParser.parse);
    const { session } = setup(seedState7d(), { parse });
    const q = questionOf((await session.send("put Zebulun on the gate sunday morning"))[0]);
    const calls = parse.mock.calls.length;
    const replies = await session.choose(q.id, 0);
    expect(parse.mock.calls.length - calls).toBe(2); // the button's command, then the re-run of the typed text
    expect(cardOf(replies[1]).rows.map((r) => r.text)).toEqual(["Zebulun → gate, Sunday morning"]);
    expect(session.waiting().card).toBeDefined();
  });

  it("if the re-run throws, the add stands and the replies say to send the command again", async () => {
    let boom = false;
    const parser: Parser = { parse: (...args) => { if (boom && args[0] === "put Zebulun on the gate sunday morning") throw new Error("re-run failed"); return rulesParser.parse(...args); } };
    const { box, session } = setup(seedState7d(), parser);
    const q = questionOf((await session.send("put Zebulun on the gate sunday morning"))[0]);
    boom = true;
    expect(await session.choose(q.id, 0)).toEqual([
      ...applied("Added person: Zebulun."),
      { type: "notice", code: "info", text: "After that, send your command again." },
    ]);
    expect(box.state.userShiftData.some((u) => u.user.name === "Zebulun")).toBe(true);
  });

  it.each(["yes but tower instead", "yesterday's shift"])("%s is a new message, not an answer: nothing is written by the question", async (text) => {
    const { box, session } = setup();
    const before = box.state;
    await session.send("put Emanuel on gate sunday morning");
    const replies = await session.send(text);
    expect(replies.some((r) => r.type === "notice" && r.code === "applied")).toBe(false);
    expect(box.state).toBe(before);
    expect(holder(box.state, "gate", 0, "06:00")).toBeNull();
  });

  it("an 'only' rule is never applied directly from an answer", async () => {
    const { box, session } = setup();
    const q = questionOf((await session.send("Emanuel can do kitchen only"))[0]);
    const before = box.state;
    const replies = await session.choose(q.id, q.yes!);
    const card = cardOf(replies[0]);
    expect(box.state).toBe(before);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(box.state).not.toBe(before);
  });
});
