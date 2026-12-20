/**
 * Deterministic resolver: precedence rules + op-dependent unknown handling (spec: Precedence).
 *
 * Per span, in order:
 *   1. exact roster person / post / slot label (after normalization; a roster hit beats jargon)
 *   2. closed jargon: slots, days, cues (cues are stripped), ops/function words
 *   3. fuzzy roster match (length-aware; always "did you mean…?")
 *   4. post prior (hint only)
 *   5. unknown -> behaviour depends on the op (applyOpPolicy)
 * Multi-word names and posts use longest-match first. Nothing here writes or creates anything.
 */
import { contradicts, allowListsEmptiedBy } from "./constraints";
import { fuzzyMatch } from "./fuzzy";
import type { Gazetteer } from "./gazetteer";
import type { LangPack, Token } from "./langpack";
import { normalizeTime, slotsOverlap } from "./slots";
import type { Alt, EntityKind, OpGuess, SystemOne } from "./types";

const MAX_WINDOW = 4;
/** Two fuzzy candidates closer than this are a tie: ask with both. */
export const FUZZY_TIE = 0.08;

interface IndexEntry {
  key: string;
  kind: EntityKind;
  id: string;
  label: string;
  /** Slot names that only come from the LangPack's slot words (not typed by a user). */
  jargonDerived?: boolean;
}

function buildIndex(gaz: Gazetteer, pack: LangPack): IndexEntry[] {
  const out: IndexEntry[] = [];
  const slotWords = new Set(pack.defaultSlots.flatMap((d) => [d.label, ...d.aliases]).map((w) => pack.matchKey(w)));
  const add = (kind: EntityKind, id: string, label: string, names: string[], derivedOk = false) => {
    const seen = new Set<string>();
    for (const n of names) {
      const key = pack.matchKey(n);
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push({ key, kind, id, label, jargonDerived: derivedOk && slotWords.has(key) ? true : undefined });
      }
    }
  };
  for (const p of gaz.people) add("person", p.id, p.name, [p.name, ...p.aliases]);
  for (const p of gaz.posts) add("post", p.id, p.name, [p.name, ...p.aliases]);
  for (const s of gaz.slots) add("slot", s.id, s.label, [s.label, ...s.aliases], s.source !== "harness");
  return out;
}

/** Unique entities for one key. A person/post hit beats a slot name that is only a slot word. */
const uniqEntities = (hits: IndexEntry[]) => {
  const m = new Map<string, IndexEntry>();
  for (const h of hits) m.set(`${h.kind}:${h.id}`, h);
  const all = [...m.values()];
  const real = all.filter((h) => !h.jargonDerived);
  return real.some((h) => h.kind !== "slot") ? real : all;
};

function spanOf(tokens: Token[], i: number, n: number, text: string) {
  const start = tokens[i].start;
  const end = tokens[i + n - 1].end;
  return { start, end, text: text.normalize("NFKC").slice(start, end) };
}

/** Op-agnostic span resolution (precedence 1-4; unknowns come back as kind "unknown", tier "ask"). */
export function resolveSpans(text: string, gaz: Gazetteer, pack: LangPack): SystemOne[] {
  const tokens = pack.tokenize(text);
  const index = buildIndex(gaz, pack);
  const byKey = new Map<string, IndexEntry[]>();
  for (const e of index) byKey.set(e.key, [...(byKey.get(e.key) ?? []), e]);
  const prior = new Set(pack.postPrior.map((p) => pack.matchKey(p)));
  const spans: SystemOne[] = [];
  let cue = false;
  let run: number[] = [];

  const keyOf = (i: number, n: number) => tokens.slice(i, i + n).map((t) => t.key).join(" ");
  const isContent = (i: number) => !pack.jargonAt(tokens, i);

  const flush = () => {
    if (!run.length) return;
    let a = run[0];
    const b = run[run.length - 1];
    while (a < b && pack.isArticle(tokens[a].key)) a++;
    const { start, end, text: surface } = spanOf(tokens, a, b - a + 1, text);
    const label = surface.replace(/['’]s$/u, "");
    spans.push({ kind: "unknown", id: null, label, score: 0, tier: "ask", alts: [], text: surface, start, end, cued: cue || undefined });
    cue = false;
    run = [];
  };

  const exactAt = (i: number): { n: number; hits: IndexEntry[] } | null => {
    for (let n = Math.min(MAX_WINDOW, tokens.length - i); n >= 1; n--) {
      const k = keyOf(i, n);
      // never transform a token that is already an exact roster hit: plain key first
      const plain = byKey.get(k);
      if (plain?.length) return { n, hits: uniqEntities(plain) };
      // a window starting with an article is matched one token later (span excludes it)
      if (pack.isArticle(tokens[i].key)) continue;
      for (const fk of pack.fallbackKeys(k)) {
        const fb = byKey.get(fk);
        if (fb?.length) return { n, hits: uniqEntities(fb) };
      }
    }
    return null;
  };

  const fuzzyAt = (i: number): { n: number; hits: { e: IndexEntry; score: number }[] } | null => {
    for (let n = Math.min(MAX_WINDOW, tokens.length - i); n >= 1; n--) {
      let allContent = true;
      for (let j = i; j < i + n; j++) if (!isContent(j)) allContent = false;
      if (!allContent) continue;
      const keys = [keyOf(i, n), ...pack.fallbackKeys(keyOf(i, n))];
      const best = new Map<string, { e: IndexEntry; score: number }>();
      for (const e of index) {
        for (const k of keys) {
          const v = fuzzyMatch(k, e.key);
          if (v.ok) {
            const id = `${e.kind}:${e.id}`;
            if (!best.has(id) || best.get(id)!.score < v.score) best.set(id, { e, score: v.score });
          }
        }
      }
      if (best.size) return { n, hits: [...best.values()].sort((a, b) => b.score - a.score) };
    }
    return null;
  };

  const priorAt = (i: number): number => {
    // an article is skipped as a stop word, so roster hits right after it keep precedence
    if (pack.isArticle(tokens[i].key)) return 0;
    for (let n = Math.min(MAX_WINDOW, tokens.length - i); n >= 1; n--) {
      const k = keyOf(i, n);
      if (prior.has(k) || pack.fallbackKeys(k).some((f) => prior.has(f))) return n;
    }
    return 0;
  };

  const src = text.normalize("NFKC");
  let i = 0;
  while (i < tokens.length) {
    // a comma / semicolon / full stop between tokens ends an unknown run ("new guy, Ido, kitchen")
    if (run.length && i > 0 && /[,;.!?]/.test(src.slice(tokens[i - 1].end, tokens[i].start))) flush();
    // 1. exact roster
    const ex = exactAt(i);
    if (ex) {
      flush();
      const { start, end, text: surface } = spanOf(tokens, i, ex.n, text);
      let hits = ex.hits;
      if (cue && hits.some((h) => h.kind === "post")) hits = hits.filter((h) => h.kind === "post");
      const onPrior = prior.has(keyOf(i, ex.n)) || undefined;
      if (hits.length === 1) {
        const h = hits[0];
        spans.push({ kind: h.kind, id: h.id, label: h.label, score: 1, tier: "exact", alts: [], text: surface, start, end, onPrior, cued: cue || undefined });
      } else {
        // on both lists (or two entities with one name): ask, showing the candidates
        spans.push({
          kind: "unknown", id: null, label: surface, score: 1, tier: "ask", text: surface, start, end, onPrior,
          alts: hits.map((h) => ({ kind: h.kind, id: h.id, label: h.label, score: 1 })),
        });
      }
      cue = false;
      i += ex.n;
      continue;
    }
    // 2. closed jargon (cues stripped; stop words skipped)
    const j = pack.jargonAt(tokens, i);
    if (j && j.kind !== "stop") {
      flush();
      const { start, end, text: surface } = spanOf(tokens, i, j.length, text);
      if (j.kind === "cue") {
        cue = true;
      } else if (j.kind === "day") {
        const name = /^\d$/.test(j.value)
          ? Object.keys(pack.days).filter((k) => pack.days[k] === Number(j.value)).sort((a, b) => b.length - a.length)[0]
          : pack.dayLabel?.(j.value) ?? j.value;
        spans.push({ kind: "day", id: j.value, label: name, score: 1, tier: "exact", alts: [], text: surface, start, end });
      } else if (j.kind === "slot") {
        const slot = gaz.slots.find((s) => [s.label, ...s.aliases].some((a) => pack.matchKey(a) === j.value));
        if (slot) spans.push({ kind: "slot", id: slot.id, label: slot.label, score: 1, tier: "exact", alts: [], text: surface, start, end });
        else spans.push({ kind: "slot", id: null, label: j.value, score: 0, tier: "block", alts: [], text: surface, start, end, message: pack.render("block_slot_not_in_roster", { name: j.value }) });
      }
      i += j.length;
      continue;
    }
    if (!j) {
      // 3. fuzzy roster
      const fz = fuzzyAt(i);
      if (fz) {
        flush();
        const { start, end, text: surface } = spanOf(tokens, i, fz.n, text);
        const [top, ...rest] = fz.hits;
        const ties = rest.filter((h) => top.score - h.score <= FUZZY_TIE);
        const alts: Alt[] = fz.hits.map((h) => ({ kind: h.e.kind, id: h.e.id, label: h.e.label, score: Math.round(h.score * 1000) / 1000 }));
        if (ties.length) {
          spans.push({ kind: "unknown", id: null, label: surface, score: top.score, tier: "ask", alts, text: surface, start, end,
            message: pack.render("ask_which", { options: [top, ...ties].map((h) => h.e.label) }) });
        } else {
          spans.push({ kind: top.e.kind, id: top.e.id, label: top.e.label, score: Math.round(top.score * 1000) / 1000, tier: "fuzzy", alts, text: surface, start, end,
            message: pack.render("ask_did_you_mean", { name: top.e.label }) });
        }
        cue = false;
        i += fz.n;
        continue;
      }
    }
    // 4. post prior (hint only; id stays null: nothing is created here)
    const pn = priorAt(i);
    if (pn && run.length && cue) {
      // a cued new name keeps its prior word: "a post called north fence" is ONE name
      for (let k = i; k < i + pn; k++) run.push(k);
      i += pn;
      continue;
    }
    if (pn) {
      flush();
      const { start, end, text: surface } = spanOf(tokens, i, pn, text);
      spans.push({ kind: "post", id: null, label: surface.toLowerCase(), score: 0.5, tier: "prior", alts: [], text: surface, start, end, onPrior: true, cued: cue || undefined });
      cue = false;
      i += pn;
      continue;
    }
    if (j) {
      // stop / function word: ends an unknown run; articles stay attached to a following run
      if (!(pack.isArticle(tokens[i].key) && run.length === 0)) flush();
      i += 1;
      continue;
    }
    // 5. unknown content token
    run.push(i);
    i += 1;
  }
  flush();
  // "tonight" / "this afternoon" is the slot AND today (unless a day was typed)
  if (!spans.some((s) => s.kind === "day")) {
    for (const s of [...spans]) {
      const prevKey = tokens.filter((t) => t.end <= s.start).pop()?.key;
      const implied = s.kind === "slot" ? pack.impliedDay?.(pack.matchKey(s.text), prevKey) : null;
      if (implied) {
        spans.push({ kind: "day", id: implied, label: pack.dayLabel?.(implied) ?? implied, score: 1, tier: "exact", alts: [], text: s.text, start: s.start, end: s.end });
        break;
      }
    }
  }
  return spans;
}

export type AskReason =
  | "is_person"
  | "confirm_post"
  | "did_you_mean"
  | "which"
  | "which_post"
  | "which_person"
  | "add_what"
  | "slot_hours"
  | "slot_label"
  | "slot_overlap"
  | "label_collision"
  | "remove_scope"
  | "allow_list_empties"
  | "contradiction"
  | "swap_who"
  // command layer (command.ts)
  | "which_day"
  | "which_slot"
  | "uncovered"
  | "edit_what"
  | "nothing_matches"
  // Phase 1
  | "which_day_slot"
  | "hours_no_slot"
  | "person_exists"
  | "post_exists"
  | "check_failed";

export type Outcome =
  | { type: "proceed" }
  | { type: "ask"; reason: AskReason; message: string; options: string[]; span?: SystemOne }
  | { type: "block"; reason: "not_on_roster" | "slot_not_in_roster"; message: string; offer?: { op: "add"; name: string }; span?: SystemOne }
  | { type: "info"; reason: "post_exists" | "person_exists" | "slot_exists"; message: string; span?: SystemOne }
  | { type: "unrecognized" };

export interface SlotProposal {
  label?: string;
  start?: string;
  end?: string;
}

export interface ResolveResult {
  text: string;
  spans: SystemOne[];
  op: OpGuess | null;
  outcome: Outcome;
  /** Every issue found, in span order; `outcome` is the one to act on first. */
  issues: Outcome[];
  slot?: SlotProposal;
}

const ENTITY_OPS_EXISTING = new Set(["assign", "unassign", "constraint", "remove_constraint", "remove_person", "remove_post", "remove_slot", "query", "swap", "move", "staffing"]);

function pick(issues: Outcome[]): Outcome {
  return (
    issues.find((x) => x.type === "block") ??
    issues.find((x) => x.type === "info") ??
    issues.find((x) => x.type === "ask") ??
    { type: "proceed" }
  );
}

const isEntityish = (s: SystemOne) => s.kind === "person" || s.kind === "post" || s.kind === "unknown";

/**
 * Op-dependent handling (spec: Precedence -> 5. Unknown):
 *  - add / enroll: off roster and off prior -> "Is X a person?" (lean person); on the prior -> lean
 *    post, confirm; already on the roster -> "already exists", no card.
 *  - assign / unassign / constraint / removes: unknown -> BLOCK, offer "add it first?". Never create.
 *  - on both lists, or a fuzzy tie -> ask with the candidates. Fuzzy -> "did you mean…?".
 */
export function applyOpPolicy(op: OpGuess, inSpans: SystemOne[], gaz: Gazetteer, pack: LangPack, text = ""): ResolveResult {
  const spans = inSpans.map((s) => ({ ...s, alts: [...s.alts] }));
  const issues: Outcome[] = [];
  const persons = spans.filter((s) => s.kind === "person");
  const posts = spans.filter((s) => s.kind === "post");
  const slotSpans = spans.filter((s) => s.kind === "slot");

  if (op.type === "add_slot") {
    const { proposal, outcome } = parseAddSlot(text, gaz, pack);
    return { text, spans, op, outcome, issues: [outcome], slot: proposal };
  }

  if (ENTITY_OPS_EXISTING.has(op.type)) {
    for (const s of spans) {
      if (s.tier === "block" && s.kind === "slot") {
        issues.push({ type: "block", reason: "slot_not_in_roster", message: s.message!, span: s });
      } else if ((s.kind === "unknown" && !s.alts.length) || (s.kind === "post" && s.id === null)) {
        s.tier = "block";
        s.message = pack.render("block_not_on_roster", { name: s.label });
        issues.push({ type: "block", reason: "not_on_roster", message: s.message, offer: op.type === "query" ? undefined : { op: "add", name: s.label }, span: s });
      } else if (s.tier === "fuzzy") {
        issues.push({ type: "ask", reason: "did_you_mean", message: s.message!, options: [s.label], span: s });
      } else if (s.tier === "ask" && s.alts.length) {
        const message = s.message ?? pack.render("ask_which", { options: s.alts.map((a) => a.label) });
        s.message = message;
        issues.push({ type: "ask", reason: "which", message, options: s.alts.map((a) => a.label), span: s });
      }
    }
    const personRef = persons.find((s) => s.id);
    const postRef = posts.find((s) => s.id);
    const anyUnknown = spans.some((s) => s.kind === "unknown");
    switch (op.type) {
      case "assign":
        if (!persons.length && !anyUnknown) issues.push({ type: "ask", reason: "which_person", message: pack.render("ask_which_person"), options: [] });
        if (!posts.length && !(anyUnknown && persons.length)) issues.push({ type: "ask", reason: "which_post", message: pack.render("ask_which_post"), options: [] });
        break;
      case "unassign":
        if (!persons.length && !anyUnknown) issues.push({ type: "ask", reason: "which_person", message: pack.render("ask_which_person"), options: [] });
        break;
      case "swap": {
        // exactly two people; an unknown or fuzzy one is already blocked / asked above
        const who = spans.filter((s) => s.kind === "person" || (s.kind === "unknown" && (s.alts.length === 0 || s.alts.some((a) => a.kind === "person"))));
        if (who.length !== 2) issues.push({ type: "ask", reason: "swap_who", message: pack.render("ask_swap_who"), options: [] });
        break;
      }
      case "remove_person":
        if (personRef && personRef.tier === "exact" && !op.explicit && !posts.length && !slotSpans.length) {
          const has = gaz.assignments.some((a) => a.personId === personRef.id);
          if (has) {
            issues.push({ type: "ask", reason: "remove_scope", message: pack.render("ask_remove_scope", { name: personRef.label }), options: ["roster", "shifts"], span: personRef });
          }
        }
        break;
      case "remove_post":
        if (postRef?.id) {
          for (const c of allowListsEmptiedBy(gaz, postRef.id)) {
            const person = gaz.people.find((p) => p.id === c.personId)?.name ?? c.personId;
            issues.push({ type: "ask", reason: "allow_list_empties", message: pack.render("ask_allow_list_empties", { post: postRef.label, person }), options: ["remove rule", "keep"], span: postRef });
          }
        }
        break;
      case "constraint": {
        const kind = op.kind ?? pack.constraintKind(text, spans) ?? "unavailable";
        if (kind !== "unavailable" && !posts.length && !anyUnknown) {
          issues.push({ type: "ask", reason: "which_post", message: pack.render("ask_which_post"), options: [] });
        }
        if (personRef && kind !== "unavailable") {
          const ids = posts.map((p) => p.id).filter((x): x is string => !!x);
          const clash = contradicts(gaz.constraints, { personId: personRef.id!, kind, postIds: ids });
          for (const c of clash) {
            const names = c.postIds.map((id) => gaz.posts.find((p) => p.id === id)?.name ?? id).join(", ");
            issues.push({ type: "ask", reason: "contradiction", options: ["replace", "keep"], span: personRef,
              message: pack.render("ask_contradiction", { person: personRef.label, existing: c.kind === "post_allow" ? `${names} only` : `never ${names}`, next: kind === "post_allow" ? `${ids.map((id) => gaz.posts.find((p) => p.id === id)?.name).join(", ")} only` : `never ${ids.map((id) => gaz.posts.find((p) => p.id === id)?.name).join(", ")}` }) });
          }
        }
        break;
      }
      default:
        break;
    }
    return { text, spans, op, outcome: pick(issues), issues };
  }

  // add / add_person / add_post (+ a follow-up op on the new person: one card)
  const target = (op.then ? spans.find((s) => s.kind === "unknown") : undefined) ?? spans.find(isEntityish);
  if (!target) {
    const o: Outcome =
      op.type === "add_post" ? { type: "ask", reason: "which_post", message: pack.render("ask_which_post"), options: [] }
      : op.type === "add_person" ? { type: "ask", reason: "which_person", message: pack.render("ask_which_person"), options: [] }
      : { type: "ask", reason: "add_what", message: pack.render("ask_add_what"), options: [] };
    return { text, spans, op, outcome: o, issues: [o] };
  }
  const lean = (first: "person" | "post"): Alt[] => {
    const second = first === "person" ? "post" : "person";
    return [
      { kind: first, id: null, label: target.label, score: 0.6 },
      { kind: second, id: null, label: target.label, score: 0.4 },
    ];
  };
  let o: Outcome;
  if (target.tier === "exact" && target.kind === "post") {
    o = op.type === "add_person"
      ? { type: "ask", reason: "label_collision", message: pack.render("ask_label_collision", { label: target.label, kind: "post" }), options: ["yes", "no"], span: target }
      : { type: "info", reason: "post_exists", message: pack.render("info_post_exists", { name: target.label }), span: target };
  } else if (target.tier === "exact" && target.kind === "person") {
    o = op.type === "add_post"
      ? { type: "ask", reason: "label_collision", message: pack.render("ask_label_collision", { label: target.label, kind: "person" }), options: ["yes", "no"], span: target }
      : { type: "info", reason: "person_exists", message: pack.render("info_person_exists", { name: target.label }), span: target };
  } else if (target.tier === "fuzzy") {
    o = { type: "ask", reason: "did_you_mean", message: target.message!, options: [target.label], span: target };
  } else if (target.tier === "ask" && target.alts.length) {
    o = { type: "ask", reason: "which", message: target.message ?? pack.render("ask_which", { options: target.alts.map((a) => a.label) }), options: target.alts.map((a) => a.label), span: target };
  } else if (op.type === "add_person") {
    target.alts = lean("person");
    o = { type: "proceed" };
  } else if (op.type === "add_post") {
    target.alts = lean("post");
    o = { type: "proceed" };
  } else if (target.onPrior) {
    // generic add, on the prior: lean post, and confirm
    target.alts = lean("post");
    o = { type: "ask", reason: "confirm_post", message: pack.render("ask_confirm_post", { name: target.label }), options: ["yes", "no"], span: target };
  } else {
    // generic add, off the roster and off the prior: ask "Is X a person?" (lean person)
    target.tier = "ask";
    target.alts = lean("person");
    target.message = pack.render("ask_is_person", { name: pack.nameCase?.(target.label) ?? target.label });
    o = { type: "ask", reason: "is_person", message: target.message, options: ["yes", "no"], span: target };
  }
  return { text, spans, op, outcome: o, issues: [o] };
}

/** add_slot: label + start + end; a missing part is asked for, never guessed. */
export function parseAddSlot(text: string, gaz: Gazetteer, pack: LangPack): { proposal: SlotProposal; outcome: Outcome } {
  const t = pack.normalize(text);
  const TIME = String.raw`\d{1,2}(?::\d{2})?\s*(?:am|pm)?`;
  const tr = pack.cmd?.timeRange(t) ?? null;
  const range = tr ? null : new RegExp(String.raw`(?:from\s+)?(${TIME})\s*(?:-|–|—|to|until|till)\s*(${TIME})`, "i").exec(t);
  const start = tr ? tr.start : range ? normalizeTime(range[1]) ?? undefined : undefined;
  const end = tr ? tr.end : range ? normalizeTime(range[2]) ?? undefined : undefined;
  let label: string | undefined;
  const STOP = String.raw`(?=\s+(?:from|between)\b|\s+\d|\s+(?:midnight|noon)\b|\s*[,.;!?]|$)`;
  const called = new RegExp(String.raw`(?:called|named)\s+(.+?)${STOP}`, "i").exec(t);
  const before = new RegExp(String.raw`(?:new|add|create)\s+(?:a\s+|an\s+|the\s+)?(?:shift|slot)\s*:?\s+(?!called|named|from|between)(.+?)${STOP}`, "i").exec(t);
  const adjective = /(?:new|add|create|need|needs|want)\s+(?:a\s+|an\s+|the\s+|another\s+)?(?:new\s+)?(.+?)\s+(?:shift|slot)\b/i.exec(t);
  if (called) label = called[1];
  else if (before) label = before[1];
  else if (adjective && !/\d/.test(adjective[1])) label = adjective[1];
  label = label?.trim().replace(/^(?:a|an|the|new)\s+/i, "").replace(/^['"‘“]+|['"’”]+$/g, "") || undefined;
  if (label && (/^\d/.test(label) || /^(?:new|another|extra|additional|one|more|a|an|the)$/i.test(label))) label = undefined;
  const proposal: SlotProposal = { label, start, end };

  if (!label) return { proposal, outcome: { type: "ask", reason: "slot_label", message: pack.render("ask_slot_label"), options: [] } };
  const key = pack.matchKey(label);
  // the same slot: its name, or an alias with the same hours (an alias with other hours is a new shift)
  // (a label that only comes from the default table, e.g. store hour 17:00 shown as "evening", is not a name)
  const same = gaz.slots.find((s) => s.named && pack.matchKey(s.label) === key) ??
    gaz.slots.find((s) => s.aliases.some((a) => pack.matchKey(a) === key) && (s.untimed || (!!start && s.start === start && s.end === end)));
  if (same) return { proposal, outcome: { type: "info", reason: "slot_exists", message: pack.render("info_slot_exists", { name: same.label }), span: { kind: "slot", id: same.id, label: same.label, score: 1, tier: "exact", alts: [], text: label, start: 0, end: 0 } } };
  if (!start || !end) return { proposal, outcome: { type: "ask", reason: "slot_hours", message: pack.render("ask_slot_hours", { label }), options: [] } };
  const person = gaz.people.find((p) => [p.name, ...p.aliases].some((a) => pack.matchKey(a) === key));
  const post = gaz.posts.find((p) => pack.matchKey(p.name) === key);
  if (person || post) {
    return { proposal, outcome: { type: "ask", reason: "label_collision", message: pack.render("ask_label_collision", { label, kind: person ? "person" : "post" }), options: ["yes", "no"] } };
  }
  const overlaps = gaz.slots.filter((s) => !s.untimed && slotsOverlap(s, { start, end })).map((s) => s.label);
  if (overlaps.length) {
    return { proposal, outcome: { type: "ask", reason: "slot_overlap", message: pack.render("ask_slot_overlap", { label, overlaps }), options: ["add anyway", "cancel"] } };
  }
  return { proposal, outcome: { type: "proceed" } };
}

/**
 * Template-mode entry point: resolve spans, route the op with the LangPack's closed lexicon (or
 * use the op the agent proposed), then apply the op-dependent policy.
 */
export function resolveUtterance(text: string, gaz: Gazetteer, pack: LangPack, opts: { op?: OpGuess } = {}): ResolveResult {
  const spans = resolveSpans(text, gaz, pack);
  const op = opts.op ?? pack.classifyOp(text, spans);
  if (!op) return { text, spans, op: null, outcome: { type: "unrecognized" }, issues: [] };
  const res = applyOpPolicy(op, spans, gaz, pack, text);
  res.spans.push({ kind: "op", id: op.type, label: op.kind ? `${op.type}:${op.kind}` : op.type, score: 1, tier: "exact", alts: [], text: op.cue, start: 0, end: 0 });
  return res;
}
