#!/usr/bin/env node
/**
 * Copies the free-text engine's assets from scripts/stage2 (the source of truth) into
 * packages/core/src/chat/model/assets/. packages/core is mirrored on its own, so it keeps copies
 * instead of importing from scripts/ at build time.
 *
 *   node packages/core/scripts/sync-free-text-assets.mjs           # copy
 *   node packages/core/scripts/sync-free-text-assets.mjs --check   # exit 1 when a copy differs
 *
 * The Jest test src/chat/model/__tests__/engineAssets.test.ts checks the same list.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const core = resolve(here, "..");
const stage2 = resolve(core, "..", "..", "scripts", "stage2");
const assets = join(core, "src", "chat", "model", "assets");

/** [source under scripts/stage2, destination under assets/]. Keep in step with engineAssets.test.ts. */
export const FREE_TEXT_ASSETS = [
  ["eval/prompts/trained_system.md", "trained_system.md"],
  ["contract/schema/forms.schema.json", "forms.schema.json"],
  // the planner's run-time modules (what `import planner` pulls in); not cli.py, compare.py or tests
  ...["planner", "refs", "rules", "queries", "roster", "validate", "resolver"].map((m) => [
    `contract/${m}.py`,
    `planner/${m}.py`,
  ]),
];

const check = process.argv.includes("--check");
if (!existsSync(stage2)) {
  console.error(`scripts/stage2 not found at ${stage2}; nothing to sync`);
  process.exit(check ? 0 : 1);
}
let differ = 0;
for (const [src, dst] of FREE_TEXT_ASSETS) {
  const from = join(stage2, src);
  const to = join(assets, dst);
  const same = existsSync(to) && readFileSync(from).equals(readFileSync(to));
  if (check) {
    if (!same) {
      console.error(`differs: ${dst} (from scripts/stage2/${src})`);
      differ++;
    }
  } else if (!same) {
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
    console.log(`copied ${src} -> assets/${dst}`);
  }
}
if (check && differ) process.exit(1);
if (!check) console.log("free-text assets in sync");
