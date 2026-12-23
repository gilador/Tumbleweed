import { readdirSync } from "fs";
import { resolve } from "path";
import type { Plugin } from "vite";

// GitHub Pages (without .nojekyll) does not serve files whose names start with an underscore.

/**
 * Rollup's output.sanitizeFileName: what Rollup does by default (invalid characters become "_"),
 * then no leading underscores or dots. Applies to the [name] of chunks, entries and assets.
 */
export function safeFileName(name: string): string {
  const clean = name.replace(/[\u0000-\u001F"#$%&*+,:;<=>?[\]^`{|}\u007F]/g, "_");
  // "_.svg" is all stem: keep its extension
  if (/^_+\.[a-z0-9]+$/i.test(clean)) return `chunk${clean.replace(/^_+/, "")}`;
  return clean.replace(/^[_.]+/, "") || "chunk";
}

/** The paths that have a segment starting with "_". */
export function underscorePaths(paths: string[]): string[] {
  return paths.filter((path) => path.split(/[/\\]/).some((segment) => segment.startsWith("_")));
}

export function assertNoUnderscorePaths(paths: string[]): void {
  const bad = underscorePaths(paths);
  if (bad.length === 0) return;
  throw new Error(
    `GitHub Pages does not serve files whose names start with an underscore; the service worker's precache would fail to install. Offending files: ${bad.join(", ")}`,
  );
}

/**
 * Fails the build when a published file has such a name. It reads the output folder after every
 * other plugin is done, so it sees Rollup's bundle, the public/ copies and the PWA files.
 */
export function noUnderscoreFiles(): Plugin {
  let outDir = "";
  return {
    name: "no-underscore-files",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      sequential: true,
      order: "post",
      handler() {
        assertNoUnderscorePaths(readdirSync(outDir, { recursive: true, encoding: "utf8" }));
      },
    },
  };
}
