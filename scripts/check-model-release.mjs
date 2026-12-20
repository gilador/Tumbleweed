#!/usr/bin/env node
/**
 * Fails when model-release.json "contract" differs from the bundled planner's CONTRACT_VERSION.
 *
 *   node packages/core/scripts/check-model-release.mjs
 *   node packages/core/scripts/check-model-release.mjs --manifest <file> --planner <file>
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const core = resolve(here, "..");

/** The CONTRACT_VERSION assignment in the bundled planner, or null when it is absent. */
export function plannerContractVersion(source) {
  const match = source.match(/^CONTRACT_VERSION\s*=\s*["']([^"']+)["']\s*$/m);
  return match ? match[1] : null;
}

function flag(name) {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const value = process.argv[i + 1];
  if (!value || value.startsWith("--")) {
    console.error(`missing value for ${name}`);
    process.exit(1);
  }
  return value;
}

const manifestPath = flag("--manifest") ?? join(core, "model-release.json");
const plannerPath = flag("--planner") ?? join(core, "src", "chat", "model", "assets", "planner", "planner.py");

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (error) {
  console.error(`cannot read manifest ${manifestPath}: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

let source;
try {
  source = readFileSync(plannerPath, "utf8");
} catch (error) {
  console.error(`cannot read planner ${plannerPath}: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

const declared = plannerContractVersion(source);
if (!declared) {
  console.error(`bundled planner has no CONTRACT_VERSION (${plannerPath})`);
  process.exit(1);
}
if (manifest.contract !== declared) {
  console.error(
    `manifest contract ${JSON.stringify(manifest.contract)} != planner CONTRACT_VERSION ${JSON.stringify(declared)}`,
  );
  process.exit(1);
}
console.log(`model release contract ${declared} matches the bundled planner`);
