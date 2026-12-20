/**
 * Contract version 1.2, sections 1, 2 and 5: the app turns a `set_hours` / `set_shifts` goal into a
 * setting. The planner passes each goal through as written; this file decides what it means on the
 * roster in front of the manager. Pure: no store, no texts.
 *
 * The app has two settings: the roster's operating hours (`startTime` / `endTime`, one pair for the
 * whole roster: a weekly roster repeats the same day seven times) and how many equal shifts those
 * hours are cut into (the "shift intensity" slider, `selectedShiftCount`). The counts the slider
 * offers are the app's own `computeLevels` (clean quarter-hour divisions the staff can cover); a
 * goal only ever picks one of those.
 */
import type { RosterState } from "../../models";
import { parseFlatHour } from "../../service/weeklyScheduleUtils";
import { computeLevels, computeOpHours, type ShiftLevel } from "../../service/shiftLevels";
import type { HoursEnd, SetHoursChange, SetShiftsChange } from "./contractTypes";

const DAY = 24 * 60;

/** "HH:MM" -> minutes. */
export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Minutes (any integer) -> "HH:MM" on the clock. */
export function clockOf(minutes: number): string {
  const m = ((minutes % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Length of the operating day in minutes, as generateDynamicHours reads it: past midnight wraps, equal is 24 hours. */
export function spanOf(start: string, end: string): number {
  const span = minutesOf(end) - minutesOf(start);
  return span <= 0 ? span + DAY : span;
}

// ------------------------------------------------------------------ the counts the app allows

/**
 * The shift counts the app allows for these hours, posts and staff: the feasible levels of the
 * app's `computeLevels`. The app reads the length of the day in two ways (generateDynamicHours, which
 * cuts the shifts, counts minutes; useLevels and the slider count whole hours, computeOpHours); a
 * count is offered only when both agree it is feasible, so the slider shows the chosen count and
 * never re-cuts the roster on its own. On whole-hour hours the two are the same.
 */
export function allowedLevels(start: string, end: string, posts: number, staff: number): ShiftLevel[] {
  const cut = computeLevels(spanOf(start, end) / 60, posts, staff).filter((l) => l.feasible);
  const slider = new Set(computeLevels(computeOpHours(start, end), posts, staff).filter((l) => l.feasible).map((l) => l.shifts));
  return cut.filter((l) => slider.has(l.shifts));
}

export interface Layout {
  start: string;
  end: string;
  /** Shifts per day. */
  shifts: number;
}

/** The active roster's hours and shifts per day as they are. */
export function layoutOf(roster: Pick<RosterState, "hours" | "startTime" | "endTime">): Layout {
  const perDay = roster.hours.filter((h) => parseFlatHour(h.value).dayIndex === 0).length;
  return { start: roster.startTime || "08:00", end: roster.endTime || "18:00", shifts: perDay };
}

/** What a level means for the staff (contract section 5: stretch, break, shifts per person, anyone without a shift). */
export interface LevelSummary {
  shifts: number;
  /** Minutes. */
  length: number;
  /** Minutes between two shifts of one person; null with a single shift. */
  rest: number | null;
  /** Shifts each person does over the roster (a day, or the week), rounded up. */
  perPerson: number;
  /** People left without any shift. */
  noShift: number;
}

export function summaryOf(shifts: number, span: number, posts: number, staff: number, days: number): LevelSummary {
  const slots = shifts * posts * days;
  return {
    shifts,
    length: Math.round(span / shifts),
    rest: shifts === 1 ? null : Math.round(span / shifts),
    perPerson: staff > 0 ? Math.ceil(slots / staff) : 0,
    noShift: Math.max(0, staff - slots),
  };
}

// ------------------------------------------------------------------ set_hours

export type HoursOutcome =
  | { ok: true; start: string; end: string; span: number; overnight: boolean }
  | {
      ok: false;
      /**
       * `same`: nothing changes. `no_hours`: the ends meet or cross (end before start). `over_a_day`:
       * more than 24 hours. `starts_after_end`: a new start after the closing time. `quarter_hours`:
       * the day cannot be cut into shifts (not on a quarter hour). `which_end`: longer / shorter
       * without an end (the planner asks first, so this should not reach the app).
       */
      reason: "same" | "no_hours" | "over_a_day" | "starts_after_end" | "quarter_hours" | "which_end";
    };

/**
 * `{bare: "10:00"}`: a 12-hour time whose half of the day was not said. The reading nearest the
 * current value of that end wins (contract section 1). A tie (both readings six hours away) goes to
 * the morning for a start and the evening for an end.
 */
export function readBare(bare: string, current: string, which: "start" | "end"): string {
  const am = minutesOf(bare) % (12 * 60); // "12:30" is 00:30 or 12:30
  const pm = am + 12 * 60;
  const cur = minutesOf(current);
  const dist = (m: number) => Math.min(Math.abs(m - cur), DAY - Math.abs(m - cur));
  const [da, dp] = [dist(am), dist(pm)];
  if (da === dp) return clockOf(which === "start" ? am : pm);
  return clockOf(da < dp ? am : pm);
}

const isMove = (v: HoursEnd | undefined): v is { earlier: string } | { later: string } => typeof v === "object" && v !== null && ("earlier" in v || "later" in v);
const moveOf = (v: { earlier: string } | { later: string }) => ("earlier" in v ? -minutesOf(v.earlier) : minutesOf(v.later));

/** The new operating hours for a `set_hours` change, read against the current ones. */
export function resolveHours(current: { start: string; end: string }, change: SetHoursChange): HoursOutcome {
  if (change.longer !== undefined || change.shorter !== undefined) return { ok: false, reason: "which_end" };
  const oldSpan = spanOf(current.start, current.end);
  const oldOvernight = minutesOf(current.end) <= minutesOf(current.start);
  const s0 = minutesOf(current.start);
  const e0 = minutesOf(current.end);

  const absolute = (v: HoursEnd | undefined, which: "start" | "end"): number | null => {
    if (typeof v === "string") return minutesOf(v);
    if (v && typeof v === "object" && "bare" in v) return minutesOf(readBare(v.bare, which === "start" ? current.start : current.end, which));
    return null;
  };
  const absStart = absolute(change.start, "start");
  const absEnd = absolute(change.end, "end");

  let start: number;
  let end: number;
  let span: number;
  if (absStart === null && absEnd === null) {
    // only moves: the day grows or shrinks by the amounts, on a line (no wrap-around)
    const ds = isMove(change.start) ? moveOf(change.start) : 0;
    const de = isMove(change.end) ? moveOf(change.end) : 0;
    start = s0 + ds;
    end = e0 + de;
    span = oldSpan - ds + de;
    if (span <= 0) return { ok: false, reason: "no_hours" };
    if (span > DAY) return { ok: false, reason: "over_a_day" };
  } else {
    start = absStart ?? (isMove(change.start) ? s0 + moveOf(change.start) : s0);
    end = absEnd ?? (isMove(change.end) ? e0 + moveOf(change.end) : e0);
    const sm = ((start % DAY) + DAY) % DAY;
    const em = ((end % DAY) + DAY) % DAY;
    const bothSaid = change.start !== undefined && change.end !== undefined;
    // the two ends on the same minute: a full day only when both were said ("midnight to midnight")
    if (sm === em && !bothSaid) return { ok: false, reason: "no_hours" };
    span = em - sm <= 0 ? em - sm + DAY : em - sm;
    const overnight = em <= sm;
    // a new start that lands after the closing time would turn the day inside out
    if (overnight && !oldOvernight && change.end === undefined) return { ok: false, reason: "starts_after_end" };
  }
  const startClock = clockOf(start);
  const endClock = clockOf(end);
  if (startClock === current.start && endClock === current.end) return { ok: false, reason: "same" };
  if (span % 15 !== 0 || minutesOf(startClock) % 15 !== 0) return { ok: false, reason: "quarter_hours" };
  // runs past midnight (closing at 00:00 sharp does not)
  const overnight = minutesOf(endClock) !== 0 && minutesOf(endClock) <= minutesOf(startClock);
  return { ok: true, start: startClock, end: endClock, span, overnight };
}

/**
 * The shift count the app keeps when the hours change: the current count when the new hours still
 * allow it, else the middle allowed one (as generateDynamicHours picks); null when none is allowed.
 */
export function countForHours(levels: ShiftLevel[], current: number): number | null {
  if (levels.some((l) => l.shifts === current)) return current;
  return levels.length ? levels[Math.floor(levels.length / 2)].shifts : null;
}

// ------------------------------------------------------------------ set_shifts

/**
 * Which way a feeling moves the roster (contract "Open, for the owner"). Working default: a long
 * stretch is the hard part, so `easier` is more, shorter shifts and `harder` fewer, longer ones;
 * `looser` / `tighter` could go either way, so the app asks and shows both outcomes. Change the
 * mapping here; the model does not need retraining.
 */
export const FEEL_DIRECTION: Record<NonNullable<SetShiftsChange["feel"]>, "more" | "fewer" | "ask"> = {
  easier: "more",
  harder: "fewer",
  looser: "ask",
  tighter: "ask",
};

/** Numbers the app has no setting for: the card says so instead of dropping them. */
export const UNSUPPORTED_NUMBERS = ["max_hours_each"] as const;

/** The bounds of a `set_shifts` (numbers a count either meets or misses). */
export type BoundKey = "max_length" | "min_length" | "min_break" | "max_shifts_each";
const BOUND_KEYS: BoundKey[] = ["max_length", "min_length", "min_break", "max_shifts_each"];

/**
 * What a `count` / `length` goal's pick leaves unmet, so the card can say each part plainly.
 * `target`: why the count or length is not met exactly (absent when it is): `over_day` a length longer
 * than the day, `uneven` no clean quarter-hour division of the day gives it, `staff` that division
 * needs more staff (see `staff`), `trade_off` it is allowed but a bound pulled the pick away from it,
 * `other` the app does not offer it. `unmet`: the bounds the pick misses. `staff`: a layout nearer to
 * the goal than the pick that the staff cannot cover, and how many more people it needs.
 */
export interface ShiftsShortfall {
  target?: "over_day" | "uneven" | "staff" | "trade_off" | "other";
  unmet?: BoundKey[];
  staff?: { shifts: number; more: number };
}

export type ShiftsOutcome =
  | ({
      kind: "set";
      shifts: number;
      /** For a number goal: whether the count meets it exactly (else it is the closest possible). */
      exact: boolean;
    } & ShiftsShortfall)
  /** Nothing changes: the roster already meets the goal. */
  | { kind: "same" }
  /** A feeling whose direction is unclear: both outcomes, one step (or all the way with `max`); null when that way is closed. */
  | { kind: "ask"; more: number | null; fewer: number | null }
  /** `more` / `fewer`: already at the end of the range. `numbers`: no allowed count meets them; `closest` is the nearest one. `none`: no count is allowed at all. */
  | ({ kind: "impossible"; reason: "at_most" | "at_fewest" | "numbers" | "none"; closest: number | null } & ShiftsShortfall);

export interface ShiftsInput {
  /** Allowed levels (allowedLevels), ascending. */
  levels: ShiftLevel[];
  /** Shifts per day now. */
  current: number;
  posts: number;
  staff: number;
  /** 7 on a weekly roster, else 1. */
  days: number;
  /**
   * Every clean division of the day, feasible or not (`computeLevels` on the cut span), and the day's
   * length in minutes. Optional: with them a `count` / `length` goal says why it is not met exactly.
   */
  all?: ShiftLevel[];
  span?: number;
}

/** One step, `by` steps, or all the way in a direction. */
function direction(input: ShiftsInput, goal: "more" | "fewer", by: number | undefined, max: boolean): ShiftsOutcome {
  const { levels, current } = input;
  const way = levels.filter((l) => (goal === "more" ? l.shifts > current : l.shifts < current)).map((l) => l.shifts);
  if (!way.length) return { kind: "impossible", reason: goal === "more" ? "at_most" : "at_fewest", closest: null };
  if (max) {
    if (goal === "more") return { kind: "set", shifts: way[way.length - 1], exact: true };
    // fewest: stop at the fewest shifts where everyone still gets one, when there is such a count
    const everyone = way.filter((n) => n * input.posts * input.days >= input.staff);
    return { kind: "set", shifts: everyone.length ? everyone[0] : way[0], exact: true };
  }
  if (by === undefined) return { kind: "set", shifts: goal === "more" ? way[0] : way[way.length - 1], exact: true };
  const target = goal === "more" ? current + by : current - by;
  const best = [...way].sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || Math.abs(a - current) - Math.abs(b - current))[0];
  return { kind: "set", shifts: best, exact: best === target };
}

/** How far a level is from the number goals' bounds (minutes; a shift per person counts an hour). 0 = meets them. */
function violation(l: ShiftLevel, ch: SetShiftsChange, input: ShiftsInput): number {
  const len = l.duration * 60;
  let v = 0;
  if (ch.max_length !== undefined) v += Math.max(0, len - minutesOf(ch.max_length));
  if (ch.min_length !== undefined) v += Math.max(0, minutesOf(ch.min_length) - len);
  if (ch.min_break !== undefined && l.shifts > 1) v += Math.max(0, minutesOf(ch.min_break) - len);
  if (ch.max_shifts_each !== undefined) {
    const each = summaryOf(l.shifts, len * l.shifts, input.posts, input.staff, input.days).perPerson;
    v += Math.max(0, each - ch.max_shifts_each) * 60;
  }
  return v;
}

/** The setting for a `set_shifts` goal (contract section 5): nearest for a number, one step for a direction or feeling, furthest for `max`. */
export function resolveShifts(input: ShiftsInput, ch: SetShiftsChange): ShiftsOutcome {
  const { levels, current } = input;
  if (!levels.length) return { kind: "impossible", reason: "none", closest: null };
  const settle = (o: ShiftsOutcome): ShiftsOutcome => (o.kind === "set" && o.shifts === current ? { kind: "same" } : o);

  if (ch.goal) return settle(direction(input, ch.goal, ch.by, ch.max === true));
  if (ch.feel) {
    const way = FEEL_DIRECTION[ch.feel];
    if (way !== "ask") return settle(direction(input, way, undefined, ch.max === true));
    const pick = (g: "more" | "fewer") => {
      const o = direction(input, g, undefined, ch.max === true);
      return o.kind === "set" ? o.shifts : null;
    };
    const more = pick("more");
    const fewer = pick("fewer");
    if (more === null && fewer === null) return { kind: "same" };
    return { kind: "ask", more, fewer };
  }

  // numbers: a count or length is the target, else bounds filter and the least change from now
  const hasTarget = ch.count !== undefined || ch.length !== undefined;
  if (hasTarget) return resolveTarget(input, ch);
  const distance = (l: ShiftLevel) => Math.abs(l.shifts - current);
  const meets = levels.filter((l) => violation(l, ch, input) === 0);
  if (!meets.length) {
    const closest = [...levels].sort((a, b) => violation(a, ch, input) - violation(b, ch, input) || distance(a) - distance(b))[0];
    return { kind: "impossible", reason: "numbers", closest: closest.shifts };
  }
  // only bounds: the roster as it is already meets them, or the nearest count that does
  if (meets.some((l) => l.shifts === current)) return { kind: "same" };
  const best = [...meets].sort((a, b) => distance(a) - distance(b) || a.shifts - b.shifts)[0];
  return settle({ kind: "set", shifts: best.shifts, exact: true });
}

/**
 * A `count` or `length` goal (with any bounds): the allowed count nearest to it. A length weighs how
 * far the shift length is from it plus how far the bounds are missed (minutes), so "4 on, 8 off" in a
 * 10-hour day picks two shifts of 5 h (1 h off the length, 3 h short on the break), not one shift of
 * 10 h (6 h off the length). A count is the target first, the bounds next. Ties: the bounds missed
 * less, then the smaller change from now (3 asked, 2 and 4 allowed), then fewer shifts. What the
 * pick leaves unmet comes with it (ShiftsShortfall); when it is the roster as it is, nothing changes
 * and the answer says what cannot be met.
 */
function resolveTarget(input: ShiftsInput, ch: SetShiftsChange): ShiftsOutcome {
  const { levels, current } = input;
  const len = ch.length !== undefined ? minutesOf(ch.length) : null;
  const off = (l: ShiftLevel) => (ch.count !== undefined ? Math.abs(l.shifts - ch.count) : Math.abs(l.duration * 60 - (len ?? 0)));
  const score = (l: ShiftLevel) => (ch.count !== undefined ? off(l) : off(l) + violation(l, ch, input));
  const order = (a: ShiftLevel, b: ShiftLevel) =>
    score(a) - score(b) || violation(a, ch, input) - violation(b, ch, input) || off(a) - off(b) || Math.abs(a.shifts - current) - Math.abs(b.shifts - current) || a.shifts - b.shifts;
  const best = [...levels].sort(order)[0];
  const exact = off(best) === 0;
  const short: ShiftsShortfall = {};
  const unmet = BOUND_KEYS.filter((k) => ch[k] !== undefined && violation(best, { op: "set_shifts", [k]: ch[k] } as SetShiftsChange, input) > 0);
  if (unmet.length) short.unmet = unmet;
  if (input.all) {
    // a nearer layout the staff cannot cover
    const nearest = [...input.all].sort(order)[0];
    if (nearest && !nearest.feasible && order(nearest, best) < 0) short.staff = { shifts: nearest.shifts, more: nearest.staffGap ?? 0 };
    if (!exact) {
      const asked = input.all.find((l) => off(l) === 0);
      if (len !== null && input.span !== undefined && len > input.span) short.target = "over_day";
      else if (!asked) short.target = "uneven";
      else if (!asked.feasible) {
        short.target = "staff";
        short.staff = { shifts: asked.shifts, more: asked.staffGap ?? 0 };
      } else short.target = levels.some((l) => l.shifts === asked.shifts) ? "trade_off" : "other";
    }
  }
  if (best.shifts === current) {
    if (exact && !unmet.length) return { kind: "same" };
    // the closest possible is what the roster has now: say what cannot be met, nothing to confirm
    return { kind: "impossible", reason: "numbers", closest: current, ...short };
  }
  return { kind: "set", shifts: best.shifts, exact, ...short };
}

/** The keys of a `set_shifts` the app cannot honour (UNSUPPORTED_NUMBERS), in canonical order. */
export function unsupportedNumbers(ch: SetShiftsChange): string[] {
  return UNSUPPORTED_NUMBERS.filter((k) => ch[k] !== undefined);
}

/** Whether a `set_shifts` has any goal the app can act on (it may hold only unsupported numbers). */
export function hasSupportedGoal(ch: SetShiftsChange): boolean {
  const keys = ["count", "length", "max_length", "min_length", "min_break", "max_shifts_each", "goal", "feel"] as const;
  return keys.some((k) => ch[k] !== undefined);
}
