/**
 * IR -> plan. The model only extracts structure; this layer grounds, expands and checks:
 *   1. each IR clause is rendered into ONE canonical command sentence (fixed phrasings the rule layer
 *      parses deterministically), clauses joined by ";";
 *   2. the rule planner (resolver/gazetteer grounding, explicit expansions, the five deterministic
 *      checks, ask oracles) plans that canonical text on the fixture;
 *   3. two guards against the ORIGINAL utterance: coverage (every roster entity the user named is used
 *      by some IR clause, else ask: no silent drop) and grounding (every entity in the IR was named by
 *      the user, is on the pending card, or is a new name being added: no invented entities).
 */
import type { LangPack } from "../langpack";
import { planCommand } from "../plan";
import type { AskOracle, EvalFixture, EvalOp, EvalPlan } from "../plan/evalTypes";
import { gazetteerFromFixture } from "../plan/fixture";
import { resolveSpans } from "../resolver";
import type { Ir, IrClause } from "./ir";

const j = (xs: string[], w = "and") => xs.filter(Boolean).join(` ${w} `);
const the = (p: string) => (p ? (/^(the|a|an)\s/i.test(p) ? p : `the ${p}`) : "");
const when = (day: string[], shift: string[], hours = "") => [j(day), shift.filter(Boolean).join(" and "), hours].filter(Boolean).join(" ");
const sp = (...xs: string[]) => xs.filter((x) => x && x.trim()).join(" ").replace(/\s+/g, " ").trim();
const arr = (x: unknown): string[] => (Array.isArray(x) ? x.filter((y) => typeof y === "string" && y.trim()) : typeof x === "string" && x.trim() ? [x] : []);
const str = (x: unknown): string => (typeof x === "string" ? x.trim() : "");

/** Canonical sentence(s) for one IR clause; null = not expressible (treated as unsupported). */
export function renderClause(c: IrClause): string[] | null {
  const a = c as Record<string, unknown>;
  const who = arr(a.who), post = arr(a.post), day = arr(a.day), shift = arr(a.shift), hours = str(a.hours);
  switch (c.op) {
    case "assign":
      if (!who.length || !post.length) return null;
      return [sp("put", j(who), "on", j(post.map(the)), when(day, shift, hours))];
    case "unassign": {
      const ex = arr(a.except);
      const tail = ex.length ? `except ${j(ex.map((x) => x))}` : "";
      if (who.length) return [sp("take", j(who), "off", post.length ? j(post.map(the)) : "everything", when(day, shift), tail)];
      if (post.length) return [sp("clear", j(post.map(the)), when(day, shift), tail)];
      return null;
    }
    case "swap": return who.length === 2 ? [sp("swap", who[0], "and", who[1], when(day, shift))] : null;
    case "move": {
      const from = str(a.from), to = str(a.to);
      if (!who.length || !to) return null;
      return [sp("move", j(who), from ? `from ${the(from)}` : "", `to ${the(to)}`, when(day, shift))];
    }
    case "transfer": {
      const from = str(a.from), to = str(a.to);
      if (!from || !to) return null;
      const scoped = day.length || shift.length;
      return [sp("give", `${from}'s`, j(post), when(day, shift), scoped ? "shift" : "shifts", "to", to)];
    }
    case "add_person": return str(a.name) ? [`add a new person called ${str(a.name)}`] : ["add a new person"];
    case "add_post": return str(a.name) ? [`add a post called ${str(a.name)}`] : ["add a new post"];
    case "add_shift": return [sp("add a shift", str(a.name) ? `called ${str(a.name)}` : "", hours)];
    case "remove_person": return str(a.who) ? [`remove ${str(a.who)} from the roster`] : null;
    case "remove_post": return str(a.post) ? [`remove the ${str(a.post).replace(/^the\s+/i, "")} post`] : null;
    case "remove_shift": return str(a.shift) ? [`remove the ${str(a.shift).replace(/^the\s+/i, "")} shift`] : null;
    case "unavailable": {
      if (!who.length) return null;
      if (a.only === true) return who.map((w) => sp(w, "only works", shift.length ? j(shift.map((s) => s.replace(/s$/, "") + "s")) : j(day.map((d) => d.replace(/s$/, "") + "s"))));
      const days = a.every === true ? day.map((d) => `every ${d.replace(/s$/, "")}`) : day;
      if (!days.length && !shift.length && !hours) return null;
      return who.map((w) => sp(w, "can't work", when(days, shift, hours)));
    }
    case "available_again": return who.length ? who.map((w) => sp(w, "can work", when(day, shift) || "", "again")) : null;
    case "post_deny": return who.length && post.length ? who.map((w) => sp("never put", w, "on", j(post.map(the), "or"))) : null;
    case "post_allow": return who.length && post.length ? who.map((w) => sp(w, "can only work", j(post.map(the), "and"))) : null;
    case "lift_post_rule": return who.length && post.length ? who.map((w) => sp(w, "can work", j(post.map(the)), "again")) : null;
    case "staffing": {
      const n = typeof a.n === "number" && a.n > 0 ? a.n : 1;
      const p = str(a.post);
      return [sp(p ? the(p) : "every post", "needs", String(n), n === 1 ? "person" : "people", when(day.map((d) => d), shift, hours) || "")];
    }
    case "query": {
      const w = str(a.who), p = str(a.post), d = str(a.day), s = str(a.shift);
      switch (a.q) {
        case "free": return [sp("who is free", d, s) + "?"];
        case "assignments": return [w ? sp("what does", w, "have", d) + "?" : p ? sp("who is on", the(p), d, s) + "?" : sp("who is working", d, s) + "?"];
        case "conflicts": return [sp("is", w || "anyone", "double booked", d) + "?"];
        case "pending_card": return ["what's on the card?"];
        case "restrictions": return w ? [`what are ${w}'s restrictions?`] : null;
        case "gaps": return [sp("where are the gaps", d, s) + "?"];
        case "people": return ["who is on the team?"];
        case "posts": return ["what posts are there?"];
        case "shifts": return ["what shifts do we have?"];
        case "staffing": return [p ? `how many people does ${the(p)} need?` : "what are the staffing rules?"];
        default: return null;
      }
    }
    case "undo": return [typeof a.n === "number" && a.n > 1 ? `undo the last ${a.n} changes` : "undo"];
    case "unsupported": return null;
    default: return null;
  }
}

/**
 * Slot-type check on one clause (deterministic): a day/shift slot that names a person or post, a post
 * slot that names a person, or a who slot that names a post makes the clause malformed (-> ask).
 * Hours nobody said (no digits / noon / midnight in the message) are dropped; except values equal to
 * the clause's own post are dropped.
 */
function sanitize(c: IrClause, kindsOf: (v: string) => Set<string>, timeSaid: boolean): IrClause | null {
  const a = { ...(c as Record<string, unknown>) };
  const bad = (vals: string[], wrong: string[], right: string[]) => vals.some((v) => { const k = kindsOf(v); return wrong.some((w) => k.has(w)) && !right.some((r) => k.has(r)); });
  if (bad([...arr(a.day), ...arr(a.shift)], ["person", "post"], ["day", "slot"])) return null;
  if (bad([...arr(a.post), str(a.from), str(a.to)].filter(Boolean), ["person"], ["post"])) return null;
  if (bad(arr(a.who), ["post", "slot", "day"], ["person"])) return null;
  if (typeof a.hours === "string" && !timeSaid) a.hours = "";
  if (Array.isArray(a.except) && Array.isArray(a.post)) a.except = arr(a.except).filter((x) => !arr(a.post).some((p) => p.toLowerCase() === x.toLowerCase()));
  return a as IrClause;
}

/** Every string value in a clause that names a roster entity or a new one. */
const valuesOf = (c: IrClause): string[] => Object.entries(c).filter(([k]) => k !== "op" && k !== "q" && k !== "text" && k !== "src").flatMap(([, v]) => arr(v));

export interface IrPlanInfo { canonical: string; unsupported: string[]; uncovered: string[]; invented: string[] }

export function planFromIr(text: string, ir: Ir, fx: EvalFixture, pack: LangPack, id = fx.id): EvalPlan {
  const gaz = gazetteerFromFixture(fx, pack);
  const sentences: string[] = [];
  const unsupported: string[] = [];
  const kindsOf = (v: string) => new Set(resolveSpans(v, gaz, pack).filter((x) => x.id).map((x) => x.kind));
  const timeSaid = /\d|midnight|noon/i.test(text);
  // IR v2 source check: each clause's quoted words must come from the message, and one quote cannot
  // carry two different kinds of action (a hallucinated clause re-citing another clause's words)
  const tkey = (t: string) => pack.tokenize(t).map((x) => x.key);
  const msgToks = new Set(tkey(text));
  const srcOps = new Map<string, string>();
  const badSrc = new Set<IrClause>();
  for (const c of ir.clauses) {
    const src = (c as { src?: unknown }).src;
    if (typeof src !== "string") continue;
    const ks = tkey(src);
    if (!ks.length || ks.filter((k) => msgToks.has(k)).length / ks.length < 0.8) { badSrc.add(c); continue; }
    const k = ks.join(" "), fam = c.op === "assign" || c.op === "unassign" || c.op === "swap" || c.op === "move" ? "cell" : c.op;
    if (srcOps.has(k) && srcOps.get(k) !== fam) badSrc.add(c);
    else srcOps.set(k, fam);
  }
  for (const c0 of ir.clauses) {
    const c = badSrc.has(c0) ? null : sanitize(c0, kindsOf, timeSaid);
    const r = c ? renderClause(c) : null;
    if (r) sentences.push(...r);
    else if (!c) unsupported.push(`malformed ${c0.op}`);
    else unsupported.push(c.op === "unsupported" ? str((c as { text?: unknown }).text) || "?" : c.op === "query" ? `query:${(c as { q?: string }).q}` : c.op);
  }
  const reply = fx.pending && ir.reply !== "none" ? ir.reply : null;
  let canonical = sentences.join("; ");
  if (reply === "yes") canonical = canonical ? `yes, and also ${canonical}` : "yes";
  if (reply === "no" || reply === "edit") canonical = canonical ? `no, ${canonical}` : "no";

  // guards against the original utterance
  const L = pack.cmd!;
  const spansOf = (t: string) => resolveSpans(t, gaz, pack).filter((x) => (x.kind === "person" || x.kind === "post" || x.kind === "slot") && x.id);
  const key = (x: { kind: string; id?: string | null }) => `${x.kind}:${x.id}`;
  const irText = ir.clauses.flatMap(valuesOf).join(" ; ");
  const origSpans = spansOf(text);
  const said = new Set(origSpans.map(key));
  const used = new Set(spansOf(irText).map(key));
  // exempt: words a correction replaced ("pier ... scratch that, clinic") and excluded words ("except ivy", "but not the morning")
  const marks = [...L.correction(text)];
  const toks = pack.tokenize(text);
  const exempt = (x: (typeof origSpans)[number]) => {
    if (marks.some((m) => x.end <= m.index && origSpans.some((y) => y.kind === x.kind && y.start >= m.end))) return true;
    const i = toks.findIndex((t) => t.start >= x.start);
    const prev = toks.slice(Math.max(0, i - 3), i).map((t) => t.key).join(" ");
    return /\b(except|excluding|not|other than|apart from|besides|but)( the| for| on| at)?$/.test(prev);
  };
  const uncovered = [...new Set(origSpans.filter((x) => !used.has(key(x)) && !exempt(x)).map(key))];
  const pendingIds = new Set((fx.pending?.ops ?? []).flatMap((o) => Object.values(o as unknown as Record<string, unknown>).flatMap((v) => (Array.isArray(v) ? v : [v])).filter((v): v is string => typeof v === "string")));
  const newNames = new Set(ir.clauses.filter((c) => c.op.startsWith("add_")).map((c) => pack.matchKey(str((c as { name?: unknown }).name))));
  // a post / shift nobody named is fine only if it is one of the named people's existing cells (checkable)
  const saidPeople = new Set(origSpans.filter((x) => x.kind === "person").map((x) => x.id));
  const theirs = new Set(fx.assignments.filter((a) => saidPeople.has(a.personId) || pendingIds.has(a.personId)).flatMap((a) => [`post:${a.postId}`, `slot:${a.slotId}`]));
  const nameOf = (k: string) => [...gaz.people, ...gaz.posts].find((p) => k.endsWith(":" + p.id))?.name ?? gaz.slots.find((s) => k.endsWith(":" + s.id))?.label ?? "";
  // said with a possessive / glued suffix the resolver missed ("toms shifts", "gils")
  const textKey = ` ${pack.matchKey(text)} `;
  const loose = (k: string) => { const n = pack.matchKey(nameOf(k)); return !!n && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(textKey); };
  const invented = [...used].filter((k) => !said.has(k) && !loose(k) && !pendingIds.has(k.split(":")[1]) && !newNames.has(pack.matchKey(nameOf(k))) && !(k.startsWith("person:") ? false : theirs.has(k)));
  // a clause the model meant as an action but that could not be rendered (malformed) is not "unsupported"
  const failed = ir.clauses.some((c) => c.op !== "unsupported" && !(c.op === "query" && (c as { q?: string }).q === "aggregate") && !sentences.length);
  const info: IrPlanInfo = { canonical, unsupported, uncovered, invented };

  const base = canonical ? planCommand(canonical, fx, pack, id) : ({ schema: "tw-plan/0.1", id, outcome: "abstain", ops: [] } as EvalPlan);
  const writes = (p: EvalPlan) => p.ops.filter((o) => o.type !== "query" && o.type !== "card_reply").map(({ clause: _c, ...o }) => o as EvalOp);
  const ask = (reason: AskOracle["reason"], field: string, question: string): EvalPlan => ({
    schema: "tw-plan/0.1", id, outcome: "ask", ops: [],
    ask: { reason, about: { clause: 0, field }, options: reason === "ambiguous_scope" ? [{ ops: [] }] : [], open: reason !== "ambiguous_scope", preserved_clauses: base.outcome === "card" && writes(base).length ? [{ clause: 0, ops: writes(base) }] : [], question },
  });
  let plan: EvalPlan;
  if (invented.length) plan = ask("ambiguous_scope", "clause", `I'm not sure who or what you mean (${invented.join(", ")}).`);
  else if (uncovered.length && base.outcome !== "ask") plan = ask("ambiguous_scope", "clause", `I didn't use: ${uncovered.join(", ")}. Do the rest without it, or rephrase?`);
  else if (unsupported.length) plan = sentences.length || reply || failed ? (base.outcome === "ask" ? base : ask("ambiguous_scope", "clause", `I can't do "${unsupported.join("; ")}" here. Do the rest without it?`)) : { schema: "tw-plan/0.1", id, outcome: "abstain", ops: [] };
  else plan = base;
  // an edit reply is card_reply "other" plus the edited ops (conversion guide)
  if (reply === "edit" && plan.outcome === "card") plan = { ...plan, ops: plan.ops.map((o) => (o.type === "card_reply" ? { ...o, answer: "other" as const } : o)) };
  return { ...plan, trace: { ...((plan.trace as object) ?? {}), proposer: info } };
}
