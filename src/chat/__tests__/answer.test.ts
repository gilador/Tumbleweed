import { SUNDAY_NOON, seedState24, seedState7d } from "../__fixtures__/state";
import { answerQuery } from "../answer";
import { viewOf } from "../storeView";
import { resolveCommand, type QuerySpec } from "../../harness/command";
import { englishPack } from "../../harness/lang/en";
import type { ShiftState } from "../../stores/shiftStore";

beforeAll(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
});

function ask(text: string, state: ShiftState, now: Date = SUNDAY_NOON): string | null {
  const view = viewOf(state, now);
  const res = resolveCommand(text, view.gaz, englishPack, { today: view.today ?? undefined });
  const op = res.ops.find((o) => o.type === "query");
  if (!op?.query) throw new Error(`no query for "${text}"`);
  return answerQuery(op.query, state, view);
}

const seed = () =>
  seedState7d({
    assign: [
      ["Noa", "gate", 1, "06:00"],
      ["Daniel", "gate", 1, "14:00"],
      ["Noa", "tower", 0, "22:00"],
      ["Eve", "gate", 2, "06:00"],
    ],
  });

describe("answerQuery", () => {
  it("lists who is on a post for a day, in roster order", () => {
    expect(ask("who is on the gate monday", seed())).toBe("Monday morning: Noa\nMonday afternoon: Daniel");
  });

  it("says when nobody is there", () => {
    expect(ask("who is on the gate thursday", seed())).toBe("Nobody is on gate on Thursday.");
  });

  it("lists a person's shifts with the post", () => {
    expect(ask("what are Noa's shifts", seed())).toBe("Sunday night: tower\nMonday morning: gate");
  });

  it("says when a person has no shifts", () => {
    expect(ask("what are Dawn's shifts", seed())).toBe("Dawn isn't on any shift.");
  });

  it("lists the people free in a shift, leaving out the assigned and the unavailable", () => {
    const state = seed();
    const roster = state.rosters[0];
    const h = roster.hours.findIndex((x) => x.value === "5·22:00");
    state.userShiftData[5] = {
      ...state.userShiftData[5],
      constraints: roster.posts.map((p) => roster.hours.map((hr, i) => ({ postID: p.id, hourID: hr.id, availability: i !== h }))),
    };
    roster.assignments[0][h] = "u_noa";
    expect(ask("who is free friday night", state)).toBe("Friday night: Daniel, Jonathan, Emmanuel, Eve");
  });

  describe("free, about one person or one post", () => {
    /** Eve unavailable on every post Sunday night, and on the gate only Monday morning; Noa on tower Sunday night. */
    const state = () => {
      const s = seed();
      const roster = s.rosters[0];
      const sunNight = roster.hours.findIndex((x) => x.value === "0·22:00");
      const monMorning = roster.hours.findIndex((x) => x.value === "1·06:00");
      s.userShiftData[4] = {
        ...s.userShiftData[4],
        constraints: roster.posts.map((p, pi) => roster.hours.map((hr, i) => ({ postID: p.id, hourID: hr.id, availability: !(i === sunNight || (i === monMorning && pi === 0)) }))),
      };
      return s;
    };

    it("answers about the person only", () => {
      expect(ask("is Daniel free sunday night", state())).toBe("Yes, Daniel is free Sunday night.");
      expect(ask("is Noa free sunday night", state())).toBe("No, Noa is on tower Sunday night.");
      expect(ask("is Eve free sunday night", state())).toBe("No, Eve is unavailable Sunday night.");
    });

    it("free for a post: not assigned in that hour and available on that post", () => {
      expect(ask("is anyone free on the gate monday morning", state())).toBe("Monday morning: Daniel, Jonathan, Emmanuel, Dawn");
    });
  });

  describe("free, with a post that requires a qualification", () => {
    /** `posts` require barman; only Dawn holds it. */
    const state = (posts: string[], level: "required" | "preferred" = "required") => {
      const s = seed();
      s.qualifications = [{ id: "q-bar", name: "barman" }];
      s.rosters[0].posts = s.rosters[0].posts.map((p) => (posts.includes(p.value) ? { ...p, requirements: [{ qualificationId: "q-bar", level }] } : p));
      s.userShiftData[5] = { ...s.userShiftData[5], user: { ...s.userShiftData[5].user, qualificationIds: ["q-bar"] } };
      return s;
    };

    it("leaves out people who lack it", () => {
      expect(ask("is anyone free on the gate sunday morning", state(["gate"]))).toBe("Sunday morning: Dawn");
      expect(ask("is anyone free on the tower sunday morning", state(["gate"]))).toBe("Sunday morning: Noa, Daniel, Jonathan, Emmanuel, Eve, Dawn");
      expect(ask("who is free sunday morning", state(["gate", "tower", "kitchen"]))).toBe("Sunday morning: Dawn");
    });

    it("about one person: says it is the qualification, not availability", () => {
      const q = { kind: "free", personId: "u_noa", day: "sunday", slotId: "slot@06:00" } as QuerySpec;
      const answer = (query: QuerySpec, s: ShiftState) => answerQuery(query, s, viewOf(s, SUNDAY_NOON));
      expect(answer({ ...q, postId: "post_gate" }, state(["gate"]))).toBe("No, Noa is not qualified for gate Sunday morning, missing: barman.");
      expect(answer(q, state(["gate"]))).toBe("Yes, Noa is free Sunday morning.");
      expect(answer(q, state(["gate", "tower", "kitchen"]))).toBe("No, Noa is not qualified for any available post Sunday morning.");
    });

    it("a preferred one leaves out nobody", () => {
      const text = "is anyone free on the gate sunday morning";
      expect(ask(text, state(["gate"], "preferred"))).toBe(ask(text, seed()));
    });
  });

  it("answers a symbolic day through today", () => {
    expect(ask("who is on the gate tomorrow", seed())).toBe("Monday morning: Noa\nMonday afternoon: Daniel");
  });

  it("gives null for a symbolic day when today is unknown", () => {
    const view = viewOf(seed(), SUNDAY_NOON);
    expect(answerQuery({ kind: "assignments", day: "today" }, seed(), { ...view, today: null })).toBeNull();
  });

  it("lists people and posts", () => {
    expect(ask("list the people", seed())).toBe("People: Noa, Daniel, Jonathan, Emmanuel, Eve, Dawn.");
    expect(ask("list posts", seed())).toBe("Posts: gate, tower, kitchen.");
  });

  it("answers in a roster without dates", () => {
    const state = seedState24();
    state.rosters[0].assignments[0][0] = "u_noa";
    expect(ask("who is on the gate", state)).toBe("morning: Noa");
  });

  it("gives null for other kinds and for a day in a dateless roster", () => {
    const view = viewOf(seed(), SUNDAY_NOON);
    for (const kind of ["conflicts", "pending", "constraints", "staffing", "gaps", "aggregate"] as QuerySpec["kind"][]) {
      expect(answerQuery({ kind }, seed(), view)).toBeNull();
    }
    const s24 = seedState24();
    expect(answerQuery({ kind: "assignments", day: "monday" }, s24, viewOf(s24, SUNDAY_NOON))).toBeNull();
  });
});
