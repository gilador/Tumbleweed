/**
 * DecisionModel: the seam where Laya plugs in (spec: "Decision model: Laya behind a DecisionModel
 * interface, so a stub or fallback can replace it").
 *
 * Laya's contract, mirrored here: a state (the utterance) + typed questions -> calibrated
 * probabilities over options the CALLER defines. It never generates text and never invents
 * entities: every option is something the harness already put on the table. The harness may use
 * an answer to re-order candidates or to ASK, never to reject an op, create anything, or pick an id
 * that was not offered (round 2 policy, 2026-10-10: "Laya may ask, never veto").
 *
 * The state the model sees is built by modelState(): resolved spans recased (roster casing for
 * exact hits, title case for candidate names), nothing else changed.
 */
import type { LangPack } from "./langpack";
import { modelState } from "./modelState";
import type { Alt, SystemOne } from "./types";

export type DecisionQuestion =
  | { type: "choice"; instructions: string; options: Record<string, string> }
  | { type: "yesno"; instructions: string };

export interface DecisionAnswer {
  /** choice: the argmax key; yesno: "yes" | "no". */
  choice: string;
  /** Probability per option key (yesno: {yes, no}). Sums to 1. */
  probabilities: Record<string, number>;
  /** max(probabilities): the number the harness gates on. */
  confidence: number;
}

export interface DecisionModel {
  readonly id: string;
  /** False while weights are downloading / failed: callers fall back to the deterministic path. */
  ready(): boolean;
  decide(state: string, questions: Record<string, DecisionQuestion>): Promise<Record<string, DecisionAnswer>>;
}

/**
 * Thresholds (scripts/spike/RESULTS.md, "Round 2", calibrated on the synthetic val split):
 * - opVerifyProceed: p(yes) at or above it lets the op through silently; below it the op is ASKED
 *   about (a confirm on its card row), never dropped.
 * - spanLean / reply: below them the harness asks instead of acting on the model's choice.
 */
export const DEFAULT_THRESHOLDS = { opVerifyProceed: 0.95, spanLean: 0.95, reply: 0.95 } as const;

function uniform(keys: string[]): DecisionAnswer {
  const p = 1 / keys.length;
  return { choice: keys[0], probabilities: Object.fromEntries(keys.map((k) => [k, p])), confidence: p };
}

/**
 * Stub: answers every question with a uniform distribution (maximum uncertainty), or with scripted
 * answers for tests. With uniform answers nothing clears a threshold, so the deterministic layer
 * decides and ambiguous cases are asked: the safe default and the template-only fallback.
 */
export class StubDecisionModel implements DecisionModel {
  readonly id = "stub";
  constructor(private readonly script: (state: string, qid: string, q: DecisionQuestion) => Record<string, number> | null = () => null) {}
  ready() {
    return true;
  }
  async decide(state: string, questions: Record<string, DecisionQuestion>) {
    const out: Record<string, DecisionAnswer> = {};
    for (const [qid, q] of Object.entries(questions)) {
      const keys = q.type === "choice" ? Object.keys(q.options) : ["yes", "no"];
      const scripted = this.script(state, qid, q);
      if (!scripted) {
        out[qid] = uniform(keys);
        continue;
      }
      const total = keys.reduce((a, k) => a + (scripted[k] ?? 0), 0) || 1;
      const probabilities = Object.fromEntries(keys.map((k) => [k, (scripted[k] ?? 0) / total]));
      const choice = keys.reduce((a, b) => (probabilities[b] > probabilities[a] ? b : a));
      out[qid] = { choice, probabilities, confidence: probabilities[choice] };
    }
    return out;
  }
}

/** Question wording, identical to scripts/spike/laya-questions.mjs (round 2: multi-op safe). */
export const questions = {
  opVerify: (desc: string): DecisionQuestion => ({
    type: "choice",
    instructions: `Is this ONE of the things the command asks for: to ${desc}? (the command may ask for other things too)`,
    options: { A: "yes, the command asks for this", B: "no, the command does not ask for this" },
  }),
  personVsPost: (span: string): DecisionQuestion => ({
    type: "choice",
    instructions: `In this roster command, what is "${span}"?`,
    options: { person: "a person: the name of a staff member", post: "a post: a place or station where someone works" },
  }),
};

/** The utterance plus the spans the harness resolved for it (recased by modelState). */
export interface ModelInput {
  text: string;
  spans: SystemOne[];
  pack: LangPack;
}

/**
 * Anti-drift check: "is op T on these entities one of the things the utterance asks for?"
 * Laya may ASK, never veto: a low score marks the op "ask" (the card row asks the user to confirm
 * it); there is no reject outcome. Never changes the op or its entities.
 */
export async function verifyOp(model: DecisionModel, input: ModelInput, opDescription: string, threshold: number = DEFAULT_THRESHOLDS.opVerifyProceed): Promise<{ action: "proceed" | "ask"; pYes: number | null }> {
  if (!model.ready()) return { action: "proceed", pYes: null };
  const { state } = modelState(input.text, input.spans, input.pack);
  const a = (await model.decide(state, { q: questions.opVerify(opDescription) })).q;
  const pYes = a.probabilities.A;
  return { action: pYes >= threshold ? "proceed" : "ask", pYes };
}

/**
 * Re-order the person/post lean of an unknown span in an add flow. Only re-orders the alts the
 * harness already offered (Laya can veto, never invent); the user is still asked to confirm.
 */
export async function leanSpan(model: DecisionModel, input: ModelInput, span: SystemOne, threshold: number = DEFAULT_THRESHOLDS.spanLean): Promise<SystemOne> {
  if (!model.ready() || span.alts.length < 2) return span;
  const offered = new Set(span.alts.map((a) => a.kind));
  if (!offered.has("person") || !offered.has("post")) return span;
  const spans = input.spans.includes(span) ? input.spans : [...input.spans, span];
  const { state, surfaces } = modelState(input.text, spans, input.pack);
  const a = (await model.decide(state, { q: questions.personVsPost(surfaces[spans.indexOf(span)] ?? span.text) })).q;
  if (a.confidence < threshold) return span;
  const alts: Alt[] = [...span.alts].sort((x, y) => (y.kind === a.choice ? 1 : 0) - (x.kind === a.choice ? 1 : 0));
  return { ...span, alts };
}
