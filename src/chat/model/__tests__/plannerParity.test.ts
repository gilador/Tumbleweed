/**
 * The planner as the browser runs it (Pyodide, the copied assets, plannerCore.ts) gives exactly
 * what the real Python planner gave for the committed rows (__fixtures__/freeTextParity.json, made
 * by scripts/make-free-text-fixtures.py): the first response to the gold forms, the response after
 * the continuation's answers, and the invalid-forms refusals.
 *
 * Pyodide needs dynamic import, which this Jest setup does not allow (no --experimental-vm-modules),
 * so the planner runs in a plain Node child process: scripts/planner-pyodide-node.mjs.
 */
import { spawnSync } from "child_process";
import { readFileSync } from "fs";
import { join } from "path";
import type { Fixture } from "../contractTypes";

interface Case {
  id: string;
  fixture: string;
  waiting: unknown;
  forms: unknown;
}
interface Row extends Case {
  continuation: { answers: unknown[] } | null;
  plan: unknown;
  plan_continuation: unknown;
}
interface Extra extends Case {
  answers: unknown[] | null;
  plan: unknown;
}
type Outcome = { ok: true; result: unknown } | { ok: false; error: string };

const data = JSON.parse(readFileSync(join(__dirname, "__fixtures__", "freeTextParity.json"), "utf8")) as {
  fixtures: Record<string, Fixture>;
  rows: Row[];
  planner_extra: Extra[];
};

function fixtureOf(r: Case): Fixture {
  const fx = JSON.parse(JSON.stringify(data.fixtures[r.fixture])) as Fixture;
  if (r.waiting !== null && r.waiting !== undefined) fx.waiting_card = r.waiting as Fixture["waiting_card"];
  return fx;
}

// every call, in one child process run
const calls: { key: string; fixture: Fixture; forms: unknown; answers?: unknown[] | null }[] = [];
for (const r of data.rows) {
  calls.push({ key: r.id, fixture: fixtureOf(r), forms: r.forms });
  if (r.continuation) calls.push({ key: r.id + "+", fixture: fixtureOf(r), forms: r.forms, answers: r.continuation.answers });
}
for (const e of data.planner_extra) calls.push({ key: e.id, fixture: fixtureOf(e), forms: e.forms, answers: e.answers });
calls.push({ key: "bad-fixture", fixture: { mode: "7d" } as unknown as Fixture, forms: { forms: [] } });

const results = new Map<string, Outcome>();

beforeAll(() => {
  const script = join(__dirname, "..", "..", "..", "..", "scripts", "planner-pyodide-node.mjs");
  const out = spawnSync(process.execPath, [script], {
    input: JSON.stringify(calls.map(({ fixture, forms, answers }) => ({ fixture, forms, answers }))),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000,
  });
  if (out.status !== 0) throw new Error(`planner-pyodide-node.mjs failed: ${out.stderr || out.error}`);
  const list = JSON.parse(out.stdout) as Outcome[];
  calls.forEach((c, i) => results.set(c.key, list[i]));
}, 130_000);

function result(key: string): unknown {
  const r = results.get(key);
  if (!r) throw new Error(`no result for ${key}`);
  if (!r.ok) throw new Error(`planner error for ${key}: ${r.error}`);
  return r.result;
}

describe("planner parity (Pyodide vs Python)", () => {
  it.each(data.rows.map((r) => [r.id, r] as const))("%s", (id, row) => {
    expect(result(id)).toEqual(row.plan);
    if (row.continuation) expect(result(id + "+")).toEqual(row.plan_continuation);
  });

  it.each(data.planner_extra.map((r) => [r.id, r] as const))("%s", (id, ex) => {
    expect(result(id)).toEqual(ex.plan);
  });

  it("an invalid fixture is an error, not a response", () => {
    const r = results.get("bad-fixture");
    expect(r && !r.ok && r.error).toMatch(/invalid fixture/);
  });
});
