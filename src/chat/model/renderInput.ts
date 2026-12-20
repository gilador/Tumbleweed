/**
 * The single user turn the trained model sees: a TypeScript port of
 * scripts/stage2/eval/render_input.py (serializer version 1). It must give byte-identical text to
 * the Python `render(fixture, sentence)`:
 *
 *   {"v":1,"mode":"7d","start":"sunday 2026-12-06","today":"monday 2026-12-07",
 *    "shifts":[{"label":"morning","start":"06:00"},...],"posts":["Gate",...],
 *    "people":["Noa Levi",...],"waiting":null,"command":"<sentence verbatim>"}
 *
 * Compact separators, no ASCII escaping (Python's `ensure_ascii=False`), keys in this order. The
 * `waiting` value is `fixture.waiting_card` as it is held. `JSON.stringify` and Python's
 * `json.dumps(ensure_ascii=False)` agree on every string; they would differ only on values the
 * forms never hold (floats such as 1.0, integer-like object keys, lone surrogates).
 */
import type { Fixture } from "./contractTypes";

export const SERIALIZER_VERSION = 1;

// Python's date.weekday(): monday = 0
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/** '2026-12-06' -> 'sunday 2026-12-06'; empty or missing stays null. Throws on a date Python rejects. */
function dated(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parts = iso.split("-");
  if (parts.length !== 3 || parts.some((p) => !/^\s*[+-]?\d+\s*$/.test(p))) {
    throw new Error(`not an ISO date: ${iso}`);
  }
  const [y, m, d] = parts.map((p) => parseInt(p, 10));
  const t = new Date(Date.UTC(2000, m - 1, d));
  t.setUTCFullYear(y);
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || y < 1 || y > 9999) {
    throw new Error(`not a valid date: ${iso}`);
  }
  // getUTCDay: sunday = 0
  return WEEKDAYS[(t.getUTCDay() + 6) % 7] + " " + iso;
}

function required<T>(value: T | undefined, key: string): T {
  if (value === undefined) throw new Error(`fixture has no "${key}"`);
  return value;
}

/** The input as an object whose key order is the serialized order. */
export function renderObj(fixture: Fixture, sentence: string): Record<string, unknown> {
  const mode = required(fixture.mode, "mode");
  const seven = mode === "7d";
  const waiting = fixture.waiting_card;
  return {
    v: SERIALIZER_VERSION,
    mode,
    start: seven ? dated(fixture.start_date) : null,
    today: dated(fixture.today),
    shifts: required(fixture.shifts, "shifts").map((s) => ({
      label: s.label === undefined ? null : s.label,
      start: required(s.start, "shifts[].start"),
    })),
    posts: required(fixture.posts, "posts").map((p) => required(p.name, "posts[].name")),
    people: required(fixture.people, "people").map((p) => required(p.name, "people[].name")),
    waiting: waiting === undefined ? null : waiting,
    command: sentence,
  };
}

/** The single user turn: compact JSON text. */
export function renderInput(fixture: Fixture, sentence: string): string {
  return JSON.stringify(renderObj(fixture, sentence));
}
