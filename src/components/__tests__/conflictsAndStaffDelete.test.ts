// Source-text checks (testEnvironment is node): conflict marks/notes are wired in, and deleting one
// staff member from the row menu asks first.
import { readFileSync } from "fs";
import { resolve } from "path";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const MANAGER = read("../ShiftManager.tsx");
const WHO = read("../schedule/WhoCell.tsx");
const SHIFT_CARD = read("../schedule/ShiftCard.tsx");
const POST_CARD = read("../schedule/PostCard.tsx");
const POPOVER = read("../schedule/AssignWorkerPopover.tsx");
const WEEKLY = read("../WeeklyRosterGrid.tsx");
const TAB = read("../mobile/AssignmentsTab.tsx");
const SHEET = read("../mobile/ReassignSheet.tsx");
const en = JSON.parse(read("../../locales/en.json"));
const he = JSON.parse(read("../../locales/he.json"));

const KEYS = [
  "hintConflicts",
  "conflictAlsoAt",
  "conflictUnavailable",
  "conflictUnqualified",
  "candidateAlreadyAt",
  "candidateUnavailable",
  "candidateUnqualified",
  "unknownQualification",
  "deleteStaffConfirmTitle",
  "deleteStaffConfirmDescription",
];

describe("new texts", () => {
  it("exist in both languages with the same placeholders", () => {
    for (const k of KEYS) {
      expect(typeof en[k]).toBe("string");
      expect(typeof he[k]).toBe("string");
      const ph = (s: string) => (s.match(/\{\{\w+\}\}/g) || []).sort();
      expect(ph(he[k])).toEqual(ph(en[k]));
    }
  });
});

describe("conflict marks", () => {
  it("roster cells read the active roster's conflicts and show the amber mark", () => {
    for (const src of [WEEKLY, TAB]) {
      expect(src).toContain("activeRosterConflictsSelector");
      expect(src).toContain("<ConflictIcon");
    }
    // The day cards read the conflicts once per card and hand each cell its own slot's mark (the
    // cell no longer subscribes to the whole roster's conflicts).
    for (const card of [SHIFT_CARD, POST_CARD]) {
      expect(card).toContain("useRecoilValue(activeRosterConflictsSelector)");
      expect(card).toMatch(/conflict=\{conflicts\.slots\[postIndex\]\?\.\[\w+\] \?\? null\}/);
    }
    expect(WHO).not.toContain("useRecoilValue");
    expect(WHO).toContain("const conflictMark = conflict && !isEmpty ? <ConflictIcon conflict={conflict} /> : null;");
  });

  it("the weekly mark is overlaid, so the cell keeps its size", () => {
    expect(WEEKLY).toContain('className="absolute top-0.5 end-0.5"');
  });

  it("pickers note busy/unavailable people and list them after the free ones, still selectable", () => {
    for (const src of [POPOVER, SHEET, WEEKLY]) {
      expect(src).toContain("candidateNote(");
      expect(src).toContain("freeFirst(");
      expect(src).toMatch(/candidateNoteText\(t, .+, qualifications\)/);
      expect(src).toContain("candidateNoteColor(");
      expect(src).not.toMatch(/disabled=/);
    }
    expect(SHEET).not.toContain("disabled={!isAvailable}");
  });

  it("the status notice gets the conflict count", () => {
    expect(MANAGER).toContain("conflictCount,");
    expect(MANAGER).toContain('t(hint.key, { count: hint.count })');
  });
});

describe("deleting one staff member asks first", () => {
  it("the row menu's Delete only opens the dialog (both layouts)", () => {
    expect(MANAGER.match(/else setPendingDeleteStaffId\(targetId\);/g)).toHaveLength(2);
    expect(MANAGER.match(/removeSingleUser\(/g)).toHaveLength(1);
  });

  it("the dialog names the person and removes them only on confirm", () => {
    const at = MANAGER.indexOf("open={pendingDeleteStaffId !== null}");
    expect(at).toBeGreaterThan(-1);
    const dialog = MANAGER.slice(at, MANAGER.indexOf("</Dialog>", at));
    expect(dialog).toContain('t("deleteStaffConfirmTitle", {');
    expect(dialog).toContain('t("deleteStaffConfirmDescription")');
    expect(dialog).toContain('data-testid="staff-delete-confirm"');
    expect(dialog).toContain("removeSingleUser(id);");
  });
});
