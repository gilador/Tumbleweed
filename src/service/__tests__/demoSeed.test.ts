/** The demo's seed: a saved state the app accepts as it is, and a week the real HiGHS (node build) can fill. */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../lib/waitForPaint", () => ({ waitForPaint: jest.fn(() => Promise.resolve()) }));
jest.mock("../highsLoader", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const load = require("highs");
  let instance: Promise<unknown> | null = null;
  return {
    getHighs: () => (instance ??= load()),
    resetHighs: () => {
      instance = null;
    },
  };
});

import { buildDemoState } from "../demoSeed";
import { hydrateSavedShiftState } from "../hydrateShiftState";
import { eligibility, solverStaff } from "../qualifications";
import { rosterRuleViolations } from "../rosterRules";
import { optimizeAllRosters } from "../shiftOptimizedService";
import { migrateSavedState } from "../stateMigrations";

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const CONTENT = {
  en: {
    posts: ["Kitchen", "Floor", "Host"],
    people: ["Ava", "Ben", "Chloe", "Ethan", "James", "Liam", "Lucas", "Mia", "Noah", "Olivia"],
    qualifications: ["Chef", "Bartender"],
  },
  he: {
    posts: ["מטבח", "שירות", "אירוח"],
    people: ["אווה", "בן", "קלואי", "איתן", "ג׳יימס", "ליאם", "לוקאס", "מיה", "נוח", "אוליביה"],
    qualifications: ["שף", "ברמן"],
  },
};

describe.each(["en", "he"] as const)("the %s seed", (language) => {
  const seed = buildDemoState(language);
  const roster = seed.rosters[0];

  it("is Corner Bistro's week in that language, with nobody assigned", () => {
    expect(seed.rosters).toHaveLength(1);
    expect(roster.name).toBe("Corner Bistro");
    expect(roster.scheduleMode).toBe("7d");
    expect(roster.hours).toHaveLength(21);
    expect(roster.assignments.flat().every((who) => who === null)).toBe(true);
    expect({
      posts: roster.posts.map((p) => p.value),
      people: seed.userShiftData.map((u) => u.user.name),
      qualifications: seed.qualifications?.map((q) => q.name),
    }).toEqual(CONTENT[language]);
  });

  it("loads as a saved roster does, unchanged", () => {
    const saved: unknown = JSON.parse(JSON.stringify(seed));
    const migrated = migrateSavedState(saved);
    expect(migrated).toEqual(seed);
    expect({ ...migrated, ...hydrateSavedShiftState(migrated!, []) }).toEqual(seed);
  });

  it("the solver finds a full schedule for it, by the rules", async () => {
    const { results, allOptimal } = await optimizeAllRosters([
      { rosterId: roster.id, userData: solverStaff(seed, roster), posts: roster.posts, hours: roster.hours },
    ]);
    expect(allOptimal).toBe(true);
    const { result } = results.get(roster.id)!;
    expect(result.flat().every((people) => people.filter(Boolean).length === 1)).toBe(true);
    expect(rosterRuleViolations(seed.userShiftData, result, eligibility(seed.userShiftData, roster.posts))).toEqual([]);
  }, 60000);
});
