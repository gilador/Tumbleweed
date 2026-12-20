/**
 * Data shapes of the forms contract, as the reference planner reads and writes them
 * (scripts/stage2/contract/README.md, sections 1 to 3). Kept as plain JSON shapes on purpose:
 * the planner is the authority on what they mean, the app only carries them.
 */

export interface FixtureShift {
  /** The roster's own name for the shift ("morning", "A", "א"), or null when it has none. */
  label: string | null;
  /** "HH:MM". Unique and increasing. */
  start: string;
}

export interface FixtureEntry {
  id: string;
  name: string;
}

/** `day` is a lower-case weekday name on a 7-day roster and null on a 24-hour roster. */
export interface FixtureCell {
  post: string;
  day: string | null;
  /** The shift's start time, never its label. */
  shift: string;
}

/** A `{day, shift}` pair (the cells of a `skipped` note, a `slot` choice). */
export interface FixtureSlot {
  day: string | null;
  shift: string;
}

/** A roster snapshot: everything the planner needs, and the source of what the model sees. */
export interface Fixture {
  mode: "7d" | "24h";
  /** ISO date of the first day of a 7-day roster; null on a 24-hour roster. */
  start_date: string | null;
  /** ISO date. */
  today: string;
  weekend: string[];
  weekdays: string[];
  /**
   * "HH:MM", optional: the end of the operating day. The last shift of the day ends here; without
   * it the planner runs the last shift to the first start of the next day (a 24-hour roster).
   */
  close?: string;
  /**
   * "HH:MM", optional (version 1.6): the start of the operating day, one of the shift starts. Position
   * words (`first`, `last`) count from it, so an overnight roster listed 02:00, 18:00, 22:00 with `open`
   * 18:00 has `first` 18:00 and `last` 02:00. Without it the planner derives it from `close` (the first
   * start at or after it), else takes the earliest start. With `close`, every start must come before
   * `close` going round the clock from `open`.
   */
  open?: string | null;
  /** Never empty (the planner rejects a fixture without shifts). */
  shifts: FixtureShift[];
  people: FixtureEntry[];
  posts: FixtureEntry[];
  /** Held cells. One person per cell. */
  assignments: (FixtureCell & { person: string })[];
  /** Closed availability cells. Every cell not listed is available. */
  unavailable: (FixtureCell & { person: string })[];
  /** The forms of a card that is waiting for a reply, when one is. */
  waiting_card?: FormsDoc | null;
  /** Free text for a labeller; ignored by the planner. */
  note?: string;
}

/** What the model writes. The planner validates it; the app treats the forms as opaque. */
export interface FormsDoc {
  forms: unknown[];
  /** Required while a card waits (unless every form is a query); must be absent otherwise. */
  about_card?: "edit" | "new";
  [key: string]: unknown;
}

/**
 * One cell-level change. Ids are roster ids or `new:<name>` keys of entries an earlier change of the
 * same card creates. A change is listed only when the value actually changes.
 */
export type Change =
  | { op: "add_person"; key: string; name: string }
  /** The person's cells go with them and are not listed. */
  | { op: "remove_person"; person: string }
  | { op: "add_post"; key: string; name: string }
  /** The post's cells go with it and are not listed. */
  | { op: "remove_post"; post: string }
  /** Contract version 1.5: the entry keeps its id (cells, availability and rules stay); only its name changes. */
  | { op: "rename_person"; person: string; name: string }
  | { op: "rename_post"; post: string; name: string }
  | { op: "set_cell"; post: string; day: string | null; shift: string; person: string | null }
  | { op: "set_availability"; person: string; post: string; day: string | null; shift: string; available: boolean }
  /**
   * Contract version 1.2: the roster settings, passed through by the planner as written (it never
   * computes them). The app turns each goal into a setting (./rosterSettings.ts). Order on a card:
   * `clear_roster`, the roster's own changes, `set_hours` / `set_shifts`, `fill_roster`.
   */
  | SetHoursChange
  | SetShiftsChange
  | { op: "fill_roster" }
  | { op: "clear_roster" };

/**
 * One end of `set_hours` (contract-v1.2.md section 1): a clock time "HH:MM"; `{bare}` a 12-hour time
 * whose half of the day was not said (read against the roster's real hours); or a move by an amount.
 */
export type HoursEnd = string | { bare: string } | { earlier: string } | { later: string };

/** `longer` / `shorter` reach the app only if the planner did not ask `which_end` (it always does). */
export interface SetHoursChange {
  op: "set_hours";
  start?: HoursEnd;
  end?: HoursEnd;
  longer?: string;
  shorter?: string;
}

/** Contract-v1.2.md section 2: one goal kind per change (numbers, a direction, or a feeling). */
export interface SetShiftsChange {
  op: "set_shifts";
  count?: number;
  length?: string;
  max_length?: string;
  min_length?: string;
  min_break?: string;
  max_shifts_each?: number;
  max_hours_each?: string;
  goal?: "more" | "fewer";
  by?: number;
  feel?: "easier" | "harder" | "looser" | "tighter";
  max?: true;
}

/** README section 3, "Notes". */
export type KnownNote =
  | { key: "read_as"; said: string; entity: "person" | "post"; id: string }
  | { key: "replaces"; post: string; day: string | null; shift: string; person: string; by: string }
  | { key: "also_on"; person: string; post: string; day: string | null; shift: string; others: string[] }
  | { key: "still_unavailable"; person: string; post: string | null; day: string | null; shift: string | null }
  | { key: "similar_exists"; new: string; similar: string[] }
  | { key: "skipped"; people: string[]; posts: string[]; cells: FixtureSlot[] }
  | { key: "still_holds"; person: string; cells: FixtureCell[] }
  | { key: "ambiguous_rule"; person: string };

/** A note as received: one of `KnownNote`, or a key this app does not know yet. */
export interface Note {
  key: string;
  [field: string]: unknown;
}

export interface NotDone {
  /** The form that was not done (`assign` for a `pairing` clarify, `not_supported` for an unsupported part). */
  action: string;
  /** Roster ids or `new:` keys where resolved, `all` for a group, otherwise the name as said. */
  target: { people?: string[] | "all"; posts?: string[] | "all" };
  /** A `not_supported` key, or one of the planner's refusal reasons (README section 3). */
  why: string;
  /** The words of a `not_supported` form, else null. */
  said: string | null;
  /** For `two_in_one_shift` only: the contested cells. */
  cells?: FixtureCell[];
}

export interface AnswerRow {
  post: string | null;
  day: string | null;
  shift: string;
  person: string | null;
}

export interface AnswerBlock {
  query: "who_is_on" | "shifts_of" | "who_is_free" | string;
  /** `card`: on the roster as a confirmable card leaves it; `roster`: on the roster as it is. */
  on: "card" | "roster";
  rows: AnswerRow[];
}

export type WorkloadRank = "most" | "fewest" | "both" | "all";

/** Contract version 1.5: one person's share of the shifts in the question's scope. */
export interface WorkloadRow {
  person: string;
  shifts: number;
  /** Hours (the shifts' lengths), a whole number when whole. */
  hours: number;
  /** Rank `both` only: which end the row is at. */
  end?: "most" | "fewest";
}

/**
 * Contract version 1.5, `workload`: `most` / `fewest` everyone at that end (ties kept, zero counts), `both` the two
 * ends (rows carry `end`), `all` everyone, most first. No rows when nobody holds a shift in scope. `posts` / `slots`
 * the scope the question named (null when none).
 */
export interface WorkloadAnswer {
  query: "workload";
  on: "card" | "roster";
  rank: WorkloadRank;
  posts: string[] | null;
  slots: FixtureSlot[] | null;
  rows: WorkloadRow[];
}

export type QuestionChoice =
  | { use: string }
  | { create: string }
  | { key: string }
  | { pair: { person: string; post: string }[] }
  | { slot: FixtureSlot };

/** What happened to a waiting card; present only when the fixture had one. */
export type WaitingFate = "kept" | "replaced" | "dropped" | "still_waiting";

export type PlannerResponse =
  | {
      kind: "card";
      changes: Change[];
      notes: Note[];
      not_done: NotDone[];
      blocked: (FixtureCell & { person: string })[];
      confirmable: boolean;
      answers: AnswerBlock[];
      waiting_card?: WaitingFate;
    }
  | { kind: "answer"; answers: AnswerBlock[]; notes: Note[]; not_done: NotDone[]; waiting_card?: WaitingFate }
  | {
      kind: "question";
      reason: string;
      answer_mode: "choices" | "free_text";
      choices: QuestionChoice[];
      said: string | null;
      tied_to?: "edit" | "new";
      waiting_card?: WaitingFate;
    }
  | { kind: "refusal"; reason: string; said: string | null; waiting_card?: WaitingFate };

/** The shapes the planner reads as an answer's choice (README section 3, "Answering a question"). */
export type AnswerChoice =
  | { type: "use"; entry: string }
  | { type: "create"; name: string }
  /** A typed answer to `create_or_reuse`: resolved by exact rules only. */
  | { type: "text"; text: string }
  /** `which_day_and_shift` for `tonight` on a 24-hour roster. */
  | { type: "slot"; day: string | null; shift: string }
  /** Version 1.2: `which_end` ("start" or "end"). */
  | { type: "key"; key: string };

/** One answer already given for the current sentence (README section 3, "Answering a question"). */
export interface PlannerAnswer {
  reason: string;
  said: string;
  choice: AnswerChoice;
}
