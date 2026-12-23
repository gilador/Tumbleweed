/**
 * The team's saved activity ranges (hours under a name): the only code that writes
 * `state.savedRanges`. Pure (no React, no Recoil).
 *
 * An empty list is absent (never []), because sync compares file text. An operation that changes
 * nothing returns the same state object. The list is always read through `readSavedRanges`, which
 * leaves out entries it cannot use, so damaged data never reaches the menu.
 */
import type { SavedRange } from "../models";
import type { PersistedShiftData } from "../stores/shiftStore";

export const SAVED_RANGES_MAX = 100;
export const RANGE_NAME_MAX = 24;

/** The ranges every team has. Their names are texts (`labelKey`), not data. */
export const BUILT_IN_RANGES = [
  { key: "9to5", labelKey: "preset9to5", start: "09:00", end: "17:00" },
  { key: "morning", labelKey: "presetMorning", start: "06:00", end: "14:00" },
  { key: "noon", labelKey: "presetNoon", start: "12:00", end: "20:00" },
  { key: "evening", labelKey: "presetEvening", start: "16:00", end: "00:00" },
  { key: "24h", labelKey: "preset24h", start: "00:00", end: "00:00" },
] as const;

export interface Hours {
  start: string;
  end: string;
}
export type NamedHours = Hours & { name: string };

export type RangeNameError = "empty" | "tooLong" | "duplicate";
export type SavedRangeError =
  | { kind: RangeNameError | "full" }
  /** The hours already belong to the range called `name`. */
  | { kind: "hoursNamed"; name: string };

type WithRanges = Pick<PersistedShiftData, "savedRanges">;

const nameKey = (name: string) => name.trim().toLowerCase();
const isClock = (value: unknown): value is string => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/** The range with exactly these hours. */
export function findByHours<R extends Hours>(ranges: readonly R[], hours: Hours): R | undefined {
  return ranges.find((r) => r.start === hours.start && r.end === hours.end);
}

/**
 * The usable entries of a stored list, in order: with an id, a name and two "HH:MM" times, the first
 * of those that share an id, a name or hours, and at most SAVED_RANGES_MAX.
 */
export function readSavedRanges(stored: unknown): SavedRange[] {
  if (!Array.isArray(stored)) return [];
  const out: SavedRange[] = [];
  const seen = new Set<string>();
  for (const entry of stored as (Partial<SavedRange> | null | undefined)[]) {
    if (out.length === SAVED_RANGES_MAX) break;
    if (!entry || typeof entry.id !== "string" || entry.id === "") continue;
    if (typeof entry.name !== "string" || entry.name.trim() === "") continue;
    if (!isClock(entry.start) || !isClock(entry.end)) continue;
    const keys = [`id:${entry.id}`, `name:${nameKey(entry.name)}`, `hours:${entry.start}-${entry.end}`];
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(entry as SavedRange);
  }
  return out;
}

/** Why `name` cannot be used, or null. `builtIns`: the built-in ranges with their names as shown. */
export function rangeNameError(state: WithRanges, name: string, builtIns: readonly NamedHours[]): RangeNameError | null {
  const trimmed = name.trim();
  if (trimmed === "") return "empty";
  if (Array.from(trimmed).length > RANGE_NAME_MAX) return "tooLong";
  const key = nameKey(trimmed);
  return [...builtIns, ...readSavedRanges(state.savedRanges)].some((r) => nameKey(r.name) === key) ? "duplicate" : null;
}

/** Why these hours cannot be saved under this name, or null. */
export function savedRangeError(state: WithRanges, range: NamedHours, builtIns: readonly NamedHours[]): SavedRangeError | null {
  const ranges = readSavedRanges(state.savedRanges);
  if (ranges.length >= SAVED_RANGES_MAX) return { kind: "full" };
  const nameError = rangeNameError(state, range.name, builtIns);
  if (nameError) return { kind: nameError };
  const named = findByHours([...builtIns, ...ranges], range);
  return named ? { kind: "hoursNamed", name: named.name } : null;
}

function withRanges<T extends PersistedShiftData>(state: T, ranges: SavedRange[]): T {
  const next = { ...state };
  if (ranges.length > 0) next.savedRanges = ranges;
  else delete next.savedRanges;
  return next;
}

function newRangeId(ranges: SavedRange[]): string {
  for (;;) {
    let id = "r-";
    for (let i = 0; i < 8; i++) id += Math.floor(Math.random() * 36).toString(36);
    if (!ranges.some((r) => r.id === id)) return id;
  }
}

/** Adds a range to the end of the team's list. Refused (`savedRangeError`, or not "HH:MM"): the same state and `id: null`. */
export function addSavedRange<T extends PersistedShiftData>(
  state: T,
  range: NamedHours,
  builtIns: readonly NamedHours[]
): { state: T; id: string | null } {
  if (savedRangeError(state, range, builtIns) || !isClock(range.start) || !isClock(range.end)) return { state, id: null };
  const ranges = readSavedRanges(state.savedRanges);
  const id = newRangeId(ranges);
  return { state: withRanges(state, [...ranges, { id, name: range.name.trim(), start: range.start, end: range.end }]), id };
}

/** Removes it from the list; no roster's hours change. `removed` is what `restoreSavedRange` takes, or null for an unknown id. */
export function removeSavedRange<T extends PersistedShiftData>(
  state: T,
  id: string
): { state: T; removed: { range: SavedRange; index: number } | null } {
  const ranges = readSavedRanges(state.savedRanges);
  const index = ranges.findIndex((r) => r.id === id);
  if (index < 0) return { state, removed: null };
  return { state: withRanges(state, ranges.filter((r) => r.id !== id)), removed: { range: ranges[index], index } };
}

/** Puts a removed range back at its place. The same state when its name or hours were saved again since, or the list is full. */
export function restoreSavedRange<T extends PersistedShiftData>(state: T, range: SavedRange, index: number): T {
  const ranges = readSavedRanges(state.savedRanges);
  if (ranges.some((r) => r.id === range.id) || savedRangeError(state, range, [])) return state;
  return withRanges(state, [...ranges.slice(0, index), range, ...ranges.slice(index)]);
}
