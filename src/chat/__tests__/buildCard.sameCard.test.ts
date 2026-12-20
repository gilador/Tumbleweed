/**
 * Rows that depend on other rows of the same card, and on rules and cells already in the store:
 * rules carried to a post the chat adds, ops on something an earlier row removes, availability set
 * by an earlier row, and the notes for double booking and for assignments a new rule leaves.
 */
import { SUNDAY_NOON, seedState7d } from "../__fixtures__/state";
import { applyChanges } from "../applyCard";
import { buildCard, type BuildResult } from "../buildCard";
import { weekdayOfHour } from "../cells";
import { resolveForCard } from "../resolveForCard";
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

const texts = (b: Built) => b.card.rows.map((r) => r.text);
const changesOf = (b: Built) => b.card.rows.flatMap((r) => r.changes);
const apply = (state: ShiftState, b: Built) => applyChanges(state, changesOf(b));
const ruleIds = (state: ShiftState, personId: string) => viewOf(state, SUNDAY_NOON).gaz.constraints.filter((c) => c.personId === personId).map((c) => c.id);
const FRIDAY = 5;

/** Availability of one person's cells on one post, split by Friday / other days. */
function postCells(state: ShiftState, personId: string, post: string) {
  const view = viewOf(state, SUNDAY_NOON);
  const roster = view.roster;
  const p = roster.posts.findIndex((x) => x.value === post);
  const row = state.userShiftData.find((u) => u.user.id === personId)!.constraints[p];
  const friday = roster.hours.flatMap((h, i) => (weekdayOfHour(view, h.id) === FRIDAY ? [row[i].availability] : []));
  const rest = roster.hours.flatMap((h, i) => (weekdayOfHour(view, h.id) !== FRIDAY ? [row[i].availability] : []));
  return { friday, rest };
}

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe("adding a post carries standing time rules to it", () => {
  /** Daniel can't work Friday and can't do kitchen, both applied. */
  const fridayAndKitchen = () => {
    const s1 = apply(seedState7d(), build("Daniel can't work Friday"));
    return apply(s1, build("Daniel can't do kitchen", s1));
  };

  it("the reviewer's sequence: the Friday rule survives 'add post parking'", () => {
    const s2 = fridayAndKitchen();
    const add = build("add post parking", s2);
    expect(texts(add)).toEqual(["Add post: parking", "Daniel stays unavailable Friday on parking"]);
    const s3 = apply(s2, add);
    expect(ruleIds(s3, "u_daniel")).toEqual(expect.arrayContaining([expect.stringMatching(/^grid:u_daniel:unavailable:day5/)]));
    expect(postCells(s3, "u_daniel", "parking")).toMatchObject({ friday: [false, false, false] });
    expect(postCells(s3, "u_daniel", "parking").rest.every(Boolean)).toBe(true);

    expect(build("put Daniel on parking friday night", s3).card.rows[0].blocked).toBe("Daniel is marked unavailable there");

    const again = build("Daniel can do kitchen again", s3);
    expect(again.card.rows[0].note).toBe("Still unavailable: Friday");
    const s4 = apply(s3, again);
    expect(postCells(s4, "u_daniel", "kitchen").friday.every((a) => a === false)).toBe(true);
    expect(postCells(s4, "u_daniel", "kitchen").rest.every(Boolean)).toBe(true);
  });

  it("one row per person, every rule label, right after the add-post row", () => {
    let s = apply(seedState7d(), build("Daniel can't work Friday"));
    s = apply(s, build("Daniel can't work nights", s));
    s = apply(s, build("Eve can't work Monday", s));
    const add = build("add post parking and put Noa on gate sunday morning", s);
    expect(texts(add)).toEqual([
      "Add post: parking",
      "Daniel stays unavailable Friday, night on parking",
      "Eve stays unavailable Monday on parking",
      "Noa → gate, Sunday morning",
    ]);
    expect(add.card.rows[1].changes.every((c) => c.kind === "set_availability" && !c.available)).toBe(true);
    expect(add.card.rows[1].changes).toHaveLength(3 + 6); // three Friday hours, six other nights
  });

  it("a rule made earlier in the same card is carried too", () => {
    const state = seedState7d();
    const b = build("Daniel can't work Friday and add post parking", state);
    expect(texts(b)).toEqual(["Daniel unavailable: Friday", "Add post: parking", "Daniel stays unavailable Friday on parking"]);
    const after = apply(state, b);
    expect(ruleIds(after, "u_daniel")).toEqual(expect.arrayContaining([expect.stringMatching(/^grid:u_daniel:unavailable:day5/)]));
    expect(build("put Daniel on parking friday night", after).card.rows[0].blocked).toBe("Daniel is marked unavailable there");
  });

  it("a rule standing before the card and the same rule again in it: named once", () => {
    const s = apply(seedState7d(), build("Daniel can't work Friday"));
    expect(texts(build("Daniel can't work Friday and add post parking", s))).toContain("Daniel stays unavailable Friday on parking");
  });

  it("nobody with a rule: just the post", () => {
    expect(texts(build("add post parking"))).toEqual(["Add post: parking"]);
  });

  it("a person removed earlier in the card is not carried", () => {
    const s = apply(seedState7d(), build("Daniel can't work Friday"));
    const b = build("remove Daniel and add post parking", s);
    expect(texts(b)).not.toContain("Daniel stays unavailable Friday on parking");
    expect(() => apply(s, b)).not.toThrow();
  });
});

describe("an op on something an earlier row of the card removes", () => {
  it("remove the tower and put Noa on tower: refused", () => {
    expect(build("remove the tower and put Noa on tower sunday morning")).toEqual({
      type: "refused",
      code: "not_understood",
      text: "That would remove tower and then use it in the same card. Send those as separate commands.",
    });
  });

  it("remove Noa and put Noa on tower: refused", () => {
    expect(build("remove Noa from the roster and put Noa on tower sunday night")).toEqual({
      type: "refused",
      code: "not_understood",
      text: "That would remove Noa and then use it in the same card. Send those as separate commands.",
    });
  });

  it("remove the tower and Noa can't work friday: the rule covers the posts left, and the card applies", () => {
    const state = seedState7d();
    const b = build("remove the tower and Noa can't work friday", state);
    expect(texts(b)).toEqual(["Remove post: tower", "Noa unavailable: Friday"]);
    expect(changesOf(b).some((c) => c.kind === "set_availability" && c.postId === "post_tower")).toBe(false);
    const after = apply(state, b);
    expect(after.rosters[0].posts.map((p) => p.value)).toEqual(["gate", "kitchen"]);
    expect(ruleIds(after, "u_noa")).toEqual(expect.arrayContaining([expect.stringMatching(/^grid:u_noa:unavailable:day5/)]));
  });

  it("a rule after an added post covers the new post too", () => {
    const b = build("add post parking and Noa can't work friday");
    const parking = changesOf(b).find((c) => c.kind === "add_post")!;
    expect(changesOf(b).filter((c) => c.kind === "set_availability" && parking.kind === "add_post" && c.postId === parking.postId)).toHaveLength(3);
    expect(ruleIds(apply(seedState7d(), b), "u_noa")).toEqual(expect.arrayContaining([expect.stringMatching(/unavailable:day5/)]));
  });
});

describe("availability set earlier in the same card", () => {
  it("a rule before an assign blocks it", () => {
    const b = build("Noa can't work sunday and put Noa on gate sunday morning");
    expect(b.card.rows[1]).toMatchObject({ text: "Noa → gate, Sunday morning", blocked: "Noa is marked unavailable there" });
  });

  it("an assign before the rule: the rule row says the shift stays", () => {
    const b = build("put Noa on gate sunday morning and Noa can't work sunday");
    expect(b.card.rows[0].blocked).toBeUndefined();
    expect(b.card.rows[1]).toMatchObject({ text: "Noa unavailable: Sunday", note: "Noa still has 1 shift in that time. They are not removed." });
  });
});

describe("conflicts the card notes", () => {
  it("two posts in the same hour in one card", () => {
    const b = build("put Noa on gate sunday morning and tower sunday morning");
    expect(b.card.rows[0].note).toBeUndefined();
    expect(b.card.rows[1]).toMatchObject({ text: "Noa → tower, Sunday morning", note: "Noa is also on gate then" });
  });

  it("a post the person already holds in the live roster, joined with the replace note", () => {
    const state = seedState7d({ assign: [["Noa", "gate", 0, "06:00"], ["Daniel", "tower", 0, "06:00"]] });
    const b = build("put Noa on tower sunday morning", state);
    expect(b.card.rows[0]).toMatchObject({ tone: "warning", note: "replaces Daniel; Noa is also on gate then" });
  });

  it("a new time rule over assignments the person holds", () => {
    const state = seedState7d({ assign: [["Daniel", "gate", 5, "06:00"], ["Daniel", "tower", 5, "14:00"], ["Daniel", "gate", 4, "06:00"]] });
    const b = build("Daniel can't work Friday", state);
    expect(b.card.rows[0].note).toBe("Daniel still has 2 shifts in that time. They are not removed.");
    expect(apply(state, b).rosters[0].assignments.flat().filter((x) => x === "u_daniel")).toHaveLength(3);
  });

  it("a new post rule over an assignment the person holds", () => {
    const state = seedState7d({ assign: [["Daniel", "gate", 5, "06:00"]] });
    expect(build("Daniel can't do gate", state).card.rows[0].note).toBe("Daniel still has 1 shift in that time. They are not removed.");
    expect(build("Daniel can't do kitchen", state).card.rows[0].note).toBeUndefined();
  });
});

describe("two rules for one person in one card do not undo each other", () => {
  const noaRules = (s: ShiftState) => viewOf(s, SUNDAY_NOON).gaz.constraints.filter((c) => c.personId === "u_noa");
  const afterKitchenRule = () => {
    const s = seedState7d();
    return apply(s, build("Noa can't do kitchen", s));
  };
  const afterFridayRule = () => {
    const s = seedState7d();
    return apply(s, build("Noa can't work friday", s));
  };

  it("a new Friday rule is kept when the same card lifts the stored kitchen rule", () => {
    const s0 = afterKitchenRule();
    const b = build("Noa can't work friday and Noa can do kitchen again", s0);
    expect(b.card.rows.find((r) => r.text === "Noa can do kitchen again")?.note).toBe("Still unavailable: Friday");
    const s1 = apply(s0, b);
    expect(postCells(s1, "u_noa", "kitchen").friday.every((a) => a === false)).toBe(true);
    expect(postCells(s1, "u_noa", "kitchen").rest.every(Boolean)).toBe(true);
    expect(noaRules(s1).map((c) => c.kind)).toEqual(["unavailable"]);
    expect(noaRules(s1)[0]).toMatchObject({ day: FRIDAY });
  });

  it("a new kitchen rule is kept when the same card lifts the stored Friday rule", () => {
    const s0 = afterFridayRule();
    const b = build("Noa can't do kitchen and Noa can work friday again", s0);
    expect(b.card.rows.find((r) => r.text === "Noa available again: Friday")?.note).toBe("Still can't do: kitchen");
    const s1 = apply(s0, b);
    expect(postCells(s1, "u_noa", "kitchen").friday.every((a) => a === false)).toBe(true);
    expect(postCells(s1, "u_noa", "gate").friday.every(Boolean)).toBe(true);
    expect(postCells(s1, "u_noa", "tower").friday.every(Boolean)).toBe(true);
    expect(noaRules(s1).map((c) => c.kind)).toEqual(["post_deny"]);
    expect(noaRules(s1)[0].postIds).toEqual([viewOf(s1, SUNDAY_NOON).gaz.posts.find((p) => p.name === "kitchen")!.id]);
  });

  it("the reverse orders (lift first) end in the same state", () => {
    const k0 = afterKitchenRule();
    const kFirst = apply(k0, build("Noa can do kitchen again and Noa can't work friday", k0));
    const kForward = apply(k0, build("Noa can't work friday and Noa can do kitchen again", k0));
    expect(kFirst.userShiftData.find((u) => u.user.id === "u_noa")!.constraints).toEqual(kForward.userShiftData.find((u) => u.user.id === "u_noa")!.constraints);

    const f0 = afterFridayRule();
    const fFirst = apply(f0, build("Noa can work friday again and Noa can't do kitchen", f0));
    const fForward = apply(f0, build("Noa can't do kitchen and Noa can work friday again", f0));
    expect(fFirst.userShiftData.find((u) => u.user.id === "u_noa")!.constraints).toEqual(fForward.userShiftData.find((u) => u.user.id === "u_noa")!.constraints);
  });
});
