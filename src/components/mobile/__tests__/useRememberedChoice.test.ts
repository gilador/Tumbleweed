// The roster's two view switches (time/position, day list/whole week) are remembered on the device.
import { readFileSync } from "fs";
import { join } from "path";
import { readChoice } from "../useRememberedChoice";

const TAB = readFileSync(join(__dirname, "..", "AssignmentsTab.tsx"), "utf8");

describe("readChoice", () => {
  const g = globalThis as unknown as { localStorage?: unknown };
  afterEach(() => {
    delete g.localStorage;
  });

  it("falls back when storage is unavailable", () => {
    expect(readChoice("k", ["a", "b"] as const, "a")).toBe("a");
  });

  it("returns a stored valid choice", () => {
    g.localStorage = { getItem: () => "b" };
    expect(readChoice("k", ["a", "b"] as const, "a")).toBe("b");
  });

  it("ignores a stored value that is not one of the choices", () => {
    g.localStorage = { getItem: () => "zzz" };
    expect(readChoice("k", ["a", "b"] as const, "a")).toBe("a");
  });

  it("falls back when nothing is stored", () => {
    g.localStorage = { getItem: () => null };
    expect(readChoice("k", ["a", "b"] as const, "b")).toBe("b");
  });
});

describe("roster view switches are remembered", () => {
  it("time/position and day/week use the remembered-choice hook with their own keys", () => {
    expect(TAB).toContain('useRememberedChoice<GroupBy>("tw-roster-group-by", GROUP_BY_CHOICES, "time")');
    expect(TAB).toContain('useRememberedChoice<PeriodView>("tw-roster-period-view", PERIOD_VIEW_CHOICES, "week")');
  });

  it("the whole-week view only applies while the roster is weekly", () => {
    expect(TAB).toContain("const weeklyView = isWeekly && weeklyViewChosen;");
  });
});
