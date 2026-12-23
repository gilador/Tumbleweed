/** The people side of qualifications on desktop: the staff rows, the selected people's pane, the menu and the bulk bar. */
jest.mock("react-i18next", () => {
  const { heText, locale } = require("../qualifications/__fixtures__/mount");
  const menu = locale("he").contextMenu;
  const t = (key: string, options?: Record<string, unknown>) =>
    key.startsWith("contextMenu.") ? menu[key.slice("contextMenu.".length)] : heText(key, options);
  return { useTranslation: () => ({ t, i18n: { language: "he" } }) };
});
jest.mock("recoil", () => require("../qualifications/__fixtures__/mount").recoilMock());
jest.mock("@/components/elements/dialog", () => ({
  ...require("../qualifications/__fixtures__/mount").dialogMock,
  DialogDescription: "p",
  DialogFooter: "div",
}));
jest.mock("react-dom", () => ({
  ...jest.requireActual("react-dom"),
  createPortal: (node: unknown) => node,
}));
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../hooks/useIsMobile", () => ({ useIsMobile: () => false }));

import type { Constraint } from "../../models";
import { manageQualificationsOpenState } from "../../hooks/useManageQualificationsDialog";
import { trackEvent } from "../../lib/analytics";
import { contextMenuState } from "../../stores/contextMenuStore";
import { multiSelectState, selectedStaffIdState, type MultiSelectState } from "../../stores/selectionStore";
import { shiftState, type ShiftState } from "../../stores/shiftStore";
import { getAtom, locale, mount, setAtoms, textOf, type Node } from "../qualifications/__fixtures__/mount";
import { BARTENDER, DRIVER, FIRST_AID, LEAD, ROSTER, team } from "../qualifications/__fixtures__/team";
import { opensAbove, popoverPosition } from "../qualifications/PersonQualificationsPopover";
import { AvailabilityHeatmapCompact } from "../AvailabilityHeatmapCompact";
import { BulkSelectionBar } from "../BulkSelectionBar";
import { StaffSectionHeader } from "../StaffSectionHeader";
import { WorkerList } from "../WorkerList";
import { ContextMenuRoot } from "../schedule/ContextMenu";

type Ui = ReturnType<typeof mount>;
const byTestId = (ui: Ui, id: string) => ui.all((n) => n.props["data-testid"] === id);
const texts = (ui: Ui, id: string) => byTestId(ui, id).map(textOf);
const inside = (root: Node): Node[] => root.children.flatMap((c) => (typeof c === "string" ? [] : [c, ...inside(c)]));
const held = (userId: string) =>
  getAtom(shiftState).userShiftData.find((u) => u.user.id === userId)!.user.qualificationIds ?? [];

const HOURS = [
  { id: "h1", value: "08:00" },
  { id: "h2", value: "13:00" },
];

/** The team with a two-shift roster; everyone is unavailable for the bar (p2) at 08:00, and available elsewhere. */
function teamWithShifts(): ShiftState {
  const state = team();
  const roster = { ...state.rosters[0], hours: HOURS };
  const grid = (): Constraint[][] =>
    roster.posts.map((p) =>
      HOURS.map((h) => ({ postID: p.id, hourID: h.id, availability: !(p.id === "p2" && h.id === "h1") }))
    );
  return {
    ...state,
    rosters: [roster, state.rosters[1]],
    userShiftData: state.userShiftData.map((u) => ({ ...u, constraintsByRoster: { [ROSTER]: grid() } })),
  };
}

const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
beforeAll(() => Object.defineProperty(globalThis, "document", { value: { body: {} }, configurable: true }));
afterAll(() => {
  if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
  else delete (globalThis as { document?: unknown }).document;
});

function select(...ids: string[]) {
  setAtoms((set) => {
    set(shiftState, teamWithShifts());
    if (ids.length === 1) set(selectedStaffIdState, ids[0]);
    else set<MultiSelectState | null>(multiSelectState, { ids: new Set(ids), kind: "staff" });
  });
}

describe("staff rows", () => {
  const list = (compactRows: boolean) => {
    setAtoms((set) => set(shiftState, team()));
    const ui = mount(
      <WorkerList
        users={team().userShiftData.map((u) => u.user)}
        selectedUserId={null}
        onSelectUser={() => {}}
        onUpdateUserName={() => {}}
        checkedUserIds={[]}
        onCheckUser={() => {}}
        onUncheckUser={() => {}}
        inStaffMulti={false}
        renamePencil
        compactRows={compactRows}
      />
    );
    return (userId: string) => ui.all((n) => n.props["data-staff-id"] === userId)[0];
  };
  const find = (row: Node, id: string) => inside(row).filter((n) => n.props["data-testid"] === id);
  const nameBlock = (row: Node) =>
    inside(row).find((n) => n.children.some((c) => typeof c !== "string" && "data-staff-name" in c.props))!;

  it("tags under the name: two, then +N", () => {
    const row = list(false);
    expect(find(row("u1"), "qualification-tag").map(textOf)).toEqual(["נהג", "אחראי משמרת"]);
    expect(find(row("u1"), "qualification-tags-more")).toEqual([]);
    expect(find(row("u3"), "qualification-tag").map(textOf)).toEqual(["נהג", "ברמן"]);
    expect(textOf(find(row("u3"), "qualification-tags-more")[0])).toBe("+1");
    // the tags follow the name inside its block, on the side the name is on
    expect(nameBlock(row("u3")).children).toHaveLength(2);
    expect(nameBlock(row("u3")).props.dir).toBe("auto");
  });

  it("the 40px rows have only the +N marker, on the name's line", () => {
    const row = list(true);
    expect(find(row("u3"), "qualification-tag")).toEqual([]);
    expect(find(row("u3"), "qualification-tags-more")[0].props["aria-label"]).toBe("נהג, ברמן, עזרה ראשונה");
    expect(textOf(nameBlock(row("u3")))).toBe("אדם+3");
    expect(nameBlock(row("u3")).props.className).toContain("flex items-center");
  });

  it.each([false, true])("a row without qualifications is as before (compact: %s)", (compact) => {
    const block = nameBlock(list(compact)("u4"));
    expect(block.props.className).toBe("flex-1 min-w-0");
    expect(block.props.dir).toBeUndefined();
    expect(block.children).toHaveLength(1);
    expect((block.children[0] as Node).props.className).toBe(
      "block truncate px-2 py-0.5 rounded-md text-sm font-medium"
    );
    expect(textOf(block)).toBe("מאיה");
  });
});

describe("the pane of the selected people", () => {
  const onConstraintsChange = jest.fn();
  beforeEach(() => onConstraintsChange.mockClear());

  const pane = (...ids: string[]) => {
    select(...ids);
    return remount();
  };
  const remount = () => {
    const state = getAtom(shiftState);
    return mount(
      <AvailabilityHeatmapCompact
        posts={state.rosters[0].posts}
        hours={HOURS}
        userShiftData={state.userShiftData}
        onConstraintsChange={onConstraintsChange}
        onClose={() => {}}
      />
    );
  };
  const written = (userId: string) => {
    const call = onConstraintsChange.mock.calls.find(([id]) => id === userId);
    return (call![1] as Constraint[][]).map((row) => row.map((c) => c.availability));
  };

  it("the title is the person's name; then the two parts, qualifications first", () => {
    const ui = pane("u1");
    expect(texts(ui, "person-pane-title")).toEqual(["דנה"]);
    expect(ui.all((n) => n.type === "h4").map(textOf)).toEqual(["הסמכות", "זמינות"]);
    expect(texts(ui, "qualification-tag")).toEqual(["נהג", "אחראי משמרת"]);
    // the set-all buttons sit in the availability heading's row
    const headingRow = ui.all((n) => n.type === "div" && n.children.some((c) => typeof c !== "string" && textOf(c) === "זמינות"));
    expect(textOf(headingRow[0])).toBe("זמינותהכל זמיןהכל לא זמין");
  });

  it("a tag's x removes it; + add opens and closes the picker for this person", () => {
    const ui = pane("u1");
    ui.click(ui.labelled("הסרת הסמכה: נהג"));
    expect(held("u1")).toEqual([LEAD]);
    expect(ui.has("person-qualifications-popover")).toBe(false);
    ui.click(ui.get("person-qualification-add"));
    expect(ui.get("person-qualifications-popover").props.role).toBe("dialog");
    ui.click(ui.get(`qualification-option-${BARTENDER}`));
    expect(held("u1")).toEqual([LEAD, BARTENDER]);
    // "manage qualifications" opens a dialog, which would be under the popover
    ui.click(ui.button("ניהול הסמכות"));
    expect(ui.has("person-qualifications-popover")).toBe(false);
  });

  it("a person with no qualifications gets just the add button", () => {
    const ui = pane("u4");
    expect(textOf(ui.get("person-qualifications"))).toBe("הסמכותהוספה");
  });

  it("a post the person cannot fill is dimmed, says why, and has nothing to click", () => {
    const ui = pane("u1");
    const locked = ui.get("availability-post-locked");
    expect(locked.type).toBe("div");
    expect(textOf(locked)).toBe("ברדורש: ברמן");
    // the size and weight of the other names; only the colour differs
    expect(locked.props.className).toContain("text-sm font-medium text-foreground/70");
    expect(byTestId(ui, "availability-cell-locked")).toHaveLength(2);
    for (const node of [locked, ...inside(locked), ...byTestId(ui, "availability-cell-locked")]) {
      expect(node.type).not.toBe("button");
      expect(node.props.onClick).toBeUndefined();
    }
    expect(texts(ui, "availability-post-label")).toEqual(["משלוחים", "קופה"]);
    expect(byTestId(ui, "availability-cell")).toHaveLength(4);
  });

  it("the lock in a locked post's label has room on both sides and is never the part cut off", () => {
    const locked = pane("u1").get("availability-post-locked");
    const classes = (n: Node) => String(n.props.className).split(" ");
    const [name, needs] = locked.children.filter((c): c is Node => typeof c !== "string");
    // 8px after the name, 10px before the first cell (the grid's own 4px gap comes on top)
    expect(classes(locked)).toEqual(expect.arrayContaining(["gap-2", "pe-2.5", "ps-1"]));
    // the name can shrink, and the lock's group gives way before it but never below the 12px lock
    expect(classes(name)).toEqual(expect.arrayContaining(["min-w-0", "truncate"]));
    expect(classes(name)).not.toContain("flex-none");
    expect(classes(needs)).toEqual(expect.arrayContaining(["min-w-3", "shrink-[9999]"]));
  });

  it("a preferred qualification locks nothing", () => {
    const ui = pane("u2");
    expect(texts(ui, "availability-post-locked")).toEqual(["משלוחיםדורש: נהג"]);
    expect(texts(ui, "availability-post-label")).toEqual(["בר", "קופה"]);
  });

  it("the post is open as soon as the qualification is given, with its availability as it was", () => {
    const ui = pane("u1");
    ui.click(ui.get("person-qualification-add"));
    ui.click(ui.get(`qualification-option-${BARTENDER}`));
    const after = remount();
    expect(after.has("availability-post-locked")).toBe(false);
    const states = byTestId(after, "availability-cell").map((n) => n.props["data-available"]);
    expect(states).toEqual(["all", "all", "none", "all", "all", "all"]);
  });

  it("a click on a cell under a locked post writes that cell, and only it", () => {
    const ui = pane("u1");
    ui.click(ui.labelled("קופה, 08:00: זמין"));
    expect(written("u1")).toEqual([[true, true], [false, true], [false, true]]);
  });

  it("the set-all buttons and an hour's header leave a locked post's availability as it is", () => {
    const ui = pane("u1");
    // the open posts are uniform, so there is no custom pattern to ask about
    ui.click(ui.button("הכל לא זמין"));
    expect(written("u1")).toEqual([[false, false], [false, true], [false, false]]);
    onConstraintsChange.mockClear();
    // the open posts are all available at 08:00: the header turns them off, whatever the locked one holds
    ui.click(byTestId(ui, "availability-hour-header")[0]);
    expect(written("u1")).toEqual([[false, true], [false, true], [false, true]]);
  });

  it("when every post is locked there is nothing to set", () => {
    setAtoms((set) => {
      const state = teamWithShifts();
      state.rosters[0] = { ...state.rosters[0], posts: [state.rosters[0].posts[1]] };
      set(shiftState, state);
      set(selectedStaffIdState, "u4");
    });
    const ui = remount();
    expect(ui.button("הכל זמין").props.disabled).toBe(true);
    expect(byTestId(ui, "availability-hour-header").every((n) => n.props.disabled)).toBe(true);
  });

  it("several people: how many are selected, n/N on each tag, and a click gives it to all", () => {
    const ui = pane("u1", "u2");
    expect(texts(ui, "person-pane-title")).toEqual(["2 נבחרו"]);
    expect(texts(ui, "qualification-tag")).toEqual(["נהג1/2", "ברמן1/2", "אחראי משמרת1/2"]);
    ui.click(ui.button("נהג1/2"));
    expect([held("u1"), held("u2")].every((ids) => ids.includes(DRIVER))).toBe(true);
    expect(texts(ui, "qualification-tag")[0]).toBe("נהג2/2");
    ui.click(ui.get("person-qualification-add"));
    ui.click(ui.get(`qualification-option-${FIRST_AID}`));
    expect([held("u1"), held("u2")].every((ids) => ids.includes(FIRST_AID))).toBe(true);
  });

  it("several people: a post is locked only when none of them can fill it", () => {
    expect(pane("u1", "u2").has("availability-post-locked")).toBe(false);
    expect(texts(pane("u1", "u4"), "availability-post-locked")).toEqual(["ברדורש: ברמן"]);
  });

  it("the column label is bold and dark", () => {
    const label = inside(pane("u1").get("availability-grid"))[0];
    expect(textOf(label)).toBe("עמדה");
    expect(label.props.className).toContain("font-bold text-foreground");
  });
});

describe("the staff row's menu", () => {
  const menuOn = (targetId: string, selected: string[]) => {
    setAtoms((set) => {
      set(shiftState, team());
      if (selected.length > 0) set<MultiSelectState | null>(multiSelectState, { ids: new Set(selected), kind: "staff" });
      set(contextMenuState, { kind: "staff", targetId, anchorEl: null, x: 10, y: 10, assignPopoverOpen: false });
    });
    const ui = mount(<ContextMenuRoot handlers={{ onCopyName: () => {}, onDelete: () => {} }} />);
    ui.click(ui.button("הסמכות…"));
    return ui;
  };

  it("opens the picker in the menu's place, for that person", () => {
    const ui = menuOn("u4", []);
    expect(getAtom(contextMenuState)).toBeNull();
    ui.click(ui.get(`qualification-option-${DRIVER}`));
    expect(held("u4")).toEqual([DRIVER]);
  });

  it("on one of several checked people: for all of them; on another person: only for that one", () => {
    const both = menuOn("u4", ["u2", "u4"]);
    both.click(both.get(`qualification-option-${DRIVER}`));
    expect([held("u2").includes(DRIVER), held("u4").includes(DRIVER)]).toEqual([true, true]);
    const other = menuOn("u4", ["u1", "u2"]);
    other.click(other.get(`qualification-option-${DRIVER}`));
    expect([held("u2").includes(DRIVER), held("u4").includes(DRIVER)]).toEqual([false, true]);
  });
});

describe("the staff box's header", () => {
  it.each([0, 4])("with %i staff, a quiet button with the word on it opens the team's list", (staffCount) => {
    setAtoms((set) => set(shiftState, team()));
    const ui = mount(
      <StaffSectionHeader
        staffCount={staffCount}
        avgShifts={0}
        allUserIds={[]}
        onBulkDelete={() => {}}
        stacked
        compact
        hideSelectionBar
        sortMode="name-asc"
        onSortChange={() => {}}
        onClearAll={() => {}}
      />
    );
    // no staff number next to the title (nor anywhere else in this header)
    expect(ui.text()).not.toMatch(/\d/);
    const door = ui.get("staff-manage-qualifications");
    expect(door.props).toMatchObject({ "aria-label": "ניהול הסמכות", title: "ניהול הסמכות" });
    expect(textOf(door)).toBe("הסמכות");
    // the same look as its neighbours, apart from the room for the word
    const look = (className: string) => className.split(" ").filter((c) => !/^(w-7|px-2|gap-1|text-xs|font-medium|whitespace-nowrap)$/.test(c)).sort();
    expect(look(door.props.className)).toEqual(look(ui.get("staff-search-toggle").props.className));
    ui.click(door);
    expect(getAtom(manageQualificationsOpenState)).toBe(true);
    expect(trackEvent).toHaveBeenLastCalledWith("qualifications-manage-open", { source: "staff-header" });
  });
});

describe("the bulk bar", () => {
  const bar = (kind: "staff" | "posts", compact = true) => {
    setAtoms((set) => {
      set(shiftState, team());
      set(multiSelectState, { ids: new Set(kind === "staff" ? ["u2", "u4"] : ["p1", "p2"]), kind });
    });
    return mount(<BulkSelectionBar kind={kind} total={4} allIds={[]} onBulkDelete={() => {}} inline compact={compact} />);
  };

  it("opens the picker for everyone checked", () => {
    const ui = bar("staff");
    ui.click(ui.button("הסמכות…"));
    ui.click(ui.get(`qualification-option-${DRIVER}`));
    expect([held("u2").includes(DRIVER), held("u4").includes(DRIVER)]).toEqual([true, true]);
  });

  it("is not there for posts, nor in the phone's form of the bar", () => {
    expect(bar("posts").has("bulk-qualifications")).toBe(false);
    expect(bar("staff", false).text()).not.toContain("הסמכות");
  });
});

describe("where the popover goes", () => {
  const size = { width: 224, height: 200 };
  const viewport = { width: 1000, height: 600 };
  const button = { left: 500, right: 572, top: 100, bottom: 126 };

  it("under the button, from its start edge", () => {
    expect(popoverPosition(button, size, viewport, { alignRight: false, above: false })).toEqual({ left: 500, top: 130 });
    expect(popoverPosition(button, size, viewport, { alignRight: true, above: false })).toEqual({ left: 348, top: 130 });
  });

  it("above it at the bottom of the window, and never outside the window", () => {
    const low = { left: 10, right: 60, top: 560, bottom: 584 };
    expect(opensAbove(button, size.height, viewport.height)).toBe(false);
    expect(opensAbove(low, size.height, viewport.height)).toBe(true);
    expect(popoverPosition(low, size, viewport, { alignRight: true, above: true })).toEqual({ left: 4, top: 356 });
  });
});

it("both languages name the menu item", () => {
  expect(locale("he").contextMenu).toMatchObject({ qualifications: "הסמכות…" });
  expect(locale("en").contextMenu).toMatchObject({ qualifications: "Qualifications…" });
});
