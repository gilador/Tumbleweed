/**
 * Deterministic plan checks (Phase 1). Run on the final eval ops against the fixture, simulating the
 * plan in order. Any failure blocks the card; the planner turns it into an ask (kind "data": the roster
 * does not support the request) or an abstain (kind "internal": the plan is inconsistent with itself).
 *
 *   membership   every unassign hits a cell that exists at that point; every removed constraint exists
 *   resolution   dates inside the horizon, weekdays 1..7, person / post / slot ids exist (or were
 *                created earlier in the plan)
 *   enrollment   no implicit enrollment: a new entity ($ref) only comes from an add op whose name is
 *                in the utterance, and no op touches a $ref nothing created
 *   transfer     a move / swap keeps the (date, slot) multiset of what it vacates; a replacement
 *                fills only cells that were vacated
 *   scope        every expanded op matches its selector (person, post, day, slot, exclusions)
 */
import type { AdaptCtx } from "./adapter";
import { WD } from "./adapter";
import type { EvalOp } from "./evalTypes";
import { jsDayOf } from "./fixture";
import type { OpTrace } from "./planner";

export interface CheckFailure {
  check: "membership" | "resolution" | "enrollment" | "transfer" | "scope";
  kind: "data" | "internal";
  op: number;
  clause: number | null;
  detail: string;
}

type Sel = { personId?: string | null; postId?: string | null; day?: string | null; slotId?: string | null; except?: string[] };

export function runChecks(ops: EvalOp[], prov: OpTrace[], ctx: AdaptCtx, text: string): CheckFailure[] {
  const { fx } = ctx;
  const out: CheckFailure[] = [];
  const people = new Set(fx.people.map((p) => p.id)), posts = new Set(fx.posts.map((p) => p.id)), slots = new Set(fx.slots.map((s) => s.id));
  const horizon = new Set(ctx.cal.horizon);
  const cells = new Set(fx.assignments.map((a) => `${a.personId}|${a.postId}|${a.date}|${a.slotId}`));
  const cons = new Set(fx.constraints.map((c) => c.id));
  const said = ctx.pack.matchKey(text);
  const pvOf = (i: number) => prov.find((p) => p.op === i);
  const fail = (i: number, check: CheckFailure["check"], kind: CheckFailure["kind"], detail: string) =>
    out.push({ check, kind, op: i, clause: pvOf(i)?.clause ?? null, detail });
  ops.forEach((o, i) => {
    const need = (set: Set<string>, id: string | null | undefined, what: string) => {
      if (id && !set.has(id)) fail(i, id.startsWith("$") ? "enrollment" : "resolution", "internal", `${what} ${id} does not exist`);
    };
    switch (o.type) {
      case "add_person": case "add_post": case "add_slot": {
        if (!said.includes(ctx.pack.matchKey(o.name))) fail(i, "enrollment", "internal", `new ${o.type.slice(4)} "${o.name}" is not in the utterance`);
        if (o.ref) (o.type === "add_person" ? people : o.type === "add_post" ? posts : slots).add(o.ref);
        if (o.type === "add_slot" && (o.start === null) !== (o.end === null)) fail(i, "resolution", "internal", "slot with one bound");
        break;
      }
      case "assign": case "unassign": {
        need(people, o.personId, "person"); need(posts, o.postId, "post"); need(slots, o.slotId, "slot");
        if (!horizon.has(o.date)) fail(i, "resolution", "internal", `date ${o.date} outside the horizon`);
        const k = `${o.personId}|${o.postId}|${o.date}|${o.slotId}`;
        if (o.type === "unassign") { if (!cells.has(k)) fail(i, "membership", "data", `no such cell ${k}`); cells.delete(k); }
        else cells.add(k);
        break;
      }
      case "remove_person": need(people, o.personId, "person"); break;
      case "remove_post": need(posts, o.postId, "post"); break;
      case "remove_slot": need(slots, o.slotId, "slot"); break;
      case "constraint": {
        if ("constraintId" in o) { if (!cons.has(o.constraintId)) fail(i, "membership", "data", `no constraint ${o.constraintId}`); cons.delete(o.constraintId); break; }
        need(people, o.personId, "person");
        if (o.kind === "unavailable") {
          if ("dates" in o.when) for (const d of o.when.dates) if (!horizon.has(d)) fail(i, "resolution", "internal", `date ${d} outside the horizon`);
          if ("weekdays" in o.when) for (const w of o.when.weekdays) if (w < 1 || w > 7) fail(i, "resolution", "internal", `weekday ${w}`);
          for (const s of o.slotIds ?? []) need(slots, s, "slot");
        } else for (const p of o.postIds) need(posts, p, "post");
        break;
      }
      case "staffing": need(posts, o.postId, "post"); for (const s of o.slotIds ?? []) need(slots, s, "slot"); break;
      default: break;
    }
    const pv = pvOf(i);
    const sel = pv?.selector as Sel | undefined;
    if (pv?.source === "expanded" && sel && (o.type === "unassign" || o.type === "assign") && (pv.rule === "unassign_scope" || pv.rule === "post_scope")) {
      if (sel.personId && o.personId !== sel.personId) fail(i, "scope", "internal", "person outside selector");
      if (sel.postId && o.postId !== sel.postId) fail(i, "scope", "internal", "post outside selector");
      if (sel.slotId && o.slotId !== sel.slotId) fail(i, "scope", "internal", "slot outside selector");
      if (sel.day && WD.includes(sel.day) && WD[jsDayOf(o.date)] !== sel.day) fail(i, "scope", "internal", "day outside selector");
      if (sel.except?.some((x) => x === o.personId || x === o.postId || x === o.slotId)) fail(i, "scope", "internal", "excluded entity included");
    }
  });
  // transfer preserves scope (per clause and rule)
  const groups = new Map<string, { clause: number | null; rule: string; un: string[]; as: string[] }>();
  ops.forEach((o, i) => {
    const pv = pvOf(i);
    if (!pv || !["move_cells", "swap_cells", "replacement"].includes(pv.rule ?? "")) return;
    if (o.type !== "assign" && o.type !== "unassign") return;
    const key = `${pv.clause}|${pv.rule}`;
    const g = groups.get(key) ?? { clause: pv.clause, rule: pv.rule!, un: [], as: [] };
    (o.type === "unassign" ? g.un : g.as).push(`${o.date}|${o.slotId}`);
    groups.set(key, g);
  });
  const vacated = new Set(ops.filter((o) => o.type === "unassign").map((o) => o.type === "unassign" ? `${o.date}|${o.slotId}` : ""));
  // a removed person's cells are vacated by the removal
  for (const o of ops) if (o.type === "remove_person") for (const a of fx.assignments) if (a.personId === o.personId) vacated.add(`${a.date}|${a.slotId}`);
  for (const g of groups.values()) {
    const ok = g.rule === "replacement" ? g.as.every((x) => vacated.has(x)) : [...g.as].sort().join() === [...g.un].sort().join();
    if (!ok) out.push({ check: "transfer", kind: "internal", op: -1, clause: g.clause, detail: `vacated ${g.un.join(" ")} vs filled ${g.as.join(" ")}` });
  }
  return out;
}
