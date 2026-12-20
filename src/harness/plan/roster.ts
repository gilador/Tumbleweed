/**
 * Harness roster model with transactions (Phase 1). In memory, over the same fact vocabulary as the
 * eval contract (tw-fixture/0.1) so a card's diff is what the scorer would see, but implemented here:
 * the harness never imports packages/eval (the reference executor stays independent).
 *
 *   buildCard(state, plan)   the card builder: applies the plan's write ops to a COPY and returns the
 *                            before/after diff, tied to the roster version it was built on. Staffing ops
 *                            are applied here (null post / weekdays / slots expand to the roster's set).
 *   confirm(state, card)     revalidates against the current roster (same version, or an identical diff
 *                            on the new version), applies atomically (rollback on any failure),
 *                            idempotent: confirming a committed card again is a no-op that returns it.
 *   buildUndoCard(state, n)  the inverse of the last n committed, not-yet-undone transactions, from their
 *                            stored preimage (added / removed facts). A card that needs Yes. Refused
 *                            (conflict) if a later change touched the same facts.
 */
import type { EvalFixture, EvalOp, EvalPlan, Fact, FxPending, FxTransaction, Id, IsoDate, When } from "./evalTypes";

const ALL_WD = [1, 2, 3, 4, 5, 6, 7] as const;
export const factKey = (f: Fact): string => {
  switch (f.t) {
    case "person": case "post": case "slot": return `${f.t}|${f.id}`;
    case "asg": return `asg|${f.personId}|${f.postId}|${f.date}|${f.slotId}`;
    case "unav": return `unav|${f.personId}|${f.when}|${f.slotId}`;
    case "allow": case "deny": return `${f.t}|${f.personId}|${f.postId}`;
    case "staff": return `staff|${f.postId}|${f.weekday}|${f.slotId}`;
  }
};
/** Value-sensitive key (a staffing count change is a change). */
const factSig = (f: Fact) => (f.t === "staff" ? `${factKey(f)}|${f.count}` : f.t === "person" || f.t === "post" ? `${factKey(f)}|${f.name}` : f.t === "slot" ? `${factKey(f)}|${f.name}|${f.start}|${f.end}` : factKey(f));

export interface Tx extends FxTransaction { added: Fact[]; removed: Fact[] }
export interface RosterState {
  version: number;
  today: IsoDate;
  horizon: IsoDate[];
  facts: Map<string, Fact>;
  /** fixture constraint id -> its fact keys (for remove-by-id). */
  constraintIndex: Map<Id, string[]>;
  history: Tx[];
  pending: Card | null;
  /** cardId -> txId of committed cards (idempotent confirm). */
  committed: Map<Id, Id>;
  seq: number;
}
export interface Diff { added: Fact[]; removed: Fact[] }
export interface Card {
  cardId: Id;
  /** Roster version the diff was computed on. */
  baseVersion: number;
  ops: EvalOp[];
  diff: Diff;
  kind: "apply" | "undo";
  /** undo cards: the transactions they invert, newest first. */
  targets?: Id[];
  warnings: string[];
}
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function rosterFromFixture(fx: EvalFixture): RosterState {
  const facts = new Map<string, Fact>();
  const put = (f: Fact) => facts.set(factKey(f), f);
  const horizon = Array.from({ length: fx.horizonDays ?? 7 }, (_, i) => { const d = new Date(fx.weekStart + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
  fx.people.forEach((p) => put({ t: "person", id: p.id, name: p.name }));
  fx.posts.forEach((p) => put({ t: "post", id: p.id, name: p.name }));
  fx.slots.forEach((s) => put({ t: "slot", id: s.id, name: s.name, start: s.start, end: s.end }));
  fx.assignments.forEach((a) => put({ t: "asg", ...a }));
  const constraintIndex = new Map<Id, string[]>();
  const slotIds = fx.slots.map((s) => s.id);
  for (const c of fx.constraints) {
    const fs: Fact[] = c.kind === "unavailable"
      ? whenKeys(c.when).flatMap((w) => (c.slotIds ?? slotIds).map((sl) => ({ t: "unav" as const, personId: c.personId, when: w, slotId: sl })))
      : c.postIds.map((q) => ({ t: c.kind === "post_allow" ? "allow" as const : "deny" as const, personId: c.personId, postId: q }));
    fs.forEach(put);
    constraintIndex.set(c.id, fs.map(factKey));
  }
  const postIds = fx.posts.map((p) => p.id);
  for (const r of fx.staffing) for (const q of r.postId === null ? postIds : [r.postId]) for (const w of r.weekdays ?? ALL_WD) for (const sl of r.slotIds ?? slotIds) put({ t: "staff", postId: q, weekday: w, slotId: sl, count: r.count });
  const pending: Card | null = fx.pending ? { cardId: fx.pending.cardId, baseVersion: fx.pending.rosterVersion, ops: fx.pending.ops, diff: { added: [], removed: [] }, kind: "apply", warnings: [] } : null;
  const st: RosterState = { version: fx.rosterVersion, today: fx.today, horizon, facts, constraintIndex, history: fx.history.map((t) => ({ ...t })), pending, committed: new Map(), seq: 0 };
  for (const t of st.history) if (t.cardId) st.committed.set(t.cardId, t.txId);
  if (pending) { const d = diffOf(st, pending.ops); if (d.ok) pending.diff = d.value.diff; }
  return st;
}

function whenKeys(w: When): string[] {
  if ("dates" in w) return w.dates.map((d) => `d:${d}`);
  if ("weekdays" in w) return w.weekdays.map((d) => `w:${d}`);
  return ["always"];
}

const clone = (s: RosterState): RosterState => ({ ...s, facts: new Map(s.facts), constraintIndex: new Map(s.constraintIndex), history: [...s.history], committed: new Map(s.committed) });
const ids = (s: RosterState, t: "person" | "post" | "slot") => [...s.facts.values()].filter((f) => f.t === t).map((f) => (f as { id: Id }).id);
const slugOf = (n: string) => n.normalize("NFC").toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");

/** Apply write ops to a copy; return the copy and the warnings. Throws on an op that cannot apply. */
function applyOps(base: RosterState, ops: EvalOp[]): { state: RosterState; warnings: string[] } {
  const s = clone(base);
  const warnings: string[] = [];
  const refs = new Map<string, Id>();
  const id = (x: Id | null | undefined): Id | null => (x == null ? null : x.startsWith("$") ? refs.get(x) ?? fail(`unbound ref ${x}`) : x);
  const fail = (m: string): never => { throw new Error(m); };
  const has = (k: string) => s.facts.has(k);
  const need = (t: "person" | "post" | "slot", x: Id) => { if (!has(`${t}|${x}`)) fail(`unknown ${t} ${x}`); return x; };
  const put = (f: Fact) => s.facts.set(factKey(f), f);
  const drop = (pred: (f: Fact) => boolean) => { for (const [k, f] of s.facts) if (pred(f)) s.facts.delete(k); };
  const create = (t: "person" | "post" | "slot", name: string, ref: string | undefined, extra: { start?: string | null; end?: string | null } = {}) => {
    const taken = new Set(ids(s, t));
    const base0 = `${t === "person" ? "p" : t}_${slugOf(name)}`;
    let nid = base0, n = 2;
    while (taken.has(nid)) nid = `${base0}_${n++}`;
    if (t === "slot") put({ t: "slot", id: nid, name, start: extra.start ?? null, end: extra.end ?? null });
    else put({ t, id: nid, name } as Fact);
    if (ref) refs.set(ref, nid);
  };
  const cell = (o: { personId: Id; postId: Id; date: IsoDate; slotId: Id }) => {
    const c = { personId: need("person", id(o.personId)!), postId: need("post", id(o.postId)!), date: o.date, slotId: need("slot", id(o.slotId)!) };
    if (!s.horizon.includes(c.date)) fail(`date ${c.date} outside the horizon`);
    return c;
  };
  for (const o of ops) {
    switch (o.type) {
      case "add_person": create("person", o.name, o.ref); break;
      case "add_post": create("post", o.name, o.ref); break;
      case "add_slot": create("slot", o.name, o.ref, { start: o.start, end: o.end }); break;
      case "remove_person": { const p = need("person", id(o.personId)!); drop((f) => (f.t === "person" && f.id === p) || ("personId" in f && f.personId === p)); break; }
      case "remove_post": { const q = need("post", id(o.postId)!); drop((f) => (f.t === "post" && f.id === q) || (f.t !== "person" && f.t !== "slot" && "postId" in f && f.postId === q)); break; }
      case "remove_slot": { const sl = need("slot", id(o.slotId)!); drop((f) => (f.t === "slot" && f.id === sl) || ("slotId" in f && f.slotId === sl)); break; }
      case "assign": { const c = cell(o); const f: Fact = { t: "asg", ...c }; if (has(factKey(f))) warnings.push(`already assigned ${factKey(f)}`); put(f); break; }
      case "unassign": { const c = cell(o); const k = factKey({ t: "asg", ...c }); if (!has(k)) fail(`no such assignment ${k}`); s.facts.delete(k); break; }
      case "unassign_match": {
        const p = id(o.personId ?? null), q = id(o.postId ?? null), sl = id(o.slotId ?? null);
        let n = 0;
        drop((f) => { const m = f.t === "asg" && (!p || f.personId === p) && (!q || f.postId === q) && (!o.date || f.date === o.date) && (!sl || f.slotId === sl); if (m) n++; return m; });
        if (!n) fail("unassign_match matches nothing");
        break;
      }
      case "swap": {
        const [a, b] = o.personIds.map((x) => need("person", id(x)!));
        const sl = id(o.slotId ?? null);
        const mine = (p: Id) => [...s.facts.values()].filter((f): f is Extract<Fact, { t: "asg" }> => f.t === "asg" && f.personId === p && (!o.date || f.date === o.date) && (!sl || f.slotId === sl));
        const A = mine(a), B = mine(b);
        if (!A.length && !B.length) fail("swap matches nothing");
        [...A, ...B].forEach((f) => s.facts.delete(factKey(f)));
        A.forEach((f) => put({ ...f, personId: b }));
        B.forEach((f) => put({ ...f, personId: a }));
        break;
      }
      case "constraint": {
        if ("constraintId" in o) {
          const keys = s.constraintIndex.get(o.constraintId) ?? fail(`unknown constraint ${o.constraintId}`);
          keys.forEach((k) => s.facts.delete(k));
          s.constraintIndex.delete(o.constraintId);
          break;
        }
        const p = need("person", id(o.personId)!);
        const fs: Fact[] = o.kind === "unavailable"
          ? whenKeys(o.when).flatMap((w) => (o.slotIds?.map((x) => need("slot", id(x)!)) ?? ids(s, "slot")).map((sl) => ({ t: "unav" as const, personId: p, when: w, slotId: sl })))
          : o.postIds.map((x) => ({ t: o.kind === "post_allow" ? "allow" as const : "deny" as const, personId: p, postId: need("post", id(x)!) }));
        if (o.action === "add") fs.forEach(put);
        else { const gone = fs.filter((f) => has(factKey(f))); if (!gone.length) fail("constraint remove matches nothing"); gone.forEach((f) => s.facts.delete(factKey(f))); }
        break;
      }
      case "staffing": {
        // the builder applies staffing: null = every post / weekday / slot on the roster
        const posts = o.postId === null ? ids(s, "post") : [need("post", id(o.postId)!)];
        const slots = o.slotIds === null ? ids(s, "slot") : o.slotIds.map((x) => need("slot", id(x)!));
        for (const q of posts) for (const w of o.weekdays ?? ALL_WD) for (const sl of slots) {
          if (o.action === "set") put({ t: "staff", postId: q, weekday: w, slotId: sl, count: o.count ?? 1 });
          else s.facts.delete(factKey({ t: "staff", postId: q, weekday: w, slotId: sl, count: 0 }));
        }
        break;
      }
      case "undo": fail("undo is a card of its own (buildUndoCard)"); break;
      case "query": case "card_reply": break;
    }
  }
  return { state: s, warnings };
}

export function diffBetween(a: RosterState, b: RosterState): Diff {
  const sa = new Map([...a.facts.values()].map((f) => [factSig(f), f])), sb = new Map([...b.facts.values()].map((f) => [factSig(f), f]));
  return { added: [...sb].filter(([k]) => !sa.has(k)).map(([, f]) => f), removed: [...sa].filter(([k]) => !sb.has(k)).map(([, f]) => f) };
}
const diffSig = (d: Diff) => JSON.stringify([d.added.map(factSig).sort(), d.removed.map(factSig).sort()]);

function diffOf(s: RosterState, ops: EvalOp[]): Result<{ diff: Diff; warnings: string[] }> {
  try {
    const r = applyOps(s, ops);
    return { ok: true, value: { diff: diffBetween(s, r.state), warnings: r.warnings } };
  } catch (e) {
    return { ok: false, error: String((e as Error).message ?? e) };
  }
}

/** The card builder: plan (outcome card) -> a card with the before/after diff on this roster version. */
export function buildCard(s: RosterState, plan: EvalPlan): Result<Card> {
  if (plan.outcome !== "card") return { ok: false, error: `not a card (${plan.outcome})` };
  const writes = plan.ops.filter((o) => o.type !== "query" && o.type !== "card_reply");
  if (writes.some((o) => o.type === "undo")) {
    const n = writes.filter((o) => o.type === "undo").length;
    return buildUndoCard(s, n);
  }
  const d = diffOf(s, writes);
  if (!d.ok) return d;
  if (!d.value.diff.added.length && !d.value.diff.removed.length) return { ok: false, error: "empty card: nothing would change" };
  return { ok: true, value: { cardId: `card-${s.version}-${++s.seq}`, baseVersion: s.version, ops: writes, diff: d.value.diff, kind: "apply", warnings: d.value.warnings } };
}

/** Undo: the inverse of the last n live apply transactions, from their stored preimage. Needs Yes. */
export function buildUndoCard(s: RosterState, n = 1): Result<Card> {
  const live = s.history.filter((t) => t.kind === "apply" && !t.undone);
  if (live.length < n) return { ok: false, error: "nothing to undo" };
  const targets = live.slice(-n).reverse();
  // conflict rule: every fact a target added must still be there, every fact it removed still absent
  // (applied newest first, so an older target is checked after the newer one is inverted)
  let cur = clone(s);
  for (const t of targets) {
    const lost = t.added.filter((f) => !cur.facts.has(factKey(f)) || factSig(cur.facts.get(factKey(f))!) !== factSig(f));
    const back = t.removed.filter((f) => f.t !== "staff" && cur.facts.has(factKey(f)));
    if (lost.length || back.length) return { ok: false, error: `undo conflict: a later change touched ${[...lost, ...back].map(factKey).slice(0, 3).join(", ")}` };
    cur = clone(cur);
    t.added.forEach((f) => cur.facts.delete(factKey(f)));
    t.removed.forEach((f) => cur.facts.set(factKey(f), f));
  }
  return { ok: true, value: { cardId: `undo-${s.version}-${++s.seq}`, baseVersion: s.version, ops: targets.map((t) => ({ type: "undo", txId: t.txId })), diff: diffBetween(s, cur), kind: "undo", targets: targets.map((t) => t.txId), warnings: [] } };
}

/**
 * Confirm (Yes): revalidate, apply atomically, record the transaction with its preimage.
 * Idempotent: a card already committed returns its transaction and changes nothing.
 * Stale: if the roster moved since the card was built, the card's ops are re-diffed on the current
 * roster; a different diff is refused (the user must see a new card).
 */
export function confirm(s: RosterState, card: Card): Result<{ state: RosterState; tx: Tx; replayed: boolean }> {
  const done = s.committed.get(card.cardId);
  if (done) return { ok: true, value: { state: s, tx: s.history.find((t) => t.txId === done)!, replayed: true } };
  let next: RosterState;
  if (card.kind === "undo") {
    const fresh = buildUndoCard(s, card.targets?.length ?? 1);
    if (!fresh.ok) return fresh;
    if (JSON.stringify(fresh.value.targets) !== JSON.stringify(card.targets) || diffSig(fresh.value.diff) !== diffSig(card.diff)) return { ok: false, error: "stale card: the roster changed, rebuild it" };
    next = clone(s);
    card.diff.removed.forEach((f) => next.facts.delete(factKey(f)));
    card.diff.added.forEach((f) => next.facts.set(factKey(f), f));
    next.history = next.history.map((t) => (card.targets!.includes(t.txId) ? { ...t, undone: true } : t));
  } else {
    let r: ReturnType<typeof applyOps>;
    try { r = applyOps(s, card.ops); } catch (e) { return { ok: false, error: `rolled back: ${String((e as Error).message ?? e)}` }; }
    const d = diffBetween(s, r.state);
    if (s.version !== card.baseVersion && diffSig(d) !== diffSig(card.diff)) return { ok: false, error: "stale card: the roster changed, rebuild it" };
    if (s.version === card.baseVersion && diffSig(d) !== diffSig(card.diff)) return { ok: false, error: "rolled back: the diff no longer matches the card" };
    next = r.state;
  }
  const version = s.version + 1;
  const tx: Tx = { txId: `tx-${version}`, version, kind: card.kind, cardId: card.cardId, ...(card.kind === "undo" ? { target: card.targets![0] } : {}), added: card.diff.added, removed: card.diff.removed };
  next.version = version;
  next.history = [...next.history, tx];
  next.committed.set(card.cardId, tx.txId);
  next.pending = null;
  return { ok: true, value: { state: next, tx, replayed: false } };
}

/** Make a card the pending one (what the next "yes" confirms). */
export function setPending(s: RosterState, card: Card): RosterState {
  return { ...s, pending: card };
}

/** Pending card in fixture form (for the next planner turn). */
export const pendingOf = (c: Card | null): FxPending | null => (c ? { cardId: c.cardId, rosterVersion: c.baseVersion, ops: c.ops } : null);
