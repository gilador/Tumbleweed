import { readFileSync } from "fs";
import { join } from "path";
import type { EngineStatus } from "../model/engineTypes";
import { engineStatusDisplay, he, en } from "../model/strings";

const source = readFileSync(join(__dirname, "..", "ChatPanel.tsx"), "utf8");
const columnBlock = source.slice(source.indexOf('if (variant === "column")'), source.indexOf("  return (\n    <aside\n      className={`ph-no-capture ${open"));
const drawerBlock = source.slice(source.indexOf("  return (\n    <aside\n      className={`ph-no-capture ${open"));

describe("engineStatusDisplay", () => {
  const phases: EngineStatus[] = [
    { phase: "idle" },
    { phase: "downloading", loadedBytes: 512 * 1024 * 1024, totalBytes: 1024 * 1024 * 1024 },
    { phase: "starting" },
    { phase: "ready" },
    { phase: "error", message: "boom" },
  ];
  for (const [name, T] of [["en", en], ["he", he]] as const) {
    for (const backend of ["webgpu", "wasm"]) {
      it(`maps every phase (${name}, ${backend})`, () => {
        const [idle, dl, starting, ready, error] = phases.map((p) => engineStatusDisplay(p, backend, T));
        expect(idle).toEqual({ icon: "loading", tooltip: T.starting, short: T.starting });
        expect(starting).toEqual(idle);
        expect(dl).toEqual({ icon: "loading", tooltip: T.downloading("512", "1,024"), short: T.loadingShort(50) });
        expect(ready).toEqual({ icon: "ready", tooltip: backend === "webgpu" ? T.readyGpu : T.readyCpu, short: null });
        expect(error).toEqual({ icon: "error", tooltip: T.loadFailed("boom"), short: null });
      });
    }
  }
  it("unknown total gives no percent", () => {
    expect(engineStatusDisplay({ phase: "downloading", loadedBytes: 5, totalBytes: 0 }, undefined, en).short).toBe("Loading model…");
  });
  it("an update says the assistant is updating, not the first download", () => {
    const status: EngineStatus = { phase: "downloading", loadedBytes: 512 * 1024 * 1024, totalBytes: 1024 * 1024 * 1024, updating: true };
    expect(engineStatusDisplay(status, undefined, en)).toEqual({
      icon: "loading",
      tooltip: "Updating the assistant (50%)",
      short: "Updating the assistant (50%)",
    });
    expect(engineStatusDisplay(status, undefined, he).short).toBe("מעדכן את העוזר (50%)");
    expect(engineStatusDisplay({ phase: "downloading", loadedBytes: 1, totalBytes: null, updating: true }, undefined, en).short).toBe("Updating the assistant…");
    expect(engineStatusDisplay({ phase: "needsDownload" }, undefined, en).tooltip).toBe("Data saver is on. The assistant needs a 1.1 GB download.");
    expect(engineStatusDisplay({ phase: "needsDownload" }, undefined, he).tooltip).toBe("חיסכון בנתונים פועל. העוזר צריך הורדה של 1.1 GB.");
  });
  it("loadingShort and ready texts", () => {
    expect([en.loadingShort(null), en.loadingShort(42), he.loadingShort(null), he.loadingShort(42)]).toEqual(["Loading model…", "Downloading model… 42%", "המודל נטען…", "מוריד את המודל… 42%"]);
    expect(he.readyGpu).toBe("מודל LLM מקומי מוכן להפעלה");
    expect(en.readyGpu).toBe("Local LLM model, ready to run");
  });
});

describe("ChatPanel source", () => {
  it("column title row has the icon trigger before the h2, no left/right classes", () => {
    const row = columnBlock.slice(columnBlock.indexOf("showTitle &&"));
    expect(row.indexOf("<ModelIcon")).toBeGreaterThan(-1);
    expect(row.indexOf("<ModelIcon")).toBeLessThan(row.indexOf("<h2"));
    expect(row).toContain("h-7 flex-none items-center gap-2");
    expect(source).toContain('data-testid="chat-model-icon"');
    expect(source).toContain("<TooltipProvider delayDuration={0}>");
    expect(row).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/);
  });
  it("the state line sits just above the message box; errors and loading-without-title keep the full view", () => {
    expect(source).toContain('(showTitle ? phase === "error" || needsAnswer : phase !== "ready")');
    expect(columnBlock).toContain("{columnStatus}");
    expect(columnBlock).not.toContain("{status}");
    expect(source).toContain('data-testid="chat-model-retry"');
    expect(source).toContain('data-testid="chat-model-download"');
    expect(columnBlock.indexOf("<ModelStateLine")).toBeGreaterThan(columnBlock.indexOf("{thread}"));
    expect(columnBlock.indexOf("<ModelStateLine")).toBeLessThan(columnBlock.indexOf("{composer("));
  });
  it("drawer variant still renders {status}", () => {
    expect(drawerBlock).toContain("{status}");
    expect(source).toContain("<EngineStatusView status={free.status}");
  });
});
