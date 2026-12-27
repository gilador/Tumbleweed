/** The model unloaded to free memory: the chat wakes it when a command needs it, and loses nothing. */
import { SUNDAY_NOON } from "../../__fixtures__/state";
import { applyChanges } from "../../applyCard";
import type { Card, ChatReply } from "../../types";
import type { FormsDoc, PlannerResponse } from "../contractTypes";
import { EngineReleasedError, type EngineStatus } from "../engineTypes";
import { createModelChatSession } from "../modelSession";
import { he } from "../strings";
import { fakeEngine, recorded, roster7d, type FakeEngine } from "../__fixtures__/session-helpers";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

const PUT = recorded("reply-assign-range");
const ASLEEP: EngineStatus = { phase: "asleep" };

/** `parse` / `plan`: what the first calls do instead of answering. */
function setup({ language, parse = [], plan = [] }: { language?: "he" | "en"; parse?: Error[]; plan?: Error[] } = {}) {
  const answer: PlannerResponse = PUT.response;
  const engine: FakeEngine = fakeEngine({
    parse: () => parse.shift() ?? PUT.forms,
    plan: () => plan.shift() ?? answer,
  });
  const box = { state: roster7d(), writes: 0, shown: 0 };
  let show = () => {};
  let n = 0;
  const session = createModelChatSession({
    getState: () => box.state,
    setState: (update) => {
      const next = update(box.state);
      if (next !== box.state) box.writes++;
      box.state = next;
    },
    engine,
    ...(language ? { language: () => language } : {}),
    now: () => SUNDAY_NOON,
    newId: () => `id${++n}`,
    whenVisible: () => {
      box.shown++;
      return hidden ? new Promise<void>((resolve) => (show = resolve)) : Promise.resolve();
    },
  });
  let hidden = false;
  return {
    box,
    engine,
    session,
    hide: () => (hidden = true),
    show: () => {
      hidden = false;
      show();
    },
  };
}

const kinds = (replies: ChatReply[]) => replies.map((r) => (r.type === "notice" ? `${r.type}:${r.code}` : r.type));
const cardOf = (replies: ChatReply[]): Card => {
  const r = replies.find((x) => x.type === "card");
  if (r?.type !== "card") throw new Error(`expected a card, got ${JSON.stringify(replies)}`);
  return r.card;
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("asleep", () => {
  it("a command wakes the model once and is answered", async () => {
    const { engine, session } = setup();
    engine.setStatus(ASLEEP);
    expect(kinds(await session.send(PUT.text))).toEqual(["card"]);
    expect(engine.loads()).toBe(1);
    expect(engine.calls.parse).toHaveLength(1);
  });

  it("the waiting card is the same one, and Yes writes it without the model", async () => {
    const { box, engine, session } = setup();
    const card = cardOf(await session.send(PUT.text));
    engine.setStatus(ASLEEP);
    expect(session.waiting().card).toBe(card);
    expect(kinds(await session.decide(card.id, true))).toEqual(["notice:applied"]);
    expect(box.writes).toBe(1);
    expect(engine.loads()).toBe(0);
  });

  it("a card whose roster changed wakes the model's planner and is shown again", async () => {
    const { box, engine, session } = setup();
    const card = cardOf(await session.send(PUT.text));
    box.state = applyChanges(box.state, [{ kind: "set_cell", rosterId: "roster-week", postId: "post_kitchen", hourId: "d6-h2", userId: "u_dawn" }]);
    engine.setStatus(ASLEEP);
    expect(kinds(await session.decide(card.id, true))).toEqual(["notice:stale", "card"]);
    expect(engine.loads()).toBe(1);
    expect(box.writes).toBe(0);
  });

  it("waits for a model that is already waking", async () => {
    const { engine, session } = setup();
    engine.setStatus({ phase: "starting", waking: true });
    const reply = session.send(PUT.text);
    await settle();
    expect(engine.calls.parse).toHaveLength(0);
    engine.setStatus({ phase: "ready" });
    expect(kinds(await reply)).toEqual(["card"]);
    expect(engine.loads()).toBe(0);
  });

  it("a question's button wakes the model and gives its answer, in Hebrew, applied once", async () => {
    const { box, engine, session } = setup({ language: "he" });
    const add = { forms: [{ form: "add", name: { said: "חמוטל" } }] } as FormsDoc;
    const ask = { kind: "question", reason: "person_or_post", answer_mode: "choices", said: "חמוטל", choices: [{ key: "person" }, { key: "post" }] } as PlannerResponse;
    const done = {
      kind: "card",
      changes: [{ op: "add_person", key: "new:חמוטל", name: "חמוטל" }],
      notes: [],
      not_done: [],
      blocked: [],
      confirmable: true,
      answers: [],
    } as unknown as PlannerResponse;
    engine.parse = async () => ({ raw: "", forms: add, ms: 1 });
    let released = false;
    engine.plan = async (_fixture, _forms, answers) => {
      if (!answers?.length) return ask;
      if (!released) {
        released = true;
        engine.setStatus(ASLEEP);
        throw new EngineReleasedError();
      }
      return done;
    };
    await session.send("תוסיף את חמוטל");
    engine.setStatus(ASLEEP);
    const question = session.waiting().question;
    if (!question) throw new Error("expected a question");
    expect(await session.choose(question.id, 0)).toEqual([{ type: "notice", code: "applied", text: "בוצע: הוספת איש צוות: חמוטל" }]);
    expect(box.writes).toBe(1);
    expect(engine.loads()).toBe(2);
  });

  it("a wake that fails says so and keeps the card", async () => {
    const { engine, session } = setup({ language: "he" });
    const card = cardOf(await session.send(PUT.text));
    engine.setStatus(ASLEEP);
    engine.load = async () => engine.setStatus({ phase: "error", message: "x" });
    const replies = await session.send("עוד משהו");
    expect(replies[0]).toEqual({ type: "notice", code: "info", text: he.modelFailed });
    expect(session.waiting().card).toBe(card);
  });

  it("a cleared file: says the model is loading, and does not hold the command for the download", async () => {
    const { engine, session } = setup({ language: "he" });
    engine.setStatus(ASLEEP);
    engine.load = () => {
      engine.setStatus({ phase: "downloading", loadedBytes: 0, totalBytes: null });
      return new Promise<void>(() => {});
    };
    expect(await session.send(PUT.text)).toEqual([{ type: "notice", code: "info", text: he.modelLoading }]);
    expect(engine.calls.parse).toHaveLength(0);
  });
});

describe("a wake that failed before", () => {
  it("Send tries once more, and answers", async () => {
    const { engine, session } = setup();
    engine.setStatus({ phase: "error", message: "x" });
    engine.load = async () => {
      engine.setStatus({ phase: "idle" });
      await settle();
      engine.setStatus({ phase: "starting", waking: true });
      engine.setStatus({ phase: "ready" });
    };
    expect(kinds(await session.send(PUT.text))).toEqual(["card"]);
  });

  it("failing again says that the model did not load, not that it is loading or misread", async () => {
    const { engine, session } = setup({ language: "he" });
    let loads = 0;
    engine.setStatus({ phase: "error", message: "x" });
    engine.load = async () => {
      loads++;
      engine.setStatus({ phase: "error", message: "x" });
    };
    expect(await session.send(PUT.text)).toEqual([{ type: "notice", code: "info", text: he.modelFailed }]);
    expect(loads).toBe(1);
  });

  it("a card whose roster changed is kept for the next try", async () => {
    const { box, engine, session } = setup();
    const card = cardOf(await session.send(PUT.text));
    box.state = applyChanges(box.state, [{ kind: "set_cell", rosterId: "roster-week", postId: "post_kitchen", hourId: "d6-h2", userId: "u_dawn" }]);
    engine.setStatus(ASLEEP);
    const load = engine.load;
    engine.load = async () => engine.setStatus({ phase: "error", message: "x" });
    expect(kinds(await session.decide(card.id, true))).toEqual(["notice:info", "notice:info"]);
    expect(session.waiting().card).toBe(card);
    engine.load = load;
    engine.setStatus(ASLEEP);
    expect(kinds(await session.decide(card.id, true))).toEqual(["notice:stale", "card"]);
    expect(box.writes).toBe(0);
  });
});

it("a cleared device asks about the download again, and does not say that the model is loading", async () => {
  const { engine, session } = setup({ language: "he" });
  engine.setStatus(ASLEEP);
  engine.load = async () => engine.setStatus({ phase: "needsConsent", slow: null });
  expect(await session.send(PUT.text)).toEqual([{ type: "notice", code: "info", text: he.modelFailed }]);
});

it("a wake that ends asleep waits for the next one instead of spinning", async () => {
  const { engine, session } = setup();
  engine.setStatus(ASLEEP);
  const load = engine.load;
  let loads = 0;
  engine.load = async () => void loads++;
  const reply = session.send(PUT.text);
  await settle();
  expect(loads).toBe(1);
  engine.load = load;
  void engine.load();
  expect(kinds(await reply)).toEqual(["card"]);
});

describe("released during a command", () => {
  it.each([
    ["the reading", { parse: 1, plan: 0 }],
    ["the planning", { parse: 0, plan: 1 }],
  ])("%s starts again when the app is back, and gives one card", async (_name, fail) => {
    const t = setup({
      language: "he",
      parse: fail.parse ? [new EngineReleasedError()] : [],
      plan: fail.plan ? [new EngineReleasedError()] : [],
    });
    const call = fail.parse ? "parse" : "plan";
    const original = t.engine[call].bind(t.engine) as (...args: unknown[]) => Promise<unknown>;
    let first = true;
    Object.assign(t.engine, {
      [call]: (...args: unknown[]) => {
        if (first) {
          first = false;
          t.engine.setStatus(ASLEEP);
        }
        return original(...args);
      },
    });
    t.hide();
    const reply = t.session.send(PUT.text);
    await settle();
    expect(t.box.shown).toBe(1);
    expect(t.engine.loads()).toBe(0);
    t.show();
    expect(kinds(await reply)).toEqual(["card"]);
    expect(t.engine.loads()).toBe(1);
    expect(t.box.writes).toBe(0);
  });

  it("another failure is not tried again", async () => {
    const { engine, session } = setup({ parse: [new Error("out of memory")] });
    expect(kinds(await session.send(PUT.text))).toEqual(["notice:info"]);
    expect(engine.calls.parse).toHaveLength(1);
  });
});
