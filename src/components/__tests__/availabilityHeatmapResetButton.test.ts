import { readFileSync } from "fs";
import { resolve } from "path";

// Source-shape regression guard for the removal of the standalone
// "Make All Available" header button and the rename of the Actions tab
// "Unavailable" twin to "All Unavailable". Jest is configured with
// testEnvironment: "node" so we read the component source as text and
// assert the structural invariants required by the task's acceptance
// criteria.

const HEATMAP_SRC = readFileSync(
  resolve(__dirname, "../AvailabilityHeatmap.tsx"),
  "utf8"
);

const EN_LOCALE = readFileSync(
  resolve(__dirname, "../../locales/en.json"),
  "utf8"
);

const HE_LOCALE = readFileSync(
  resolve(__dirname, "../../locales/he.json"),
  "utf8"
);

const REASSIGN_SHEET_SRC = readFileSync(
  resolve(__dirname, "../mobile/ReassignSheet.tsx"),
  "utf8"
);

describe("AvailabilityHeatmap actions — duplicate removal + rename", () => {
  it("removes the standalone 'Make All Available' header button (no t(\"makeAllAvailable\") reference)", () => {
    expect(HEATMAP_SRC).not.toMatch(/t\("makeAllAvailable"\)/);
  });

  it("Actions tab uses t(\"allUnavailable\") for the set-all-unavailable button", () => {
    const startIdx = HEATMAP_SRC.indexOf('requestBulk("unavailable")');
    expect(startIdx).toBeGreaterThan(-1);
    const endIdx = HEATMAP_SRC.indexOf("</Button>", startIdx);
    expect(endIdx).toBeGreaterThan(startIdx);
    const slice = HEATMAP_SRC.slice(startIdx, endIdx);
    expect(slice).toMatch(/t\("allUnavailable"\)/);
    expect(slice).not.toMatch(/t\("unavailable"\)/);
  });

  it("Actions tab still uses t(\"allAvailable\") for the available twin (unchanged)", () => {
    const startIdx = HEATMAP_SRC.indexOf('requestBulk("available")');
    expect(startIdx).toBeGreaterThan(-1);
    const endIdx = HEATMAP_SRC.indexOf("</Button>", startIdx);
    expect(endIdx).toBeGreaterThan(startIdx);
    const slice = HEATMAP_SRC.slice(startIdx, endIdx);
    expect(slice).toMatch(/t\("allAvailable"\)/);
  });

  it("ReassignSheet notes unavailable people through the shared picker note (not a renamed key)", () => {
    // The sheet's "unavailable" tag became the shared picker note (candidateUnavailable), and those
    // people stay selectable; the "unavailable" key itself still exists for other screens.
    expect(REASSIGN_SHEET_SRC).toContain("const candidate = noteOf(userData.user.id);");
    expect(REASSIGN_SHEET_SRC).toContain("candidateNoteText(t, candidate, qualifications)");
    expect(EN_LOCALE).toMatch(/"unavailable":/);
    expect(HE_LOCALE).toMatch(/"unavailable":/);
  });

  it("makeAllAvailable key is removed from both locales", () => {
    expect(EN_LOCALE).not.toMatch(/"makeAllAvailable"/);
    expect(HE_LOCALE).not.toMatch(/"makeAllAvailable"/);
  });

  it("allUnavailable key exists in both locales with no trailing period", () => {
    expect(EN_LOCALE).toMatch(/"allUnavailable":\s*"All Unavailable"/);
    expect(HE_LOCALE).toMatch(/"allUnavailable":\s*"הכל לא זמין"/);
    expect(EN_LOCALE).not.toMatch(/"allUnavailable":\s*"[^"]*\.\s*"/);
    expect(HE_LOCALE).not.toMatch(/"allUnavailable":\s*"[^"]*\.\s*"/);
  });

  it("unavailable key is still present in both locales (used by ReassignSheet)", () => {
    expect(EN_LOCALE).toMatch(/"unavailable":\s*"Unavailable"/);
    expect(HE_LOCALE).toMatch(/"unavailable":\s*"לא זמין"/);
  });
});
