import { readFileSync } from "fs";
import { resolve } from "path";

// Layout prototype: opt-in "assign on click" mode. Jest runs in a node
// environment, so (like the neighbouring tests) we assert on the sources.
const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");

const WHOCELL = read("../WhoCell.tsx");
const POPOVER = read("../AssignWorkerPopover.tsx");
const STORE = read("../../../stores/contextMenuStore.ts");
const TABLE = read("../../AvailabilityTableView.tsx");
const MANAGER = read("../../ShiftManager.tsx");
const WEEKLY = read("../../WeeklyRosterGrid.tsx");

describe("WhoCell assign-on-click mode", () => {
  it("defaults off and is interactive when assignOnClick or unlocked", () => {
    expect(WHOCELL).toMatch(/assignOnClick = false/);
    expect(WHOCELL).toMatch(/const interactive = assignOnClick \|\| !isLocked/);
  });

  it("is a keyboard-reachable button that opens a dialog", () => {
    expect(WHOCELL).toMatch(/role: "button"/);
    expect(WHOCELL).toMatch(/tabIndex: 0/);
    expect(WHOCELL).toMatch(/"aria-haspopup": "dialog"/);
    expect(WHOCELL).toMatch(/e\.key === "Enter" \|\| e\.key === " "/);
  });

  it("has a visible focus ring only in this mode", () => {
    expect(WHOCELL).toMatch(/focus-visible:ring-2 focus-visible:ring-primary/);
  });
});

describe("AssignWorkerPopover clear option", () => {
  it("has an optional label (default keeps the clickToAssign text) and can hide the option", () => {
    expect(POPOVER).toMatch(/unassignLabel\?: string/);
    expect(POPOVER).toMatch(/hideUnassign\?: boolean/);
    expect(POPOVER).toMatch(/unassignLabel \?\? <>— \{t\("clickToAssign"\)\}<\/>/);
  });
});

describe("contextMenuStore", () => {
  it("exposes openAssignPopoverFor, which opens the picker directly on a cell", () => {
    expect(STORE).toMatch(/openAssignPopoverFor/);
    expect(STORE).toMatch(/assignPopoverOpen: true/);
  });
});

describe("AvailabilityTableView wiring", () => {
  it("assignOnClick defaults to false and routes cell clicks to the picker before the lock check", () => {
    expect(TABLE).toMatch(/assignOnClick = false/);
    const click = TABLE.slice(TABLE.indexOf("const handleCellClick"));
    expect(click.indexOf("if (assignOnClick)")).toBeGreaterThan(-1);
    expect(click.indexOf("if (assignOnClick)")).toBeLessThan(
      click.indexOf("if (isLocked) return;")
    );
  });

  it("passes the unassign label and hides the clear option for empty cells", () => {
    expect(TABLE).toMatch(/unassignLabel=\{assignOnClick \? t\("unassign"\) : undefined\}/);
    expect(TABLE).toMatch(/hideUnassign=\{assignOnClick && assignCellIsEmpty\}/);
  });

  it("keeps editing locked for everything else", () => {
    expect(TABLE).toMatch(/const isLocked = !isEditing;/);
  });

  it("ShiftManager enables it for the prototype variants only", () => {
    expect(MANAGER).toMatch(/assignOnClick=\{!isCurrent\}/);
  });
});

describe("WeeklyRosterGrid", () => {
  it("is not gated by an editing lock, so assign-on-click needs no change there", () => {
    expect(WEEKLY).not.toMatch(/isLocked|isEditing/);
  });
});

describe("ContextMenu keyboard handler", () => {
  it("stands down while the assign popover is open (Enter/Esc belong to the picker)", () => {
    const menu = read("../ContextMenu.tsx");
    expect(menu).toMatch(/if \(state\.assignPopoverOpen\) return;\n\s+if \(e\.key === "Escape"\)/);
  });
});

describe("AssignWorkerPopover fitContent", () => {
  it("sizes to the longest name, clamped between 10rem and 16rem", () => {
    expect(POPOVER).toContain("fitContent");
    expect(POPOVER).toContain("clamp(10rem");
  });

  it("is enabled by AvailabilityTableView for assign-on-click", () => {
    expect(TABLE).toContain("fitContent={assignOnClick}");
  });
});
