/**
 * The reference planner (scripts/stage2/contract, copied into ./assets/planner) inside Pyodide.
 * Shared by the browser worker (plannerWorker.ts) and the Node parity test, so both run the planner
 * the same way. No Pyodide import here: the caller loads Pyodide and passes it in.
 *
 * Called as scripts/stage2/eval/score.py calls it: `plan(fixture, forms)` for the first response
 * and `plan(fixture, forms, answers)` after an answer. JSON text goes in and out, so no value is
 * converted by the JS/Python bridge. Invalid forms come back as the planner's own `invalid_forms`
 * refusal; an exception (an invalid fixture, malformed answers) rejects.
 */

/** The part of the Pyodide API this file uses. */
export interface PyodideLike {
  FS: {
    mkdirTree(path: string): void;
    writeFile(path: string, data: string, opts?: { encoding?: string }): void;
  };
  runPython(code: string): unknown;
  globals: { get(name: string): unknown };
}

/** The planner's run-time modules, by module name (without `.py`). */
export const PLANNER_MODULES = ["planner", "refs", "rules", "queries", "roster", "validate", "resolver"] as const;

export type PlannerSources = Record<(typeof PLANNER_MODULES)[number], string>;

export const PLANNER_DIR = "/home/pyodide/tumbleweed_planner";

const GLUE = `
import json, sys
sys.dont_write_bytecode = True
if ${JSON.stringify(PLANNER_DIR)} not in sys.path:
    sys.path.insert(0, ${JSON.stringify(PLANNER_DIR)})
import planner as _tw_planner

def _tw_plan(fixture_json, forms_json, answers_json):
    answers = json.loads(answers_json)
    return json.dumps(_tw_planner.plan(json.loads(fixture_json), json.loads(forms_json), answers),
                      ensure_ascii=False)
`;

export type PlanJson = (fixtureJson: string, formsJson: string, answersJson: string) => string;

/** Writes the planner's files into Pyodide's file system, imports it, and returns `plan` on JSON text. */
export function installPlanner(py: PyodideLike, sources: PlannerSources): PlanJson {
  py.FS.mkdirTree(PLANNER_DIR);
  for (const name of PLANNER_MODULES) {
    const text = sources[name];
    if (typeof text !== "string" || !text) throw new Error(`planner module ${name}.py is missing`);
    py.FS.writeFile(`${PLANNER_DIR}/${name}.py`, text, { encoding: "utf8" });
  }
  py.runPython(GLUE);
  const fn = py.globals.get("_tw_plan") as PlanJson;
  return (fixtureJson, formsJson, answersJson) => fn(fixtureJson, formsJson, answersJson);
}

/** `answers` as score.py passes them: absent is Python None. */
export function answersJson(answers: unknown[] | undefined | null): string {
  return answers === undefined || answers === null ? "null" : JSON.stringify(answers);
}
