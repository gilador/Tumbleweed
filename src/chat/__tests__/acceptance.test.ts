/**
 * The design's 25-line acceptance list, driven through the session exactly as the panel drives it
 * (send / choose / decide / waiting), with store state read back from the roster and the grid.
 */
import { SUNDAY_NOON, seedState24, seedState7d } from "../__fixtures__/state";
import { applyChanges } from "../applyCard";
import { weekdayOfHour } from "../cells";
import { viewOf } from "../storeView";
import { createChatSession, rulesParser, type ChatDeps, type ChatReply } from "../index";
import { computeLevels } from "../../service/shiftLevels";
import { generateDynamicHours } from "../../service/shiftManagerUtils";
import type { ShiftState } from "../../stores/shiftStore";
import type { Card, Question } from "../types";

jest.spyOn(console, "log").mockImplementation(() => {});

function setup(initial: ShiftState = seedState7d()) {
  const box = { state: initial };
  let n = 0;
  const deps: ChatDeps = {
    getState: () => box.state,
    setState: (update) => {
      box.state = update(box.state);
    },
    parser: rulesParser,
    now: () => SUNDAY_NOON,
    newId: () => `id${++n}`,
  };
  return { box, session: createChatSession(deps) };
}

const cardOf = (r: ChatReply | undefined): Card => {
  if (r?.type !== "card") throw new Error(`expected a card, got ${JSON.stringify(r)}`);
  return r.card;
};
const questionOf = (r: ChatReply | undefined): Question => {
  if (r?.type !== "question") throw new Error(`expected a question, got ${JSON.stringify(r)}`);
  return r.question;
};
const noticeOf = (r: ChatReply | undefined, code: string) => {
  if (r?.type !== "notice" || r.code !== code) throw new Error(`expected notice ${code}, got ${JSON.stringify(r)}`);
  return r.text;
};
const rowTexts = (c: Card) => c.rows.map((r) => r.text);

const DONE: ChatReply = { type: "notice", code: "applied", text: "Done." };
const CANCELLED: ChatReply = { type: "notice", code: "cancelled", text: "Cancelled. Nothing was changed." };

/** Who holds `post` on `dayIndex` at `time` in the active roster (7-day roster). */
function holder(state: ShiftState, post: string, dayIndex: number, time: string): string | null {
  const roster = state.rosters[0];
  const perDay = roster.hours.length / 7;
  const p = roster.posts.findIndex((x) => x.value === post);
  const h = roster.hours.findIndex((x, i) => Math.floor(i / perDay) === dayIndex && x.value.endsWith(`·${time}`));
  return roster.assignments[p][h];
}
const cellsOf = (state: ShiftState, id: string, rosterIndex = 0) =>
  state.rosters[rosterIndex].assignments.flat().filter((x) => x === id).length;
const gridOf = (state: ShiftState, id: string) => state.userShiftData.find((u) => u.user.id === id)!.constraints;
/** Availability of the person's cells for one post, across the whole week. */
const postAvailability = (state: ShiftState, id: string, post: string) => {
  const p = state.rosters[0].posts.findIndex((x) => x.value === post);
  return gridOf(state, id)[p].map((c) => c.availability);
};

/** Send, expect a card, confirm it. */
async function sendAndConfirm(session: ReturnType<typeof setup>["session"], text: string): Promise<Card> {
  const replies = await session.send(text);
  const card = cardOf(replies[0]);
  expect(await session.decide(card.id, true)).toEqual([DONE]);
  return card;
}

describe("acceptance list (7-day roster, today is Sunday)", () => {
  it("1. put Noa on the gate sunday morning", async () => {
    const { box, session } = setup();
    const replies = await session.send("put Noa on the gate sunday morning");
    expect(replies).toHaveLength(1);
    const card = cardOf(replies[0]);
    expect(rowTexts(card)).toEqual(["Noa → gate, Sunday morning"]);
    expect(holder(box.state, "gate", 0, "06:00")).toBeNull();
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
  });

  it("2. put Eve on the gate tonight", async () => {
    const { box, session } = setup();
    const card = cardOf((await session.send("put Eve on the gate tonight"))[0]);
    expect(rowTexts(card)).toEqual(["Eve → gate, Sunday night"]);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "22:00")).toBe("u_eve");
  });

  it("3. put Daniel on gate sunday morning (after line 1): the row says it replaces Noa", async () => {
    const { box, session } = setup();
    await sendAndConfirm(session, "put Noa on the gate sunday morning");
    const card = cardOf((await session.send("put Daniel on gate sunday morning"))[0]);
    expect(card.rows).toHaveLength(1);
    expect(rowTexts(card)[0]).toMatch(/Daniel/);
    expect(JSON.stringify(card.rows[0])).toMatch(/replaces Noa/i);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_daniel");
  });

  it("4. remove Noa from the gate", async () => {
    const { box, session } = setup(
      seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Noa", "gate", 2, "14:00"], ["Noa", "tower", 0, "06:00"]] }),
    );
    const card = cardOf((await session.send("remove Noa from the gate"))[0]);
    expect(card.rows).toHaveLength(2);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBeNull();
    expect(holder(box.state, "gate", 2, "14:00")).toBeNull();
    expect(holder(box.state, "tower", 0, "06:00")).toBe("u_noa");
    expect(box.state.userShiftData.some((u) => u.user.id === "u_noa")).toBe(true);
  });

  it("5. swap jonathan and noa on friday", async () => {
    const { box, session } = setup(seedState7d({ assign: [["Jonathan", "gate", 5, "06:00"], ["Noa", "tower", 5, "06:00"]] }));
    const card = cardOf((await session.send("swap jonathan and noa on friday"))[0]);
    expect(card.rows.length).toBeGreaterThanOrEqual(2);
    expect(card.rows.length % 2).toBe(0);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 5, "06:00")).toBe("u_noa");
    expect(holder(box.state, "tower", 5, "06:00")).toBe("u_jonathan");
    const again = cardOf((await session.send("swap jonathan and noa on friday"))[0]);
    expect(await session.decide(again.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 5, "06:00")).toBe("u_jonathan");
    expect(holder(box.state, "tower", 5, "06:00")).toBe("u_noa");
  });

  it("6. add Zebulun: person or post?; [Add as person] adds the person at once", async () => {
    const { box, session } = setup();
    const question = questionOf((await session.send("add Zebulun"))[0]);
    expect(question.options.map((o) => o.label)).toEqual(expect.arrayContaining(["Add as person", "Add as post", "Cancel"]));
    expect(box.state.userShiftData.some((u) => u.user.name === "Zebulun")).toBe(false);
    const person = question.options.findIndex((o) => o.label === "Add as person");
    expect(await session.choose(question.id, person)).toEqual([{ type: "notice", code: "applied", text: "Added person: Zebulun." }]);
    expect(box.state.userShiftData.some((u) => u.user.name === "Zebulun")).toBe(true);
    expect(session.waiting()).toEqual({});
  });

  it("7. put Zebulun on the gate: no card, [Add Zebulun] is offered", async () => {
    const { box, session } = setup();
    const before = box.state;
    const replies = await session.send("put Zebulun on the gate");
    expect(replies.some((r) => r.type === "card")).toBe(false);
    const question = questionOf(replies.find((r) => r.type === "question"));
    expect(question.options.map((o) => o.label)).toContain("Add Zebulun");
    expect(session.waiting().card).toBeUndefined();
    expect(box.state).toBe(before);
    // the button adds Zebulun, then the app carries on with the typed command (no day or shift: it asks)
    const follow = await session.choose(question.id, question.options.findIndex((o) => o.label === "Add Zebulun"));
    expect(follow[0]).toEqual({ type: "notice", code: "applied", text: "Added person: Zebulun." });
    expect(follow).toHaveLength(2);
    expect(questionOf(follow[1]).text).toBe("Which day and shift for Zebulun → gate?");
    expect(box.state.userShiftData.some((u) => u.user.name === "Zebulun")).toBe(true);
  });

  it("8. Emanuel on tower monday night: Did you mean Emmanuel? (typed yes = the Yes button)", async () => {
    const run = async (answer: (s: ReturnType<typeof setup>["session"], q: Question) => Promise<ChatReply[]>) => {
      const { box, session } = setup();
      const question = questionOf((await session.send("Emanuel on tower monday night"))[0]);
      expect(question.text).toMatch(/Did you mean Emmanuel\?/);
      expect(holder(box.state, "tower", 1, "22:00")).toBeNull(); // nothing written before the answer
      // the answer is the confirmation: applied at once, reported, nothing left waiting
      expect(await answer(session, question)).toEqual([{ type: "notice", code: "applied", text: "Done: Emmanuel → tower, Monday night." }]);
      expect(holder(box.state, "tower", 1, "22:00")).toBe("u_emmanuel");
      expect(session.waiting()).toEqual({});
    };
    await run((s, q) => s.choose(q.id, q.yes!));
    await run((s) => s.send("yes"));
  });

  it("9. remove Jonathan from the roster: cells in every roster, Yes clears them and removes him", async () => {
    const state = seedState7d({ assign: [["Jonathan", "gate", 1, "06:00"], ["Jonathan", "tower", 2, "14:00"]] });
    const other = seedState24().rosters[0];
    other.name = "Night";
    other.assignments[1][0] = "u_jonathan";
    const { box, session } = setup({ ...state, rosters: [...state.rosters, other] });
    const card = cardOf((await session.send("remove Jonathan from the roster"))[0]);
    const text = rowTexts(card).join("\n");
    expect(text).toMatch(/Night/);
    expect(card.rows.length).toBeGreaterThanOrEqual(4);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(cellsOf(box.state, "u_jonathan", 0)).toBe(0);
    expect(cellsOf(box.state, "u_jonathan", 1)).toBe(0);
    expect(box.state.userShiftData.some((u) => u.user.id === "u_jonathan")).toBe(false);
  });

  it("10. add post parking lot; remove the tower", async () => {
    const { box, session } = setup(seedState7d({ assign: [["Noa", "tower", 0, "06:00"], ["Dawn", "tower", 3, "14:00"]] }));
    const add = cardOf((await session.send("add post parking lot"))[0]);
    expect(rowTexts(add)).toEqual(["Add post: parking lot"]);
    expect(await session.decide(add.id, true)).toEqual([DONE]);
    expect(box.state.rosters[0].posts.map((p) => p.value)).toContain("parking lot");

    const remove = cardOf((await session.send("remove the tower"))[0]);
    expect(remove.rows.length).toBeGreaterThanOrEqual(3);
    expect(rowTexts(remove).join("\n")).toMatch(/Noa/);
    expect(rowTexts(remove).join("\n")).toMatch(/Dawn/);
    expect(await session.decide(remove.id, true)).toEqual([DONE]);
    const roster = box.state.rosters[0];
    expect(roster.posts.map((p) => p.value)).toEqual(["gate", "kitchen", "parking lot"]);
    expect(roster.assignments).toHaveLength(3);
    expect(roster.assignments.every((row) => row.length === roster.hours.length)).toBe(true);
    expect(cellsOf(box.state, "u_noa")).toBe(0);
    expect(cellsOf(box.state, "u_dawn")).toBe(0);
  });

  it("11. Daniel can't work Friday: afterwards put Daniel on gate friday night is blocked", async () => {
    const { box, session } = setup();
    await sendAndConfirm(session, "Daniel can't work Friday");
    const view = viewOf(box.state, SUNDAY_NOON);
    for (const post of ["gate", "tower", "kitchen"]) {
      const flags = postAvailability(box.state, "u_daniel", post);
      const onDay = (day: number) => view.roster.hours.flatMap((h, i) => (weekdayOfHour(view, h.id) === day ? [flags[i]] : []));
      expect(onDay(5).length).toBeGreaterThan(0);
      expect(onDay(5).every((a) => a === false)).toBe(true); // every Friday cell
      expect(onDay(4).every((a) => a === true)).toBe(true); // Thursday untouched
    }
    const card = cardOf((await session.send("put Daniel on gate friday night"))[0]);
    expect(card.rows[0].blocked).toBeTruthy();
    expect(holder(box.state, "gate", 5, "22:00")).toBeNull();
  });

  it("12. Noa can't do kitchen: assigning Noa to kitchen is blocked, tower is not", async () => {
    const { box, session } = setup();
    await sendAndConfirm(session, "Noa can't do kitchen");
    expect(postAvailability(box.state, "u_noa", "kitchen").every((a) => a === false)).toBe(true);
    const blocked = cardOf((await session.send("put Noa on kitchen sunday morning"))[0]);
    expect(blocked.rows[0].blocked).toBeTruthy();
    expect(await session.decide(blocked.id, false)).toEqual([CANCELLED]);
    const ok = cardOf((await session.send("put Noa on tower sunday morning"))[0]);
    expect(ok.rows[0].blocked).toBeUndefined();
  });

  it("13. Noa can do kitchen again: the block is gone", async () => {
    const { box, session } = setup();
    await sendAndConfirm(session, "Noa can't do kitchen");
    await sendAndConfirm(session, "Noa can do kitchen again");
    expect(postAvailability(box.state, "u_noa", "kitchen").every((a) => a === true)).toBe(true);
    const card = cardOf((await session.send("put Noa on kitchen sunday morning"))[0]);
    expect(card.rows[0].blocked).toBeUndefined();
  });

  it("14. Noa can do kitchen only, then Noa can do gate only: each gives a card, no question", async () => {
    const { box, session } = setup();
    const first = await session.send("Noa can do kitchen only");
    expect(first.map((r) => r.type)).toEqual(["card"]);
    expect(await session.decide(cardOf(first[0]).id, true)).toEqual([DONE]);
    expect(postAvailability(box.state, "u_noa", "kitchen").every((a) => a === true)).toBe(true);
    expect(postAvailability(box.state, "u_noa", "gate").every((a) => a === false)).toBe(true);
    expect(postAvailability(box.state, "u_noa", "tower").every((a) => a === false)).toBe(true);

    const second = await session.send("Noa can do gate only");
    expect(second.map((r) => r.type)).toEqual(["card"]);
    expect(await session.decide(cardOf(second[0]).id, true)).toEqual([DONE]);
    expect(postAvailability(box.state, "u_noa", "gate").every((a) => a === true)).toBe(true);
    expect(postAvailability(box.state, "u_noa", "tower").every((a) => a === false)).toBe(true);
    expect(postAvailability(box.state, "u_noa", "kitchen").every((a) => a === false)).toBe(true);
  });

  it("15. Noa can't do kitchen on Fridays: not supported yet, nothing written", async () => {
    const { box, session } = setup();
    const before = box.state;
    const replies = await session.send("Noa can't do kitchen on Fridays");
    expect(replies).toHaveLength(1);
    noticeOf(replies[0], "unsupported");
    expect(session.waiting()).toEqual({});
    expect(box.state).toBe(before);
  });

  it("16. who is on the gate monday: an answer, no card", async () => {
    const { box, session } = setup(seedState7d({ assign: [["Noa", "gate", 1, "06:00"]] }));
    const before = box.state;
    const replies = await session.send("who is on the gate monday");
    expect(replies.map((r) => r.type)).toEqual(["answer"]);
    expect(JSON.stringify(replies[0])).toMatch(/Noa/);
    expect(session.waiting()).toEqual({});
    expect(box.state).toBe(before);
  });

  it("17. add a shift called late night from 23:00 to 03:00: not supported yet", async () => {
    const { box, session } = setup();
    const before = box.state;
    const replies = await session.send("add a shift called late night from 23:00 to 03:00");
    expect(replies).toHaveLength(1);
    noticeOf(replies[0], "unsupported");
    expect(box.state).toBe(before);
  });

  it("18. put Noa on gate sunday morning and Daniel on tower sunday night: one card, two rows", async () => {
    const { box, session } = setup();
    const replies = await session.send("put Noa on gate sunday morning and Daniel on tower sunday night");
    expect(replies).toHaveLength(1);
    const card = cardOf(replies[0]);
    expect(card.rows).toHaveLength(2);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
    expect(holder(box.state, "tower", 0, "22:00")).toBe("u_daniel");
  });

  it("19. put Noa on gate sunday evening: no evening shift, lists the three shifts", async () => {
    const { box, session } = setup();
    const before = box.state;
    const replies = await session.send("put Noa on gate sunday evening");
    expect(replies).toHaveLength(1);
    const text = noticeOf(replies[0], "no_such_shift");
    expect(text).toMatch(/evening/i);
    expect(text).toMatch(/morning/);
    expect(text).toMatch(/afternoon/);
    expect(text).toMatch(/night/);
    expect(box.state).toBe(before);
  });

  it("20. a card is waiting, then no: nothing is written", async () => {
    const { box, session } = setup();
    const before = box.state;
    await session.send("put Noa on gate sunday morning");
    expect(await session.send("no")).toEqual([CANCELLED]);
    expect(box.state).toBe(before);
    expect(session.waiting()).toEqual({});
  });

  it("21. a card is waiting, then yes and also add Ben: card applied, then Ben's question", async () => {
    const { box, session } = setup();
    await session.send("put Noa on gate sunday morning");
    const replies = await session.send("yes and also add Ben");
    expect(replies[0]).toEqual(DONE);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
    expect(replies).toHaveLength(2);
    const question = questionOf(replies[1]);
    expect(question.options.map((o) => o.label)).toEqual(expect.arrayContaining(["Add as person", "Add as post"]));
    expect(box.state.userShiftData.some((u) => u.user.name === "Ben")).toBe(false);
  });

  it("22. a card is waiting, the grid is edited by hand, then yes: stale, then a rebuilt card", async () => {
    const { box, session } = setup();
    const card = cardOf((await session.send("put Noa on gate sunday morning"))[0]);
    const roster = box.state.rosters[0];
    const perDay = roster.hours.length / 7;
    const h = roster.hours.findIndex((x, i) => Math.floor(i / perDay) === 1 && x.value.endsWith("·06:00"));
    box.state = applyChanges(box.state, [{ kind: "set_cell", rosterId: roster.id, postId: "post_tower", hourId: roster.hours[h].id, userId: "u_daniel" }]);
    const edited = box.state;

    const replies = await session.decide(card.id, true);
    expect(replies).toHaveLength(2);
    noticeOf(replies[0], "stale");
    const fresh = cardOf(replies[1]);
    expect(rowTexts(fresh)).toEqual(["Noa → gate, Sunday morning"]);
    expect(box.state).toBe(edited);
    expect(holder(box.state, "gate", 0, "06:00")).toBeNull();
    expect(holder(box.state, "tower", 1, "06:00")).toBe("u_daniel");

    expect(await session.decide(fresh.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
    expect(holder(box.state, "tower", 1, "06:00")).toBe("u_daniel");
  });

  it("23. double click on Yes: applied once", async () => {
    const { box, session } = setup();
    const card = cardOf((await session.send("put Noa on gate sunday morning"))[0]);
    const first = session.decide(card.id, true);
    const second = session.decide(card.id, true);
    const results = [await first, await second];
    expect(results.filter((r) => r.length === 1 && r[0].type === "notice" && r[0].code === "applied")).toHaveLength(1);
    expect(results.filter((r) => r.length === 0)).toHaveLength(1);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
    expect(cellsOf(box.state, "u_noa")).toBe(1);
  });
});

describe("acceptance list (24-hour roster)", () => {
  it("24. put Noa on gate friday morning: this roster has no days; tonight is accepted", async () => {
    const { box, session } = setup(seedState24());
    const before = box.state;
    const replies = await session.send("put Noa on gate friday morning");
    expect(replies).toHaveLength(1);
    noticeOf(replies[0], "no_days");
    expect(box.state).toBe(before);

    const card = cardOf((await session.send("put Noa on gate tonight"))[0]);
    expect(card.rows).toHaveLength(1);
    expect(rowTexts(card)[0]).toMatch(/^Noa → gate, /);
    expect(rowTexts(card)[0]).not.toMatch(/Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday/);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(cellsOf(box.state, "u_noa")).toBe(1);
  });

  /** The shift count the app selects for `people` (the rule in hooks/useLevels.ts: the chosen count if feasible, else the middle feasible level). */
  const selectedShifts = (state: ShiftState, people: number): number => {
    const feasible = computeLevels(24, state.rosters[0].posts.length, people).filter((l) => l.feasible);
    const chosen = feasible.find((l) => l.shifts === state.selectedShiftCount);
    return (chosen ?? feasible[Math.floor(feasible.length / 2)]).shifts;
  };
  /** A 24-hour roster for `people` people whose hours already have `shifts` shifts. */
  const roster24 = (people: number, shifts: number): ShiftState => {
    const state = seedState24({ people });
    const roster = state.rosters[0];
    roster.hours = generateDynamicHours("06:00", "06:00", roster.posts.length, people, shifts);
    roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
    return state;
  };
  const addBenCard = async (state: ShiftState) => {
    const { box, session } = setup(state);
    const question = questionOf((await session.send("add Ben"))[0]);
    const card = cardOf((await session.choose(question.id, question.options.findIndex((o) => o.label === "Add as person")))[0]);
    return { box, session, card };
  };
  const WARNING = "This changes the shift layout: all assignments will be cleared, and availability marks may no longer line up with the new shifts.";

  it("25. add Ben where one more person changes the shift layout: the card carries the warning", async () => {
    // Boundary: 5 people cannot staff 3 posts in 3 shifts (two crews of 3), 6 can. The app settles on another level at 5.
    const settled = selectedShifts(seedState24({ people: 5 }), 5);
    expect(settled).not.toBe(3);
    const state = roster24(5, settled);
    expect(state.rosters[0].hours).toHaveLength(selectedShifts(state, 5)); // layout matches 5 people
    expect(state.rosters[0].hours).not.toHaveLength(selectedShifts(state, 6)); // and not 6 people
    expect(selectedShifts(state, 6)).toBe(3);

    const { box, session, card } = await addBenCard(state);
    expect(box.state).toBe(state); // the button did not write: the warning card waits for Yes
    expect(rowTexts(card)[0]).toBe("Add person: Ben");
    expect(card.rows[card.rows.length - 1]).toMatchObject({ tone: "warning", text: WARNING });
    expect(box.state.userShiftData.some((u) => u.user.name === "Ben")).toBe(false);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(box.state.userShiftData.some((u) => u.user.name === "Ben")).toBe(true);
  });

  it("25b. add Ben where the layout does not change: no warning (24-hour and 7-day)", async () => {
    const state = roster24(6, 3);
    expect(state.rosters[0].hours).toHaveLength(selectedShifts(state, 6));
    expect(state.rosters[0].hours).toHaveLength(selectedShifts(state, 7)); // one more person: same layout
    // no warning row, so the button adds Ben at once: no card, one applied notice
    for (const initial of [state, seedState7d()]) {
      const { box, session } = setup(initial);
      const question = questionOf((await session.send("add Ben"))[0]);
      const replies = await session.choose(question.id, question.options.findIndex((o) => o.label === "Add as person"));
      expect(replies).toEqual([{ type: "notice", code: "applied", text: "Added person: Ben." }]);
      expect(box.state.userShiftData.some((u) => u.user.name === "Ben")).toBe(true);
      expect(session.waiting()).toEqual({});
    }
  });
});

describe("acceptance list: late additions", () => {
  it("text that is not understood keeps the waiting card", async () => {
    const { box, session } = setup();
    const card = cardOf((await session.send("put Noa on gate sunday morning"))[0]);
    const replies = await session.send("blorp flarg");
    expect(replies).toHaveLength(2);
    noticeOf(replies[0], "not_understood");
    expect(replies[1]).toEqual({ type: "notice", code: "info", text: "The card above is still waiting." });
    expect(session.waiting().card?.id).toBe(card.id);
    expect(await session.decide(card.id, true)).toEqual([DONE]);
    expect(holder(box.state, "gate", 0, "06:00")).toBe("u_noa");
  });

  it("an empty roster: add post gate works, put Noa on gate gives empty_roster", async () => {
    const { box, session } = setup({
      ...seedState7d(),
      rosters: [{ ...seedState7d().rosters[0], hours: [], posts: [], assignments: [] }],
      userShiftData: [],
    });
    const add = cardOf((await session.send("add post gate"))[0]);
    expect(rowTexts(add)).toEqual(["Add post: gate"]);
    expect(await session.decide(add.id, true)).toEqual([DONE]);
    expect(box.state.rosters[0].posts.map((p) => p.value)).toEqual(["gate"]);
    const before = box.state;
    const replies = await session.send("put Noa on gate");
    expect(replies).toHaveLength(1);
    noticeOf(replies[0], "empty_roster");
    expect(box.state).toBe(before);
  });
});
