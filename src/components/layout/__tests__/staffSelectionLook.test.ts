import { readdirSync, readFileSync, statSync } from "fs";
import { join, resolve } from "path";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

describe("staff selection look (source)", () => {
  const css = read("../../../index.css");
  const workerList = read("../../WorkerList.tsx");
  const whoCell = read("../../schedule/WhoCell.tsx");
  const shiftManager = read("../../ShiftManager.tsx");
  const weekly = read("../../WeeklyRosterGrid.tsx");
  const availability = read("../../AvailabilityTableView.tsx");
  const shiftCard = read("../../schedule/ShiftCard.tsx");
  const timeRow = read("../../schedule/TimeViewPostRow.tsx");
  const postCard = read("../../schedule/PostCard.tsx");

  it("--staff-select is black in the light theme and white in the dark theme", () => {
    expect(css).toMatch(/:root\s*\{\s*--staff-select:\s*#000000;\s*\}/);
    expect(css).toMatch(/\.dark\s*\{\s*--staff-select:\s*#ffffff;\s*\}/);
    // the dark value comes after the light one, so it wins where both match
    expect(css.search(/\.dark\s*\{\s*--staff-select/)).toBeGreaterThan(css.search(/:root\s*\{\s*--staff-select/));
  });

  it("index.css defines the row / chip classes with color-mix", () => {
    for (const cls of [".staff-select-row", ".staff-select-chip", ".dark .staff-select-row", ".dark .staff-select-chip"]) {
      const i = css.indexOf(`${cls} {`);
      expect(i).toBeGreaterThan(-1);
      expect(css.slice(i, css.indexOf("}", i))).toMatch(/color-mix\(in srgb, var\(--staff-select\)/);
    }
    expect(css).toMatch(/\.staff-select-row::before\s*\{[^}]*inset-inline-start:\s*0;[^}]*width:\s*3px;[^}]*background:\s*var\(--staff-select\)/);
  });

  it("WorkerList uses staff-select-row for view-selected rows", () => {
    expect(workerList).toContain('isViewSelected || isJustAdded ? "staff-select-row" : "bg-background border-border"');
    expect(workerList).not.toContain("bg-primary/10 border-primary");
  });

  it("WhoCell tint mode wraps avatar + name in a fixed-box chip and drops the cell ring", () => {
    expect(whoCell).toMatch(/tintHighlight\?: boolean;/);
    expect(whoCell).toMatch(/tintHighlight = false/);
    const start = whoCell.indexOf("if (tintHighlight) {");
    expect(start).toBeGreaterThan(-1);
    const block = whoCell.slice(start, whoCell.indexOf("\n  }\n", start));
    expect(block).toContain('data-testid="who-chip"');
    expect(block).toContain("inline-flex items-center gap-2 min-w-0 rounded-full py-0.5 ps-0.5 pe-2.5");
    expect(block).toContain('isHighlighted ? " staff-select-chip font-medium" : ""');
    expect(block).toContain('isHighlighted ? "highlighted" : ""');
    expect(block).not.toContain("ring-2 ring-primary\"");
    expect(block).not.toMatch(/highlighted ring-2/);
    // the default path is unchanged
    expect(whoCell).toContain('isHighlighted ? "highlighted ring-2 ring-primary" : ""');
  });

  it("tintHighlight is passed as !isCurrent and plumbed down to WhoCell", () => {
    expect((shiftManager.match(/tintHighlight=\{!isCurrent\}/g) || []).length).toBe(2);
    expect(availability.match(/tintHighlight=\{tintHighlight\}/g)?.length).toBe(2);
    expect(shiftCard).toContain("tintHighlight={tintHighlight}");
    expect(timeRow).toContain("tintHighlight={tintHighlight}");
    expect(postCard).toContain("tintHighlight={tintHighlight}");
  });

  it("WeeklyRosterGrid tints a selected person's cell in tint mode and keeps the legacy look otherwise", () => {
    expect(weekly).toMatch(/tintHighlight = false/);
    expect(weekly).toMatch(/tintHighlight\s*\?\s*"staff-select-chip text-foreground font-medium"\s*:\s*`\$\{colors\.cell\.selected\} font-bold`/);
  });
});

describe("the temporary selection colour picker is gone", () => {
  const srcRoot = resolve(__dirname, "../../..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      // tests are skipped: some assert that these names are absent, so they spell them out
      if (statSync(p).isDirectory()) {
        if (name !== "__tests__") walk(p);
      } else if (/\.(tsx?|css|json)$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(p);
    }
  };
  walk(srcRoot);

  it("no source file mentions the picker module, its init, its test ids or its locale keys", () => {
    const banned = ["selectionColor", "initSelectionColor", "selection-color-", "highlightColor", "resetColor", "colorPickerOpenRef"];
    const hits = files.flatMap((f) => {
      const text = readFileSync(f, "utf8");
      return banned.filter((b) => text.includes(b)).map((b) => `${f}: ${b}`);
    });
    expect(hits).toEqual([]);
  });
});
