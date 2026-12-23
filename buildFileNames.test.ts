import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { assertNoUnderscorePaths, safeFileName, underscorePaths } from "./buildFileNames";

describe("safeFileName", () => {
  it("strips leading underscores and dots", () => {
    expect(safeFileName("__vite-browser-external")).toBe("vite-browser-external");
    expect(safeFileName("_helper.svg")).toBe("helper.svg");
    expect(safeFileName(".hidden")).toBe("hidden");
    expect(safeFileName("_.__x")).toBe("x");
    expect(safeFileName("\0virtual")).toBe("virtual");
  });

  it("leaves normal names, the Pyodide files included, as they are", () => {
    for (const name of ["index", "html2canvas.esm", "sha256.worker", "tumbleweed.svg", "a_b"]) {
      expect(safeFileName(name)).toBe(name);
    }
    for (const name of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]) {
      expect(safeFileName(name)).toBe(name);
    }
  });

  it("falls back when nothing is left", () => {
    expect(safeFileName("___")).toBe("chunk");
    expect(safeFileName("_.svg")).toBe("chunk.svg");
  });

  it("is used by the main and the worker build", () => {
    const vite = readFileSync(resolve(__dirname, "vite.config.ts"), "utf8");
    expect(vite.match(/sanitizeFileName: safeFileName/g)).toHaveLength(2);
    expect(vite).toContain("noUnderscoreFiles(),");
  });
});

describe("underscore guard", () => {
  it("passes normal paths", () => {
    expect(() => assertNoUnderscorePaths(["index.html", "assets/a_b-1.js", "assets/pyodide-1.0/python_stdlib.zip"])).not.toThrow();
  });

  it("reports every path with a segment starting with an underscore", () => {
    const paths = ["index.html", "assets/__x.js", "_dir/file.js"];
    expect(underscorePaths(paths)).toEqual(["assets/__x.js", "_dir/file.js"]);
    expect(() => assertNoUnderscorePaths(paths)).toThrow(/GitHub Pages.*assets\/__x\.js, _dir\/file\.js/);
  });

  it("finds nothing of the kind in public/", () => {
    const files = readdirSync(resolve(__dirname, "public"), { recursive: true, encoding: "utf8" });
    expect(underscorePaths(files)).toEqual([]);
  });
});
