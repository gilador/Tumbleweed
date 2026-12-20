/**
 * Turns parsed ops into one card: rows a commander reads, each carrying the exact store changes it
 * stands for. All or nothing: any op that cannot be shown as rows refuses the whole command.
 * Pure: reads state and view, never writes (applyCard does, after a Yes).
 */
import { isWriteOp, type PlannedOp, type PlannedOpType } from "../harness/command";
import type { ShiftState } from "../stores/shiftStore";
import { assignRows, swapRows, unassignRows } from "./cardRows/assignRows";
import { addPersonRows, addPostRows, removePersonRows, removePostRows, unsupportedRows } from "./cardRows/entityRows";
import { dropScopeQualifiers, registerRemovals, ruleRows } from "./cardRows/ruleRows";
import { createRowContext, refuse, type Refusal, type RowBuilder } from "./cardRows/context";
import { fingerprint, type StoreViewResult } from "./storeView";
import { willRecutShifts } from "./layoutWarning";
import type { Card, CardRow } from "./types";

export const RECUT_WARNING =
  "This changes the shift layout: all assignments will be cleared, and availability marks may no longer line up with the new shifts.";
const RECUT_REFUSAL = "That change re-cuts the shifts and clears all assignments. Send the assignment as a separate command afterwards.";
/** An assignment-only card that re-cuts: the roster was already out of step, so sending it separately fails the same way. */
const OUT_OF_DATE_REFUSAL =
  "This roster's shifts are out of date, so any assignment would re-cut them and clear all assignments. Optimize the roster first, then send this again.";
/** Op types whose rows set cells; a re-cut would wipe them as soon as they are written. */
const CELL_OPS = new Set<PlannedOpType>(["assign", "unassign", "swap"]);

export type BuildResult = { type: "card"; card: Card } | Refusal;

export interface BuildCardInput {
  ops: PlannedOp[];
  text: string;
  state: ShiftState;
  view: StoreViewResult;
  newId: () => string;
}

/** Row builders by op type; a write op with no entry is refused as unsupported. */
const ROW_BUILDERS: Partial<Record<PlannedOpType, RowBuilder>> = {
  assign: assignRows,
  unassign: unassignRows,
  swap: swapRows,
  add_person: addPersonRows,
  remove_person: removePersonRows,
  add_post: addPostRows,
  remove_post: removePostRows,
  add_slot: unsupportedRows,
  remove_slot: unsupportedRows,
  staffing: unsupportedRows,
  constraint: ruleRows,
};

export function buildCard(input: BuildCardInput): BuildResult {
  const { ops, text, state, view, newId } = input;
  const writes = dropScopeQualifiers(ops.filter(isWriteOp));
  if (!writes.length) return refuse("not_understood", "There is nothing to change in that.");
  const ctx = createRowContext({ state, view, newId });
  registerRemovals(ctx, writes);
  const rows: CardRow[] = [];
  let setsCells = false;
  for (const op of writes) {
    const builder = ROW_BUILDERS[op.type];
    if (!builder) return refuse("unsupported", "I can't make that change here yet.");
    // the writer would fail on a person or post the card has already removed
    const gone = ctx.removedTarget(ctx.resolveCreated(op));
    if (gone) return refuse("not_understood", `That would remove ${gone} and then use it in the same card. Send those as separate commands.`);
    const dayRefusal = ctx.checkDay(op.day);
    if (dayRefusal) return dayRefusal;
    // checkDay let a day through in a roster without dates only when it is "today": the one day, so no day
    const result = builder(ctx.resolveCreated(op.day && !view.gaz.hasDates ? { ...op, day: null } : op), ctx);
    if (result.type === "refused") return result;
    if (CELL_OPS.has(op.type) && result.rows.length) setsCells = true;
    rows.push(...result.rows);
  }
  if (willRecutShifts(state, rows.flatMap((r) => r.changes))) {
    if (setsCells) return refuse("unsupported", writes.every((op) => CELL_OPS.has(op.type)) ? OUT_OF_DATE_REFUSAL : RECUT_REFUSAL);
    rows.push(ctx.row(RECUT_WARNING, [], { tone: "warning" }));
  }
  return { type: "card", card: { id: newId(), fingerprint: fingerprint(state), sourceText: text, ops, rows } };
}
