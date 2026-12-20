import { readFileSync } from "fs";
import { join } from "path";
import { escapeAction } from "../../service/escapeAction";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const manager = read("ShiftManager.tsx");

describe("escapeAction", () => {
  const base = {
    overlayOpen: false,
    inTextField: false,
    shiftSettingsOpen: false,
    staffSelected: false,
    postsSelected: false,
  };
  it("does nothing when nothing is selected", () => {
    expect(escapeAction(base)).toBe("none");
  });
  it("does nothing in a text field or with an overlay open", () => {
    expect(escapeAction({ ...base, inTextField: true, staffSelected: true })).toBe("none");
    expect(escapeAction({ ...base, overlayOpen: true, postsSelected: true })).toBe("none");
  });
  it("closes the shift settings before clearing a selection", () => {
    expect(escapeAction({ ...base, shiftSettingsOpen: true, staffSelected: true })).toBe(
      "close-shift-settings"
    );
  });
  it("clears the staff selection, then posts multi-select", () => {
    expect(escapeAction({ ...base, staffSelected: true, postsSelected: true })).toBe(
      "clear-staff-selection"
    );
    expect(escapeAction({ ...base, postsSelected: true })).toBe("exit-posts-selection");
  });
  it("restores a maximized roster last, never over an overlay, text field or anything above", () => {
    const max = { ...base, rosterMaximized: true };
    expect(escapeAction(max)).toBe("restore-roster");
    expect(escapeAction({ ...max, overlayOpen: true })).toBe("none");
    expect(escapeAction({ ...max, inTextField: true })).toBe("none");
    expect(escapeAction({ ...max, shiftSettingsOpen: true })).toBe("close-shift-settings");
    expect(escapeAction({ ...max, staffSelected: true })).toBe("clear-staff-selection");
    expect(escapeAction({ ...max, postsSelected: true })).toBe("exit-posts-selection");
  });
});

describe("ShiftManager Esc listener (source)", () => {
  const start = manager.indexOf("const escapeStateRef");
  const block = manager.slice(start, manager.indexOf("const heatmap = ("));
  it("only runs for the current layouts", () => {
    expect(block).toMatch(/if \(isCurrent\) return;/);
  });
  it("returns early on defaultPrevented and text fields", () => {
    expect(block).toContain("e.defaultPrevented");
    expect(block).toContain("input, textarea, select, [contenteditable]");
    expect(block).toContain("document.activeElement");
  });
  it("checks overlays by state and DOM", () => {
    expect(block).toContain("s.chatSheetOpen");
    expect(block).toContain("[role=dialog]");
    expect(block).toContain("[role=menu]");
  });
  it("closes shift settings, clears staff selection, exits posts multi-select", () => {
    expect(block).toContain("setShowShiftSettings(false)");
    expect(block).toContain("s.clearStaffSelection()");
    expect(block).toContain("s.exitMulti()");
    expect(block).toContain('multiSelectKind === "posts"');
  });
  it("passes the maximized roster and restores it", () => {
    expect(block).toContain("rosterMaximized: s.rosterMaximized");
    expect(block).toContain('action === "restore-roster") changeRosterMaximized(false)');
  });
});

describe("post rename inputs", () => {
  it.each(["schedule/TimeViewPostRow.tsx", "schedule/PositionCardHead.tsx"])(
    "%s prevents default on Escape",
    (f) => {
      expect(read(f)).toMatch(/e\.key === "Escape"\) \{\s*e\.preventDefault\(\);\s*cancel\(\);/);
    }
  );
});
