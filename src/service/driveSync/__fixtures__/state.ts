/**
 * A two-roster team for the Drive sync and per-roster signature tests (synthetic names only), and
 * the helpers that act like the app: solve the open roster (as service/findScheduleRun saves its
 * signature) and judge it the way hooks/useShiftOptimization's effect does.
 */
import type { Constraint, RosterState, UniqueString, UserShiftData } from "../../../models";
import type { PersistedShiftData, ShiftState } from "../../../stores/shiftStore";
import { buildOptimizationSignature, normalizeSavedSignature, signatureInputsPart } from "../../optimizationSignature";

export function grid(posts: UniqueString[], hours: UniqueString[], off: [number, number][] = []): Constraint[][] {
  return posts.map((p, pi) =>
    hours.map((h, hi) => ({ postID: p.id, hourID: h.id, availability: !off.some(([a, b]) => a === pi && b === hi) }))
  );
}

const ids = (prefix: string, values: string[]): UniqueString[] => values.map((value, i) => ({ id: `${prefix}${i}`, value }));

export const POSTS_A = ids("pa", ["Grill", "Bar"]);
export const HOURS_A = ids("ha", ["08:00", "12:00", "16:00"]);
export const POSTS_B = ids("pb", ["Desk"]);
export const HOURS_B = ids("hb", ["07:00", "11:00", "15:00", "19:00"]);

export function rosterA(): RosterState {
  return {
    id: "ra",
    name: "Kitchen",
    posts: POSTS_A,
    hours: HOURS_A,
    assignments: [
      ["u1", "u2", "u3"],
      ["u2", "u3", "u1"],
    ],
    manuallyEditedSlots: {},
    customCellDisplayNames: {},
    scheduleMode: "24h",
    startTime: "08:00",
    endTime: "20:00",
    startDate: null,
    cachedWeeklyState: null,
  };
}

export function rosterB(): RosterState {
  return {
    id: "rb",
    name: "Front desk",
    posts: POSTS_B,
    hours: HOURS_B,
    assignments: [["u3", "u1", "u2", null]],
    manuallyEditedSlots: { "pb0-hb1": { originalUserId: "u2", currentUserId: "u1" } },
    customCellDisplayNames: {},
    scheduleMode: "24h",
    startTime: "07:00",
    endTime: "23:00",
    startDate: null,
    cachedWeeklyState: null,
  };
}

function person(id: string, name: string, offA: [number, number][], offB: [number, number][]): UserShiftData {
  const a = grid(POSTS_A, HOURS_A, offA);
  return {
    user: { id, name },
    constraints: a,
    constraintsByRoster: { ra: a, rb: grid(POSTS_B, HOURS_B, offB) },
    totalAssignments: 0,
  };
}

/** Roster A ("Kitchen") open; three people with availability in both rosters. */
export function teamState(): ShiftState {
  return {
    rosters: [rosterA(), rosterB()],
    activeRosterId: "ra",
    userShiftData: [
      person("u1", "Alice", [[0, 1]], []),
      person("u2", "Bob", [], [[0, 3]]),
      person("u3", "Carol", [[1, 2]], [[0, 0]]),
    ],
    hasInitialized: true,
    selectedShiftCount: 3,
    optimizationSignature: null,
    syncStatus: "idle",
  };
}

export function persisted(state: ShiftState): PersistedShiftData {
  const { syncStatus: _s, optimizationFailed: _f, ...data } = state;
  return data;
}

/** The signature of the open roster as it is now (what a solve saves). */
export function currentSignature(state: ShiftState): string {
  const roster = state.rosters.find((r) => r.id === state.activeRosterId)!;
  return buildOptimizationSignature({
    userShiftData: state.userShiftData,
    posts: roster.posts,
    hours: roster.hours,
    startTime: roster.startTime,
    endTime: roster.endTime,
    selectedShiftCount: state.selectedShiftCount,
    assignments: roster.assignments,
    customCellDisplayNames: roster.customCellDisplayNames ?? {},
    rosterId: state.activeRosterId,
  });
}

/** A successful solve of the open roster (its cells are taken as the solver's result). */
export function solveOpen(state: ShiftState): ShiftState {
  return { ...state, optimizationSignature: currentSignature(state) };
}

/**
 * How hooks/useShiftOptimization's effect judges the open roster: "optimal", "hand-changed" (only
 * the cells changed: signature kept), "inputs-changed" (it clears the signature) or "unsolved".
 */
export function judgeOpen(state: ShiftState): "optimal" | "hand-changed" | "inputs-changed" | "unsolved" {
  const saved = normalizeSavedSignature(state.optimizationSignature, state.activeRosterId);
  if (!saved) return "unsolved";
  const current = currentSignature(state);
  if (current === saved) return "optimal";
  if (signatureInputsPart(current) === signatureInputsPart(saved)) return "hand-changed";
  return "inputs-changed";
}

/** The effect's write when the inputs changed. */
export function applyEffect(state: ShiftState): ShiftState {
  return judgeOpen(state) === "inputs-changed" ? { ...state, optimizationSignature: null } : state;
}
