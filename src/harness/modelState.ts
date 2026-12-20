/**
 * What the decision model (Laya) sees as its state. Round 2 (2026-10-10): chat text is often all
 * lowercase ("eve and dawn on the gate"), and Laya read bare lowercase names as posts. Before any
 * question, the harness rewrites ONLY the casing of the spans it already resolved:
 *  - an exact roster hit (person / post / slot) gets its roster casing ("eve" -> "Eve");
 *  - any other name-like span (fuzzy hit, unknown) is title-cased as a candidate name
 *    ("zebulun" -> "Zebulun"); its spelling is never changed (a fuzzy "yonatan" stays "Yonatan").
 * Prior-only posts, days, slot words and everything else stay exactly as typed. Pure; no I/O.
 */
import type { LangPack } from "./langpack";
import type { SystemOne } from "./types";

export interface ModelState {
  /** The utterance with recased spans. */
  state: string;
  /** Recased surface per span index (same order as the input spans); undefined = unchanged. */
  surfaces: (string | undefined)[];
}

const titleCase = (s: string) => s.replace(/(^|[\s'-])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());

function recase(span: SystemOne, pack: LangPack): string | undefined {
  const surf = span.text;
  if (!surf) return undefined;
  if (span.tier === "exact" && span.id && (span.kind === "person" || span.kind === "post" || span.kind === "slot")) {
    // keep the typed extras (possessive, leading article); swap in the roster casing of the name
    const i = surf.toLowerCase().indexOf(span.label.toLowerCase());
    return i < 0 ? undefined : surf.slice(0, i) + span.label + surf.slice(i + span.label.length);
  }
  const nameLike = span.kind === "unknown" || (span.kind === "person" && span.tier === "fuzzy");
  if (!nameLike) return undefined;
  return pack.nameCase ? pack.nameCase(surf) : titleCase(surf);
}

export function modelState(text: string, spans: SystemOne[], pack: LangPack): ModelState {
  const src = text.normalize("NFKC");
  const surfaces = spans.map((s) => recase(s, pack));
  const edits = spans
    .map((s, i) => ({ s, to: surfaces[i] }))
    .filter((e) => e.to !== undefined && e.s.end > e.s.start && (e.s.kind === "person" || e.s.kind === "post" || e.s.kind === "slot" || e.s.kind === "unknown"))
    .sort((a, b) => a.s.start - b.s.start);
  let out = "";
  let at = 0;
  for (const { s, to } of edits) {
    if (s.start < at) continue; // overlapping span (e.g. an implied day on "tonight"): first wins
    out += src.slice(at, s.start) + to;
    at = s.end;
  }
  out += src.slice(at);
  return { state: out, surfaces };
}
