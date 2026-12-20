/**
 * The model address: a developer override wins, otherwise model-release.json.
 * The contract check fails when that manifest disagrees with the bundled planner.
 */
import { spawnSync } from "child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { resolveFreeTextModelUrl } from "../freeTextModelUrl";

const core = resolve(__dirname, "..", "..", "..", "..");
const script = join(core, "scripts", "check-model-release.mjs");
const manifestUrl =
  "https://huggingface.co/gor84/tumbleweed-commands/resolve/16661355b334f585bd52d68dd08c6341229be409/tumbleweed-commands-v1.6-Q4_K_M.gguf";

describe("free-text model URL", () => {
  it("uses a non-empty developer override, trimmed", () => {
    expect(resolveFreeTextModelUrl("  /tumbleweed/__model/local.gguf  ", manifestUrl)).toBe(
      "/tumbleweed/__model/local.gguf",
    );
  });

  it("uses the manifest when the override is missing or blank", () => {
    expect(resolveFreeTextModelUrl(undefined, manifestUrl)).toBe(manifestUrl);
    expect(resolveFreeTextModelUrl("", manifestUrl)).toBe(manifestUrl);
    expect(resolveFreeTextModelUrl("   ", manifestUrl)).toBe(manifestUrl);
  });

  it("is null only when the manifest address is empty too", () => {
    expect(resolveFreeTextModelUrl(undefined, "  ")).toBeNull();
    expect(resolveFreeTextModelUrl("", "")).toBeNull();
  });

  it("config.ts reads the manifest and lets the env override win", () => {
    const src = readFileSync(join(core, "src", "chat", "model", "config.ts"), "utf8");
    expect(src).toContain('import release from "../../../model-release.json"');
    expect(src).toContain("VITE_FREE_TEXT_MODEL_URL");
    expect(src).toContain("resolveFreeTextModelUrl(url, release.url)");
  });
});

describe("model release contract check", () => {
  function run(manifest: unknown, planner: string) {
    const dir = mkdtempSync(join(tmpdir(), "model-release-"));
    const manifestPath = join(dir, "model-release.json");
    const plannerPath = join(dir, "planner.py");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    writeFileSync(plannerPath, planner);
    const result = spawnSync(process.execPath, [script, "--manifest", manifestPath, "--planner", plannerPath], {
      encoding: "utf8",
    });
    rmSync(dir, { recursive: true, force: true });
    return result;
  }

  it("passes when the manifest contract matches CONTRACT_VERSION", () => {
    const result = run({ contract: "1.6" }, 'CONTRACT_VERSION = "1.6"\n');
    expect(result.status).toBe(0);
  });

  it("fails when the contract differs", () => {
    const result = run({ contract: "1.5" }, 'CONTRACT_VERSION = "1.6"\n');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("1.5");
    expect(result.stderr).toContain("1.6");
  });

  it("fails when the bundled planner does not declare a version", () => {
    const result = run({ contract: "1.6" }, "# contract version 1.6\n");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("no CONTRACT_VERSION");
  });

  it("accepts the real manifest and bundled planner", () => {
    const manifest = JSON.parse(readFileSync(join(core, "model-release.json"), "utf8")) as {
      version: string;
      url: string;
      bytes: number;
      sha256: string;
      contract: string;
    };
    expect(manifest.version).toBe("1.6");
    expect(manifest.contract).toBe("1.6");
    expect(manifest.url).toBe(manifestUrl);
    expect(manifest.bytes).toBe(1107408128);
    expect(manifest.sha256).toBe("cce659e429bd4ca6f5c7ea0bf190d51f02620757f2df326436c6a232ad629da3");
    const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
  });
});
