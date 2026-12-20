import { SUNDAY_NOON, seedState7d } from "../__fixtures__/state";
import { applyChanges } from "../applyCard";
import { buildCard } from "../buildCard";
import { replyForOutcome } from "../questions";
import { viewOf } from "../storeView";
import { resolveCommand, type CommandResult } from "../../harness/command";
import { englishPack } from "../../harness/lang/en";
import { generateWeeklyDynamicHours, getDefaultConstraints } from "../../service/shiftManagerUtils";
import type { ShiftState } from "../../stores/shiftStore";
import type { ChatReply, Question } from "../types";

jest.spyOn(console, "log").mockImplementation(() => {});

/** The seed plus people "Dana Tower" and "Dana Levi". */
function withDanas(state: ShiftState): ShiftState {
  const base = state.userShiftData[0].constraints;
  return {
    ...state,
    userShiftData: [
      ...state.userShiftData,
      { user: { id: "u_dt", name: "Dana Tower" }, constraints: base, totalAssignments: 0 },
      { user: { id: "u_dl", name: "Dana Levi" }, constraints: base, totalAssignments: 0 },
    ],
  };
}

/** The seed with six shifts a day (06, 10, 14, 18, 22, 02), so "night" and "morning" cover several shifts. */
function sixShifts(): ShiftState {
  const state = seedState7d();
  const roster = state.rosters[0];
  roster.hours = generateWeeklyDynamicHours("06:00", "06:00", roster.posts.length, state.userShiftData.length, 6);
  roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
  state.userShiftData = state.userShiftData.map((u) => ({ ...u, constraints: getDefaultConstraints(roster.posts, roster.hours) }));
  return state;
}

function run(text: string, state: ShiftState = seedState7d()) {
  const view = viewOf(state, SUNDAY_NOON);
  const result: CommandResult = resolveCommand(text, view.gaz, englishPack, { today: view.today ?? undefined });
  let n = 0;
  const reply = replyForOutcome(result, text, view, () => `q${++n}`);
  return { view, result, reply };
}

const withNoaShifts = () => seedState7d({ assign: [["Noa", "gate", 1, "06:00"]] });

const asQuestion = (r: ChatReply | null): Question => {
  if (r?.type !== "question") throw new Error(`expected a question, got ${JSON.stringify(r)}`);
  return r.question;
};

describe("replyForOutcome", () => {
  it("is null when the parser can proceed", () => {
    expect(run("put Noa on gate sunday morning").reply).toBeNull();
  });

  it("asks person or post for an unknown name on a plain add", () => {
    const q = asQuestion(run("add Zed").reply);
    expect(q.text).toBe("Is Zed a person or a post?");
    expect(q.options).toEqual([
      { label: "Add as person", command: "add person Zed", confirms: true },
      { label: "Add as post", command: "add post Zed", confirms: true },
      { label: "Cancel", command: "" },
    ]);
  });

  it.each(["add Tom and Jerry", "add Ben, Zed", "add Zed and put Noa on gate"])("%s: the question says the rest is not handled and its buttons do not confirm", (text) => {
    const q = asQuestion(run(text).reply);
    expect(q.text).toMatch(/^Is \w+ a person or a post\? I'll handle only this part\. Send the rest again afterwards\.$/);
    expect(q.options.map((o) => o.label)).toEqual(["Add as person", "Add as post", "Cancel"]);
    expect(q.options.some((o) => o.confirms)).toBe(false);
  });

  it("offers a fuzzy name as Yes / No, the No meaning drop it", () => {
    const q = asQuestion(run("put Noaa on gate sunday morning").reply);
    expect(q.text).toBe("Did you mean Noa?");
    expect(q.options).toEqual([
      { label: "Yes, Noa", command: "put Noa on gate sunday morning", confirms: true },
      { label: "No", command: "" },
    ]);
    expect([q.yes, q.no]).toEqual([0, 1]);
  });

  it("replaces the right span in a second clause", () => {
    const q = asQuestion(run("put Eve on tower monday morning and Noaa on gate sunday morning").reply);
    expect(q.options[0].command).toBe("put Eve on tower monday morning and Noa on gate sunday morning");
  });

  it("offers to add a person who is not on the roster", () => {
    const q = asQuestion(run("put Zed on gate sunday morning").reply);
    expect(q.text).toBe("Zed isn't on the roster.");
    expect(q.options).toEqual([{ label: "Add Zed", command: "add person Zed", confirms: true, resend: "put Zed on gate sunday morning" }]);
  });

  it("asks roster or shifts for remove", () => {
    const q = asQuestion(run("remove Noa", withNoaShifts()).reply);
    expect(q.options).toEqual([
      { label: "Roster", command: "remove Noa from the roster", confirms: true },
      { label: "Shifts only", command: "take Noa off all shifts", confirms: true },
    ]);
  });

  it("lists both candidates when a name fits two people", () => {
    const { reply } = run("put Dana Tevir on gate sunday at 10:00", withDanas(seedState7d()));
    const q = asQuestion(reply);
    expect(q.options).toEqual([
      { label: "Dana Levi", command: "put Dana Levi on gate sunday at 10:00", confirms: true },
      { label: "Dana Tower", command: "put Dana Tower on gate sunday at 10:00", confirms: true },
    ]);
  });

  it("asks which shift when several start inside the word's window", () => {
    const q = asQuestion(run("put Noa on gate sunday night", sixShifts()).reply);
    expect(q.text).toBe("Which night shift?");
    expect(q.options).toEqual([
      { label: "22:00", command: "put Noa on gate sunday at 22:00", confirms: true },
      { label: "02:00", command: "put Noa on gate sunday at 02:00", confirms: true },
    ]);
  });

  it("keeps the implied day of 'tonight'", () => {
    const q = asQuestion(run("put Noa on gate tonight", sixShifts()).reply);
    expect(q.options[0].command).toBe("put Noa on gate today at 22:00");
  });

  it("says there is no such shift when none starts in the window", () => {
    const { reply } = run("put Noa on gate sunday evening");
    expect(reply).toEqual({ type: "notice", code: "no_such_shift", text: "There is no evening shift. Shifts: morning, afternoon, night." });
  });

  it("turns info into a notice with the parser's message", () => {
    const { reply, result } = run("add person Noa");
    expect(reply).toEqual({ type: "notice", code: "info", text: result.outcome.type === "info" ? result.outcome.message : "?" });
  });

  it("asks without options when there are no fixed choices", () => {
    for (const text of ["put Noa on gate", "put Noa on gate sunday"]) {
      const { reply, result } = run(text);
      const q = asQuestion(reply);
      expect(q.options).toEqual([]);
      expect(q.text).toBe(result.outcome.type === "ask" ? result.outcome.message : "?");
    }
  });

  it("offers shared first names as a choice instead of offering to add her", () => {
    const state = withDanas(seedState7d());
    const q = asQuestion(run("put Dana on gate sunday morning", state).reply);
    expect(q.text).toBe("Which Dana?");
    expect(q.options).toEqual([
      { label: "Dana Tower", command: "put Dana Tower on gate sunday morning", confirms: true },
      { label: "Dana Levi", command: "put Dana Levi on gate sunday morning", confirms: true },
    ]);
    const view = viewOf(state, SUNDAY_NOON);
    for (const [i, id] of ["u_dt", "u_dl"].entries()) {
      const res = resolveCommand(q.options[i].command, view.gaz, englishPack, { today: view.today ?? undefined });
      expect(res.outcome.type).toBe("proceed");
      expect(res.ops[0]).toMatchObject({ type: "assign", personId: id });
    }
  });

  it("says a query about an unknown name is not on the roster", () => {
    expect(run("when does Zed work").reply).toEqual({ type: "notice", code: "not_on_roster", text: "Zed isn't on the roster — add it first?" });
  });

  it("keeps the possessive when asking which person", () => {
    const q = asQuestion(run("what are Dana's shifts", withDanas(seedState7d())).reply);
    expect(q.options[0].command).toBe("what are Dana Tower's shifts");
  });

  it("confirms a likely post with Yes / No", () => {
    const q = asQuestion(run("add parking lot").reply);
    expect(q.options).toEqual([
      { label: "Yes", command: "add post parking lot", confirms: true },
      { label: "No", command: "" },
    ]);
    expect([q.yes, q.no]).toEqual([0, 1]);
  });

  it("says a name that collides with a post is not supported yet", () => {
    const { reply, result } = run("add person gate");
    expect(reply).toEqual({ type: "notice", code: "unsupported", text: `${result.outcome.type === "ask" ? result.outcome.message : "?"} That isn't supported yet.` });
  });

  it("always gives a yes/no ask buttons or an unsupported notice", () => {
    const yesNo: [string, "question" | "notice"][] = [
      ["add parking lot", "question"], // confirm_post
      ["add Zed", "question"], // is_person
      ["add person gate", "notice"], // label_collision
    ];
    for (const [text, kind] of yesNo) {
      const { reply, result } = run(text);
      expect(result.outcome).toMatchObject({ type: "ask" });
      expect((result.outcome as { options: string[] }).options.length).toBeGreaterThan(0);
      expect(reply?.type).toBe(kind);
      if (reply?.type === "question") expect(reply.question.options.length).toBeGreaterThan(0);
    }
  });

  it("replaces the second occurrence when that one is flagged", () => {
    const text = "put Noa on gate sunday morning and Noaa on gate monday morning";
    const q = asQuestion(run(text, seedState7d()).reply);
    expect(q.options[0].command).toBe("put Noa on gate sunday morning and Noa on gate monday morning");
  });

  it("says it did not understand unrecognized text", () => {
    expect(run("blah blah").reply).toEqual({
      type: "notice",
      code: "not_understood",
      text: 'I didn\'t understand that. Try: "put Noa on gate sunday morning" or "who is on tower monday".',
    });
  });
});

describe("the remove buttons", () => {
  const state = () =>
    seedState7d({
      assign: [
        ["Noa", "gate", 0, "06:00"],
        ["Noa", "tower", 1, "14:00"],
        ["Noa", "kitchen", 1, "22:00"],
        ["Daniel", "gate", 1, "06:00"],
      ],
    });
  const resolve = (text: string, s: ShiftState) => {
    const view = viewOf(s, SUNDAY_NOON);
    const res = resolveCommand(text, view.gaz, englishPack, { today: view.today ?? undefined });
    let n = 0;
    const built = buildCard({ ops: res.ops, text, state: s, view, newId: () => `id${++n}` });
    return { res, built };
  };
  const optionCommand = (label: string) => asQuestion(run("remove Noa", state()).reply).options.find((o) => o.label === label)!.command;
  const cellsOf = (s: ShiftState, id: string) => s.rosters[0].assignments.flat().filter((x) => x === id).length;

  it("Shifts only unassigns every cell of Noa and keeps her on the roster", () => {
    const s = state();
    const { res, built } = resolve(optionCommand("Shifts only"), s);
    const writes = res.ops.filter((o) => o.type !== "query");
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((o) => o.type === "unassign" && o.personId === "u_noa")).toBe(true);
    expect(res.ops.some((o) => o.type === "remove_person")).toBe(false);
    if (!("card" in built)) throw new Error(`refused: ${JSON.stringify(built)}`);
    const after = applyChanges(s, built.card.rows.flatMap((r) => r.changes));
    expect(cellsOf(after, "u_noa")).toBe(0);
    expect(cellsOf(after, "u_daniel")).toBe(1);
    expect(after.userShiftData.some((u) => u.user.id === "u_noa")).toBe(true);
  });

  it("Roster removes the person", () => {
    const s = state();
    const { res, built } = resolve(optionCommand("Roster"), s);
    expect(res.ops.filter((o) => o.type !== "query").map((o) => o.type)).toEqual(["remove_person"]);
    if (!("card" in built)) throw new Error(`refused: ${JSON.stringify(built)}`);
    const after = applyChanges(s, built.card.rows.flatMap((r) => r.changes));
    expect(after.userShiftData.some((u) => u.user.id === "u_noa")).toBe(false);
  });
});

describe("every option command resolves without the same question", () => {
  const cases: [string, () => ShiftState][] = [
    ["add Zed", () => seedState7d()],
    ["add parking lot", () => seedState7d()],
    ["put Dana on gate sunday morning", () => withDanas(seedState7d())],
    ["put Noaa on gate sunday morning", () => seedState7d()],
    ["put Zed on gate sunday morning", () => seedState7d()],
    ["remove Noa", withNoaShifts],
    ["put Dana Tevir on gate sunday at 10:00", () => withDanas(seedState7d())],
    ["put Noa on gate sunday night", () => sixShifts()],
    ["put Noa on gate tonight", () => sixShifts()],
    ["put Noa on gate sunday tonight", () => sixShifts()],
    ["put Noa on gate sunday morning", () => sixShifts()],
  ];
  it.each(cases)("%s", (text, makeState) => {
    const state = makeState();
    const { reply, result } = run(text, state);
    const q = asQuestion(reply);
    expect(q.options.length).toBeGreaterThan(0); // no yes/no or which question may come back without buttons
    for (const option of q.options.filter((o) => o.command)) {
      const again = run(option.command, state);
      const was = result.outcome;
      const now = again.result.outcome;
      const same = now.type === was.type && (now.type === "ask" || now.type === "block") && was.type === now.type && now.reason === (was as typeof now).reason;
      expect({ command: option.command, same }).toEqual({ command: option.command, same: false });
      expect(again.result.outcome.type === "unrecognized").toBe(false);
    }
  });
});
