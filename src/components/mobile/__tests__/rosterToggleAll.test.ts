import { readFileSync } from "fs";
import { resolve } from "path";
import {
  anyCardOpen,
  isCardOpen,
  setAllCards,
  toggleCard,
} from "../openOverrides";

const src = readFileSync(resolve(__dirname, "../AssignmentsTab.tsx"), "utf-8");
const en = JSON.parse(readFileSync(resolve(__dirname, "../../../locales/en.json"), "utf-8"));
const he = JSON.parse(readFileSync(resolve(__dirname, "../../../locales/he.json"), "utf-8"));

describe("AssignmentsTab collapse / expand all", () => {
  it("renders the action button with its testid and flipping label", () => {
    expect(src).toContain('data-testid="roster-toggle-all"');
    expect(src).toContain('t("collapseAll")');
    expect(src).toContain('t("expandAll")');
    expect(src).toContain("IconChevronsUp");
    expect(src).toContain("IconChevronsDown");
    expect(src).not.toMatch(/roster-toggle-all[\s\S]{0,200}aria-pressed/);
  });

  it("puts daily/weekly, time/position and collapse-all on one row above the day strip, both toggles h-9 with the same active style", () => {
    const period = src.indexOf('data-testid="roster-period-toggle"');
    const group = src.indexOf('data-testid="roster-group-toggle"');
    const all = src.indexOf('data-testid="roster-toggle-all"');
    const strip = src.indexOf("<DayTabStrip");
    expect(period).toBeGreaterThan(-1);
    expect(period).toBeLessThan(group);
    expect(group).toBeLessThan(all);
    expect(all).toBeLessThan(strip);
    expect(src).toContain('className="flex w-full items-center gap-2"');
    expect(src).toContain("ms-auto inline-flex h-9");
    expect(src).toContain("hidden min-[400px]:inline");
    expect(src).toContain('aria-label={anyOpen ? t("collapseAll") : t("expandAll")}');
    expect(src.match(/flex h-9 rounded-control border border-border/g)?.length).toBe(2);
    expect(src).toContain("inline-flex h-9 items-center");
    expect(src).not.toContain("min-h-[36px]");
    expect(src).toContain('!weeklyView ? "bg-zinc-700 text-white"');
  });

  it("is hidden under 2 cards", () => {
    expect(src).toContain("cardStates.length >= 2");
  });

  it("uses the open-override helpers", () => {
    expect(src).toContain("toggleCard(");
    expect(src).toContain("setAllCards(");
    expect(src).toContain("anyCardOpen(");
  });

  it("has both locale keys in both files", () => {
    expect(en.collapseAll).toBe("Collapse all");
    expect(en.expandAll).toBe("Expand all");
    expect(he.collapseAll).toBe("צמצם הכול");
    expect(he.expandAll).toBe("הרחב הכול");
  });
});

describe("openOverrides helpers", () => {
  it("falls back to the default until overridden", () => {
    expect(isCardOpen({}, "a", true)).toBe(true);
    expect(isCardOpen({}, "a", false)).toBe(false);
  });

  it("toggles relative to the effective state", () => {
    const o1 = toggleCard({}, "a", true);
    expect(o1).toEqual({ a: false });
    expect(toggleCard(o1, "a", true)).toEqual({ a: true });
    expect(toggleCard({}, "b", false)).toEqual({ b: true });
  });

  it("opens / closes all given ids and keeps others", () => {
    expect(setAllCards({ z: true }, ["a", "b"], false)).toEqual({ z: true, a: false, b: false });
    expect(setAllCards({}, ["a", "b"], true)).toEqual({ a: true, b: true });
  });

  it("detects any open card using defaults and overrides", () => {
    const cards = [
      { id: "a", defaultOpen: true },
      { id: "b", defaultOpen: false },
    ];
    expect(anyCardOpen({}, cards)).toBe(true);
    expect(anyCardOpen({ a: false }, cards)).toBe(false);
    expect(anyCardOpen({ a: false, b: true }, cards)).toBe(true);
    expect(anyCardOpen({}, [])).toBe(false);
  });
});
