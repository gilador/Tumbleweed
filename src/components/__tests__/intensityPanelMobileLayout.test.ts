// Regression guard for the IntensityPanel mobile slider layout and its
// translations. Reads sources as text.

import { readFileSync } from "fs";
import { resolve } from "path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf-8");
const panel = read("../IntensityPanel.tsx");
const he = JSON.parse(read("../../locales/he.json"));
const en = JSON.parse(read("../../locales/en.json"));

const hasKey = (dict: Record<string, unknown>, key: string) =>
  [key, `${key}_one`, `${key}_other`].some((k) => k in dict);

describe("IntensityPanel translations", () => {
  const keys = Array.from(
    new Set([...panel.matchAll(/\bt\(\s*"([^"]+)"/g)].map((m) => m[1]))
  );

  it("uses at least one translation key", () => {
    expect(keys.length).toBeGreaterThan(0);
  });

  it.each(keys)("key %s exists in he.json and en.json", (key) => {
    expect(hasKey(he, key)).toBe(true);
    expect(hasKey(en, key)).toBe(true);
  });

  it("no longer uses the missing minRest / shifts keys", () => {
    expect(panel).not.toContain('t("minRest"');
    expect(panel).not.toContain('t("shifts")');
  });
});

describe("IntensityPanel option chips", () => {
  it("has no slider track, dots or end labels left", () => {
    expect(panel).not.toContain("intensityFew");
    expect(panel).not.toContain("intensityMany");
    expect(panel).not.toContain("bg-muted-foreground/70");
    expect(panel).not.toContain("absolute bottom-full");
  });

  it("chips are accessible buttons with aria state", () => {
    expect(panel).toContain('type="button"');
    expect(panel).toContain("aria-label={ariaLabel}");
    // blocked: not enough people, or not enough qualified ones
    expect(panel).toContain('aria-disabled={blocked ? "true" : undefined}');
    expect(panel).toContain("const isBlocked = (level: ShiftLevel) => !level.feasible || gapOf(level) !== null;");
    expect(panel).toContain("aria-pressed=");
    expect(panel).toContain("cursor-not-allowed");
  });

  it("click on a blocked chip toggles the hint on both variants", () => {
    expect(panel).toContain("} else if (level.staffGap || gap) {");
    expect(panel).toContain("hintIndex");
    expect(panel).toContain('role="status"');
  });

  it("shows the blocked note only when a level is blocked, replaced by the hint", () => {
    expect(panel).toContain('t("intensityBlockedNote")');
    expect(panel).toContain("levels.some((l) => !l.feasible)");
  });
});

describe("IntensityPanel locale and summary line", () => {
  const view = read("../ShiftInfoSettingsView.tsx");
  const flat = (d: Record<string, unknown>) => Object.keys(d).sort();

  it("has the new locale keys with identical key sets", () => {
    for (const k of ["intensityBlockedNote", "intensityQuestion", "intensityHours", "capacityCovers", "capacityNeeded"]) {
      expect(k in he).toBe(true);
      expect(k in en).toBe(true);
    }
    expect(flat(he)).toEqual(flat(en));
  });

  it("summary line has no hardcoded English fragments", () => {
    expect(view).not.toContain("can cover");
    expect(view).not.toContain("assignments needed");
    expect(view).toContain('t("capacityCovers"');
    expect(view).toContain('t("capacityNeeded"');
  });
});
