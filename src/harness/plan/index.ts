/**
 * planCommand: one utterance on an eval fixture -> one eval plan (tw-plan/0.1).
 */
import { resolveCommand } from "../command";
import type { LangPack } from "../langpack";
import { pendingToPlanned, type AdaptCtx } from "./adapter";
import { planFromCommand } from "./planner";
import type { EvalFixture, EvalOp, EvalPlan } from "./evalTypes";
import { calendarOf, gazetteerFromFixture } from "./fixture";

export * from "./evalTypes";
export { calendarOf, gazetteerFromFixture, jsDayOf, isoWeekday, addDays, type Calendar } from "./fixture";
export { convertOp, datesOf, oracleOf, pendingToPlanned, toEvalPlan } from "./adapter";

export { planFromCommand, expandOp, queryOf, oracleFor, uncoveredSpans, unusedSpans, type PlanTrace, type OpTrace } from "./planner";
export { runChecks, type CheckFailure } from "./checks";
export { rosterFromFixture, buildCard, buildUndoCard, confirm, setPending, pendingOf, diffBetween, factKey, type RosterState, type Card as TxCard, type Diff as TxDiff, type Tx, type Result } from "./roster";

function context(fx: EvalFixture, pack: LangPack) {
  const gaz = gazetteerFromFixture(fx, pack);
  const cal = calendarOf(fx);
  const ctx: AdaptCtx = { fx, gaz, cal, pack };
  const pending = fx.pending ? pendingToPlanned(fx.pending.ops, ctx) : undefined;
  return { ctx, opts: { pending, today: cal.todayJs, weekendDays: cal.weekendJs } };
}

/** Undo: the inverse of the last n committed (not yet undone) transactions, as a card that needs Yes. */
export function undoPlan(text: string, fx: EvalFixture, pack: LangPack, id: string): EvalPlan | null {
  const n = pack.cmd?.undo(text) ?? null;
  if (n === null) return null;
  const live = fx.history.filter((t) => t.kind === "apply" && !t.undone);
  if (live.length < n) return { schema: "tw-plan/0.1", id, outcome: "abstain", ops: [], note: "nothing to undo" };
  const targets = live.slice(-n).reverse();
  const ops: EvalOp[] = [
    ...(fx.pending ? [{ type: "card_reply" as const, answer: "other" as const }] : []),
    ...targets.map((t) => ({ type: "undo" as const, txId: t.txId, clause: 0 })),
  ];
  const off = fx.pending ? 1 : 0;
  return {
    schema: "tw-plan/0.1", id, outcome: "card", ops,
    trace: { clauses: [{ id: 0, span: [0, text.length], text, status: "ops", ops: targets.map((_, i) => i + off) }], provenance: ops.map((_, i) => ({ op: i, clause: i < off ? null : 0, span: null, source: "stated", rule: i < off ? undefined : "undo_last" })), unresolved: [], checks: [], completeness: { ok: true, uncovered: [] } },
  };
}

/** One utterance on an eval fixture -> one eval plan (Phase 1 planner). */
export function planCommand(text: string, fx: EvalFixture, pack: LangPack, id = fx.id): EvalPlan {
  const u = undoPlan(text, fx, pack, id);
  if (u) return u;
  const { ctx, opts } = context(fx, pack);
  return planFromCommand(id, text, resolveCommand(text, ctx.gaz, pack, opts), ctx);
}

/** DEV: the command result and the plan. */
export function planCommandDebug(text: string, fx: EvalFixture, pack: LangPack, id = fx.id) {
  const u = undoPlan(text, fx, pack, id);
  const { ctx, opts } = context(fx, pack);
  const cmd = resolveCommand(text, ctx.gaz, pack, opts);
  return { cmd, plan: u ?? planFromCommand(id, text, cmd, ctx) };
}
