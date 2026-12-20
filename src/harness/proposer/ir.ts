/**
 * Proposer IR (Phase 2): what a small local model emits. Structure only: per clause an op type and the
 * RAW words of the utterance in slots (names as written, days, shifts, hours). No ids, no expansion:
 * the deterministic layer (resolver/gazetteer grounding, planner expansions, the five checks,
 * transactions) does that. One JSON schema, usable for grammar-constrained decoding in llama.cpp
 * (GBNF from JSON schema) and WebLLM/xgrammar (JSON schema).
 *
 * Every key of an op variant is required (simplest grammar); "" / [] mean "not said".
 */
export type IrClause =
  | { op: "assign"; who: string[]; post: string[]; day: string[]; shift: string[]; hours: string }
  | { op: "unassign"; who: string[]; post: string[]; day: string[]; shift: string[]; except: string[] }
  | { op: "swap"; who: string[]; day: string[]; shift: string[] }
  | { op: "move"; who: string[]; from: string; to: string; day: string[]; shift: string[] }
  | { op: "transfer"; from: string; to: string; post: string[]; day: string[]; shift: string[] }
  | { op: "add_person"; name: string }
  | { op: "add_post"; name: string }
  | { op: "add_shift"; name: string; hours: string }
  | { op: "remove_person"; who: string }
  | { op: "remove_post"; post: string }
  | { op: "remove_shift"; shift: string }
  | { op: "unavailable"; who: string[]; day: string[]; shift: string[]; hours: string; only: boolean; every: boolean }
  | { op: "available_again"; who: string[]; day: string[]; shift: string[] }
  | { op: "post_deny"; who: string[]; post: string[] }
  | { op: "post_allow"; who: string[]; post: string[] }
  | { op: "lift_post_rule"; who: string[]; post: string[] }
  | { op: "staffing"; post: string; n: number; day: string[]; shift: string[]; hours: string }
  | { op: "query"; q: IrQuery; who: string; post: string; day: string; shift: string }
  | { op: "undo"; n: number }
  | { op: "unsupported"; text: string };
export type IrQuery = "free" | "assignments" | "conflicts" | "pending_card" | "restrictions" | "gaps" | "people" | "posts" | "shifts" | "staffing" | "aggregate";
export interface Ir { reply: "yes" | "no" | "edit" | "none"; clauses: IrClause[] }

const S = { type: "string" } as const;
const A = { type: "array", items: { type: "string" } } as const;
const v = (op: string, props: Record<string, unknown>, src = false) => {
  const p: Record<string, unknown> = src ? { op: { const: op }, src: S, ...props } : { op: { const: op }, ...props };
  return { type: "object", properties: p, required: Object.keys(p), additionalProperties: false };
};
export const QUERIES: IrQuery[] = ["free", "assignments", "conflicts", "pending_card", "restrictions", "gaps", "people", "posts", "shifts", "staffing", "aggregate"];

function schema(src: boolean) {
  return {
  type: "object",
  properties: {
    reply: { enum: ["yes", "no", "edit", "none"] },
    clauses: {
      type: "array",
      maxItems: 8,
      items: {
        oneOf: [
          v("assign", { who: A, post: A, day: A, shift: A, hours: S }, src),
          v("unassign", { who: A, post: A, day: A, shift: A, except: A }, src),
          v("swap", { who: A, day: A, shift: A }, src),
          v("move", { who: A, from: S, to: S, day: A, shift: A }, src),
          v("transfer", { from: S, to: S, post: A, day: A, shift: A }, src),
          v("add_person", { name: S }, src),
          v("add_post", { name: S }, src),
          v("add_shift", { name: S, hours: S }, src),
          v("remove_person", { who: S }, src),
          v("remove_post", { post: S }, src),
          v("remove_shift", { shift: S }, src),
          v("unavailable", { who: A, day: A, shift: A, hours: S, only: { type: "boolean" }, every: { type: "boolean" } }, src),
          v("available_again", { who: A, day: A, shift: A }, src),
          v("post_deny", { who: A, post: A }, src),
          v("post_allow", { who: A, post: A }, src),
          v("lift_post_rule", { who: A, post: A }, src),
          v("staffing", { post: S, n: { type: "integer" }, day: A, shift: A, hours: S }, src),
          v("query", { q: { enum: QUERIES }, who: S, post: S, day: S, shift: S }, src),
          v("undo", { n: { type: "integer" } }, src),
          v("unsupported", { text: S }, src),
        ],
      },
    },
  },
  required: ["reply", "clauses"],
  additionalProperties: false,
} as const;
}

/** v1: structure only. */
export const IR_SCHEMA = schema(false);
/** v2: every clause also quotes its source words ("src"), checked against the utterance. */
export const IR_SCHEMA_SRC = schema(true);

/** Lenient parse of model output (grammar-constrained output already matches; this guards the rest). */
export function parseIr(raw: string): Ir | null {
  try {
    const j = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    if (!j || !Array.isArray(j.clauses)) return null;
    return { reply: ["yes", "no", "edit"].includes(j.reply) ? j.reply : "none", clauses: j.clauses.filter((c: unknown) => c && typeof c === "object" && "op" in (c as object)) };
  } catch {
    return null;
  }
}
