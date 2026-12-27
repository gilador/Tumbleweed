/**
 * Test helpers for the model path: the rosters the planner fixtures (reply-*.json, session-*.json)
 * were generated on, and a scripted fake engine. Synthetic names only.
 */
import { applyChanges } from "../../applyCard";
import { seedState24, seedState7d } from "../../__fixtures__/state";
import type { ShiftState } from "../../../stores/shiftStore";
import type { Fixture, FormsDoc, PlannerAnswer, PlannerResponse } from "../contractTypes";
import type { EngineStatus, FreeTextEngine, ParseResult } from "../engineTypes";

/**
 * The 7-day roster of the generated planner fixtures: Daniel on gate and Noa on tower Monday 06:00;
 * Eve closed on every post all Friday.
 */
export function roster7d(): ShiftState {
  const s = seedState7d({ assign: [["Daniel", "gate", 1, "06:00"], ["Noa", "tower", 1, "06:00"]] });
  const r = s.rosters[0];
  const friday = r.hours.filter((h) => h.value.startsWith("5·"));
  return applyChanges(
    s,
    r.posts.flatMap((p) => friday.map((h) => ({ kind: "set_availability" as const, rosterId: r.id, userId: "u_eve", postId: p.id, hourId: h.id, available: false }))),
  );
}

export const roster24 = (): ShiftState => seedState24();

export interface Recorded {
  roster: "7d" | "24h";
  text: string;
  forms: FormsDoc;
  answers: PlannerAnswer[];
  response: PlannerResponse;
  waiting?: FormsDoc;
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
export const recorded = (name: string): Recorded => require(`./${name}.json`) as Recorded;

export interface FakeEngine extends FreeTextEngine {
  /** Times load() was asked for. */
  loads(): number;
  calls: { parse: { fixture: Fixture; text: string }[]; plan: { fixture: Fixture; forms: FormsDoc; answers: PlannerAnswer[] }[] };
  setStatus(status: EngineStatus): void;
}

/**
 * A scripted engine: `parse` maps a command to forms (null = not a forms object; an Error = the
 * model failed), `plan` maps (fixture, forms, answers) to a response (an Error = the planner failed).
 */
export function fakeEngine(script: {
  parse: (text: string, fixture: Fixture) => FormsDoc | null | Error;
  plan: (forms: FormsDoc, answers: PlannerAnswer[], fixture: Fixture) => PlannerResponse | Error;
}): FakeEngine {
  let status: EngineStatus = { phase: "ready" };
  let loads = 0;
  const listeners = new Set<(s: EngineStatus) => void>();
  const calls: FakeEngine["calls"] = { parse: [], plan: [] };
  const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
  return {
    calls,
    setStatus(s) {
      status = s;
      listeners.forEach((l) => l(s));
    },
    status: () => status,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    prepare: async () => undefined,
    async load() {
      loads++;
      if (status.phase === "asleep") this.setStatus({ phase: "ready" });
    },
    loads: () => loads,
    async release() {
      this.setStatus({ phase: "asleep" });
    },
    async parse(fixture, text): Promise<ParseResult> {
      calls.parse.push({ fixture: clone(fixture), text });
      const out = script.parse(text, fixture);
      if (out instanceof Error) throw out;
      return { raw: JSON.stringify(out), forms: out ? clone(out) : null, ms: 1 };
    },
    async plan(fixture, forms, answers = []) {
      calls.plan.push({ fixture: clone(fixture), forms: clone(forms), answers: clone(answers) });
      const out = script.plan(forms, answers, fixture);
      if (out instanceof Error) throw out;
      return clone(out);
    },
    dispose: async () => undefined,
  };
}
