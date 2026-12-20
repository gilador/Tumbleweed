#!/usr/bin/env node
/**
 * Runs the free-text planner the way the browser does (Pyodide + src/chat/model/assets/planner +
 * src/chat/model/plannerCore.ts) in plain Node. Jest cannot host Pyodide (it needs dynamic import,
 * which Jest only allows with --experimental-vm-modules), so the Jest parity test calls this script.
 *
 *   node scripts/planner-pyodide-node.mjs < cases.json   # [{fixture, forms, answers}] -> [{ok, result} | {ok:false, error}]
 *   node scripts/planner-pyodide-node.mjs --parity       # checks __fixtures__/freeTextParity.json, exit 1 on a difference
 *
 * Needs Node 22.18+ / 24 (TypeScript type stripping, to import plannerCore.ts as is).
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { loadPyodide } from "pyodide";

const here = dirname(fileURLToPath(import.meta.url));
const model = resolve(here, "..", "src", "chat", "model");
const { installPlanner, PLANNER_MODULES, answersJson } = await import(join(model, "plannerCore.ts"));

const py = await loadPyodide();
const sources = Object.fromEntries(
  PLANNER_MODULES.map((m) => [m, readFileSync(join(model, "assets", "planner", `${m}.py`), "utf8")]),
);
const plan = installPlanner(py, sources);

function run(c) {
  try {
    return { ok: true, result: JSON.parse(plan(JSON.stringify(c.fixture), JSON.stringify(c.forms), answersJson(c.answers))) };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

if (process.argv.includes("--parity")) {
  const data = JSON.parse(readFileSync(join(model, "__tests__", "__fixtures__", "freeTextParity.json"), "utf8"));
  const fx = (r) => {
    const f = structuredClone(data.fixtures[r.fixture]);
    if (r.waiting != null) f.waiting_card = r.waiting;
    return f;
  };
  let n = 0;
  let bad = 0;
  const check = (id, got, want) => {
    n++;
    if (!got.ok || !isDeepStrictEqual(got.result, want)) {
      bad++;
      console.log(`DIFF ${id}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
    }
  };
  for (const r of data.rows) {
    check(r.id, run({ fixture: fx(r), forms: r.forms }), r.plan);
    if (r.continuation) check(r.id + " (continuation)", run({ fixture: fx(r), forms: r.forms, answers: r.continuation.answers }), r.plan_continuation);
  }
  for (const e of data.planner_extra) check(e.id, run({ fixture: fx(e), forms: e.forms, answers: e.answers }), e.plan);
  console.log(`planner parity: ${n - bad}/${n} identical`);
  process.exit(bad ? 1 : 0);
} else {
  let text = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) text += chunk;
  const cases = JSON.parse(text);
  process.stdout.write(JSON.stringify(cases.map(run)));
}
