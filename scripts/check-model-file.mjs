#!/usr/bin/env node
/**
 * Compare a local model file to model-release.json (byte size and sha256).
 * Not part of CI. Uses shasum or openssl, not the in-browser hasher.
 *
 *   node scripts/check-model-file.mjs <file> [manifest]
 */
import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const file = process.argv[2];
const manifestPath = process.argv[3] ?? resolve(here, "..", "model-release.json");

if (!file) {
  console.error("usage: node scripts/check-model-file.mjs <file> [manifest]");
  process.exit(2);
}

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (error) {
  console.error(`cannot read manifest ${manifestPath}: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

let size;
try {
  size = statSync(file).size;
} catch (error) {
  console.error(`cannot read ${file}: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

function digest(path) {
  const shasum = spawnSync("shasum", ["-a", "256", path], { encoding: "utf8" });
  if (shasum.status === 0) return shasum.stdout.trim().split(/\s+/)[0].toLowerCase();
  const openssl = spawnSync("openssl", ["dgst", "-sha256", path], { encoding: "utf8" });
  if (openssl.status !== 0) {
    console.error((shasum.stderr || openssl.stderr || "could not hash the file").trim());
    process.exit(1);
  }
  const hex = openssl.stdout.trim().split(/\s+/).pop();
  if (!hex) {
    console.error("openssl returned no digest");
    process.exit(1);
  }
  return hex.toLowerCase();
}

const sha = digest(file);
const expectSha = String(manifest.sha256).toLowerCase();
const sizeOk = size === manifest.bytes;
const shaOk = sha === expectSha;
console.log(`size ${size} ${sizeOk ? "matches" : "does not match"} manifest ${manifest.bytes}`);
console.log(`sha256 ${sha} ${shaOk ? "matches" : "does not match"} manifest ${expectSha}`);
process.exit(sizeOk && shaOk ? 0 : 1);
