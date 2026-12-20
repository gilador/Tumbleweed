/**
 * Phase 1 planner: harness CommandResult -> eval plan with
 *   - explicit expansions (every unassign / swap / move cell listed, constraint removals by id or part,
 *     recurring vs dated days, weekends, "this week"), each op carrying its clause id and provenance;
 *   - a clause trace with source spans in the ORIGINAL utterance and a completeness check (every
 *     actionable clause is an op or an "unresolved" entry; nothing is silently dropped);
 *   - the deterministic checks in checks.ts (a failure blocks the card: ask or abstain);
 *   - ask oracles with the admissible options and the preserved clauses.
 */
import type { ClauseResult, CommandResult, PlannedOp } from "../command";
import type { Outcome } from "../resolver";
import { resolveSpans } from "../resolver";
import type { SystemOne } from "../types";
import { convertOp, datesOf, refOf, WD, type AdaptCtx } from "./adapter";
import { runChecks, type CheckFailure } from "./checks";
import type { AskOption, AskOracle, EvalOp, EvalPlan, EvalQuery, When } from "./evalTypes";
import { cellDate, isoWeekday, jsDayOf } from "./fixture";

export interface OpTrace {
  /** Index into plan.ops. */
  op: number;
  clause: number | null;
  span: [number, number] | null;
  source: string;
  rule?: string;
  selector?: Record<string, unknown>;
}
export interface ClauseTrace {
  id: number;
  span: [number, number] | null;
  text: string;
  status: string;
  ops: number[];
  reason?: string;
  note?: string;
}
export interface Unresolved { clause: number | null; span: [number, number] | null; reason: string; detail?: string }
export interface PlanTrace {
  clauses: ClauseTrace[];
  provenance: OpTrace[];
  unresolved: Unresolved[];
  checks: CheckFailure[];
  completeness: { ok: boolean; uncovered: string[] };
}

export const isWrite = (o: EvalOp) => o.type !== "query" && o.type !== "card_reply";

export function whenFor(o: PlannedOp, ctx: AdaptCtx): When {
  if (o.scope === "this week" || o.scope === "this_week") return { dates: [...ctx.cal.thisWeek] };
  if (!o.day) return { always: true };
  const i = WD.indexOf(o.day);
  if (i >= 0 && o.recurring) return { weekdays: [isoWeekday(i)] };
  const ds = datesOf(o.day, ctx.cal);
  return ds.length ? { dates: ds } : { always: true };
}

/** One PlannedOp -> explicit eval ops (Phase 1). `problem` = cannot be expressed / matched. */
export function expandOp(o: PlannedOp, ctx: AdaptCtx): { ops: EvalOp[]; rule?: string; problem?: string } {
  const { gaz, fx } = ctx;
  switch (o.type) {
    case "unassign": {
      if (o.cells) {
        if (!o.cells.length) return { ops: [], problem: "nothing_matches" };
        return { ops: o.cells.map((c) => ({ type: "unassign", personId: c.personId, postId: c.postId, date: cellDate(c), slotId: c.slotId! })), rule: o.prov?.rule ?? "unassign_scope" };
      }
      const ds = datesOf(o.day, ctx.cal);
      if (o.personId && o.postId && o.slotId && ds.length === 1) return { ops: [{ type: "unassign", personId: o.personId, postId: o.postId, date: ds[0], slotId: o.slotId }] };
      return { ops: [], problem: "unexpanded_unassign" };
    }
    case "swap": {
      const ids = (o.persons ?? []).map((n) => gaz.people.find((p) => p.name === n)?.id).filter((x): x is string => !!x);
      if (ids.length !== 2) return { ops: [], problem: "swap_people" };
      const ds = datesOf(o.day, ctx.cal);
      const slotId = o.slot ? gaz.slots.find((s) => s.label === o.slot)?.id ?? null : null;
      const inScope = (pid: string) => gaz.assignments.filter((a) => a.personId === pid && (!ds.length || ds.includes(cellDate(a))) && (!slotId || a.slotId === slotId));
      const A = inScope(ids[0]), B = inScope(ids[1]);
      if (!A.length && !B.length) return { ops: [], problem: "nothing_matches" };
      const ops: EvalOp[] = [
        ...[...A, ...B].map((c) => ({ type: "unassign" as const, personId: c.personId, postId: c.postId, date: cellDate(c), slotId: c.slotId! })),
        ...A.map((c) => ({ type: "assign" as const, personId: ids[1], postId: c.postId, date: cellDate(c), slotId: c.slotId! })),
        ...B.map((c) => ({ type: "assign" as const, personId: ids[0], postId: c.postId, date: cellDate(c), slotId: c.slotId! })),
      ];
      return { ops, rule: "swap_cells" };
    }
    case "constraint": {
      if (o.action === "remove" && o.constraintId) {
        const fc = fx.constraints.find((c) => c.id === o.constraintId);
        if (!fc) return { ops: [], problem: "constraint_not_found" };
        const sel = (o.prov?.selector ?? {}) as { postIds?: (string | null)[]; days?: (string | null)[] };
        const named = (sel.postIds ?? []).filter((x): x is string => !!x);
        if (fc.kind !== "unavailable" && named.length && fc.postIds.some((p) => !named.includes(p))) {
          return { ops: [{ type: "constraint", action: "remove", kind: fc.kind, personId: fc.personId, postIds: fc.postIds.filter((p) => named.includes(p)) }], rule: "constraint_part" };
        }
        const days = (sel.days ?? []).filter((x): x is string => !!x && WD.includes(x));
        if (fc.kind === "unavailable" && days.length && "weekdays" in fc.when && fc.when.weekdays.length > 1) {
          return { ops: [{ type: "constraint", action: "remove", kind: "unavailable", personId: fc.personId, when: { weekdays: days.map((d) => isoWeekday(WD.indexOf(d))) }, slotIds: fc.slotIds }], rule: "constraint_part" };
        }
        if (fc.kind === "unavailable" && days.length && "dates" in fc.when && fc.when.dates.length > 1) {
          const ds = fc.when.dates.filter((d) => days.includes(WD[jsDayOf(d)]));
          return { ops: [{ type: "constraint", action: "remove", kind: "unavailable", personId: fc.personId, when: { dates: ds }, slotIds: fc.slotIds }], rule: "constraint_part" };
        }
        return { ops: [{ type: "constraint", action: "remove", constraintId: fc.id }], rule: "constraint_match" };
      }
      if (o.kind === "unavailable" && o.personId) {
        const pid = o.personId.startsWith("new:") ? refOf(o.personId.slice(4)) : o.personId;
        return { ops: [{ type: "constraint", action: o.action ?? "add", kind: "unavailable", personId: pid, when: whenFor(o, ctx), slotIds: o.slotId ? [o.slotId.startsWith("new:") ? refOf(o.slotId.slice(4)) : o.slotId] : null }] };
      }
      return { ops: convertOp(o, ctx) };
    }
    case "staffing": {
      if (o.hours && o.hours !== "24/7" && !gaz.slots.some((x) => x.label === o.hours)) return { ops: [], problem: "hours_no_slot" };
      return { ops: convertOp(o, ctx) };
    }
    case "query": return { ops: [] }; // queryOf
    default: return { ops: convertOp(o, ctx) };
  }
}

export function queryOf(o: PlannedOp, ctx: AdaptCtx): EvalQuery | null {
  const q = o.query;
  if (!q || q.kind === "aggregate") return null;
  const date = q.day ? datesOf(q.day, ctx.cal)[0] ?? null : null;
  const pick = <T extends Record<string, unknown>>(x: T) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined)) as T;
  switch (q.kind) {
    case "free": return pick({ kind: "free" as const, date: date ?? ctx.cal.today, slotId: q.slotId ?? null, postId: q.postId ?? null });
    case "assignments": return pick({ kind: "assignments" as const, personId: q.personId ?? null, postId: q.postId ?? null, date, slotId: q.slotId ?? null });
    case "conflicts": return pick({ kind: "conflicts" as const, personId: q.personId ?? null, date });
    case "pending": return { kind: "pending" };
    case "constraints": return pick({ kind: "constraints" as const, personId: q.personId ?? null });
    case "staffing": return pick({ kind: "staffing" as const, postId: q.postId ?? null });
    case "gaps": return pick({ kind: "gaps" as const, date, slotId: q.slotId ?? null });
    case "roster": return { kind: "roster", entity: q.entity ?? "person" };
    default: return null;
  }
}

// ------------------------------------------------------------------ oracle
function nameOpts(ctx: AdaptCtx, span: SystemOne | undefined, kinds: ("person" | "post")[]): AskOption[] {
  const name = span?.label;
  if (!name) return [];
  return kinds.map((k) => ({ value: { new: { kind: k, name: k === "person" ? ctx.pack.nameCase?.(name) ?? name : name.toLowerCase() } } }));
}

export function oracleFor(outcome: Outcome, ctx: AdaptCtx, clause: number, c: ClauseResult | null): AskOracle {
  const { gaz, cal, pack } = ctx;
  const base = (reason: AskOracle["reason"], field: string, options: AskOption[], open = true): AskOracle =>
    ({ reason, about: { clause, field }, options, open, preserved_clauses: [], ...("message" in outcome && outcome.message ? { question: outcome.message } : {}) });
  const dates = cal.horizon.map((d) => ({ value: d })), slots = gaz.slots.map((s) => ({ value: s.id }));
  if (outcome.type === "block") {
    if (outcome.reason === "slot_not_in_roster") return base("unknown_entity", "slotId", [{ value: { new: { kind: "slot", name: outcome.span?.label ?? "" } } }]);
    const name = outcome.offer?.name ?? outcome.span?.label ?? "";
    const sp = c?.res?.spans ?? [];
    const kind = sp.some((x) => x.kind === "person" && x.id) && !sp.some((x) => x.kind === "post" && x.id) ? "post" : "person";
    return base("unknown_entity", kind + "Id", name ? [{ value: { new: { kind, name: kind === "person" ? pack.nameCase?.(name) ?? name : name.toLowerCase() } } }] : []);
  }
  if (outcome.type === "info") return base("conflict", "name", outcome.span?.id ? [{ value: outcome.span.id }] : []);
  if (outcome.type === "unrecognized") return base("ambiguous_scope", "clause", [{ ops: [] }], false);
  if (outcome.type !== "ask") return base("ambiguous_scope", "clause", []);
  const byLabel = (l: string) => {
    const k = pack.matchKey(l);
    const hit = gaz.people.find((p) => pack.matchKey(p.name) === k || p.aliases.some((a) => pack.matchKey(a) === k)) ?? gaz.posts.find((p) => pack.matchKey(p.name) === k) ?? gaz.slots.find((s) => pack.matchKey(s.label) === k);
    return hit ? { value: hit.id } : { value: l };
  };
  switch (outcome.reason) {
    case "which_day": return base("missing_choice", "date", dates);
    case "which_slot": return base("missing_choice", "slotId", slots);
    case "which_day_slot": return base("missing_choice", "date,slotId", [...dates, ...slots]);
    case "hours_no_slot": return base("missing_choice", "slotIds", outcome.options.map((id) => ({ value: id })));
    case "did_you_mean": case "which": return base("unknown_entity", "name", outcome.options.map(byLabel));
    case "is_person": case "confirm_post": case "add_what": return base("unknown_entity", "name", nameOpts(ctx, outcome.span, ["person", "post"]));
    case "person_exists": case "post_exists": case "label_collision": return base("conflict", "name", outcome.span?.id ? [{ value: outcome.span.id }] : []);
    case "slot_hours": return base("missing_choice", "start,end", []);
    case "slot_label": return base("missing_choice", "name", []);
    case "which_person": return base("missing_choice", "personId", gaz.people.map((p) => ({ value: p.id })));
    case "which_post": return base("missing_choice", "postId", gaz.posts.map((p) => ({ value: p.id })));
    case "remove_scope": {
      const pid = outcome.span?.id;
      if (!pid) return base("ambiguous_scope", "scope", []);
      const cells = gaz.assignments.filter((a) => a.personId === pid).map((a) => ({ type: "unassign" as const, personId: a.personId, postId: a.postId, date: cellDate(a), slotId: a.slotId! }));
      return base("ambiguous_scope", "scope", [{ ops: [{ type: "remove_person", personId: pid }] }, { ops: cells }], false);
    }
    case "uncovered": return base("ambiguous_scope", "clause", [{ ops: [] }], false);
    case "nothing_matches": return base("conflict", "selector", []);
    default: return base("ambiguous_scope", String(outcome.reason), []);
  }
}

// ------------------------------------------------------------------ completeness
/** Entity spans of the original utterance that no clause span covers (silently dropped text). */
export function uncoveredSpans(text: string, cmd: CommandResult, ctx: AdaptCtx): string[] {
  const cov = cmd.clauses.map((c) => c.span).filter((x): x is [number, number] => !!x);
  if (!cov.length) return [];
  const spans = resolveSpans(text, ctx.gaz, ctx.pack);
  // a reply head ("yes", "no,") is consumed by the reply, not by a clause
  const replyEnd = cmd.reply ? Math.min(...cov.map((x) => x[0])) : 0;
  return spans
    .filter((s) => s.kind !== "unknown" || !ctx.pack.cmd!.isFiller(ctx.pack.matchKey(s.label)))
    .filter((s) => s.start >= replyEnd && !cov.some(([a, b]) => s.start >= a && s.end <= b))
    // a connector between two clauses ("plus", "then", "also") is the split itself, not dropped content
    .filter((s) => {
      if (s.kind !== "unknown") return true;
      const before = cov.filter(([, b]) => b <= s.start).map(([, b]) => b), after = cov.filter(([a]) => a >= s.end).map(([a]) => a);
      if (!before.length || !after.length) return true;
      const gap = text.slice(Math.max(...before), Math.min(...after));
      const L = ctx.pack.cmd!;
      return !(new RegExp(L.weakSplit.source, "i").test(gap) || new RegExp(L.strongSplit.source, "i").test(gap));
    })
    .map((s) => s.text);
}

const ctx_key = (x: string) => x.normalize("NFKC").toLowerCase();
/** Entity spans of an "ops" clause that no op of the clause uses. */
export function unusedSpans(c: ClauseResult): string[] {
  if (c.status !== "ops" || !c.res) return [];
  const used = new Set<string>();
  for (const o of c.ops) {
    for (const v of [o.personId, o.postId, o.slotId, o.person, o.post, o.slot, o.name, ...(o.persons ?? []), ...(o.posts ?? []), o.query?.personId, o.query?.postId, o.query?.slotId, o.hours]) if (v) used.add(String(v).toLowerCase());
    for (const cl of o.cells ?? []) { used.add(cl.personId.toLowerCase()); used.add(cl.postId.toLowerCase()); if (cl.slotId) used.add(cl.slotId.toLowerCase()); }
  }
  const out: string[] = [];
  for (const s of c.res.spans) {
    if (c.excluded?.includes(s)) continue;
    // "only works mornings": the stated shift selects the complement
    if ((s.kind === "slot" || s.kind === "day") && c.ops.some((o) => o.prov?.rule === "complement" || o.derived)) continue;
    // a shift word in a new shift's clause describes it ("an overnight shift called owl")
    if (s.kind === "slot" && c.ops.some((o) => o.type === "add_slot")) continue;
    // a word inside a new entity's name ("dawn patrol") is the name, not a reference
    if (c.ops.some((o) => o.type.startsWith("add_") && o.name && ctx_key(o.name).includes(ctx_key(s.text)))) continue;
    if ((s.kind === "person" || s.kind === "post" || s.kind === "slot") && s.id && !used.has(s.id.toLowerCase()) && !used.has(s.label.toLowerCase())) out.push(s.text);
  }
  return out;
}

// ------------------------------------------------------------------ main
export function planFromCommand(id: string, text: string, cmd: CommandResult, ctx: AdaptCtx): EvalPlan {
  const trace: PlanTrace = { clauses: [], provenance: [], unresolved: [], checks: [], completeness: { ok: true, uncovered: [] } };
  const ops: EvalOp[] = [];
  const opsByClause = new Map<number, EvalOp[]>();
  const push = (e: EvalOp, o: PlannedOp | null, c: ClauseResult | null, rule?: string) => {
    const clause = c?.id ?? null;
    const withClause = clause === null ? e : { ...e, clause };
    ops.push(withClause);
    if (clause !== null) opsByClause.set(clause, [...(opsByClause.get(clause) ?? []), withClause]);
    const pv = o?.prov;
    trace.provenance.push({ op: ops.length - 1, clause, span: c?.span ?? null, source: pv?.source ?? (o?.derived ? "expanded" : "stated"), rule: rule ?? pv?.rule, selector: pv?.selector });
  };
  const unresolved = (c: ClauseResult | null, ct: ClauseTrace | null, reason: string, detail?: string) => {
    if (ct) { ct.status = "unresolved"; ct.reason = reason; }
    trace.unresolved.push({ clause: c?.id ?? null, span: c?.span ?? null, reason, ...(detail ? { detail } : {}) });
  };
  if (cmd.reply) push({ type: "card_reply", answer: cmd.reply.answer }, null, null);
  let problem: { clause: number | null; reason: string } | null = null;
  let aggregate = false;
  for (const c of cmd.clauses) {
    const ct: ClauseTrace = { id: c.id ?? 0, span: c.span ?? null, text: c.text, status: c.status ?? "ops", ops: [], ...(c.note ? { note: c.note } : {}) };
    trace.clauses.push(ct);
    if (c.status === "superseded" || c.status === "negation" || c.status === "acknowledged" || c.status === "filler" || c.status === "merged") continue;
    if (c.status === "unresolved") { unresolved(c, ct, String(c.outcome.type === "ask" ? c.outcome.reason : c.outcome.type)); continue; }
    for (const o of c.ops) {
      if (o.type === "query") {
        const q = queryOf(o, ctx);
        if (!q) { aggregate = aggregate || o.query?.kind === "aggregate"; unresolved(c, ct, "unsupported_query"); continue; }
        push({ type: "query", query: q }, o, c);
        ct.ops.push(ops.length - 1);
        continue;
      }
      if (o.type === "card_reply") continue;
      const x = expandOp(o, ctx);
      if (x.problem) { problem = problem ?? { clause: c.id ?? null, reason: x.problem }; unresolved(c, ct, x.problem); continue; }
      if (!x.ops.length) { unresolved(c, ct, "inexpressible", o.type); continue; }
      for (const e of x.ops) {
        // the same op said twice ("tom has left, take him off the roster") goes on the card once
        const k = JSON.stringify(e);
        const dup = ops.findIndex(({ clause: _c, ...rest }) => JSON.stringify(rest) === k);
        if (dup >= 0) { ct.note = `repeats op ${dup}`; ct.ops.push(dup); continue; }
        push(e, o, c, x.rule); ct.ops.push(ops.length - 1);
      }
    }
    const unused = unusedSpans(c);
    if (unused.length) unresolved(c, ct, "unused_span", unused.join(", "));
  }
  // completeness against the ORIGINAL utterance: entity text outside every clause
  const unc = uncoveredSpans(text, cmd, ctx);
  if (unc.length) { trace.completeness = { ok: false, uncovered: unc }; unresolved(null, null, "uncovered_text", unc.join(", ")); }

  const plan = (outcome: EvalPlan["outcome"], o: EvalOp[], ask?: AskOracle): EvalPlan => ({ schema: "tw-plan/0.1", id, outcome, ops: o, ...(ask ? { ask } : {}), trace });
  const preserved = (except: number | null) => [...opsByClause.entries()]
    .filter(([k, v]) => k !== except && v.some(isWrite))
    .map(([k, v]) => ({ clause: k, ops: v.filter(isWrite).map(({ clause: _c, ...rest }) => rest as EvalOp) }));

  // the command layer's own ask / block / info (the first unresolved clause)
  const o = cmd.outcome;
  if (o.type !== "proceed" && o.type !== "unrecognized") {
    const live = cmd.clauses.filter((c) => c.status !== "superseded");
    const asking = live.find((c) => JSON.stringify(c.outcome) === JSON.stringify(o)) ?? live.find((c) => c.status === "unresolved") ?? null;
    const ci = asking?.id ?? (o.type === "ask" && o.reason === "uncovered" ? live.find((c) => c.outcome.type === "unrecognized")?.id ?? live.length : 0);
    const ask = oracleFor(o, ctx, ci ?? 0, asking);
    ask.preserved_clauses = preserved(ci ?? null);
    return plan("ask", [], ask);
  }
  if (trace.unresolved.length) {
    const u = trace.unresolved[0];
    const hasWork = ops.some(isWrite) || ops.some((x) => x.type === "query");
    if (aggregate && !ops.some(isWrite)) return plan("abstain", []);
    if (problem?.reason === "nothing_matches") {
      // agreed rule: an expansion with 0 matches is an ask
      const ask = oracleFor({ type: "ask", reason: "nothing_matches", message: "", options: [] }, ctx, problem.clause ?? 0, null);
      ask.preserved_clauses = preserved(problem.clause);
      return plan("ask", [], ask);
    }
    if (!hasWork) return plan("abstain", []);
    // something is done, something is not: never a partial card. Ask to do the rest without it.
    const ask = oracleFor({ type: "ask", reason: "uncovered", message: "", options: [] }, ctx, u.clause ?? 0, null);
    ask.preserved_clauses = preserved(u.clause);
    return plan("ask", [], ask);
  }
  // deterministic checks: a failure blocks the card
  const checks = runChecks(ops, trace.provenance, ctx, text);
  trace.checks = checks;
  if (checks.length) {
    const f = checks[0];
    if (f.kind === "data") {
      return plan("ask", [], { reason: "conflict", about: { clause: f.clause ?? 0, field: "check:" + f.check }, options: [], open: true, preserved_clauses: preserved(f.clause), question: f.detail });
    }
    return plan("abstain", []);
  }
  const outcome = ops.some(isWrite) ? "card" : ops.some((x) => x.type === "card_reply") ? "reply" : ops.some((x) => x.type === "query") ? "answer" : "abstain";
  return plan(outcome, outcome === "abstain" ? [] : ops);
}
