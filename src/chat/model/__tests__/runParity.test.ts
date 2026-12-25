/**
 * Every row of the saved eval runs, taken the way the app takes it (renderInput, then the model's raw
 * text to the Pyodide planner) against what the Python pipeline gave. The reference file is made by
 * scripts/stage2/eval/export_run_reference.py and stays outside the repo; without
 * FREE_TEXT_RUN_REFERENCE the suite is skipped. Responses are compared with node's isDeepStrictEqual.
 *
 * As in plannerParity.test.ts, the planner runs in a child process: scripts/planner-pyodide-node.mjs.
 */
import { spawnSync } from "child_process";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { isDeepStrictEqual } from "util";
import type { Fixture } from "../contractTypes";
import { renderInput } from "../renderInput";

interface Row {
  id: string;
  run: string;
  sentence: string;
  fixture: string;
  waiting: unknown;
  headline: boolean;
  render: string;
  raw: string | null;
  response: unknown;
  continuation_answers: unknown[] | null;
  continuation_response: unknown;
}
type Outcome = { ok: true; result: unknown } | { ok: false; error: string };
type What = "input" | "response" | "continuation" | "planner_error";
interface Mismatch {
  id: string;
  run: string;
  what: What;
  python: unknown;
  typescript: unknown;
}
interface Counts {
  rows: number;
  input_identical: number;
  response_compared: number;
  response_identical: number;
  continuation_rows: number;
  continuation_identical: number;
  python_no_response: number;
}

const referencePath = process.env.FREE_TEXT_RUN_REFERENCE;
const coreRoot = join(__dirname, "..", "..", "..", "..");
const reportPath =
  process.env.FREE_TEXT_RUN_PARITY_REPORT ?? join(coreRoot, "test-results", "free-text-run-parity-report.json");

const suite = referencePath ? describe : describe.skip;

function formsOf(raw: string | null): unknown {
  try {
    const doc: unknown = JSON.parse(raw ?? "");
    const isForms =
      typeof doc === "object" && doc !== null && !Array.isArray(doc) && Array.isArray((doc as { forms?: unknown }).forms);
    return isForms ? doc : null;
  } catch {
    return null;
  }
}

function emptyCounts(): Counts {
  return {
    rows: 0,
    input_identical: 0,
    response_compared: 0,
    response_identical: 0,
    continuation_rows: 0,
    continuation_identical: 0,
    python_no_response: 0,
  };
}

suite("run parity (app path vs the saved Python runs)", () => {
  const all = emptyCounts();
  const headline = emptyCounts();
  const mismatches: Mismatch[] = [];
  const failed = { input: [] as string[], response: [] as string[], continuation: [] as string[] };

  beforeAll(() => {
    const data = JSON.parse(readFileSync(referencePath as string, "utf8")) as {
      fixtures: Record<string, Fixture>;
      rows: Row[];
    };
    const fixtureOf = (r: Row): Fixture => {
      const fx = JSON.parse(JSON.stringify(data.fixtures[r.fixture])) as Fixture;
      if (r.waiting !== null && r.waiting !== undefined) fx.waiting_card = r.waiting as Fixture["waiting_card"];
      return fx;
    };

    const calls: { fixture: Fixture; forms: unknown; answers?: unknown[] | null }[] = [];
    const prepared = data.rows.map((row) => {
      const fixture = fixtureOf(row);
      const forms = formsOf(row.raw);
      let first: number | null = null;
      let continuation: number | null = null;
      if (forms !== null) {
        first = calls.push({ fixture, forms }) - 1;
        // after a refusal of the forms there is no question, so no continuation
        if (row.continuation_answers && row.response !== null) {
          continuation = calls.push({ fixture, forms, answers: row.continuation_answers }) - 1;
        }
      }
      return { row, fixture, first, continuation };
    });

    const out = spawnSync(process.execPath, [join(coreRoot, "scripts", "planner-pyodide-node.mjs")], {
      input: JSON.stringify(calls),
      encoding: "utf8",
      maxBuffer: 1024 * 1024 * 1024,
      timeout: 1_200_000,
    });
    if (out.status !== 0) throw new Error(`planner-pyodide-node.mjs failed: ${out.stderr || out.error}`);
    const results = JSON.parse(out.stdout) as Outcome[];

    const pythonNoResponse: { id: string; run: string; headline: boolean; app: unknown }[] = [];
    for (const { row, fixture, first, continuation } of prepared) {
      const scopes = row.headline ? [all, headline] : [all];
      const count = (key: keyof Counts) => scopes.forEach((c) => c[key]++);
      const miss = (kind: keyof typeof failed, what: What, python: unknown, typescript: unknown) => {
        mismatches.push({ id: row.id, run: row.run, what, python, typescript });
        failed[kind].push(row.id);
      };
      const compare = (kind: "response" | "continuation", python: unknown, index: number | null): boolean => {
        const got = index === null ? null : results[index];
        if (got && !got.ok) {
          miss(kind, "planner_error", python, got.error);
          return false;
        }
        const typescript = got ? got.result : null;
        if (isDeepStrictEqual(typescript, python)) return true;
        miss(kind, kind, python, typescript);
        return false;
      };

      count("rows");
      let input: string;
      try {
        input = renderInput(fixture, row.sentence);
      } catch (e) {
        input = `renderInput threw: ${String(e)}`;
      }
      if (input === row.render) count("input_identical");
      else miss("input", "input", row.render, input);

      if (row.response === null) {
        count("python_no_response");
        const got = first === null ? null : results[first];
        const app = got === null ? "no planner call" : got.ok ? got.result : { error: got.error };
        pythonNoResponse.push({ id: row.id, run: row.run, headline: row.headline, app });
        continue;
      }
      count("response_compared");
      if (compare("response", row.response, first)) count("response_identical");
      if (row.continuation_answers) {
        count("continuation_rows");
        if (compare("continuation", row.continuation_response, continuation)) count("continuation_identical");
      }
    }

    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(
      reportPath,
      JSON.stringify(
        { reference: referencePath, all, headline, python_no_response: pythonNoResponse, mismatches },
        null,
        2,
      ),
    );
  }, 1_260_000);

  const summary = (ids: string[]) => (ids.length ? `${ids.length} differ, first: ${ids.slice(0, 5).join(", ")}` : "");

  it("every input is identical", () => {
    expect(all.rows).toBeGreaterThan(0);
    expect(summary(failed.input)).toBe("");
  });

  it("every first response is identical", () => {
    expect(summary(failed.response)).toBe("");
  });

  it("every continuation response is identical", () => {
    expect(summary(failed.continuation)).toBe("");
  });
});
