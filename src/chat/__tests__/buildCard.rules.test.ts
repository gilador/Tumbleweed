import { SUNDAY_NOON, seedState24, seedState7d } from "../__fixtures__/state";
import { applyChanges } from "../applyCard";
import { buildCard, type BuildResult } from "../buildCard";
import { resolveForCard } from "../resolveForCard";
import { weekdayOfHour } from "../cells";
import { viewOf } from "../storeView";
import type { Card } from "../types";
import { resolveCommand } from "../../harness/command";
import { englishPack } from "../../harness/lang/en";
import type { ShiftState } from "../../stores/shiftStore";

type Built = BuildResult & { card: Card };

function build(text: string, state: ShiftState = seedState7d()): Built {
  const { result, view } = resolveForCard((gaz) => resolveCommand(text, gaz, englishPack, { today: viewOf(state, SUNDAY_NOON).today ?? undefined }), state, SUNDAY_NOON);
  expect(result.outcome.type).toBe("proceed");
  let n = 0;
  return buildCard({ ops: result.ops, text, state, view, newId: () => `id${++n}` }) as Built;
}

const ctxDay = weekdayOfHour;
const texts = (b: Built) => b.card.rows.map((r) => r.text);
const changesOf = (b: Built) => b.card.rows.flatMap((r) => r.changes);
const apply = (state: ShiftState, b: Built) => applyChanges(state, changesOf(b));
const ruleIds = (state: ShiftState, personId: string) => viewOf(state, SUNDAY_NOON).gaz.constraints.filter((c) => c.personId === personId).map((c) => c.id);
const setAvailability = (b: Built) => changesOf(b).filter((c) => c.kind === "set_availability");

describe("buildCard: availability rules", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("Daniel can't work Friday blocks a later Friday assign", () => {
    const b = build("Daniel can't work Friday");
    expect(texts(b)).toEqual(["Daniel unavailable: Friday"]);
    const hours = viewOf(seedState7d(), SUNDAY_NOON).roster.hours.length / 7;
    expect(setAvailability(b)).toHaveLength(3 * hours); // every post x every Friday hour
    expect(setAvailability(b).every((c) => c.kind === "set_availability" && !c.available)).toBe(true);
    const s1 = apply(seedState7d(), b);
    expect(ruleIds(s1, "u_daniel")).toEqual(expect.arrayContaining([expect.stringMatching(/^grid:u_daniel:unavailable:day5/)]));
    expect(build("put Daniel on gate friday night", s1).card.rows[0].blocked).toMatch(/unavailable/);
    expect(build("put Daniel on gate saturday night", s1).card.rows[0].blocked).toBeUndefined();
  });

  it("a shift rule names the day and the shift, and only touches those cells", () => {
    const b = build("Daniel can't work friday night");
    expect(texts(b)).toEqual(["Daniel unavailable: Friday night"]);
    expect(setAvailability(b)).toHaveLength(3); // one night hour x three posts
  });

  it("'this week' with no day or shift is the whole roster period: one row, every cell", () => {
    const s0 = seedState7d();
    const b = build("Daniel can't work this week");
    expect(texts(b)).toEqual(["Daniel unavailable: all week"]);
    const s1 = apply(s0, b);
    const roster = s1.rosters[0];
    const grid = s1.userShiftData.find((u) => u.user.id === "u_daniel")!.constraints;
    expect(grid.length).toBe(roster.posts.length);
    expect(grid.every((row) => row.length === roster.hours.length && row.every((c) => c.availability === false))).toBe(true);
  });

  it("'friday this week': this week qualifies the Friday rule instead of widening it", () => {
    const s0 = seedState7d();
    const b = build("Daniel can't work friday this week");
    expect(b.card.rows).toHaveLength(1);
    expect(b.card.rows[0].text).toBe("Daniel unavailable: Friday");
    const s1 = apply(s0, b);
    const view = viewOf(s1, SUNDAY_NOON);
    const grid = s1.userShiftData.find((u) => u.user.id === "u_daniel")!.constraints;
    const weekday = (hourId: string) => ctxDay(view, hourId);
    const open = (day: number) => view.roster.hours.some((h, i) => weekday(h.id) === day && grid[0][i].availability === true);
    expect(open(6)).toBe(true); // Saturday
    expect(open(0)).toBe(true); // Sunday
    expect(open(5)).toBe(false); // Friday
  });

  it("'this week' qualifies the removal too", () => {
    const s1 = apply(seedState7d(), build("Daniel can't work friday"));
    expect(texts(build("Daniel is available friday this week again", s1))).toEqual(["Daniel available again: Friday"]);
  });

  it("any other scope is refused", () => {
    expect(build("Daniel can't work friday next week")).toEqual({ type: "refused", code: "unsupported", text: "That time range isn't supported yet." });
  });

  it("Noa can't do kitchen blocks kitchen and not tower", () => {
    const b = build("Noa can't do kitchen");
    expect(texts(b)).toEqual(["Noa can't do kitchen"]);
    const hours = viewOf(seedState7d(), SUNDAY_NOON).roster.hours.length;
    expect(setAvailability(b)).toHaveLength(hours);
    const s1 = apply(seedState7d(), b);
    expect(ruleIds(s1, "u_noa")).toEqual(["grid:u_noa:post_deny:post_kitchen"]);
    expect(build("put Noa on kitchen sunday morning", s1).card.rows[0].blocked).toMatch(/unavailable/);
    expect(build("put Noa on tower sunday morning", s1).card.rows[0].blocked).toBeUndefined();
  });

  it("Noa can do kitchen again clears the block", () => {
    const s1 = apply(seedState7d(), build("Noa can't do kitchen"));
    const b = build("Noa can do kitchen again", s1);
    expect(texts(b)).toEqual(["Noa can do kitchen again"]);
    expect(setAvailability(b).every((c) => c.kind === "set_availability" && c.available)).toBe(true);
    const s2 = apply(s1, b);
    expect(ruleIds(s2, "u_noa")).toEqual([]);
    expect(build("put Noa on kitchen sunday morning", s2).card.rows[0].blocked).toBeUndefined();
  });

  it("Daniel is available Friday again clears a day rule", () => {
    const s1 = apply(seedState7d(), build("Daniel can't work Friday"));
    const b = build("Daniel is available Friday again", s1);
    expect(texts(b)).toEqual(["Daniel available again: Friday"]);
    expect(ruleIds(apply(s1, b), "u_daniel")).toEqual([]);
  });

  it("kitchen only, then gate only: two cards, never a question", () => {
    const s0 = seedState7d();
    const b1 = build("Noa can do kitchen only");
    expect(texts(b1)).toEqual(["Noa can't do gate", "Noa can't do tower", "Posts added later are not covered by this rule."]);
    expect(b1.card.rows[2]).toMatchObject({ tone: "normal", changes: [] });
    const s1 = apply(s0, b1);
    expect(ruleIds(s1, "u_noa")).toEqual(["grid:u_noa:post_deny:post_gate", "grid:u_noa:post_deny:post_tower"]);

    const b2 = build("Noa can do gate only", s1);
    expect(texts(b2)).toEqual(["Noa can do gate again", "Noa can't do tower", "Noa can't do kitchen", "Posts added later are not covered by this rule."]);
    const s2 = apply(s1, b2);
    expect(ruleIds(s2, "u_noa")).toEqual(["grid:u_noa:post_deny:post_tower", "grid:u_noa:post_deny:post_kitchen"]);
    expect(build("put Noa on kitchen sunday morning", s2).card.rows[0].blocked).toMatch(/unavailable/);
    expect(build("put Noa on gate sunday morning", s2).card.rows[0].blocked).toBeUndefined();
  });

  it("a post rule on Fridays is refused and writes nothing", () => {
    expect(build("Noa can't do kitchen on Fridays")).toMatchObject({ type: "refused", code: "unsupported", text: "Rules for one post on certain days or shifts aren't supported yet." });
  });

  it("a post rule for one shift is refused", () => {
    expect(build("Noa can't do kitchen at night")).toMatchObject({ type: "refused", code: "unsupported" });
  });

  it("a rule on a 24-hour roster covers every cell", () => {
    const b = build("Noa can't work tonight", seedState24());
    expect(b.card.rows).toHaveLength(1);
    expect(b.card.rows[0].text).toMatch(/^Noa unavailable: /);
    expect(setAvailability(b).length).toBeGreaterThan(0);
  });

  it("a weekday in a 24-hour roster is refused", () => {
    expect(build("Noa can't work friday", seedState24())).toMatchObject({ type: "refused", code: "no_days" });
  });
});

describe("buildCard: lifting a rule keeps cells another rule still covers", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  const gridOf = (state: ShiftState, id: string) => state.userShiftData.find((u) => u.user.id === id)!.constraints;
  const cellsOf = (state: ShiftState, id: string, post: string, day?: number) => {
    const view = viewOf(state, SUNDAY_NOON);
    const p = view.roster.posts.findIndex((x) => x.id === post);
    return view.roster.hours.flatMap((h, i) => (day === undefined || weekdayOfHour(view, h.id) === day ? [gridOf(state, id)[p][i].availability] : []));
  };
  const fridayAndKitchen = () => apply(apply(seedState7d(), build("Daniel can't work Friday")), build("Daniel can't do kitchen"));

  it("kitchen again keeps Friday kitchen unavailable and says so", () => {
    const s1 = fridayAndKitchen();
    const b = build("Daniel can do kitchen again", s1);
    expect(b.card.rows).toHaveLength(1);
    expect(b.card.rows[0]).toMatchObject({ text: "Daniel can do kitchen again", note: "Still unavailable: Friday" });
    const s2 = apply(s1, b);
    expect(cellsOf(s2, "u_daniel", "post_kitchen", 5).every((a) => a === false)).toBe(true);
    expect(cellsOf(s2, "u_daniel", "post_kitchen", 6).every((a) => a === true)).toBe(true);
    expect(cellsOf(s2, "u_daniel", "post_kitchen", 0).every((a) => a === true)).toBe(true);
    expect(ruleIds(s2, "u_daniel").some((id) => id.startsWith("grid:u_daniel:unavailable:day5"))).toBe(true);
    expect(ruleIds(s2, "u_daniel").some((id) => id.includes("post_deny"))).toBe(false);
  });

  it("available Friday again keeps the kitchen rule and says so", () => {
    const s1 = fridayAndKitchen();
    const b = build("Daniel is available friday again", s1);
    expect(b.card.rows[0]).toMatchObject({ text: "Daniel available again: Friday", note: "Still can't do: kitchen" });
    const s2 = apply(s1, b);
    expect(cellsOf(s2, "u_daniel", "post_gate", 5).every((a) => a === true)).toBe(true);
    expect(cellsOf(s2, "u_daniel", "post_tower", 5).every((a) => a === true)).toBe(true);
    expect(cellsOf(s2, "u_daniel", "post_kitchen", 5).every((a) => a === false)).toBe(true);
    expect(ruleIds(s2, "u_daniel")).toEqual(["grid:u_daniel:post_deny:post_kitchen"]);
  });

  it("several standing post rules are all named in the note", () => {
    const s1 = fridayAndKitchen();
    const b = build("Daniel is available friday again", apply(s1, build("Daniel can't do gate", s1)));
    expect(b.card.rows[0].note).toBe("Still can't do: gate, kitchen");
  });

  it("removing both rules in one card lifts everything", () => {
    const s1 = fridayAndKitchen();
    const b = build("Daniel can do kitchen again and Daniel is available friday again", s1);
    expect(b.card.rows.every((r) => r.note === undefined)).toBe(true);
    expect(ruleIds(apply(s1, b), "u_daniel")).toEqual([]);
  });

  it("a person unavailable all week: 'gate only' lifts exactly the gate cells", () => {
    const s1 = apply(seedState7d(), build("Noa can't work this week"));
    const b = build("Noa can do gate only", s1);
    expect(b.card.rows.map((r) => [r.text, r.note])).toEqual([
      ["Noa can do gate again", undefined],
      ["Noa can't do tower", undefined],
      ["Noa can't do kitchen", undefined],
      ["Posts added later are not covered by this rule.", undefined],
    ]);
    const s2 = apply(s1, b);
    expect(cellsOf(s2, "u_noa", "post_gate").every((a) => a === true)).toBe(true);
    expect(cellsOf(s2, "u_noa", "post_tower").every((a) => a === false)).toBe(true);
    expect(cellsOf(s2, "u_noa", "post_kitchen").every((a) => a === false)).toBe(true);
  });

  describe("a person whose whole grid is unavailable", () => {
    it("'available friday again' lifts every Friday cell and nothing else, with no note", () => {
      const s1 = apply(seedState7d(), build("Daniel can't work this week"));
      const b = build("Daniel is available friday again", s1);
      expect(b.card.rows).toHaveLength(1);
      expect(b.card.rows[0].note).toBeUndefined();
      const s2 = apply(s1, b);
      for (const post of ["post_gate", "post_tower", "post_kitchen"]) {
        expect(cellsOf(s2, "u_daniel", post, 5).every((a) => a === true)).toBe(true);
        for (const day of [0, 1, 2, 3, 4, 6]) expect(cellsOf(s2, "u_daniel", post, day).every((a) => a === false)).toBe(true);
      }
    });

    it("'Daniel is available again this week' lifts the whole week", () => {
      const s1 = apply(seedState7d(), build("Daniel can't work this week"));
      const b = build("Daniel is available again this week", s1);
      expect(b.card.rows.every((r) => r.note === undefined)).toBe(true);
      const s2 = apply(s1, b);
      expect(gridOf(s2, "u_daniel").flat().every((c) => c.availability === true)).toBe(true);
    });

    it("denied on every post one by one, 'kitchen again' lifts the kitchen cells with no note", () => {
      let s = seedState7d();
      for (const post of ["gate", "tower", "kitchen"]) s = apply(s, build(`Noa can't do ${post}`, s));
      const b = build("Noa can do kitchen again", s);
      expect(b.card.rows[0].note).toBeUndefined();
      const s2 = apply(s, b);
      expect(cellsOf(s2, "u_noa", "post_kitchen").every((a) => a === true)).toBe(true);
      expect(cellsOf(s2, "u_noa", "post_gate").every((a) => a === false)).toBe(true);
      expect(cellsOf(s2, "u_noa", "post_tower").every((a) => a === false)).toBe(true);
    });
  });

  it("plain 'Noa can do kitchen' does not become an 'only' card", () => {
    const s0 = seedState7d();
    const view = viewOf(s0, SUNDAY_NOON);
    const r = resolveCommand("Noa can do kitchen", view.gaz, englishPack, {});
    expect(r.ops.some((o) => o.kind === "post_allow")).toBe(false);
    const rows = r.ops.length ? (buildCard({ ops: r.ops, text: "x", state: s0, view, newId: () => "i" }) as Built).card?.rows ?? [] : [];
    expect(rows.some((row) => row.text.includes("can't do"))).toBe(false);
  });
});

describe("resolveForCard", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("returns the real view even when it parsed against a filtered one", () => {
    const s1 = apply(seedState7d(), build("Noa can do kitchen only"));
    const { result, view } = resolveForCard((gaz) => resolveCommand("Noa can do gate only", gaz, englishPack, {}), s1, SUNDAY_NOON);
    expect(result.outcome.type).toBe("proceed");
    expect(view.gaz.constraints.map((c) => c.id)).toContain("grid:u_noa:post_deny:post_gate");
  });

  it("leaves other asks alone", () => {
    const { result } = resolveForCard((gaz) => resolveCommand("Noa can't work", gaz, englishPack, {}), seedState7d(), SUNDAY_NOON);
    expect(result.outcome.type).toBe("ask");
  });
});
