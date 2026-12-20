import type { PlannedOp } from "../harness/command";

export type StoreChange =
  | { kind: "set_cell"; rosterId: string; postId: string; hourId: string; userId: string | null }
  | { kind: "add_person"; userId: string; name: string }
  | { kind: "remove_person"; userId: string }
  | { kind: "add_post"; rosterId: string; postId: string; name: string }
  | { kind: "remove_post"; rosterId: string; postId: string }
  /** A new name for the same person (as the staff list's pencil edit: only `user.name` changes). */
  | { kind: "rename_person"; userId: string; name: string }
  /** A new name for the same post of a roster (as the post's rename: only its `value` changes). */
  | { kind: "rename_post"; rosterId: string; postId: string; name: string }
  | { kind: "set_availability"; rosterId: string; userId: string; postId: string; hourId: string; available: boolean }
  | { kind: "clear_cached_weekly"; rosterId: string; userId: string }
  /** The roster's operating hours and shifts per day, as the app's hours inputs and intensity slider set them (active roster only). */
  | { kind: "set_shift_layout"; rosterId: string; startTime: string; endTime: string; shifts: number }
  /** Every assignment of the roster removed, as the roster's Clear button does. */
  | { kind: "clear_assignments"; rosterId: string }
  /**
   * Fill the roster with the auto-assign the app's button runs. Asynchronous (the solver), so it is
   * not applied by applyChanges: the model session runs it after the card's other changes.
   */
  | { kind: "fill_roster"; rosterId: string };
export interface CardRow { id: string; text: string; tone: "normal" | "destructive" | "warning"; note?: string; /** short facts, one per line */ details?: string[]; /** what the row removes or clears */ warning?: string; blocked?: string; changes: StoreChange[] }
export interface Card { id: string; fingerprint: string; sourceText: string; ops: PlannedOp[]; rows: CardRow[] }
/** `command` is a complete command to send; an empty string means "drop the question; send nothing". */
export interface QuestionOption {
  label: string;
  command: string;
  /** choosing this option applies the resulting card at once, when the card is a single plain row */
  confirms?: boolean;
  /** after this option's command has been applied directly, run this text as a new message and append its replies */
  resend?: string;
}
export interface Question { id: string; text: string; options: QuestionOption[]; yes?: number; no?: number }
export type ChatReply =
  | { type: "card"; card: Card }
  | { type: "question"; question: Question }
  | { type: "answer"; text: string }
  | { type: "notice"; code: NoticeCode; text: string };
export type NoticeCode = "applied" | "cancelled" | "dropped" | "stale" | "unsupported" | "not_understood" | "no_days" | "no_such_shift" | "cannot_answer" | "empty_roster" | "info" | "not_on_roster";
