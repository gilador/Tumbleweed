/**
 * Command layer: one chat message -> one all-or-nothing card (or one ask).
 *
 *  1. typo pre-pass: a token that is a near miss of an op / jargon word ("asign", "shedule") is
 *     corrected before resolution; roster near misses are left to the resolver (did-you-mean).
 *  2. pending card: a bare yes / no is a reply. A reply with more in it is NEVER a plain approval:
 *     an edit ("yes but saturday", "no, give it to X") becomes a NEW card built from the pending
 *     one (the pending card stays unapproved); an extra command ("yes and also add X") rides along.
 *  3. clause splitter: strong connectors (; then also plus "and also") always split; weak ones
 *     (and , &) split only when both sides are complete commands. A fragment with no op word
 *     inherits the previous clause's op ("ban A from X and B from Y"); a pronoun refers back to the
 *     previous clause's person.
 *  4. unknown words: only a span in a name slot (after an op verb / preposition, before on/to/off,
 *     capitalized) can be "not on the roster"; other unknown words are filler. "toms" (possessive
 *     without the apostrophe) resolves to Tom when Tom is on the roster.
 *  5. expansion at runtime (never ask for data the roster has): unassign-all / scoped unassign,
 *     remove-constraint, move, weekend (pack default Fri+Sat), "nights only" (all other slots).
 *     Ask only when the expansion finds nothing, or when an assign has no day / shift.
 *  6. coverage: a clause that produced no op makes the whole command an ask, never a partial card.
 * Pure: reads the gazetteer, never writes.
 */
import { buildDiff } from "./diff";
import { levenshtein, fuzzyMatch } from "./fuzzy";
import type { Gazetteer } from "./gazetteer";
import type { CommandLang, LangPack, QueryKind, Token } from "./langpack";
import { applyOpPolicy, resolveSpans, type Outcome, type ResolveResult } from "./resolver";
import { matchingConstraints } from "./constraints";
import type { ConstraintKind, HarnessAssignment, OpGuess, SystemOne } from "./types";
import { toMinutes } from "./slots";

export type PlannedOpType =
  | "assign" | "unassign" | "swap" | "constraint" | "add_person" | "remove_person" | "add_post" | "remove_post"
  | "add_slot" | "remove_slot" | "query" | "staffing" | "card_reply";

/** Query detail (Phase 1): what a query clause asks for, in harness ids / day names. */
export interface QuerySpec {
  kind: QueryKind;
  personId?: string | null;
  postId?: string | null;
  day?: string | null;
  slotId?: string | null;
  entity?: "person" | "post" | "slot";
}

/** Where an op came from (Phase 1 expansion provenance). */
export interface OpProv {
  source: "stated" | "expanded" | "pending" | "reference" | "correction";
  /** Expansion rule: unassign_scope, swap_cells, move_cells, complement, weekend, day_range, this_week, cascade, constraint_match, replacement, exception. */
  rule?: string;
  /** The selector the expansion matched (ids / day names as stated in the clause). */
  selector?: Record<string, unknown>;
}

/** One op in the label-spec shape (names, not ids), plus the ids the card needs. */
export interface PlannedOp {
  type: PlannedOpType;
  action?: "add" | "remove";
  kind?: ConstraintKind;
  person?: string | null;
  personId?: string | null;
  persons?: string[];
  post?: string | null;
  postId?: string | null;
  posts?: string[];
  day?: string | null;
  slot?: string | null;
  slotId?: string | null;
  scope?: string | null;
  name?: string | null;
  start?: string | null;
  end?: string | null;
  count?: number;
  days?: "all" | string[];
  hours?: string | null;
  answer?: "yes" | "no" | "other";
  /** unassign: the cells the card lists (expanded at runtime). */
  cells?: HarnessAssignment[];
  /** constraint remove: the matched harness constraint id. */
  constraintId?: string;
  /**
   * Built by runtime expansion or from the pending card, not stated in the message itself (move /
   * replacement cells, "nights only" complements, weekend / day-range days, reply edits). The card
   * lists them and needs a Yes; a per-op "is this one of the things the command asks for?" check
   * does not apply to them.
   */
  derived?: boolean;
  /** query only (Phase 1). */
  query?: QuerySpec;
  /** constraint:unavailable only: the day was said as recurring ("fridays", "every friday", "weekends"). */
  recurring?: boolean;
  /** Clause id (index into CommandResult.clauses) and provenance (Phase 1). */
  clause?: number;
  prov?: OpProv;
}

/**
 * ops: produced ops; unresolved: actionable but not executable (an ask / block / unsupported);
 * negation / acknowledged: says what NOT to do or confirms something, no op needed;
 * superseded: replaced by a later self-correction ("no wait, ...").
 */
export type ClauseStatus = "ops" | "unresolved" | "negation" | "acknowledged" | "superseded" | "filler" | "merged";

export interface ClauseResult {
  text: string;
  res: ResolveResult | null;
  ops: PlannedOp[];
  outcome: Outcome;
  inherited?: boolean;
  /** Phase 1: clause id, source span in the ORIGINAL utterance, status. */
  id?: number;
  span?: [number, number];
  status?: ClauseStatus;
  /** Spans excluded by "except / not" (kept for the scope check). */
  excluded?: SystemOne[];
  note?: string;
}

export interface CommandResult {
  text: string;
  corrected: string;
  /** Maps a [start, end) span of `corrected` to the original text. */
  toOriginal?: (a: number, b: number) => [number, number];
  reply: { answer: "yes" | "no" | "other"; edit: boolean } | null;
  clauses: ClauseResult[];
  ops: PlannedOp[];
  outcome: Outcome;
  /** Card lines (one per change) when the outcome is proceed and there is a write. */
  lines: string[];
}

export interface CommandOptions {
  /** The pending card's ops (structured), or [] when only its text is known. undefined = no card. */
  pending?: PlannedOp[] | null;
  /** Weekday index of "today" (0 = Sunday), for symbolic days in expansions. */
  today?: number;
  /** Weekend days (0 = Sunday); defaults to the pack's. */
  weekendDays?: number[];
}

const WRITE = new Set<PlannedOpType>(["assign", "unassign", "swap", "constraint", "add_person", "remove_person", "add_post", "remove_post", "add_slot", "remove_slot", "staffing"]);
export const isWriteOp = (o: PlannedOp) => WRITE.has(o.type);
const PROCEED: Outcome = { type: "proceed" };
const ROLE_ASKS = new Set(["which_person", "which_post", "swap_who", "add_what", "slot_label", "edit_what"]);

// ------------------------------------------------------------------ helpers
function osa(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
function rosterKeys(gaz: Gazetteer, pack: LangPack): { key: string; kind: "person" | "post" | "slot"; id: string; label: string }[] {
  return [
    ...gaz.people.flatMap((p) => [p.name, ...p.aliases].map((a) => ({ key: pack.matchKey(a), kind: "person" as const, id: p.id, label: p.name }))),
    ...gaz.posts.flatMap((p) => [p.name, ...p.aliases].map((a) => ({ key: pack.matchKey(a), kind: "post" as const, id: p.id, label: p.name }))),
    ...gaz.slots.flatMap((s) => [s.label, ...s.aliases].map((a) => ({ key: pack.matchKey(a), kind: "slot" as const, id: s.id, label: s.label }))),
  ];
}
/** A typo of a lexicon word: length-aware, and a short word may not just swap one letter ("noam" is not "noon"). */
function typoOf(k: string, lexicon: readonly string[]): string | null {
  if (k.length < 4 || !/^\p{L}+$/u.test(k)) return null;
  let best: string | null = null;
  let bd = 99;
  for (const w of lexicon) {
    if (Math.abs(w.length - k.length) > 2 || w === k) continue;
    const d = osa(k, w);
    const max = k.length >= 8 ? 2 : 1;
    if (d > max) continue;
    if (k.length <= 5 && d === 1 && w.length === k.length && levenshtein(k, w) === 1) continue; // pure substitution on a short word
    if (k[0] !== w[0] && !(k[0] === w[1] && k[1] === w[0])) continue; // typos keep the first letter (or swap the first two)
    if (d < bd) { bd = d; best = w; }
  }
  return best;
}

export function correctTypos(text: string, gaz: Gazetteer, pack: LangPack): string {
  return correctTyposMapped(text, gaz, pack).text;
}

type Edit = { cs: number; ce: number; os: number; oe: number };
/** Map a span of an edited text back to the source through a list of replacement edits (in order). */
function mapper(edits: Edit[]): (a: number, b: number) => [number, number] {
  const one = (x: number, end: boolean): number => {
    let delta = 0;
    for (const e of edits) {
      if (x < e.cs || (end && x === e.cs)) break;
      if (x < e.ce || (end && x === e.ce)) return end ? e.oe : e.os;
      delta = e.oe - e.ce;
    }
    return x + delta;
  };
  return (a, b) => [one(a, false), one(b, true)];
}

/** Typo pre-pass with an offset map back to the original text (clause source spans). */
export function correctTyposMapped(text: string, gaz: Gazetteer, pack: LangPack): { text: string; toOriginal: (a: number, b: number) => [number, number] } {
  const L = pack.cmd;
  const src0 = text.normalize("NFKC");
  if (!L) return { text: src0, toOriginal: (a, b) => [a, b] };
  // "mon-wed": a hyphenated pair of day words is a range
  const edits1: Edit[] = [];
  let s1 = "";
  let at = 0;
  for (const m of src0.matchAll(/(\p{L}+)[-–](\p{L}+)/gu)) {
    const [whole, a, b] = m;
    if (!(pack.matchKey(a) in pack.days && pack.matchKey(b) in pack.days)) continue;
    const i = m.index ?? 0;
    const rep = `${a} to ${b}`;
    s1 += src0.slice(at, i);
    edits1.push({ cs: s1.length, ce: s1.length + rep.length, os: i, oe: i + whole.length });
    s1 += rep;
    at = i + whole.length;
  }
  s1 += src0.slice(at);
  const keys = rosterKeys(gaz, pack);
  const edits2: Edit[] = [];
  let out = "";
  at = 0;
  for (const t of pack.tokenize(s1)) {
    if (t.text !== s1.slice(t.start, t.end)) continue;
    const k = t.key;
    if (pack.jargonAt([t], 0) || keys.some((r) => r.key === k)) continue;
    // a near miss of a person / post name: the resolver asks "did you mean" (slot words are jargon)
    if (keys.some((r) => r.kind !== "slot" && (fuzzyMatch(k, r.key).ok || (k.length >= 4 && osa(k, r.key) <= 1)))) continue;
    const w = typoOf(k, L.lexicon);
    if (!w) continue;
    out += s1.slice(at, t.start);
    edits2.push({ cs: out.length, ce: out.length + w.length, os: t.start, oe: t.end });
    out += w;
    at = t.end;
  }
  out += s1.slice(at);
  const m1 = mapper(edits1), m2 = mapper(edits2);
  return { text: out, toOriginal: (a, b) => { const [x, y] = m2(a, b); return m1(x, y); } };
}

const WD = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const dayName = (id: string | null | undefined): string | null =>
  id == null ? null : /^\d$/.test(id) ? WD[Number(id)] : id === "this_week" ? "this week" : id === "next_week" ? "next week" : id;
const isScope = (id: string | null | undefined) => id === "this_week" || id === "next_week";

function tokenIndexOfSpan(tokens: Token[], s: SystemOne): [number, number] {
  let a = tokens.findIndex((t) => t.start >= s.start);
  if (a < 0) a = tokens.length;
  let b = a;
  while (b + 1 < tokens.length && tokens[b + 1].end <= s.end) b++;
  return [a, b];
}

/**
 * Span post-processing: possessive without an apostrophe ("toms" -> Tom), roster near misses by a
 * transposition ("peir" -> did you mean pier?), and unknown words outside a name slot dropped.
 */
function fixSpans(text: string, spans: SystemOne[], gaz: Gazetteer, pack: LangPack, keepAllUnknown: boolean): SystemOne[] {
  const L = pack.cmd!;
  const keys = rosterKeys(gaz, pack);
  const tokens = pack.tokenize(text);
  const out: SystemOne[] = [];
  for (const s of spans) {
    const k = pack.matchKey(s.text);
    // 1. "toms" / "nadias": exact roster entry + s, never a different entity
    if ((s.kind === "unknown" || s.tier === "fuzzy") && /[^s']s$/.test(k) && k.length >= 4) {
      const hit = keys.filter((r) => r.key === k.slice(0, -1));
      if (hit.length === 1 || (hit.length > 1 && hit.every((h) => h.id === hit[0].id))) {
        out.push({ ...s, kind: hit[0].kind, id: hit[0].id, label: hit[0].label, score: 1, tier: "exact", alts: [], message: undefined });
        continue;
      }
    }
    if (keepAllUnknown && s.tier !== "exact" && s.kind !== "day") {
      const [a0] = tokenIndexOfSpan(tokens, s);
      let q = a0 - 1;
      while (q >= 0 && pack.isArticle(tokens[q].key)) q--;
      // ... or a near miss of a name created earlier in this message ("east wall and west wall")
      const nearNew = s.alts.length > 0 && s.alts.every((x) => x.id?.startsWith("new:")) || !!s.id?.startsWith("new:");
      if ((q >= 0 && (tokens[q].key === "called" || tokens[q].key === "named")) || nearNew) {
        out.push({ ...s, kind: "unknown", id: null, label: s.text.replace(/^(?:the|a|an)\s+/i, ""), score: 0, tier: "block", alts: [], message: undefined });
        continue;
      }
    }
    if (s.kind !== "unknown" || s.alts.length) { out.push(s); continue; }
    // 2. a transposition / one-edit near miss of a roster name: did-you-mean, not "not on the roster"
    if (k.length >= 4) {
      const near = keys.filter((r) => r.kind !== "slot" && osa(k, r.key) <= 1);
      const ids = [...new Set(near.map((n) => n.id))];
      if (ids.length === 1) {
        const n = near[0];
        out.push({ ...s, kind: n.kind, id: n.id, label: n.label, score: 0.8, tier: "fuzzy", alts: [{ kind: n.kind, id: n.id, label: n.label, score: 0.8 }], message: pack.render("ask_did_you_mean", { name: n.label }) });
        continue;
      }
    }
    if (keepAllUnknown || s.cued || s.onPrior) { if (!(keepAllUnknown && !s.cued && L.isFiller(k))) out.push(s); continue; }
    // 3. name slot?
    const [a, b] = tokenIndexOfSpan(tokens, s);
    let p = a - 1;
    while (p >= 0 && pack.isArticle(tokens[p].key)) p--;
    const prev = p >= 0 ? tokens[p].key : null;
    const next = tokens[b + 1]?.key ?? null;
    const capital = /^\p{Lu}/u.test(s.text) && a > 0;
    const prepBefore = prev !== null && ["on", "at", "to", "from", "off", "onto", "into", "in"].includes(prev);
    // "for X" is a name slot only when the clause has no person yet ("no checkpoint for X")
    // "and X" is a name slot only in a list of names ("rina and X"), not after a finished clause
    const andAfterName = prev === "and" && p > 0 && spans.some((x) => (x.kind === "person" || x.kind === "unknown") && x.end <= tokens[p].start && x.end >= tokens[p - 1].end);
    const before = prev !== null && L.nameBefore.has(prev) && !(prev === "for" && spans.some((x) => x.kind === "person")) && (prev !== "and" || andAfterName);
    const slotted = capital || before || prepBefore || (next !== null && L.nameAfter.has(next));
    if (slotted && !L.isFiller(k)) out.push(s);
  }
  return out;
}

const isOpGuess = (x: unknown): x is OpGuess => !!x && typeof x === "object" && "type" in (x as object);

const pronounUsed = new WeakSet<ClauseResult>();
/** The trailing day / shift words sit after a comma or a "both / each" word at the very end. */
function sharedTail(text: string, tail: SystemOne[], ctx: Ctx): boolean {
  const src = text.normalize("NFKC");
  const first = Math.min(...tail.map((x) => x.start));
  const after = src.slice(Math.max(...tail.map((x) => x.end))).trim();
  if (/[\p{L}\p{N}]/u.test(after.replace(/\b(please|pls|thanks|thx)\b/gi, ""))) return false;
  const before = src.slice(0, first);
  const lastWord = ctx.pack.tokenize(before).pop()?.key ?? "";
  return /,\s*(\p{L}+\s+)?$/u.test(before) && (/,\s*$/.test(before) || ctx.L.sharedScope.has(lastWord));
}

interface Ctx {
  forcedPersons?: Set<string>;
  excluded?: SystemOne[];
  gaz: Gazetteer;
  pack: LangPack;
  L: CommandLang;
  opts: CommandOptions;
}

// ------------------------------------------------------------------ one clause
const lastPost = (c: ClauseResult | null): string | null => {
  if (!c) return null;
  for (const o of [...c.ops].reverse()) {
    if (o.post) return o.post;
    if (o.type === "add_post" && o.name) return o.name;
    if (o.posts?.length === 1) return o.posts[0];
  }
  return null;
};
const lastWhen = (c: ClauseResult | null): { day: string | null; slot: string | null } => {
  if (!c) return { day: null, slot: null };
  for (const o of [...c.ops].reverse()) if (o.day || o.slot) return { day: o.day ?? null, slot: o.slot ?? null };
  return { day: null, slot: null };
};
const lastAddedSlot = (c: ClauseResult | null): string | null => c?.ops.find((o) => o.type === "add_slot" && o.name)?.name ?? null;

/** Spans the text excludes ("except ivy", "not wednesday", "but not the morning"). */
function excludedSpans(text: string, spans: SystemOne[], pack: LangPack): SystemOne[] {
  const L = pack.cmd!;
  const tokens = pack.tokenize(text);
  const out: SystemOne[] = [];
  let open = false;
  for (const s of spans) {
    const [a] = tokenIndexOfSpan(tokens, s);
    // skip articles / "for" between the except word and the span ("except the clinic", "except for ivy")
    let k = a;
    while (k > 0 && (pack.isArticle(tokens[k - 1].key) || ["for", "on", "at", "in", "from"].includes(tokens[k - 1].key))) k--;
    const prev = tokens.slice(Math.max(0, k - 3), k).map((t) => t.key).join(" ");
    const hit = L.exceptWords.some((w) => prev === w || prev.endsWith(" " + w));
    // "except ivy and gil": the list after an except word stays excluded
    const listed = open && /\b(and|or)$/.test(prev);
    if (hit || listed) { out.push(s); open = true; } else open = false;
  }
  return out;
}

function resolveClause(rawText: string, ctx: Ctx, prev: ClauseResult | null, inheritOp = true, start = 0): ClauseResult {
  const { gaz, pack, L } = ctx;
  const lead = rawText.length - rawText.replace(/^[,;:\s]+/, "").length;
  let text = rawText.trim().replace(/^[,;:\s]+|[,;:\s]+$/g, "");
  const span: [number, number] = [start + lead, start + lead + text.length];
  const mk = (r: Omit<ClauseResult, "span">): ClauseResult => ({ ...r, span });
  // negation-only fragment ("not wednesday", "but not the morning"): says what NOT to do, no op
  if (prev && L.negationOnly(text)) return mk({ text, res: null, ops: [], outcome: PROCEED, status: "negation" });
  if (prev && L.acknowledgement(text)) return mk({ text, res: null, ops: [], outcome: PROCEED, status: "acknowledged" });
  // "can work all week except thursday" -> "can not work thursday"
  const rw = L.exceptionRewrite(text);
  let note: string | undefined;
  if (rw) { text = rw; note = "exception rewritten"; }
  const orig = text;
  // pronoun -> previous clause's person
  const prevOp = prev?.ops.find((o) => o.person || (o.type === "add_person" && o.name));
  const prevPerson = prevOp ? prevOp.person ?? prevOp.name ?? null : null;
  const toks = pack.tokenize(text);
  const spans0 = resolveSpans(text, gaz, pack);
  let usedPronoun = false;
  // subject ellipsis: "talia never works the garage and only works nights"
  // ... and a bare continuation: "schedule priya at the lobby monday and then at the garage tuesday"
  const bareCont = /^(?:at|on|to|in)\b/i.test(text) && spans0.some((s) => (s.kind === "post" && s.id) || s.kind === "day" || (s.kind === "slot" && s.id));
  if (prevPerson && !spans0.some((s) => s.kind === "person") && (bareCont || /^(?:only|never|also|just|can'?t|cannot|can not|won'?t|will not|doesn'?t|does not|works|is|isn'?t)\b/i.test(text))) {
    text = `${prevPerson} ${text}`;
    usedPronoun = true;
  }
  if (prevPerson && !spans0.some((s) => s.kind === "person") && toks.some((t) => L.pronouns.has(t.key))) {
    const t = toks.find((x) => L.pronouns.has(x.key))!;
    text = text.slice(0, t.start) + prevPerson + text.slice(t.end);
    usedPronoun = true;
  }
  // cross-clause references: "that shift" / "the same shift", "the same day", "there" / "on it", "... too"
  if (prev && prev.ops.length) {
    const w = lastWhen(prev);
    const sp = resolveSpans(text, gaz, pack);
    const hasPost = sp.some((x) => x.kind === "post" && x.id), hasDay = sp.some((x) => x.kind === "day"), hasSlot = sp.some((x) => x.kind === "slot" && x.id);
    const refShift = L.refs.shift.exec(text);
    if (refShift && !L.refs.giveShift.test(text) && (w.day || w.slot)) {
      text = text.slice(0, refShift.index) + [w.day, w.slot].filter(Boolean).join(" ") + text.slice(refShift.index + refShift[0].length);
      note = "shift reference";
    }
    const refDay = L.refs.sameDay.exec(text);
    if (refDay && w.day) { text = text.slice(0, refDay.index) + w.day + text.slice(refDay.index + refDay[0].length); note = "day reference"; }
    const refPost = L.refs.post.exec(text);
    const newSlot = lastAddedSlot(prev);
    if (refPost && !L.refs.giveShift.test(text)) {
      const word = refPost[0];
      const prep = /^(on|to|in|at|onto|into|off|from)\b/i.exec(word)?.[1] ?? "at";
      if (newSlot && hasPost && /\bit\b/i.test(word)) { text = text.slice(0, refPost.index) + `${prep} ${newSlot}` + text.slice(refPost.index + word.length); note = "slot reference"; }
      else if (!hasPost && lastPost(prev)) { text = text.slice(0, refPost.index) + `${prep} ${lastPost(prev)}` + text.slice(refPost.index + word.length); note = "post reference"; }
    }
    if (L.refs.too.test(text) && !hasDay && !hasSlot && (w.day || w.slot)) { text = `${text.replace(L.refs.too, "")} ${[w.day, w.slot].filter(Boolean).join(" ")}`.trim(); note = "too: same time"; }
  }
  // replacement fragment after an unassign: "gil off lobby wednesday, hugo on" / "give that shift to X" / "put X on it instead"
  if (prev && prev.ops.length) {
    const m = L.replacement.exec(text) ?? L.refs.giveShift.exec(text) ?? L.refs.giveShift.exec(orig);
    const who = m ? (m[1] ?? m[2] ?? m[3] ?? "").trim() : "";
    if (m && who) {
      const all = resolveSpans(who, gaz, pack);
      const sp = all.filter((s) => s.kind === "person" && s.id);
      if (sp.length === 1 && all.length === 1 && pack.tokenize(who).length <= 3) {
        if (prev.ops.every((o) => o.type === "unassign")) {
          const cells = prev.ops.flatMap((o) => o.cells ?? []);
          if (cells.length) {
            const conc = cells.map((c) => ({ ...cellOp("unassign", prev.ops[0].personId!, c, ctx), prov: { source: "expanded" as const, rule: "unassign_scope" } }));
            prev.ops.splice(0, prev.ops.length, ...conc);
            return mk({ text, res: null, ops: cells.map((c) => ({ ...cellOp("assign", sp[0].id!, c, ctx), prov: { source: "reference" as const, rule: "replacement", selector: { cellsOf: "previous clause" } } })), outcome: PROCEED, status: "ops" });
          }
        }
        // "remove tom from the roster and give his monday shift to sven": the removed person's cells in the
        // stated scope (the removal vacates them; the card assigns them)
        const rp = prev.ops.find((o) => o.type === "remove_person" && o.personId);
        if (rp) {
          const fs = resolveSpans(orig, gaz, pack);
          const days = fs.filter((x) => x.kind === "day" && x.id).map((x) => dayFilter(ctx, x.id)).filter((x): x is number => x !== null);
          const slotIds = fs.filter((x) => x.kind === "slot" && x.id).map((x) => x.id!);
          const cells = gaz.assignments.filter((x) => x.personId === rp.personId && (!days.length || (x.day !== null && days.includes(x.day))) && (!slotIds.length || (x.slotId && slotIds.includes(x.slotId))));
          if (cells.length) return mk({ text, res: null, ops: cells.map((c) => ({ ...cellOp("assign", sp[0].id!, c, ctx), prov: { source: "reference" as const, rule: "replacement", selector: { personId: rp.personId, removed: true } } })), outcome: PROCEED, status: "ops" });
        }
        // "yoav is off monday, give his shift to hugo": the unavailable person's cells in that scope
        const un = prev.ops.find((o) => o.type === "constraint" && o.kind === "unavailable" && o.action !== "remove" && o.personId);
        if (un) {
          const df = dayFilter(ctx, dayIdOf(un.day ?? null));
          const cells = gaz.assignments.filter((x) => x.personId === un.personId && (df === null || x.day === df) && (!un.slotId || x.slotId === un.slotId));
          if (cells.length) {
            const ops = cells.flatMap((c) => [
              { ...cellOp("unassign", un.personId!, c, ctx), prov: { source: "reference" as const, rule: "replacement", selector: { personId: un.personId, day: un.day ?? null } } },
              { ...cellOp("assign", sp[0].id!, c, ctx), prov: { source: "reference" as const, rule: "replacement", selector: { personId: un.personId, day: un.day ?? null } } },
            ]);
            return mk({ text, res: null, ops, outcome: PROCEED, status: "ops" });
          }
        }
      }
    }
  }
  // clock-time range: an exact slot match becomes that slot; anything else is an ask (never widened)
  let hoursAsk: Outcome | null = null;
  const tr = L.timeRange(text);
  const addSlotCtx = /\b(called|named)\b/i.test(text) || (prev?.res?.op?.type === "add_slot" && !L.opCue(text));
  if (tr && !addSlotCtx && pack.classifyOp(text, resolveSpans(text, gaz, pack))?.type !== "add_slot") {
    const exact = gaz.slots.find((x) => !x.untimed && x.start === tr.start && x.end === tr.end);
    if (exact) { text = `${text.slice(0, tr.index)} ${exact.label} ${text.slice(tr.index + tr.length)}`.replace(/\s+/g, " ").trim(); note = "hours = slot"; }
    else {
      const a = toMinutes(tr.start); let b = toMinutes(tr.end); if (b <= a) b += 1440;
      const over = gaz.slots.filter((x) => !x.untimed).filter((x) => { const s0 = toMinutes(x.start); let e0 = toMinutes(x.end); if (e0 <= s0) e0 += 1440; return [-1440, 0, 1440].some((k) => s0 + k < b && a < e0 + k); });
      hoursAsk = { type: "ask", reason: "hours_no_slot", message: pack.render("ask_which_slot", {}), options: over.map((x) => x.id) };
      text = `${text.slice(0, tr.index)} ${text.slice(tr.index + tr.length)}`.replace(/\s+/g, " ").trim();
    }
  }
  // "tell me who's free monday night": the request words are not part of the question
  if (L.queryPrefix.test(text)) { const q = text.replace(L.queryPrefix, ""); if (pack.classifyOp(q, resolveSpans(q, gaz, pack))?.type === "query") text = q; }
  let spans = resolveSpans(text, gaz, pack);
  const ownCue = L.opCue(text);
  let op: OpGuess | null = pack.classifyOp(text, spans);
  let inherited = false;
  // a question never inherits the previous clause's write
  // an add's follow-up that names a known person with a post / shift / day schedules them, it does not add again
  const schedulesKnown = !!prev?.res?.op && ["add", "add_person"].includes(prev.res.op.type) &&
    spans.some((x) => x.kind === "person" && x.id) && spans.some((x) => (x.kind === "post" && x.id) || x.kind === "slot" || x.kind === "day");
  if (!ownCue && inheritOp && prev?.res?.op && prev.ops.length && op?.type !== "query" && !schedulesKnown) {
    op = prev.res.op;
    inherited = true;
  }
  const addish = (o: OpGuess | null) => !!o && ["add", "add_person", "add_post", "add_slot"].includes(o.type);
  spans = fixSpans(text, spans, gaz, pack, addish(op));
  if (!inherited) {
    const op2 = pack.classifyOp(text, spans);
    if (!addish(op)) op = op2;
  }
  if (!op) return mk({ text, res: null, ops: [], outcome: hoursAsk ?? { type: "unrecognized" }, status: "unresolved", note });
  // a generic "add X" whose X a later clause treats as a person
  if (op.type === "add" && ctx.forcedPersons?.size && spans.some((s) => s.kind === "unknown" && ctx.forcedPersons!.has(pack.matchKey(s.label)))) {
    op = { type: "add_person", cue: "add X + later clause uses X as a person" };
  }
  if (op.type === "query") spans = spans.filter((x) => x.kind !== "unknown" || /^\p{Lu}/u.test(x.text) || x.alts.length > 0);
  // "except X" / "not X": excluded spans select nothing (they narrow an expansion)
  const excluded = op.type === "add_slot" ? [] : excludedSpans(text, spans, pack);
  const kept = spans.filter((x) => !excluded.includes(x));
  const res = applyOpPolicy(op, kept, gaz, pack, text);
  const built = buildOps(res, { ...ctx, excluded });
  let outcome = res.outcome.type === "proceed" ? built.outcome : res.outcome;
  if (res.outcome.type === "ask" && res.outcome.reason === "which_person" && built.ops.some((o) => o.prov?.rule === "post_scope")) outcome = built.outcome;
  // an overlapping new shift is shown on the card (which needs a Yes anyway), not asked twice
  if (outcome.type === "ask" && outcome.reason === "slot_overlap") outcome = PROCEED;
  if (outcome.type === "proceed" && built.ops.length === 0 && op.type !== "query") {
    outcome = { type: "ask", reason: "which_person", message: pack.render("ask_which_person"), options: [] };
  }
  if (hoursAsk && op.type !== "add_slot") outcome = hoursAsk;
  const ops = hoursAsk ? [] : built.ops;
  const cr: ClauseResult = mk({ text, res, ops, outcome, inherited, excluded: excluded.length ? excluded : undefined, note });
  cr.status = outcome.type === "proceed" ? (ops.length ? "ops" : op.type === "query" ? "ops" : "unresolved") : "unresolved";
  if (usedPronoun) pronounUsed.add(cr);
  return cr;
}

const dayIdOf = (name: string | null): string | null => {
  if (!name) return null;
  const i = WD.indexOf(name);
  return i >= 0 ? String(i) : name;
};

function cellOp(type: "assign" | "unassign", personId: string, c: HarnessAssignment, ctx: Ctx, postId?: string): PlannedOp {
  const { gaz } = ctx;
  const pid = postId ?? c.postId;
  return {
    derived: true, type, personId, person: personName(gaz, personId), postId: pid, post: gaz.posts.find((p) => p.id === pid)?.name ?? null,
    day: c.day === null ? null : WD[c.day], slotId: c.slotId, slot: gaz.slots.find((s) => s.id === c.slotId)?.label ?? null,
  };
}
const personName = (gaz: Gazetteer, id: string) => (id.startsWith("new:") ? id.slice(4) : gaz.people.find((p) => p.id === id)?.name ?? id);

function dayFilter(ctx: Ctx, id: string | null): number | null {
  if (!id || isScope(id)) return null;
  if (/^\d$/.test(id)) return Number(id);
  if (ctx.opts.today !== undefined) return id === "today" ? ctx.opts.today : id === "tomorrow" ? (ctx.opts.today + 1) % 7 : null;
  return null;
}

/** "thursday to saturday" / "from mon till wed": inclusive weekday range (wraps the week). */
function dayRange(text: string, daySpans: SystemOne[], pack: LangPack): number[] | null {
  const L = pack.cmd!;
  const wd = daySpans.filter((d) => /^\d$/.test(d.id ?? ""));
  if (wd.length !== 2) return null;
  const between = pack.tokenize(text.normalize("NFKC").slice(wd[0].end, wd[1].start)).map((t) => t.key);
  const raw = text.normalize("NFKC").slice(wd[0].end, wd[1].start).trim();
  if (!(between.length === 1 && L.rangeWords.has(between[0])) && !L.rangeWords.has(raw)) return null;
  const a = Number(wd[0].id), b = Number(wd[1].id);
  const out: number[] = [];
  for (let d = a; ; d = (d + 1) % 7) { out.push(d); if (d === b || out.length > 7) break; }
  return out;
}

// ------------------------------------------------------------------ ops per clause
type Tuple = { person: SystemOne | null; post: SystemOne | null; day: string | null; slot: string | null };
/**
 * Positional pairing: "pier saturday morning and the lobby sunday morning" is two (post, day, shift)
 * groups, not a 2 x 2 cross product. Spans are grouped in text order (a kind that repeats opens a new
 * group); pairing applies when two or more kinds carry several values and every group starts with the
 * same kind. A group inherits the kinds it lacks from the previous one. Otherwise null (cross product).
 */
export function pairGroups(spans: SystemOne[]): Tuple[] | null {
  const sp = spans.filter((x) => ["person", "post", "day", "slot"].includes(x.kind) && x.id).sort((a, b) => a.start - b.start);
  const multi = ["person", "post", "day", "slot"].filter((k) => new Set(sp.filter((x) => x.kind === k).map((x) => x.id)).size > 1);
  if (multi.length < 2) return null;
  const groups: SystemOne[][] = [];
  for (const x of sp) {
    const g = groups[groups.length - 1];
    if (!g || g.some((y) => y.kind === x.kind)) groups.push([x]);
    else g.push(x);
  }
  // groups after the first start with the same kind, which the first group also has
  if (groups.length < 2) return null;
  const lead = groups[1][0].kind;
  if (!groups.slice(1).every((g) => g[0].kind === lead) || !groups[0].some((y) => y.kind === lead)) return null;
  const out: Tuple[] = [];
  let last: Tuple = { person: null, post: null, day: null, slot: null };
  for (const g of groups) {
    const f = (k: string) => g.find((y) => y.kind === k);
    const t: Tuple = {
      person: f("person") ?? last.person, post: f("post") ?? last.post,
      day: f("day")?.id ?? last.day, slot: f("slot")?.id ?? last.slot,
    };
    out.push(t);
    last = t;
  }
  return out;
}

function buildOps(res: ResolveResult, ctx: Ctx): { ops: PlannedOp[]; outcome: Outcome } {
  const { gaz, pack, L } = ctx;
  const op = res.op!;
  const sp = res.spans;
  const persons = sp.filter((s) => s.kind === "person" && s.id);
  const posts = sp.filter((s) => s.kind === "post" && s.id);
  const daySpans = sp.filter((s) => s.kind === "day");
  const slots = sp.filter((s) => s.kind === "slot" && s.id);
  const ask = (reason: "which_day" | "which_slot" | "which_day_slot" | "nothing_matches", message: string): Outcome => ({ type: "ask", reason, message, options: [] });
  const ex = ctx.excluded ?? [];
  const exPersons = new Set(ex.filter((x) => x.kind === "person" && x.id).map((x) => x.id!));
  const exPosts = new Set(ex.filter((x) => x.kind === "post" && x.id).map((x) => x.id!));
  const exSlots = new Set(ex.filter((x) => x.kind === "slot" && x.id).map((x) => x.id!));
  const exDays = new Set(ex.filter((x) => x.kind === "day" && x.id).map((x) => dayFilter(ctx, x.id)).filter((x): x is number => x !== null));
  const notExcluded = (c: HarnessAssignment) => !exPersons.has(c.personId) && !exPosts.has(c.postId) && !(c.slotId && exSlots.has(c.slotId)) && !(c.day !== null && exDays.has(c.day));
  const dayRecurring = (d: string | null) => {
    if (d === null) return false;
    const sp = daySpans.find((x) => x.id === d);
    return sp ? L.recurringDay(res.text, sp.start, sp.end) : weekend ? L.recurringWeekend(res.text) : false;
  };
  const weekend = L.weekendWord.test(res.text) && !daySpans.some((d) => /^\d$/.test(d.id ?? ""));
  const range = dayRange(res.text, daySpans, pack);
  const dayIds: (string | null)[] = range ? range.map(String) : weekend ? (ctx.opts.weekendDays ?? L.weekendDays).map(String) : daySpans.length ? [...new Set(daySpans.map((d) => d.id!))] : [null];
  const slotIds: (string | null)[] = slots.length ? [...new Set(slots.map((s) => s.id!))] : [null];
  const slotLabel = (id: string | null) => (id ? gaz.slots.find((s) => s.id === id)?.label ?? null : null);
  const postName = (id: string) => gaz.posts.find((p) => p.id === id)?.name ?? id;
  const ops: PlannedOp[] = [];
  let outcome: Outcome = PROCEED;
  switch (op.type) {
    case "assign": {
      const pairs = range || weekend ? null : pairGroups(sp);
      if (pairs && pairs.every((t) => t.person && t.post)) {
        for (const t of pairs) ops.push({ type: "assign", personId: t.person!.id, person: t.person!.label, postId: t.post!.id, post: t.post!.label, day: isScope(t.day) ? null : dayName(t.day), slot: slotLabel(t.slot), slotId: t.slot, prov: { source: "stated", rule: "positional_pairing" } });
      } else for (const p of persons) for (const q of posts) for (const d of dayIds) for (const s of slotIds) {
        ops.push({ type: "assign", personId: p.id, person: p.label, postId: q.id, post: q.label, day: isScope(d) ? null : dayName(d), slot: slotLabel(s), slotId: s });
      }
      // agreed rule: an assign with no day / no shift asks (the roster cannot supply it)
      const noDay = gaz.hasDates && dayIds.every((d) => d === null || isScope(d));
      const noSlot = gaz.slots.length > 1 && slotIds.every((s) => s === null);
      const what = persons[0] && posts[0] ? `${persons[0].label} → ${posts[0].label}` : undefined;
      if (noDay && noSlot) outcome = ask("which_day_slot", pack.render("ask_which_day_slot", { what }));
      else if (noDay) outcome = ask("which_day", pack.render("ask_which_day", { what }));
      else if (noSlot) outcome = ask("which_slot", pack.render("ask_which_slot", { what, when: daySpans[0]?.label }));
      break;
    }
    case "unassign": {
      for (const p of persons) for (const q of posts.length ? posts : [null]) for (const d of dayIds) for (const s of slotIds) {
        const df = dayFilter(ctx, d);
        const cells = gaz.assignments.filter((x) => x.personId === p.id && (!q || x.postId === q.id) && (s === null || x.slotId === s) && (df === null || !gaz.hasDates || x.day === df) && notExcluded(x));
        const selector = { personId: p.id, postId: q?.id ?? null, day: dayName(d), slotId: s, except: ex.map((x) => x.id ?? x.label) };
        ops.push({ type: "unassign", personId: p.id, person: p.label, postId: q?.id ?? null, post: q?.label ?? null, day: dayName(d), slot: slotLabel(s), slotId: s, cells, prov: { source: "expanded", rule: "unassign_scope", selector } });
        if (!cells.length) outcome = ask("nothing_matches", pack.render("ask_nothing_matches", { what: `${p.label} has no shifts${d ? ` ${dayName(d)}` : ""}` }));
      }
      // "everyone off the lobby friday except ivy" / "clear the north gate thursday": every cell in the post scope
      if (!persons.length && posts.length && /\b(everyone|everybody|all|clear|empty|vacate|nobody|whole)\b/i.test(res.text)) {
        for (const q of posts) for (const d of dayIds) for (const s of slotIds) {
          const df = dayFilter(ctx, d);
          const cells = gaz.assignments.filter((x) => x.postId === q.id && (s === null || x.slotId === s) && (df === null || x.day === df) && notExcluded(x));
          for (const c of cells) ops.push({ ...cellOp("unassign", c.personId, c, ctx), prov: { source: "expanded", rule: "post_scope", selector: { postId: q.id, day: dayName(d), slotId: s, except: ex.map((x) => x.id ?? x.label) } } });
          if (!cells.length) outcome = ask("nothing_matches", pack.render("ask_nothing_matches", { what: `nobody on ${q.label}${d ? ` ${dayName(d)}` : ""}` }));
        }
      }
      break;
    }
    case "swap": {
      const card = buildDiff(res, gaz, pack);
      if (persons.length === 2) {
        const d = daySpans[0]?.id ?? null;
        ops.push({ type: "swap", persons: [persons[0].label, persons[1].label], day: dayName(d), slot: slotLabel(slots[0]?.id ?? null) });
        if (card?.info) outcome = { type: "info", reason: "person_exists", message: card.info };
      }
      break;
    }
    case "move": {
      const tokens = pack.tokenize(res.text);
      const prepBefore = (s: SystemOne) => {
        const [a] = tokenIndexOfSpan(tokens, s);
        let i = a - 1;
        while (i >= 0 && (pack.isArticle(tokens[i].key) || tokens[i].key === "over")) i--;
        return i >= 0 ? tokens[i].key : null;
      };
      const src = persons[0];
      const target = [...persons.slice(1), ...posts].find((s) => L.moveTo.has(prepBefore(s) ?? ""));
      const fromPost = posts.find((s) => L.moveFrom.has(prepBefore(s) ?? "") && s !== target);
      if (!src || !target) { outcome = { type: "ask", reason: "which_post", message: pack.render("ask_which_post"), options: [] }; break; }
      const df = dayFilter(ctx, dayIds[0]);
      const cells = gaz.assignments.filter((x) => x.personId === src.id && (!fromPost || x.postId === fromPost.id) && (slotIds[0] === null || x.slotId === slotIds[0]) &&
        (df === null || !gaz.hasDates || x.day === df) && (target.kind !== "post" || x.postId !== target.id));
      if (!cells.length) { outcome = ask("nothing_matches", pack.render("ask_nothing_matches", { what: `${src.label} has no shifts to move` })); break; }
      const selector = { personId: src.id, fromPostId: fromPost?.id ?? null, to: target.id, day: dayName(dayIds[0]), slotId: slotIds[0] };
      for (const c of cells) {
        ops.push({ ...cellOp("unassign", src.id!, c, ctx), prov: { source: "expanded", rule: "move_cells", selector } });
        ops.push({ ...(target.kind === "person" ? cellOp("assign", target.id!, c, ctx) : cellOp("assign", src.id!, c, ctx, target.id!)), prov: { source: "expanded", rule: "move_cells", selector } });
      }
      break;
    }
    case "constraint": {
      const kind = op.kind ?? pack.constraintKind(res.text, sp) ?? "unavailable";
      if (kind === "unavailable") {
        let sl = slotIds;
        let dl = dayIds;
        // "nights only" -> every other slot; "only the weekend" / "only mondays" -> every other day
        if (op.complement && slots.length) sl = gaz.slots.filter((s) => !slotIds.includes(s.id)).map((s) => s.id);
        else if (op.complement && dayIds.some((d) => d !== null && /^\d$/.test(d))) dl = [0, 1, 2, 3, 4, 5, 6].map(String).filter((d) => !dayIds.includes(d));
        const noWhen = dl.every((d) => d === null) && sl.every((s) => s === null);
        if (noWhen) { outcome = ask("which_day", pack.render("ask_which_day", {})); break; }
        const rule = op.complement ? "complement" : weekend ? "weekend" : range ? "day_range" : null;
        for (const p of persons) for (const d of dl) for (const s of sl) {
          ops.push({ type: "constraint", action: "add", kind, personId: p.id, person: p.label, day: isScope(d) ? null : dayName(d), slot: slotLabel(s), slotId: s, scope: isScope(d) ? dayName(d) : null,
            ...(op.complement || weekend || range ? { derived: true } : {}),
            ...(dayRecurring(d) ? { recurring: true } : {}),
            prov: rule ? { source: "expanded", rule, selector: { personId: p.id, days: dayIds.map(dayName), slotIds } } : { source: "stated" } });
        }
      } else if (dayIds.every((d) => d === null) && slotIds.every((s) => s === null)) {
        for (const p of persons) ops.push({ type: "constraint", action: "add", kind, personId: p.id, person: p.label, posts: posts.map((q) => q.label) });
      } else {
        // a stated day / shift stays on the op ("can't do kitchen on fridays"), so it is never read as "never kitchen"
        for (const p of persons) for (const d of dayIds) for (const s of slotIds) {
          ops.push({ type: "constraint", action: "add", kind, personId: p.id, person: p.label, posts: posts.map((q) => q.label),
            day: isScope(d) ? null : dayName(d), slot: slotLabel(s), slotId: s, scope: isScope(d) ? dayName(d) : null,
            ...(dayRecurring(d) ? { recurring: true } : {}) });
        }
      }
      break;
    }
    case "remove_constraint": {
      for (const p of persons) {
        const qs = posts.length ? posts.map((q) => ({ postId: q.id })) : [{}];
        const found = new Map<string, ReturnType<typeof matchingConstraints>[number]>();
        for (const q of qs) for (const d of dayIds) for (const s of slotIds) {
          const df = dayFilter(ctx, d);
          for (const c of matchingConstraints(gaz, { personId: p.id!, ...q, day: weekend ? Number(d) : df, slotId: s })) found.set(c.id, c);
        }
        if (!found.size) { outcome = ask("nothing_matches", pack.render("ask_nothing_matches", { what: `${p.label} has no such restriction` })); continue; }
        for (const c of found.values()) {
          const prov: OpProv = { source: "expanded", rule: "constraint_match", selector: { personId: p.id, postIds: posts.map((q) => q.id), days: dayIds.map(dayName), slotIds, constraintId: c.id } };
          ops.push(c.kind === "unavailable"
            ? { type: "constraint", action: "remove", kind: c.kind, personId: p.id, person: p.label, day: c.day !== undefined ? WD[c.day] : null, slot: slotLabel(c.slotId ?? null), slotId: c.slotId ?? null, scope: null, prov, constraintId: c.id }
            : { type: "constraint", action: "remove", kind: c.kind, personId: p.id, person: p.label, posts: c.postIds.map(postName), prov, constraintId: c.id });
        }
      }
      break;
    }
    case "remove_person":
      for (const p of persons) ops.push({ type: "remove_person", personId: p.id, person: p.label });
      break;
    case "remove_post":
      for (const q of posts) ops.push({ type: "remove_post", postId: q.id, post: q.label });
      break;
    case "remove_slot":
      for (const s of slots) ops.push({ type: "remove_slot", slotId: s.id, slot: s.label });
      break;
    case "add_slot":
      ops.push({ type: "add_slot", name: res.slot?.label ?? null, start: res.slot?.start ?? null, end: res.slot?.end ?? null });
      break;
    case "add_person": case "add": case "add_post": {
      if (op.then) {
        const card = buildDiff(res, gaz, pack);
        for (const l of card?.lines ?? []) for (const c of l.changes) {
          if (c.op === "add_person") ops.push({ type: "add_person", name: c.name });
          else if (c.op === "assign") ops.push({ type: "assign", personId: c.personId, person: personName(gaz, c.personId), postId: c.postId, post: postName(c.postId), day: dayName(c.day), slot: slotLabel(c.slotId), slotId: c.slotId });
          else if (c.op === "constraint") ops.push({ type: "constraint", action: "add", kind: c.kind, personId: c.personId, person: personName(gaz, c.personId), posts: c.postIds.map(postName) });
        }
        break;
      }
      const targets = sp.filter((s) => s.kind === "unknown" || (s.kind === "post" && s.id === null));
      const asPerson = op.type === "add_person" || (op.type === "add" && targets[0]?.alts[0]?.kind === "person");
      for (const t of targets.length ? targets : []) {
        if (asPerson) ops.push({ type: "add_person", name: pack.nameCase?.(t.label) ?? t.label });
        else ops.push({ type: "add_post", name: t.label.toLowerCase() });
      }
      break;
    }
    case "staffing": {
      const st = L.staffing(res.text);
      if (!st) break;
      const allPosts = /\b(all|every|each) (posts?|stations?)\b/i.test(res.text);
      const named = daySpans.filter((d) => /^\d$/.test(d.id ?? "")).map((d) => WD[Number(d.id)]);
      const days: "all" | string[] = st.allDays || !named.length ? "all" : named;
      const hours = st.hours ?? (slots[0] ? slots[0].label : null);
      for (const q of allPosts || !posts.length ? [null] : posts) ops.push({ type: "staffing", action: "add", post: q ? q.label : "all", postId: q?.id ?? null, count: st.count, days, hours });
      break;
    }
    case "query": {
      const cue = L.queryKind(res.text);
      const d = dayIds.find((x) => x !== null && !isScope(x)) ?? null;
      const q: QuerySpec = { kind: cue.kind };
      if (cue.entity) q.entity = cue.entity;
      if (persons[0]) q.personId = persons[0].id;
      if (posts[0]) q.postId = posts[0].id;
      if (d) q.day = dayName(d);
      if (slots[0]) q.slotId = slots[0].id;
      ops.push({ type: "query", query: q });
      break;
    }
    default:
      break;
  }
  return { ops, outcome };
}

const complete = (c: ClauseResult) => c.status === "negation" || c.status === "acknowledged" ||
  !!c.res?.op && c.outcome.type !== "unrecognized" && !(c.outcome.type === "ask" && ROLE_ASKS.has(c.outcome.reason)) && (c.ops.length > 0 || c.outcome.type !== "proceed") || (!c.res && c.ops.length > 0);

function splitWeak(piece: string, ctx: Ctx, prev: ClauseResult | null, base = 0): ClauseResult[] {
  const re = new RegExp(ctx.L.weakSplit.source, ctx.L.weakSplit.flags);
  if (!re.test(piece)) return [resolveClause(piece, ctx, prev, true, base)];
  re.lastIndex = 0;
  // a list of new names under one add verb ("add dana and lior to the team") stays one clause
  const whole = resolveClause(piece, ctx, prev, true, base);
  if (whole.res?.op?.type === "add_person" && !whole.res.op.then && whole.ops.length > 1 && whole.outcome.type === "proceed" &&
      !(whole.res.spans ?? []).some((x) => x.kind === "post" || x.kind === "slot" || x.kind === "day")) return [whole];
  for (const m of piece.matchAll(re)) {
    const left = piece.slice(0, m.index);
    const rStart = (m.index ?? 0) + m[0].length;
    const right = piece.slice(rStart);
    if (!left.trim() || !right.trim()) continue;
    const lc = resolveClause(left, ctx, prev, true, base);
    if (!complete(lc) || !lc.ops.length && lc.outcome.type === "proceed") continue;
    const rs = splitWeak(right, { ...ctx, gaz: withCreated(ctx.gaz, lc.ops) }, lc, base + rStart);
    if (rs.every(complete)) return [lc, ...rs];
  }
  return [whole];
}

function splitStrong(text: string, L: CommandLang): { text: string; start: number }[] {
  const re = new RegExp(L.strongSplit.source, L.strongSplit.flags);
  const out: { text: string; start: number }[] = [];
  let at = 0;
  const push = (a: number, b: number) => {
    const raw = text.slice(a, b);
    if (raw.trim() && /[\p{L}\p{N}]/u.test(raw)) out.push({ text: raw, start: a });
  };
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    if (m[0].length === 0) continue;
    push(at, i);
    at = i + m[0].length;
  }
  push(at, text.length);
  return out;
}

function withCreated(gaz: Gazetteer, ops: PlannedOp[]): Gazetteer {
  const extra = ops.filter((o) => o.type === "add_person" && o.name).map((o) => ({ id: `new:${o.name}`, name: o.name!, aliases: [] }));
  const extraPosts = ops.filter((o) => o.type === "add_post" && o.name).map((o) => ({ id: `new:${o.name}`, name: o.name!, aliases: [] }));
  const extraSlots = ops.filter((o) => o.type === "add_slot" && o.name).map((o) => ({ id: `new:${o.name}`, label: o.name!, aliases: [o.name!], start: o.start ?? "00:00", end: o.end ?? "00:00", hourIds: [], source: "store" as const }));
  if (!extra.length && !extraPosts.length && !extraSlots.length) return gaz;
  return { ...gaz, people: [...gaz.people, ...extra.filter((e) => !gaz.people.some((p) => p.name.toLowerCase() === e.name.toLowerCase()))], posts: [...gaz.posts, ...extraPosts], slots: [...gaz.slots, ...extraSlots.filter((e) => !gaz.slots.some((x) => x.label.toLowerCase() === e.label.toLowerCase()))] };
}

/** Coverage: a piece of the message with content words and nothing the system understood. */
function uncovered(body: string, ctx: Ctx, ops: PlannedOp[]): string | null {
  const { gaz, pack, L } = ctx;
  const all = new RegExp(`${L.strongSplit.source}|${L.weakSplit.source}`, "gi");
  const used = new Set(ops.flatMap((o) => [o.person, o.name, o.post, ...(o.persons ?? []), ...(o.posts ?? [])]).filter(Boolean).map((x) => pack.matchKey(x!)));
  for (const raw of body.split(all)) {
    const piece = (raw ?? "").trim();
    if (!piece || !/\p{L}/u.test(piece)) continue;
    const spans = resolveSpans(piece, gaz, pack);
    if (spans.some((s) => s.kind !== "unknown" || s.alts.length)) continue;
    const content = spans.filter((s) => s.kind === "unknown" && !used.has(pack.matchKey(s.label)) && !L.isFiller(pack.matchKey(s.label)));
    if (!content.length) continue;
    if (pack.classifyOp(piece, spans) && L.opCue(piece)) continue;
    return piece;
  }
  return null;
}

function dedupe(ops: PlannedOp[]): PlannedOp[] {
  const seen = new Set<string>();
  return ops.filter((o) => {
    const { cells: _c, ...k } = o;
    if (o.type === "query") return true;
    const key = JSON.stringify(k);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function pickOutcome(cs: ClauseResult[]): Outcome {
  const os = cs.map((c) => c.outcome);
  return os.find((o) => o.type === "block") ?? os.find((o) => o.type === "ask") ?? os.find((o) => o.type === "info") ??
    (os.some((o) => o.type === "unrecognized") ? { type: "unrecognized" } : PROCEED);
}

type Body = { clauses: ClauseResult[]; ops: PlannedOp[]; outcome: Outcome };

/**
 * Self-correction ("put yoav on the pier thursday, no wait, friday"): the fragment after the marker
 * edits the clause before it. Each span of the fragment replaces the clause's span of the same kind
 * (person / post / day / slot / the new name of an add); a day or shift the clause lacks is appended.
 * Returns the edited clause text, "full" when the fragment is a complete command of its own, or null.
 */
function editByCorrection(clauseText: string, frag: string, ctx: Ctx, wasAdd: boolean): { text: string } | "full" | null {
  const { gaz, pack, L } = ctx;
  const f = frag.trim().replace(/^(?:make (?:it|that)|call it|name it|i mean|i meant|use|to|it'?s|it is)\s+/i, "").replace(/[.!?]+$/, "").trim();
  if (!f) return null;
  const fsp0 = resolveSpans(f, gaz, pack);
  if (L.opCue(f) && pack.classifyOp(f, fsp0) && !L.negationOnly(f)) {
    const probe = resolveClause(f, ctx, null, false);
    if (probe.ops.length && complete(probe)) return "full";
  }
  const fsp = fsp0.filter((x) => x.kind !== "unknown" || wasAdd || x.alts.length);
  if (!fsp.length) return null;
  const csp = resolveSpans(clauseText, gaz, pack);
  const edits: { a: number; b: number; t: string }[] = [];
  const appends: string[] = [];
  const kindOf = (x: SystemOne) => (x.kind === "unknown" || (x.kind === "post" && !x.id) ? "name" : x.kind);
  for (const x of fsp) {
    const k = kindOf(x);
    const target = csp.find((c) => kindOf(c) === k && !edits.some((e) => e.a === c.start));
    if (target) edits.push({ a: target.start, b: target.end, t: x.text });
    else if (k === "day" || k === "slot") appends.push(x.text);
    else return null;
  }
  let out = clauseText;
  for (const e of edits.sort((p, q) => q.a - p.a)) out = out.slice(0, e.a) + e.t + out.slice(e.b);
  return { text: [out, ...appends].join(" ") };
}

function resolveBody(body: string, ctx: Ctx, forced: Set<string> = new Set(), base = 0, prev0: ClauseResult | null = null): Body {
  ctx = { ...ctx, forcedPersons: forced };
  // self-corrections: the last marker splits; the left part may hold earlier markers (recursion)
  const marks = ctx.L.correction(body);
  if (marks.length) {
    const m = marks[marks.length - 1];
    const right = body.slice(m.end);
    if (right.trim() && /[\p{L}\p{N}]/u.test(right)) {
      const left = resolveBody(body.slice(0, m.index), ctx, forced, base, prev0);
      const lastI = [...left.clauses].map((c, i) => ({ c, i })).reverse().find(({ c }) => c.res?.op || c.ops.length)?.i ?? -1;
      const lastC = lastI >= 0 ? left.clauses[lastI] : null;
      const sup = (c: ClauseResult): ClauseResult => ({ ...c, ops: [], outcome: PROCEED, status: "superseded" });
      let gazR = ctx.gaz;
      if (m.scratch || !lastC) {
        const kept = m.scratch ? left.clauses.map(sup) : left.clauses;
        for (const c of kept) gazR = withCreated(gazR, c.ops);
        const r = resolveBody(right, { ...ctx, gaz: gazR }, forced, base + m.end, lastC ?? prev0);
        return finalize([...kept, ...r.clauses], body, ctx, base);
      }
      const wasAdd = !!lastC.res?.op && ["add", "add_person", "add_post", "add_slot"].includes(lastC.res.op.type);
      const ed = editByCorrection(lastC.text, right, { ...ctx, gaz: ctx.gaz }, wasAdd);
      if (ed === "full") {
        const kept = left.clauses.map((c, i) => (i === lastI ? sup(c) : c));
        for (const c of kept) gazR = withCreated(gazR, c.ops);
        const r = resolveBody(right, { ...ctx, gaz: gazR }, forced, base + m.end, lastC);
        return finalize([...kept, ...r.clauses], body, ctx, base);
      }
      if (ed) {
        const prevOf = lastI > 0 ? left.clauses[lastI - 1] : prev0;
        for (const c of left.clauses.slice(0, lastI)) gazR = withCreated(gazR, c.ops);
        const fixed = resolveClause(ed.text, { ...ctx, gaz: gazR }, prevOf, true, 0);
        fixed.span = [lastC.span?.[0] ?? base, base + body.length];
        fixed.note = "corrected";
        for (const o of fixed.ops) o.prov = { ...(o.prov ?? { source: "stated" }), source: o.prov?.source === "expanded" ? "expanded" : "correction" };
        const kept = left.clauses.map((c, i) => (i === lastI ? fixed : c));
        return finalize(kept, body, ctx, base, true);
      }
      const bad: ClauseResult = { text: right.trim(), res: null, ops: [], outcome: { type: "ask", reason: "edit_what", message: ctx.pack.render("ask_edit_what"), options: [] }, status: "unresolved", span: [base + m.end, base + body.length] };
      return finalize([...left.clauses, bad], body, ctx, base, true);
    }
  }
  const clauses: ClauseResult[] = [];
  let prev: ClauseResult | null = prev0;
  let gaz = ctx.gaz;
  for (const piece of splitStrong(body, ctx.L)) {
    const cs = splitWeak(piece.text, { ...ctx, gaz }, prev, piece.start);
    for (const c of cs) {
      clauses.push(c);
      prev = c;
      gaz = withCreated(gaz, c.ops);
    }
  }
  for (const c of clauses) if (c.span) c.span = [c.span[0] + base, c.span[1] + base];
  // a split-off negation ("clear the north gate thursday, except yael") narrows the clause before it.
  // If the merged clause does not exclude anything the negation names, the negation is unresolved
  // (never silently dropped).
  for (let i = 1; i < clauses.length; i++) {
    const c = clauses[i];
    if (c.status !== "negation") continue;
    const p = clauses[i - 1];
    const named = resolveSpans(c.text, ctx.gaz, ctx.pack).filter((x) => x.kind !== "unknown");
    if (!named.length) continue;
    const m = resolveClause(`${p.text}, ${c.text}`, ctx, i > 1 ? clauses[i - 2] : prev0);
    const hit = (m.excluded ?? []).some((x) => named.some((n) => n.id === x.id && n.kind === x.kind));
    if (hit) {
      m.span = [p.span?.[0] ?? base, c.span?.[1] ?? base + body.length];
      m.note = "negation merged";
      clauses[i - 1] = m;
      clauses[i] = { ...c, ops: [], outcome: PROCEED, status: "merged" };
    } else if (p.ops.length) {
      clauses[i] = { ...c, outcome: { type: "ask", reason: "uncovered", message: ctx.pack.render("ask_uncovered", { text: c.text }), options: [] }, status: "unresolved" };
    }
  }
  // apposition: "we're opening a new post, the freezer" -> the bare noun phrase is the new name
  const NAME_ASKS = new Set(["which_post", "add_what", "slot_label", "which_person"]);
  for (let i = 0; i + 1 < clauses.length; i++) {
    const c = clauses[i], n = clauses[i + 1];
    const t = c.res?.op?.type;
    if (t === "add_slot" && c.outcome.type === "ask" && c.outcome.reason === "slot_hours" && ctx.L.timeRange(n.text) && !ctx.L.opCue(n.text)) {
      const mh = resolveClause(`${c.text} ${n.text}`, ctx, i ? clauses[i - 1] : prev0);
      if (mh.outcome.type === "proceed" && mh.ops.length) {
        mh.span = [c.span?.[0] ?? base, n.span?.[1] ?? base + body.length];
        mh.note = "apposition";
        clauses[i] = mh;
        clauses[i + 1] = { ...n, ops: [], outcome: PROCEED, status: "merged" };
      }
      continue;
    }
    if (!t || !["add", "add_person", "add_post", "add_slot"].includes(t) || c.outcome.type !== "ask" || !NAME_ASKS.has(c.outcome.reason)) continue;
    const nsp = resolveSpans(n.text, ctx.gaz, ctx.pack);
    if (ctx.L.opCue(n.text) || nsp.length !== 1 || nsp[0].kind !== "unknown") continue;
    const merged = resolveClause(`${c.text} called ${n.text.replace(/^(?:the|a|an)\s+/i, "")}`, ctx, i ? clauses[i - 1] : prev0);
    if (merged.outcome.type !== "proceed" || !merged.ops.length) continue;
    merged.span = [c.span?.[0] ?? base, n.span?.[1] ?? base + body.length];
    merged.note = "apposition";
    clauses[i] = merged;
    clauses[i + 1] = { ...n, ops: [], outcome: PROCEED, status: "merged" };
  }
  // "add ilan and put him on ...": a later clause uses the new name as a person -> add_person
  if (!forced.size) {
    const names = new Set<string>();
    clauses.forEach((c, i) => {
      if (c.outcome.type !== "ask" || c.outcome.reason !== "is_person" || !c.outcome.span) return;
      const later = clauses.slice(i + 1);
      const nm = ctx.pack.matchKey(c.outcome.span.label);
      if (later.some((d) => ctx.pack.tokenize(d.text).some((t) => ctx.L.pronouns.has(t.key) || t.key === nm) || pronounUsed.has(d))) names.add(nm);
    });
    if (names.size) return resolveBody(body, ctx, names, base, prev0);
  }
  // "rina to pier and yoav to lobby, both tuesday morning": a trailing shared scope fills the day /
  // shift of the clauses that lack them
  const last = clauses[clauses.length - 1];
  const tail = last?.res?.spans.filter((x) => x.kind === "day" || x.kind === "slot") ?? [];
  if (clauses.length > 1 && tail.length && sharedTail(last.text, tail, ctx)) {
    for (let i = 0; i < clauses.length - 1; i++) {
      const c = clauses[i];
      if (c.outcome.type === "ask" && (c.outcome.reason === "which_day" || c.outcome.reason === "which_slot" || c.outcome.reason === "which_day_slot")) {
        const sp = c.span;
        clauses[i] = resolveClause(`${c.text} ${tail.map((x) => x.text).join(" ")}`, ctx, i ? clauses[i - 1] : null);
        clauses[i].span = sp;
      }
    }
  }
  // "X was let go, remove him": an explicit roster removal answers the roster-or-shifts question
  for (const c of clauses) {
    if (c.outcome.type === "ask" && c.outcome.reason === "remove_scope" &&
        clauses.some((d) => d !== c && d.outcome.type === "proceed" && d.res?.op?.type === "remove_person" && d.res.op.explicit && d.ops.some((o) => c.ops.some((x) => x.personId === o.personId)))) {
      c.outcome = PROCEED;
      c.status = "superseded";
    }
  }
  return finalize(clauses, body, { ...ctx, gaz }, base);
}

function finalize(clauses: ClauseResult[], body: string, ctx: Ctx, _base: number, skipUncovered = false): Body {
  for (const c of clauses) {
    if (!c.status) c.status = c.outcome.type === "proceed" ? (c.ops.length ? "ops" : c.res?.op?.type === "query" ? "ops" : "filler") : "unresolved";
  }
  const ops = dedupe(clauses.flatMap((c) => c.ops));
  let outcome = pickOutcome(clauses.filter((c) => c.status !== "superseded"));
  // coverage: never a partial card
  const live = clauses.filter((c) => c.status !== "superseded");
  if (live.length > 1 && live.some((c) => c.outcome.type === "unrecognized") && live.some((c) => c.ops.length)) {
    const bad = live.find((c) => c.outcome.type === "unrecognized")!;
    outcome = { type: "ask", reason: "uncovered", message: ctx.pack.render("ask_uncovered", { text: bad.text }), options: [] };
  } else if (!skipUncovered && (outcome.type === "proceed" || outcome.type === "unrecognized")) {
    let gaz = ctx.gaz;
    for (const c of clauses) gaz = withCreated(gaz, c.ops);
    // correction markers ("scratch that", "no wait") were consumed by the correction pass
    let bodyU = body;
    for (const m of [...ctx.L.correction(body)].reverse()) bodyU = bodyU.slice(0, m.index) + " , " + bodyU.slice(m.end);
    const u = ops.every((o) => o.type === "query") ? null : uncovered(bodyU, { ...ctx, gaz }, ops);
    if (u && ops.length) outcome = { type: "ask", reason: "uncovered", message: ctx.pack.render("ask_uncovered", { text: u }), options: [] };
  }
  return { clauses, ops, outcome };
}

// ------------------------------------------------------------------ reply edits
function applyEdit(rest: string, pending: PlannedOp[], ctx: Ctx): { ops: PlannedOp[]; outcome: Outcome } {
  const { gaz, pack, L } = ctx;
  const editAsk: Outcome = { type: "ask", reason: "edit_what", message: pack.render("ask_edit_what"), options: [] };
  const tokens = pack.tokenize(rest);
  let spans = fixSpans(rest, resolveSpans(rest, gaz, pack), gaz, pack, false);
  // "wednesday not monday", "instead of monday": the negated span is the old value
  spans = spans.filter((s) => {
    const [a] = tokenIndexOfSpan(tokens, s);
    const prev = tokens.slice(Math.max(0, a - 2), a).map((t) => t.key).join(" ");
    return ![...L.negators].some((n) => prev === n || prev.endsWith(" " + n) || prev.endsWith(n));
  });
  const issue = spans.find((s) => s.tier === "fuzzy" || (s.kind === "unknown") || s.tier === "block");
  if (issue) {
    const message = issue.message ?? pack.render("block_not_on_roster", { name: issue.label });
    return { ops: [], outcome: issue.tier === "fuzzy" ? { type: "ask", reason: "did_you_mean", message, options: [issue.label] } : { type: "block", reason: "not_on_roster", message, offer: { op: "add", name: issue.label } } };
  }
  const person = spans.find((s) => s.kind === "person" && s.id);
  const post = spans.find((s) => s.kind === "post" && s.id);
  const day = spans.find((s) => s.kind === "day");
  const slot = spans.find((s) => s.kind === "slot" && s.id);
  if (!pending.length || (!person && !post && !day && !slot)) return { ops: [], outcome: editAsk };
  const ops: PlannedOp[] = [];
  for (const o of pending) {
    if (o.type === "assign" || o.type === "unassign" || (o.type === "constraint" && o.kind === "unavailable")) {
      ops.push({
        ...o,
        derived: true,
        ...(person ? { person: person.label, personId: person.id } : {}),
        ...(post && o.type !== "constraint" ? { post: post.label, postId: post.id } : {}),
        ...(day ? { day: dayName(day.id) } : {}),
        ...(slot ? { slot: slot.label, slotId: slot.id } : {}),
      });
    } else if (o.type === "swap" && day) ops.push({ ...o, day: dayName(day.id), derived: true });
    else return { ops: [], outcome: editAsk };
  }
  return { ops, outcome: PROCEED };
}

// ------------------------------------------------------------------ entry point
export function resolveCommand(text: string, gaz: Gazetteer, pack: LangPack, opts: CommandOptions = {}): CommandResult {
  const L = pack.cmd;
  if (!L) throw new Error(`LangPack ${pack.lang} has no command lexicon`);
  const ctx: Ctx = { gaz, pack, L, opts };
  const { text: corrected, toOriginal } = correctTyposMapped(text, gaz, pack);
  const pending = opts.pending;
  const done = (reply: CommandResult["reply"], clauses: ClauseResult[], ops: PlannedOp[], outcome: Outcome): CommandResult => {
    const all = reply ? [{ type: "card_reply" as const, answer: reply.answer }, ...ops] : ops;
    const lines = outcome.type === "proceed" ? ops.filter(isWriteOp).flatMap((o) => lineOf(o, ctx)) : [];
    clauses.forEach((c, i) => {
      c.id = i;
      if (c.span) c.span = toOriginal(c.span[0], c.span[1]);
      for (const o of c.ops) o.clause = i;
    });
    return { text, corrected, toOriginal, reply, clauses, ops: all, outcome, lines };
  };
  if (pending !== undefined && pending !== null) {
    const sr = L.splitReply(corrected);
    const contentful = (s: string) => resolveSpans(s, gaz, pack).length > 0;
    if (sr && (!sr.rest || !contentful(sr.rest))) return done({ answer: sr.answer, edit: false }, [], [], PROCEED);
    const rest = sr ? sr.rest.replace(/^(?:but|and|though|just)\b\s*/i, "") : corrected;
    const base = Math.max(0, corrected.lastIndexOf(rest));
    const marker = L.editMarker.test(sr ? sr.rest : corrected);
    const asCommand = resolveBody(rest, ctx, new Set(), base);
    const fullCommand = asCommand.ops.length > 0 && asCommand.outcome.type !== "unrecognized" &&
      !(asCommand.outcome.type === "ask" && ROLE_ASKS.has(asCommand.outcome.reason)) && asCommand.clauses.every((c) => !c.inherited);
    if (sr && !marker && fullCommand) return done({ answer: sr.answer, edit: false }, asCommand.clauses, asCommand.ops, asCommand.outcome);
    // a question while a card is pending is not a reply to it ("what's on the card?", "who's free monday?")
    if (!sr && asCommand.ops.length && asCommand.ops.every((o) => o.type === "query") && asCommand.outcome.type === "proceed") return done(null, asCommand.clauses, asCommand.ops, asCommand.outcome);
    if (sr || (marker && !fullCommand)) {
      // an edit: never a plain approval. New card from the pending one (it replaces the pending card), or ask.
      const e = applyEdit(rest, pending, ctx);
      for (const o of e.ops) o.prov = { source: "pending", rule: "reply_edit" };
      const clause: ClauseResult = { text: rest, res: null, ops: e.ops, outcome: e.outcome, status: e.outcome.type === "proceed" && e.ops.length ? "ops" : "unresolved", span: [base, base + rest.length], note: "reply edit" };
      return done({ answer: "other", edit: true }, [clause], e.ops, e.outcome);
    }
    return done({ answer: "other", edit: false }, asCommand.clauses, asCommand.ops, asCommand.outcome);
  }
  const b = resolveBody(corrected, ctx);
  return done(null, b.clauses, b.ops, b.outcome);
}

function lineOf(o: PlannedOp, ctx: Ctx): string[] {
  const { pack, gaz } = ctx;
  const when = [o.day, o.slot].filter(Boolean).join(" ") || undefined;
  switch (o.type) {
    case "assign": return [pack.render("card_assign", { person: o.person!, post: o.post!, when })];
    case "unassign":
      return o.cells?.length && !o.post
        ? o.cells.map((c) => pack.render("card_unassign", { person: o.person!, post: gaz.posts.find((p) => p.id === c.postId)?.name ?? c.postId, when: [c.day === null ? null : WD[c.day], gaz.slots.find((s) => s.id === c.slotId)?.label].filter(Boolean).join(" ") || undefined }))
        : [pack.render("card_unassign", { person: o.person!, post: o.post ?? "all posts", when })];
    case "swap": return [pack.render("card_swap", { a: o.persons![0], b: o.persons![1], when })];
    case "constraint":
      if (o.action === "remove") return [pack.render("card_remove_constraint_line", { person: o.person!, what: o.kind === "unavailable" ? `unavailable ${when ?? ""}`.trim() : `${o.kind === "post_allow" ? "only" : "never"} ${(o.posts ?? []).join(", ")}` })];
      return [o.kind === "unavailable" ? pack.render("card_constraint_unavailable", { person: o.person!, when: [when, o.scope].filter(Boolean).join(" ") || undefined })
        : pack.render(o.kind === "post_allow" ? "card_constraint_post_allow" : "card_constraint_post_deny", { person: o.person!, posts: (o.posts ?? []).join(", ") })];
    case "add_person": return [pack.render("card_add_person", { name: o.name! })];
    case "remove_person": return [pack.render("card_remove_person", { name: o.person! })];
    case "add_post": return [pack.render("card_add_post", { name: o.name! })];
    case "remove_post": return [pack.render("card_remove_post", { name: o.post! })];
    case "add_slot": return [pack.render("card_add_slot", { label: o.name!, start: o.start ?? "?", end: o.end ?? "?" })];
    case "remove_slot": return [pack.render("card_remove_slot", { label: o.slot! })];
    case "staffing": return [pack.render("card_staffing", { post: o.post!, count: o.count, when: [o.hours, o.days === "all" ? "every day" : (o.days ?? []).join(", ")].filter(Boolean).join(", ") })];
    default: return [];
  }
}

export { isOpGuess };
