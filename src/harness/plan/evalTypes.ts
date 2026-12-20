/**
 * Wire types of the evaluation contract (packages/eval, tw-fixture/0.1 + tw-plan/0.1, revision 1.1),
 * mirrored here so the harness can read fixtures and emit plans WITHOUT importing packages/eval
 * (and packages/eval never imports core: the reference executor stays independent).
 * Keep in sync with packages/eval/src/types.ts; the round-trip test validates emitted plans against
 * the eval JSON Schema.
 */
export type Id = string;
export type IsoDate = string;
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface FxPerson { id: Id; name: string; aliases?: string[] }
export interface FxPost { id: Id; name: string }
export interface FxSlot { id: Id; name: string; start: string | null; end: string | null }
export interface FxAssignment { personId: Id; postId: Id; date: IsoDate; slotId: Id }
export type When = { dates: IsoDate[] } | { weekdays: Weekday[] } | { always: true };
export type FxConstraint =
  | { id: Id; personId: Id; kind: "unavailable"; when: When; slotIds: Id[] | null }
  | { id: Id; personId: Id; kind: "post_allow" | "post_deny"; postIds: Id[] };
export interface FxStaffing { id?: Id; postId: Id | null; weekdays: Weekday[] | null; slotIds: Id[] | null; count: number }
export interface FxPending { cardId: Id; rosterVersion: number; ops: EvalOp[] }
export type Fact =
  | { t: "person"; id: Id; name: string }
  | { t: "post"; id: Id; name: string }
  | { t: "slot"; id: Id; name: string; start: string | null; end: string | null }
  | { t: "asg"; personId: Id; postId: Id; date: IsoDate; slotId: Id }
  | { t: "unav"; personId: Id; when: string; slotId: Id }
  | { t: "allow"; personId: Id; postId: Id }
  | { t: "deny"; personId: Id; postId: Id }
  | { t: "staff"; postId: Id; weekday: Weekday; slotId: Id; count: number };
export interface FxTransaction { txId: Id; version: number; kind: "apply" | "undo"; cardId?: Id; target?: Id; added: Fact[]; removed: Fact[]; undone?: boolean }

export interface EvalFixture {
  schema: "tw-fixture/0.1";
  id: Id;
  rosterVersion: number;
  today: IsoDate;
  weekStart: IsoDate;
  horizonDays?: number;
  weekend: Weekday[];
  people: FxPerson[];
  posts: FxPost[];
  slots: FxSlot[];
  assignments: FxAssignment[];
  constraints: FxConstraint[];
  staffing: FxStaffing[];
  pending: FxPending | null;
  history: FxTransaction[];
  note?: string;
}

interface OpBase { clause?: number }
export type EvalQuery =
  | { kind: "assignments"; personId?: Id | null; postId?: Id | null; date?: IsoDate | null; slotId?: Id | null }
  | { kind: "free"; date: IsoDate; slotId?: Id | null; postId?: Id | null }
  | { kind: "conflicts"; personId?: Id | null; date?: IsoDate | null }
  | { kind: "pending" }
  | { kind: "constraints"; personId?: Id | null }
  | { kind: "staffing"; postId?: Id | null }
  | { kind: "gaps"; date?: IsoDate | null; slotId?: Id | null }
  | { kind: "roster"; entity: "person" | "post" | "slot" }
  | { kind: "other"; text?: string };
export type EvalOp =
  | (OpBase & { type: "add_person"; ref?: string; name: string })
  | (OpBase & { type: "remove_person"; personId: Id })
  | (OpBase & { type: "add_post"; ref?: string; name: string })
  | (OpBase & { type: "remove_post"; postId: Id })
  | (OpBase & { type: "add_slot"; ref?: string; name: string; start: string | null; end: string | null })
  | (OpBase & { type: "remove_slot"; slotId: Id })
  | (OpBase & { type: "assign"; personId: Id; postId: Id; date: IsoDate; slotId: Id })
  | (OpBase & { type: "unassign"; personId: Id; postId: Id; date: IsoDate; slotId: Id })
  | (OpBase & { type: "unassign_match"; personId?: Id | null; postId?: Id | null; date?: IsoDate | null; slotId?: Id | null })
  | (OpBase & { type: "swap"; personIds: [Id, Id]; date?: IsoDate | null; slotId?: Id | null })
  | (OpBase & { type: "constraint"; action: "add" | "remove"; kind: "unavailable"; personId: Id; when: When; slotIds: Id[] | null })
  | (OpBase & { type: "constraint"; action: "add" | "remove"; kind: "post_allow" | "post_deny"; personId: Id; postIds: Id[] })
  | (OpBase & { type: "constraint"; action: "remove"; constraintId: Id })
  | (OpBase & { type: "staffing"; action: "set" | "remove"; postId: Id | null; weekdays: Weekday[] | null; slotIds: Id[] | null; count?: number })
  | (OpBase & { type: "query"; query: EvalQuery })
  | (OpBase & { type: "card_reply"; answer: "yes" | "no" | "other" })
  | (OpBase & { type: "undo"; txId?: Id });

export type EvalOutcome = "card" | "ask" | "answer" | "reply" | "abstain";
export type EvalAskReason = "missing_choice" | "conflict" | "unknown_entity" | "ambiguous_scope";
export type OptionValue = string | number | { new: { kind: "person" | "post" | "slot"; name: string } };
export type AskOption = { value: OptionValue; label?: string } | { ops: EvalOp[]; label?: string };
export interface AskOracle {
  reason: EvalAskReason;
  about?: { clause: number; field: string } | null;
  options: AskOption[];
  open?: boolean;
  preserved_clauses: { clause: number; ops: EvalOp[] }[];
  question?: string;
}
export interface EvalPlan {
  schema: "tw-plan/0.1";
  id: Id;
  outcome: EvalOutcome;
  ops: EvalOp[];
  ask?: AskOracle;
  note?: string;
  /** Harness diagnostics (clauses, provenance, checks). Ignored by the scorer. */
  trace?: unknown;
}
