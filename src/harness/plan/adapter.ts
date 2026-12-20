/**
 * Adapter: harness CommandResult (label-spec shaped PlannedOps, names + ids) -> eval plan
 * (tw-plan/0.1: ids, ISO dates, explicit cells, ask oracle, abstain).
 */
import type { CommandResult, PlannedOp } from "../command";
import type { Gazetteer } from "../gazetteer";
import type { LangPack } from "../langpack";
import type { Outcome } from "../resolver";
import type { AskOracle, AskOption, EvalFixture, EvalOp, EvalPlan, IsoDate, When } from "./evalTypes";
import { addDays, cellDate, isoWeekday, jsDayOf, jsFromIso, type Calendar } from "./fixture";

export const WD = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** A new entity's name as said, without surrounding quotes ("'overlap'" -> "overlap"). */
export const cleanName = (name: string) => name.trim().replace(/^['"‘’“”`]+|['"‘’“”`]+$/g, "").trim();
export const refOf = (name: string) => "$" + name.normalize("NFC").toLowerCase().trim().replace(/\s+/g, "_");

export interface AdaptCtx {
  fx: EvalFixture;
  gaz: Gazetteer;
  cal: Calendar;
  pack: LangPack;
}

/** A label-spec day word ("monday", "today", "this week") -> ISO dates. */
export function datesOf(day: string | null | undefined, cal: Calendar): IsoDate[] {
  if (!day) return [];
  const d = day.toLowerCase();
  const i = WD.indexOf(d);
  if (i >= 0) { const x = cal.dateFor(i); return x ? [x] : []; }
  if (d === "today") return [cal.today];
  if (d === "tomorrow") return [addDays(cal.today, 1)];
  if (d === "this week" || d === "this_week") return [...cal.thisWeek];
  return [];
}

export function personRef(id: string | null | undefined): string | null {
  if (!id) return null;
  return id.startsWith("new:") ? refOf(id.slice(4)) : id;
}
function postIdByName(ctx: AdaptCtx, name: string): string | null {
  const k = ctx.pack.matchKey(name);
  const p = ctx.gaz.posts.find((q) => ctx.pack.matchKey(q.name) === k);
  // a post created earlier in the same message: its ref (the enrollment check verifies the add)
  if (!p) return refOf(name);
  return p.id.startsWith("new:") ? refOf(p.id.slice(4)) : p.id;
}

/** One PlannedOp -> eval ops (empty when it cannot be expressed). */
export function convertOp(o: PlannedOp, ctx: AdaptCtx): EvalOp[] {
  const { cal, gaz } = ctx;
  const pid = personRef(o.personId ?? null);
  switch (o.type) {
    case "assign": {
      const ds = datesOf(o.day, cal);
      const postId = o.postId ? personRef(o.postId) : null;
      if (!pid || !postId || !o.slotId || ds.length !== 1) return [];
      return [{ type: "assign", personId: pid, postId, date: ds[0], slotId: personRef(o.slotId)! }];
    }
    case "unassign": {
      if (o.cells?.length) return o.cells.map((c) => ({ type: "unassign", personId: c.personId, postId: c.postId, date: cellDate(c), slotId: c.slotId! }));
      const ds = datesOf(o.day, cal);
      if (!pid) return [];
      if (o.postId && o.slotId && ds.length === 1) return [{ type: "unassign", personId: pid, postId: o.postId, date: ds[0], slotId: o.slotId }];
      return [{ type: "unassign_match", personId: pid, postId: o.postId ?? null, date: ds.length === 1 ? ds[0] : null, slotId: o.slotId ?? null }];
    }
    case "swap": {
      const ids = (o.persons ?? []).map((n) => gaz.people.find((p) => p.name === n)?.id).filter((x): x is string => !!x);
      if (ids.length !== 2) return [];
      const ds = datesOf(o.day, cal);
      const slotId = o.slot ? gaz.slots.find((s) => s.label === o.slot)?.id ?? null : null;
      return [{ type: "swap", personIds: [ids[0], ids[1]], date: ds.length === 1 ? ds[0] : null, slotId }];
    }
    case "constraint": {
      if (!pid || !o.kind) return [];
      if (o.kind === "unavailable") {
        const ds = datesOf(o.day ?? o.scope, cal);
        const when: When = ds.length ? { dates: ds } : { always: true };
        const slotIds = o.slotId ? [o.slotId] : null;
        if (o.action === "remove") {
          const id = matchFixtureConstraint(o, ctx);
          if (id) return [{ type: "constraint", action: "remove", constraintId: id }];
        }
        return [{ type: "constraint", action: o.action ?? "add", kind: "unavailable", personId: pid, when, slotIds }];
      }
      const postIds = (o.posts ?? []).map((n) => postIdByName(ctx, n)).filter((x): x is string => !!x);
      if (!postIds.length) return [];
      if (o.action === "remove") {
        const id = matchFixtureConstraint(o, ctx);
        if (id) return [{ type: "constraint", action: "remove", constraintId: id }];
      }
      return [{ type: "constraint", action: o.action ?? "add", kind: o.kind, personId: pid, postIds }];
    }
    case "add_person": return o.name ? [{ type: "add_person", name: cleanName(o.name), ref: refOf(cleanName(o.name)) }] : [];
    case "add_post": return o.name ? [{ type: "add_post", name: cleanName(o.name), ref: refOf(cleanName(o.name)) }] : [];
    case "add_slot": return o.name ? [{ type: "add_slot", name: cleanName(o.name), start: o.start ?? null, end: o.end ?? null, ref: refOf(cleanName(o.name)) }] : [];
    case "remove_person": return pid ? [{ type: "remove_person", personId: pid }] : [];
    case "remove_post": return o.postId ? [{ type: "remove_post", postId: o.postId }] : [];
    case "remove_slot": return o.slotId ? [{ type: "remove_slot", slotId: o.slotId }] : [];
    case "staffing": {
      const weekdays = o.days === "all" || !o.days ? null : o.days.map((d) => isoWeekday(WD.indexOf(d)));
      const slotIds = !o.hours || o.hours === "24/7" ? null : (() => { const s = gaz.slots.find((x) => x.label === o.hours); return s ? [s.id] : null; })();
      return [{ type: "staffing", action: o.action === "remove" ? "remove" : "set", postId: o.postId ?? null, weekdays, slotIds, count: o.count ?? 1 }];
    }
    case "query": return [{ type: "query", query: { kind: "other" } }];
    case "card_reply": return [{ type: "card_reply", answer: o.answer ?? "other" }];
    default: return [];
  }
}

function matchFixtureConstraint(o: PlannedOp, ctx: AdaptCtx): string | null {
  for (const c of ctx.fx.constraints) {
    if (c.personId !== o.personId || c.kind !== o.kind) continue;
    if (c.kind === "unavailable") {
      const hc = ctx.gaz.constraints.filter((h) => h.id === c.id);
      const day = o.day ? WD.indexOf(o.day) : -1;
      if (hc.some((h) => (day < 0 ? h.day === undefined : h.day === day) && (h.slotId ?? null) === (o.slotId ?? null))) return c.id;
    } else {
      const names = new Set((o.posts ?? []).map((n) => ctx.pack.matchKey(n)));
      const mine = c.postIds.map((id) => ctx.pack.matchKey(ctx.gaz.posts.find((p) => p.id === id)?.name ?? id));
      if (mine.length === names.size && mine.every((n) => names.has(n))) return c.id;
    }
  }
  return null;
}

/** Eval pending-card ops -> PlannedOps (what the reply-edit logic needs). */
export function pendingToPlanned(ops: EvalOp[], ctx: AdaptCtx): PlannedOp[] {
  const { gaz } = ctx;
  const pn = (id: string) => gaz.people.find((p) => p.id === id)?.name ?? id;
  const qn = (id: string) => gaz.posts.find((p) => p.id === id)?.name ?? id;
  const sn = (id: string | null | undefined) => (id ? gaz.slots.find((s) => s.id === id)?.label ?? id : null);
  const out: PlannedOp[] = [];
  for (const o of ops) {
    if (o.type === "assign" || o.type === "unassign") {
      out.push({ type: o.type, personId: o.personId, person: pn(o.personId), postId: o.postId, post: qn(o.postId), day: WD[jsDayOf(o.date)], slotId: o.slotId, slot: sn(o.slotId) });
    } else if (o.type === "constraint" && "kind" in o && o.kind === "unavailable") {
      const d = "dates" in o.when ? WD[jsDayOf(o.when.dates[0])] : "weekdays" in o.when ? WD[jsFromIso(o.when.weekdays[0])] : null;
      out.push({ type: "constraint", action: o.action, kind: "unavailable", personId: o.personId, person: pn(o.personId), day: d, slotId: o.slotIds?.[0] ?? null, slot: sn(o.slotIds?.[0]) });
    } else if (o.type === "constraint" && "kind" in o) {
      out.push({ type: "constraint", action: o.action, kind: o.kind, personId: o.personId, person: pn(o.personId), posts: o.postIds.map(qn) });
    } else if (o.type === "swap") {
      out.push({ type: "swap", persons: o.personIds.map(pn), day: o.date ? WD[jsDayOf(o.date)] : null, slot: sn(o.slotId) });
    } else {
      out.push({ type: o.type as PlannedOp["type"] });
    }
  }
  return out;
}

// ------------------------------------------------------------------ outcome -> ask oracle
export function oracleOf(outcome: Outcome, ctx: AdaptCtx, clause = 0): AskOracle | null {
  const { cal, gaz, pack } = ctx;
  const allDates: AskOption[] = cal.horizon.map((d) => ({ value: d }));
  const allSlots: AskOption[] = gaz.slots.map((s) => ({ value: s.id }));
  if (outcome.type === "block") {
    const name = outcome.offer?.name ?? outcome.span?.label ?? "";
    const kind = outcome.reason === "slot_not_in_roster" ? "slot" : outcome.span?.alts?.[0]?.kind === "post" ? "post" : "person";
    return { reason: "unknown_entity", about: { clause, field: kind + "Id" }, options: name ? [{ value: { new: { kind, name: pack.nameCase?.(name) ?? name } } }] : [], open: true, preserved_clauses: [], question: outcome.message };
  }
  if (outcome.type === "info") {
    return { reason: "conflict", about: { clause, field: "name" }, options: [], open: true, preserved_clauses: [], question: outcome.message };
  }
  if (outcome.type !== "ask") return null;
  const q = outcome.message;
  const ids = (labels: string[]) => labels.map((l) => {
    const k = pack.matchKey(l);
    const hit = gaz.people.find((p) => pack.matchKey(p.name) === k) ?? gaz.posts.find((p) => pack.matchKey(p.name) === k) ?? gaz.slots.find((s) => pack.matchKey(s.label) === k);
    return hit ? { value: hit.id } : { value: l };
  });
  switch (outcome.reason) {
    case "which_day": return { reason: "missing_choice", about: { clause, field: "date" }, options: allDates, open: true, preserved_clauses: [], question: q };
    case "which_slot": return { reason: "missing_choice", about: { clause, field: "slotId" }, options: allSlots, open: true, preserved_clauses: [], question: q };
    case "did_you_mean": case "which": return { reason: "unknown_entity", about: { clause, field: "name" }, options: ids(outcome.options), open: true, preserved_clauses: [], question: q };
    case "is_person": case "confirm_post": case "add_what": {
      const name = outcome.span?.label;
      const opts: AskOption[] = name ? [{ value: { new: { kind: "person", name: pack.nameCase?.(name) ?? name } } }, { value: { new: { kind: "post", name: name.toLowerCase() } } }] : [];
      return { reason: "unknown_entity", about: { clause, field: "name" }, options: opts, open: true, preserved_clauses: [], question: q };
    }
    case "slot_hours": return { reason: "missing_choice", about: { clause, field: "start,end" }, options: [], open: true, preserved_clauses: [], question: q };
    case "slot_label": return { reason: "missing_choice", about: { clause, field: "name" }, options: [], open: true, preserved_clauses: [], question: q };
    case "remove_scope": return { reason: "ambiguous_scope", about: { clause, field: "scope" }, options: [], open: true, preserved_clauses: [], question: q };
    default: return { reason: "ambiguous_scope", about: { clause, field: String(outcome.reason) }, options: [], open: true, preserved_clauses: [], question: q };
  }
}

const isWrite = (o: EvalOp) => o.type !== "query" && o.type !== "card_reply";

/** v0 adapter: a faithful translation of the harness result, nothing added. */
export function toEvalPlan(id: string, cmd: CommandResult, ctx: AdaptCtx): EvalPlan {
  const ops: EvalOp[] = [];
  for (const o of cmd.ops) ops.push(...convertOp(o, ctx));
  const o = cmd.outcome;
  if (o.type === "proceed") {
    const outcome = ops.some(isWrite) ? "card" : ops.some((x) => x.type === "card_reply") ? "reply" : ops.some((x) => x.type === "query") ? "answer" : "abstain";
    return { schema: "tw-plan/0.1", id, outcome, ops: outcome === "abstain" ? [] : ops };
  }
  if (o.type === "unrecognized") return { schema: "tw-plan/0.1", id, outcome: "abstain", ops: [] };
  const ask = oracleOf(o, ctx);
  return { schema: "tw-plan/0.1", id, outcome: "ask", ops: [], ask: ask ?? undefined };
}
