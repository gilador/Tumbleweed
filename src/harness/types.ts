/**
 * Harness types for the demo/langgraph-laya branch (phase 1).
 *
 * The harness maps ONTO the existing store (`RosterState`, `UserShiftData` in `@/models`) and does
 * not keep a parallel roster. The few things the store has no notion of (labelled slots with an
 * explicit end, rule-level post allow/deny constraints) are the minimal `Harness*` types below.
 * See README.md in this folder for the gap list.
 */

export type EntityKind = "person" | "post" | "slot";
export type SpanKind = EntityKind | "day" | "op" | "unknown";
export type Tier = "exact" | "fuzzy" | "prior" | "ask" | "block";

/** Candidate for an ambiguous span: always an existing entity, or a "create" lean for add ops. */
export interface Alt {
  kind: SpanKind;
  id: string | null;
  label: string;
  score: number;
}

/**
 * The "System One" object every span resolves to (spec: Precedence).
 * `id` is null unless the span names something that exists (roster entity, day index, op name).
 */
export interface SystemOne {
  kind: SpanKind;
  id: string | null;
  label: string;
  score: number;
  tier: Tier;
  alts: Alt[];
  /** Surface text as typed (original casing). */
  text: string;
  /** Character offsets into the original utterance. */
  start: number;
  end: number;
  /** For fuzzy / ask / block: the user-facing question or reason, rendered by the LangPack. */
  message?: string;
  /** True when the span is also on the post prior (a hint, never a creation). */
  onPrior?: boolean;
  /** True when a post cue ("post", "station", "the post called X") preceded the span. */
  cued?: boolean;
}

export type ConstraintKind = "unavailable" | "post_deny" | "post_allow";

export type OpType =
  | "assign"
  | "unassign"
  | "add" // lexically unspecified add ("add Zebulun"): person vs post decided by the unknown policy
  | "add_person"
  | "remove_person"
  | "add_post"
  | "remove_post"
  | "add_slot"
  | "remove_slot"
  | "constraint"
  | "remove_constraint"
  | "query"
  | "swap" // symmetric: its own inverse ("swap Jonathan and Noa on Friday")
  | "move" // command layer: X's cells change post or person (unassign + assign per cell)
  | "staffing"; // command layer: post needs N people (when)

export interface OpGuess {
  type: OpType;
  kind?: ConstraintKind;
  /** Lexicon phrase that triggered the guess (for debugging / tests). */
  cue: string;
  /** remove_person only: the utterance said "from the roster" / "left" / "was released". */
  explicit?: boolean;
  /** query only: "who's free/available Sunday" -> list people with no shift and no unavailability. */
  filter?: "available";
  /**
   * A second op on the SAME new entity, proposed on the same card (one Yes, no write before it):
   * "add Zevulun to gate" -> add_person + assign; "new guy, Ido, kitchen only" -> add_person +
   * constraint:post_allow.
   */
  then?: OpGuess;
  /** constraint:unavailable only: "nights only" -> unavailable on every OTHER slot. */
  complement?: boolean;
}

/** Slot entity (spec: Slots). Maps onto the store's `hours` where it can. */
export interface HarnessSlot {
  id: string;
  label: string;
  aliases: string[];
  /** "HH:MM", half-open [start, end). end <= start means the slot runs past midnight. */
  start: string;
  end: string;
  /** Store hour ids this slot covers (one per day in 7d mode). Empty for harness-only slots. */
  hourIds: string[];
  /** Where it came from: the store's hours, the spec's default table, or a chat add_slot. */
  source: "store" | "default" | "harness";
  /** The label is a name someone gave the slot (eval fixtures), not derived from the default table. */
  named?: boolean;
  /** The slot has no known hours (eval fixtures allow null start/end); start/end are placeholders. */
  untimed?: boolean;
}

/** Rule-level constraint (spec: Constraints). The store only has a per-cell availability grid. */
export interface HarnessConstraint {
  id: string;
  personId: string;
  kind: ConstraintKind;
  /** post_allow / post_deny only. */
  postIds: string[];
  /** 0 = Sunday ... 6 = Saturday (JS getDay), optional scope. */
  day?: number;
  slotId?: string;
  /** Eval fixtures only: the ISO date of a dated unavailability (day is then its weekday). */
  date?: string;
  /** Eval fixtures only: how the source constraint was scoped. */
  whenKind?: "dates" | "weekdays" | "always";
}

export interface GazPerson {
  id: string;
  name: string;
  aliases: string[];
}
export interface GazPost {
  id: string;
  name: string;
  aliases: string[];
}

/** One filled cell of the store's assignment grid, in harness terms. */
export interface HarnessAssignment {
  personId: string;
  postId: string;
  /** Store hour id (the cell). */
  hourId: string;
  slotId: string | null;
  /** 0..6 (Sunday..Saturday) when the store has dates (7d mode with startDate), else null. */
  day: number | null;
}

/**
 * One `propose_ops` row as the agent emits it (spec: Graph -> agent). Refs are ids from
 * resolve_spans; anything else is rejected. day is a weekday index or a symbolic day id.
 */
export type ProposeOpRow =
  | { type: "assign" | "unassign"; person_ref: string; post_ref: string; slot?: string | null; day?: string | null }
  | { type: "constraint"; person_ref: string; kind: ConstraintKind; post_refs: string[]; slot?: string | null; day?: string | null }
  | { type: "swap"; person_refs: [string, string]; slot?: string | null; day?: string | null };
