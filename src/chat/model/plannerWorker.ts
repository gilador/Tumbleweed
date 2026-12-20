/**
 * Web Worker (module) that runs the reference planner in Pyodide, so loading Python and planning
 * never block the page. Protocol (engine.ts is the only client):
 *
 *   in:  {type: "init", urls: PyodideUrls}            out: {type: "ready"} | {type: "failed", message}
 *   in:  {type: "plan", id, fixture, forms, answers}  out: {type: "result", id, ok, text | error}
 *        (fixture / forms / answers are JSON text; `answers` "null" when absent)
 */
import { installPlanner, type PlanJson, type PlannerSources, type PyodideLike } from "./plannerCore";
import type { PyodideUrls } from "./engineAssetUrls";
import planner from "./assets/planner/planner.py?raw";
import refs from "./assets/planner/refs.py?raw";
import rules from "./assets/planner/rules.py?raw";
import queries from "./assets/planner/queries.py?raw";
import roster from "./assets/planner/roster.py?raw";
import validate from "./assets/planner/validate.py?raw";
import resolver from "./assets/planner/resolver.py?raw";

const SOURCES: PlannerSources = { planner, refs, rules, queries, roster, validate, resolver };

type InMessage =
  | { type: "init"; urls: PyodideUrls }
  | { type: "plan"; id: number; fixture: string; forms: string; answers: string };

interface WorkerScope {
  postMessage(message: unknown): void;
  onmessage: ((ev: MessageEvent<InMessage>) => void) | null;
}
const scope = self as unknown as WorkerScope;

let plan: PlanJson | null = null;
let starting: Promise<void> | null = null;

async function start(urls: PyodideUrls): Promise<void> {
  const mod = (await import(/* @vite-ignore */ urls.module)) as typeof import("pyodide");
  const py = await mod.loadPyodide({
    indexURL: urls.indexURL,
    stdLibURL: urls.stdLibURL,
    lockFileURL: urls.lockFileURL,
    // nothing to install: the planner is standard library only
    packages: [],
  });
  plan = installPlanner(py as unknown as PyodideLike, SOURCES);
}

scope.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type === "init") {
    starting ??= start(msg.urls);
    starting.then(
      () => scope.postMessage({ type: "ready" }),
      (e: unknown) => scope.postMessage({ type: "failed", message: e instanceof Error ? e.message : String(e) }),
    );
  } else if (msg.type === "plan") {
    if (!plan) {
      scope.postMessage({ type: "result", id: msg.id, ok: false, error: "planner not started" });
      return;
    }
    try {
      scope.postMessage({ type: "result", id: msg.id, ok: true, text: plan(msg.fixture, msg.forms, msg.answers) });
    } catch (e) {
      // a Python error's message is the whole traceback; its last line names the error
      const text = e instanceof Error ? e.message : String(e);
      const last = text.trim().split("\n").pop() ?? text;
      scope.postMessage({ type: "result", id: msg.id, ok: false, error: last });
    }
  }
};
