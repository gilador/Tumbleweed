/**
 * Run-time files of the engine, served from the app's own origin (bundled by Vite from
 * node_modules; never a CDN). Pyodide finds its files by name next to each other, so the build
 * keeps their names in one folder (vite.config.ts, `assetFileNames`); the dev server serves them
 * from the package folder, where they already sit together.
 */
import wllamaWasm from "@wllama/wllama/esm/wasm/wllama.wasm?url";
import wllamaCompatWasm from "@wllama/wllama-compat/wasm/wllama.wasm?url";
import pyodideModule from "pyodide/pyodide.mjs?url";
import pyodideAsmModule from "pyodide/pyodide.asm.mjs?url";
import pyodideWasm from "pyodide/pyodide.asm.wasm?url";
import pyodideStdlib from "pyodide/python_stdlib.zip?url";
import pyodideLock from "pyodide/pyodide-lock.json?url";

export interface PyodideUrls {
  /** pyodide.mjs (the loader, imported at run time) */
  module: string;
  /** the folder holding pyodide.asm.mjs and pyodide.asm.wasm, with a trailing slash */
  indexURL: string;
  stdLibURL: string;
  lockFileURL: string;
}

function absolute(url: string): string {
  return new URL(url, self.location.href).href;
}

function folder(url: string): string {
  return absolute(url).replace(/[^/]*$/, "");
}

export function wllamaWasmUrl(): string {
  return absolute(wllamaWasm);
}

/** The build for browsers without JSPI or wasm relaxed SIMD (e.g. Safari). */
export function wllamaCompatWasmUrl(): string {
  return absolute(wllamaCompatWasm);
}

export function pyodideUrls(): PyodideUrls {
  const indexURL = folder(pyodideWasm);
  for (const [name, url] of [
    ["pyodide.asm.mjs", pyodideAsmModule],
    ["pyodide.mjs", pyodideModule],
  ]) {
    if (folder(url) !== indexURL || !absolute(url).endsWith("/" + name)) {
      throw new Error(`Pyodide file ${name} is not next to pyodide.asm.wasm (${absolute(url)} vs ${indexURL})`);
    }
  }
  return {
    module: absolute(pyodideModule),
    indexURL,
    stdLibURL: absolute(pyodideStdlib),
    lockFileURL: absolute(pyodideLock),
  };
}
