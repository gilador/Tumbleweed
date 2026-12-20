import { createEmptyRoster } from "../../models";
import { buildGazetteer, dependentsOf, slotsFromStore } from "../gazetteer";
import { englishPack as en } from "../lang/en";
import { isOvernight, shiftDay, slotsOverlap, slotContaining, normalizeTime } from "../slots";
import { gaz, roster24, roster7d, users } from "../__fixtures__/roster";

describe("gazetteer over the real store", () => {
  it("people from UserShiftData.user, posts from RosterState.posts", () => {
    const g = gaz();
    expect(g.people.map((p) => p.name)).toEqual(["Noa", "Daniel", "Jonathan", "Emmanuel", "Eve", "Dawn", "June", "Dana Tower"]);
    expect(g.posts.map((p) => [p.id, p.name])).toEqual([["post_gate", "gate"], ["post_tower", "tower"], ["post_kitchen", "kitchen"]]);
  });
  it("a unique first name is an alias; a surname never is (Tower stays a post)", () => {
    const g = gaz();
    expect(g.people.find((p) => p.id === "p_dana")!.aliases).toEqual(["Dana"]);
  });
  it("a first name shared by two people, or equal to someone's full name, is not an alias", () => {
    const g = gaz(roster24(), {}, [["a", "Dana Tower"], ["b", "Dana Levi"], ["c", "Noa"], ["d", "Noa Cohen"]]);
    expect(g.people.every((p) => p.aliases.length === 0)).toBe(true);
  });
  it("slots: store hours grouped by time; label from the default slot words; end = next start", () => {
    const g = gaz();
    expect(g.slots.map((s) => [s.label, s.start, s.end, s.source])).toEqual([
      ["morning", "06:00", "12:00", "store"], ["noon", "12:00", "14:00", "store"], ["afternoon", "14:00", "17:00", "store"],
      ["evening", "17:00", "20:00", "store"], ["night", "20:00", "06:00", "store"],
    ]);
    expect(g.slots[0].hourIds).toEqual(["h0"]);
  });
  it("two store hours in the same default window get time labels, not a duplicate word", () => {
    const r = createEmptyRoster("x");
    r.hours = [{ id: "a", value: "08:00" }, { id: "b", value: "10:00" }];
    r.endTime = "12:00";
    const s = slotsFromStore(r, en);
    expect(s.map((x) => x.label)).toEqual(["08:00–10:00", "10:00–12:00"]);
    expect(s[0].aliases).toEqual(["08:00"]);
  });
  it("no store hours -> the spec's default slot table", () => {
    const r = createEmptyRoster("x");
    const s = slotsFromStore(r, en);
    expect(s.map((x) => x.label)).toEqual(["morning", "noon", "afternoon", "evening", "night"]);
    expect(s.every((x) => x.source === "default" && x.hourIds.length === 0)).toBe(true);
  });
  it("7d mode: one slot per time of day covering 7 hour cells; days from startDate", () => {
    const g = gaz(roster7d([["p_noa", "post_gate", 5, "20:00"]]));
    expect(g.hasDates).toBe(true);
    expect(g.slots.find((s) => s.label === "night")!.hourIds).toHaveLength(7);
    // startDate 2026-10-11 is a Sunday, so dayIndex 5 is Friday (5)
    expect(g.assignments).toEqual([{ personId: "p_noa", postId: "post_gate", hourId: "d5h4", slotId: "slot@20:00", day: 5 }]);
  });
  it("assignments from RosterState.assignments[post][hour] (24h mode has no days)", () => {
    const g = gaz(roster24([["p_daniel", "post_tower", "20:00"]]));
    expect(g.assignments).toEqual([{ personId: "p_daniel", postId: "post_tower", hourId: "h4", slotId: "slot@20:00", day: null }]);
    expect(g.hasDates).toBe(false);
  });
  it("harness-only slots and constraints are layered on top (store gap)", () => {
    const g = buildGazetteer({ roster: roster24(), userShiftData: users() }, en, {
      slots: [{ id: "slot:late", label: "late night", aliases: [], start: "23:00", end: "03:00", hourIds: [], source: "harness" }],
      constraints: [{ id: "c1", personId: "p_noa", kind: "post_allow", postIds: ["post_kitchen"] }],
    });
    expect(g.slots.at(-1)!.label).toBe("late night");
    expect(g.constraints).toHaveLength(1);
  });
  it("dependentsOf lists every assignment and constraint naming an entity", () => {
    const g = gaz(roster24([["p_jonathan", "post_gate", "06:00"], ["p_daniel", "post_tower", "20:00"]]), {
      constraints: [{ id: "c1", personId: "p_jonathan", kind: "post_deny", postIds: ["post_gate"] }],
    });
    expect(dependentsOf(g, { kind: "person", id: "p_jonathan" }).assignments).toHaveLength(1);
    expect(dependentsOf(g, { kind: "person", id: "p_jonathan" }).constraints).toHaveLength(1);
    expect(dependentsOf(g, { kind: "post", id: "post_gate" }).constraints.map((c) => c.id)).toEqual(["c1"]);
    expect(dependentsOf(g, { kind: "slot", id: "slot@20:00" }).assignments[0].personId).toBe("p_daniel");
  });
});

describe("slot time rules", () => {
  it("overnight spans are allowed and detected", () => {
    expect(isOvernight({ start: "20:00", end: "06:00" })).toBe(true);
    expect(isOvernight({ start: "06:00", end: "12:00" })).toBe(false);
  });
  it("overlap is half-open and works across midnight", () => {
    expect(slotsOverlap({ start: "06:00", end: "12:00" }, { start: "12:00", end: "14:00" })).toBe(false);
    expect(slotsOverlap({ start: "10:00", end: "13:00" }, { start: "12:00", end: "14:00" })).toBe(true);
    expect(slotsOverlap({ start: "23:00", end: "03:00" }, { start: "20:00", end: "06:00" })).toBe(true);
    expect(slotsOverlap({ start: "01:00", end: "02:00" }, { start: "20:00", end: "06:00" })).toBe(true);
    expect(slotsOverlap({ start: "06:00", end: "07:00" }, { start: "20:00", end: "06:00" })).toBe(false);
  });
  it("slotContaining finds the window a start time falls into", () => {
    expect(slotContaining(en.defaultSlots.map((s) => ({ ...s })), "02:00")!.label).toBe("night");
    expect(slotContaining(en.defaultSlots.map((s) => ({ ...s })), "12:00")!.label).toBe("noon");
  });
  it("overnight rule: a night shift belongs to the day it starts", () => {
    expect(shiftDay(5)).toBe(5);
    expect(shiftDay(7)).toBe(0);
  });
  it("normalizes times", () => {
    expect(normalizeTime("9")).toBe("09:00");
    expect(normalizeTime("3pm")).toBe("15:00");
    expect(normalizeTime("12am")).toBe("00:00");
    expect(normalizeTime("25:00")).toBeNull();
  });
});

describe("overnight operating day in the store", () => {
  it("keeps the store's hour order so ends are right across midnight", () => {
    const r = createEmptyRoster("night ops");
    r.hours = [{ id: "a", value: "20:00" }, { id: "b", value: "00:00" }, { id: "c", value: "04:00" }];
    r.endTime = "08:00";
    expect(slotsFromStore(r, en).map((s) => [s.start, s.end])).toEqual([["20:00", "00:00"], ["00:00", "04:00"], ["04:00", "08:00"]]);
  });
});
