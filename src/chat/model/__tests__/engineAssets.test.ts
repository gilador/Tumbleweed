/**
 * The engine's copies in ../assets equal their sources in scripts/stage2 (run
 * `pnpm --filter @tumbleweed/core sync:free-text` after changing a source). Skipped where
 * scripts/stage2 is absent (the public mirror of packages/core).
 */
import { existsSync, readFileSync } from "fs";
import { join, resolve } from "path";

const stage2 = resolve(__dirname, "..", "..", "..", "..", "..", "..", "scripts", "stage2");
const assets = resolve(__dirname, "..", "assets");

// keep in step with FREE_TEXT_ASSETS in scripts/sync-free-text-assets.mjs
const ASSETS: [string, string][] = [
  ["eval/prompts/trained_system.md", "trained_system.md"],
  ["contract/schema/forms.schema.json", "forms.schema.json"],
  ...["planner", "refs", "rules", "queries", "roster", "validate", "resolver"].map(
    (m) => [`contract/${m}.py`, `planner/${m}.py`] as [string, string],
  ),
];

const maybe = existsSync(stage2) ? describe : describe.skip;

maybe("free-text assets match scripts/stage2", () => {
  it.each(ASSETS)("%s -> assets/%s", (src, dst) => {
    const want = readFileSync(join(stage2, src));
    const got = readFileSync(join(assets, dst));
    expect(got.equals(want)).toBe(true);
  });

  it("the sync script lists the same files", () => {
    const script = readFileSync(resolve(__dirname, "..", "..", "..", "..", "scripts", "sync-free-text-assets.mjs"), "utf8");
    for (const [src] of ASSETS.slice(0, 2)) expect(script).toContain(src);
    expect(script).toContain('["planner", "refs", "rules", "queries", "roster", "validate", "resolver"]');
  });
});

describe("the build for browsers without JSPI or relaxed SIMD", () => {
  const read = (rel: string) => readFileSync(resolve(__dirname, "..", rel), "utf8");
  const pkg = JSON.parse(read("../../../package.json"));

  it("is the app's own copy, set right after the library is made (its default is a CDN)", () => {
    expect(read("engine.ts")).toMatch(
      /new Wllama\([\s\S]*?\n    \);\n(?:\s*\/\/[^\n]*\n)*\s*w\.setCompat\(\{ wasm: wllamaCompatWasmUrl\(\) \}\);/,
    );
  });

  it("comes from the companion package, pinned to the library's version", () => {
    const urls = read("engineAssetUrls.ts");
    expect(urls).toContain('import wllamaCompatWasm from "@wllama/wllama-compat/wasm/wllama.wasm?url";');
    expect(urls).toMatch(/function wllamaCompatWasmUrl\(\): string \{\s*return absolute\(wllamaCompatWasm\);/);
    expect(pkg.dependencies["@wllama/wllama-compat"]).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.dependencies["@wllama/wllama-compat"]).toBe(pkg.dependencies["@wllama/wllama"]);
  });
});
