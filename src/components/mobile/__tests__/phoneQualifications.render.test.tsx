/** Qualifications on the phone: the staff rows, the person's screen, the posts and the two bottom sheets. */
jest.mock("react-i18next", () => {
  const { heText } = require("../../qualifications/__fixtures__/mount");
  return { useTranslation: () => ({ t: heText, i18n: { language: "he" } }) };
});
jest.mock("recoil", () => require("../../qualifications/__fixtures__/mount").recoilMock());
jest.mock("@/components/elements/dialog", () => ({
  ...require("../../qualifications/__fixtures__/mount").dialogMock,
  DialogDescription: "p",
  DialogFooter: "div",
}));
jest.mock("@/components/ui/tooltip", () => require("../../qualifications/__fixtures__/mount").tooltipMock);
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../../hooks/useIsMobile", () => ({ useIsMobile: () => true }));
jest.mock("../../../hooks/useBackToClose", () => ({ useBackToClose: jest.fn() }));

import type { Constraint } from "../../../models";
import { useBackToClose } from "../../../hooks/useBackToClose";
import { trackEvent } from "../../../lib/analytics";
import { manageQualificationsOpenState } from "../../../hooks/useManageQualificationsDialog";
import { shiftState, type ShiftState } from "../../../stores/shiftStore";
import { getAtom, mount, setAtoms, textOf, type Node } from "../../qualifications/__fixtures__/mount";
import { BARTENDER, DRIVER, FIRST_AID, LEAD, ROSTER, team } from "../../qualifications/__fixtures__/team";
import { ManageQualificationsDialogHost } from "../../qualifications/ManageQualificationsDialog";
import { SettingsTab } from "../SettingsTab";
import { StaffAvailability } from "../StaffAvailability";
import { StaffTab } from "../StaffTab";

type Ui = ReturnType<typeof mount>;
const byTestId = (ui: Ui, id: string) => ui.all((n) => n.props["data-testid"] === id);
const texts = (ui: Ui, id: string) => byTestId(ui, id).map(textOf);
const inside = (root: Node): Node[] => root.children.flatMap((c) => (typeof c === "string" ? [] : [c, ...inside(c)]));
const held = (userId: string) =>
  getAtom(shiftState).userShiftData.find((u) => u.user.id === userId)!.user.qualificationIds ?? [];
const requirementsOf = (postId: string) =>
  getAtom(shiftState)
    .rosters.find((r) => r.id === ROSTER)!
    .posts.find((p) => p.id === postId)!.requirements;
const none = () => {};

/** What the phone's back button would run now: the close of the overlay opened last. */
const pressBack = () => {
  const open = (useBackToClose as jest.Mock).mock.calls.filter(([isOpen]) => isOpen);
  open[open.length - 1][1]();
};
beforeEach(() => (useBackToClose as jest.Mock).mockClear());

describe("staff tab", () => {
  const row = (userId: string) => {
    setAtoms((set) => set(shiftState, team()));
    const ui = mount(
      <StaffTab
        userShiftData={team().userShiftData}
        assignments={[]}
        onSelectUser={none}
        onAddUser={none}
        onUpdateUserName={none}
      />
    );
    return ui.all((n) => n.props["data-staff-row-id"] === userId)[0];
  };
  const nameOf = (userId: string) => (row(userId).children[0] as Node).children[0] as Node;

  it("tags under the name: the first two, then +N", () => {
    expect(textOf(nameOf("u1"))).toBe("דנהנהגאחראי משמרת");
    expect(textOf(nameOf("u3"))).toBe("אדםנהגברמן+1");
    expect(nameOf("u3").props.className).toContain("flex-col");
  });

  it.each([0, 4])("with %i staff, the header's button opens the team's list", (count) => {
    setAtoms((set) => set(shiftState, team()));
    const ui = mount(
      <StaffTab
        userShiftData={team().userShiftData.slice(0, count)}
        assignments={[]}
        onSelectUser={none}
        onAddUser={none}
        onUpdateUserName={none}
      />
    );
    expect(ui.has("staff-sort")).toBe(count > 0);
    const door = ui.get("staff-manage-qualifications");
    expect(door.props).toMatchObject({ "aria-label": "ניהול הסמכות", title: "ניהול הסמכות" });
    expect(door.props.className).toContain("min-h-[44px] min-w-[44px]");
    ui.click(door);
    expect(getAtom(manageQualificationsOpenState)).toBe(true);
    expect(trackEvent).toHaveBeenLastCalledWith("qualifications-manage-open", { source: "staff-header" });
  });

  it("a row without qualifications is exactly as before", () => {
    const name = nameOf("u4");
    expect(name).toMatchObject({ type: "span", props: { className: "text-sm font-medium" }, children: ["מאיה"] });
    expect((row("u4").children[0] as Node).props.className).toBe(
      "flex-1 flex items-center justify-between px-4 py-2 min-h-[52px] text-start"
    );
  });
});

const HOURS = [
  { id: "h1", value: "08:00" },
  { id: "h2", value: "13:00" },
];

/** The team with a two-shift roster; everyone is unavailable for the bar (p2) at 08:00, and available elsewhere. */
function teamWithShifts(hours = HOURS, scheduleMode?: "7d"): ShiftState {
  const state = team();
  const roster = { ...state.rosters[0], hours, endTime: "18:00", ...(scheduleMode ? { scheduleMode } : {}) };
  const grid = (): Constraint[][] =>
    roster.posts.map((p) =>
      hours.map((h) => ({ postID: p.id, hourID: h.id, availability: !(p.id === "p2" && h.id === "h1") }))
    );
  return {
    ...state,
    rosters: [roster, state.rosters[1]],
    userShiftData: state.userShiftData.map((u) => ({
      ...u,
      constraints: grid(),
      constraintsByRoster: { [ROSTER]: grid() },
    })),
  };
}

describe("the person's screen", () => {
  const onUpdate = jest.fn();
  beforeEach(() => onUpdate.mockClear());

  const remount = (userId: string) => {
    const state = getAtom(shiftState);
    return mount(
      <StaffAvailability
        userId={userId}
        userShiftData={state.userShiftData}
        posts={state.rosters[0].posts}
        hours={state.rosters[0].hours}
        onBack={none}
        onUpdateConstraints={onUpdate}
      />
    );
  };
  const screen = (userId: string, state = teamWithShifts()) => {
    setAtoms((set) => set(shiftState, state));
    return remount(userId);
  };
  const written = () => {
    expect(onUpdate).toHaveBeenCalledTimes(1);
    return (onUpdate.mock.calls[0][1] as Constraint[][]).map((r) => r.map((c) => c.availability));
  };
  /** The button that starts with this text: a post's heading, or one of its shift rows. */
  const buttons = (ui: Ui, text: string) => ui.all((n) => n.type === "button" && textOf(n).startsWith(text));

  it("the title is the person's name; then the two parts, qualifications first", () => {
    const ui = screen("u1");
    expect(ui.all((n) => n.type === "h1").map(textOf)).toEqual(["דנה"]);
    expect(ui.all((n) => n.type === "h2").map(textOf)).toEqual(["הסמכות", "זמינות"]);
    expect(texts(ui, "qualification-tag")).toEqual(["נהג", "אחראי משמרת"]);
  });

  it("no qualifications: one line, the heading beside the add button", () => {
    const part = screen("u4").get("person-qualifications");
    expect(textOf(part)).toBe("הסמכותהוספה");
    expect((part.children[0] as Node).props.className).not.toContain("w-full");
    const some = screen("u1").get("person-qualifications");
    expect((some.children[0] as Node).props.className).toContain("w-full");
  });

  it("a tag's x removes it", () => {
    const ui = screen("u1");
    ui.click(ui.labelled("הסרת הסמכה: נהג"));
    expect(held("u1")).toEqual([LEAD]);
  });

  it("+ add opens a bottom sheet with the picker, which edits this person", () => {
    const ui = screen("u1");
    ui.click(ui.get("person-qualification-add"));
    expect(ui.get("bottom-sheet").props).toMatchObject({ role: "dialog", "aria-label": "הסמכות" });
    // one title: the picker's own
    expect(ui.all((n) => n.type === "h3").map(textOf)).toEqual(["הסמכות: דנה"]);
    expect(ui.has("person-qualifications-popover")).toBe(false);
    const option = ui.get(`qualification-option-${BARTENDER}`);
    expect(option.props.className).toContain("min-h-[44px]");
    ui.click(option);
    expect(held("u1")).toContain(BARTENDER);
    expect(ui.has("bottom-sheet")).toBe(true);
  });

  it("the sheet closes by its button, a tap outside, Esc and the back button", () => {
    const ui = screen("u1");
    const add = () => ui.click(ui.get("person-qualification-add"));
    add();
    ui.click(ui.get("bottom-sheet-close"));
    expect(ui.has("bottom-sheet")).toBe(false);
    add();
    ui.click(ui.get("bottom-sheet-backdrop"));
    expect(ui.has("bottom-sheet")).toBe(false);
    add();
    ui.key(ui.get("bottom-sheet"), "Escape");
    expect(ui.has("bottom-sheet")).toBe(false);
    add();
    pressBack();
    ui.click(ui.labelled("הסרת הסמכה: נהג")); // any event draws again
    expect(ui.has("bottom-sheet")).toBe(false);
  });

  it("'manage qualifications' closes the sheet and opens the dialog", () => {
    const ui = screen("u1");
    ui.click(ui.get("person-qualification-add"));
    ui.click(ui.button("ניהול הסמכות"));
    expect(ui.has("bottom-sheet")).toBe(false);
    expect(getAtom(manageQualificationsOpenState)).toBe(true);
  });

  it("the card of a post the person cannot fill says why and has nothing to press", () => {
    const ui = screen("u1");
    const card = ui.get("availability-post-locked");
    expect(textOf(card)).toBe("ברדורש: ברמן08:00 ← 13:0013:00 ← 18:00");
    expect(byTestId(ui, "availability-slot-locked")).toHaveLength(2);
    for (const node of [card, ...inside(card)]) {
      expect(node.type).not.toBe("button");
      expect(node.props.onClick).toBeUndefined();
    }
  });

  it("the cards keep the posts' order, and a preferred qualification locks nothing", () => {
    const names = (ui: Ui) => ui.all((n) => /^rounded-lg border/.test(n.props.className ?? "")).map((n) => textOf(n.children[0]));
    expect(names(screen("u1"))).toEqual(["משלוחים2/2 ✓", "ברדורש: ברמן", "קופה2/2 ✓"]);
    // בן has no first aid, which משלוחים only prefers; it is the missing נהג that locks it
    expect(names(screen("u2"))).toEqual(["משלוחיםדורש: נהג", "בר1/2", "קופה2/2 ✓"]);
  });

  it("a row or a heading under a locked card writes its own post, and only it", () => {
    const ui = screen("u1");
    ui.click(buttons(ui, "08:00")[1]); // קופה
    expect(written()).toEqual([[true, true], [false, true], [false, true]]);
    onUpdate.mockClear();
    ui.click(buttons(ui, "קופה")[0]);
    expect(written()).toEqual([[true, true], [false, true], [false, false]]);
  });

  it.each(["הכל לא זמין", "סופ\"ש בלבד"])("'%s' leaves a locked post's availability as it is", (action) => {
    const ui = screen("u1");
    // the open posts are uniform, so there is no custom pattern to ask about
    ui.click(ui.button(action));
    expect(written()).toEqual([[false, false], [false, true], [false, false]]);
  });

  it("copying a day leaves a locked post's availability as it is", () => {
    const week = Array.from({ length: 14 }, (_, i) => ({ id: `h${i + 1}`, value: i % 2 ? "13:00" : "08:00" }));
    const state = teamWithShifts(week, "7d");
    for (const u of state.userShiftData) {
      u.constraintsByRoster![ROSTER][0][0].availability = false; // משלוחים, first day
    }
    const ui = screen("u1", state);
    ui.click(ui.button("העתק לכל הימים"));
    const [deliveries, bar] = written();
    expect(deliveries).toEqual(Array.from({ length: 14 }, (_, i) => i % 2 === 1));
    expect(bar).toEqual(Array.from({ length: 14 }, (_, i) => i !== 0));
  });

  it("the card opens as soon as the qualification is given, with its availability as it was", () => {
    const ui = screen("u1");
    ui.click(ui.get("person-qualification-add"));
    ui.click(ui.get(`qualification-option-${BARTENDER}`));
    const after = remount("u1");
    expect(after.has("availability-post-locked")).toBe(false);
    expect(textOf(buttons(after, "בר")[0])).toBe("בר1/2");
  });

  it("when every post is locked there is nothing to set", () => {
    const state = teamWithShifts();
    state.rosters[0] = { ...state.rosters[0], posts: [state.rosters[0].posts[1]] };
    const ui = screen("u4", state);
    for (const action of ["הכל זמין", "הכל לא זמין", "ימי חול בלבד", "סופ\"ש בלבד"]) {
      expect(ui.button(action).props.disabled).toBe(true);
    }
    expect(screen("u4").button("הכל זמין").props.disabled).toBe(false);
  });
});

describe("posts tab", () => {
  const tab = () => {
    setAtoms((set) => set(shiftState, team()));
    return remount();
  };
  const remount = () =>
    mount(
      <SettingsTab
        posts={getAtom(shiftState).rosters[0].posts}
        onAddPost={none}
        onRemovePost={none}
        onEditPost={none}
        editingPostId={null}
        setEditingPostId={none}
        editingPostName=""
        setEditingPostName={none}
        savePostEdit={none}
      />
    );

  it("under each name: its requirements with the level in words, required first, or '+ requirements'", () => {
    const ui = tab();
    expect(textOf(ui.get("post-requirements-p1"))).toBe("משלוחיםנהג· חובהעזרה ראשונה· עדיף");
    expect(textOf(ui.get("post-requirements-p2"))).toBe("ברברמן· חובה");
    expect(textOf(ui.get("post-requirements-p3"))).toBe("קופהדרישות");
    expect(ui.get("post-requirements-p3").props.className).toContain("min-h-[48px]");
  });

  it("a tap opens the sheet; the switch changes the post at once", () => {
    const ui = tab();
    ui.click(ui.get("post-requirements-p3"));
    expect(ui.get("bottom-sheet").props["aria-label"]).toBe("דרישות: קופה");
    const row = ui.get(`requirement-row-${FIRST_AID}`);
    ui.fire(inside(row).find((n) => n.props.type === "radio" && n.props.value === "required")!, "onChange");
    expect(requirementsOf("p3")).toEqual([{ qualificationId: FIRST_AID, level: "required" }]);
    ui.click(ui.get("bottom-sheet-close"));
    expect(ui.has("bottom-sheet")).toBe(false);
    expect(textOf(remount().get("post-requirements-p3"))).toBe("קופהעזרה ראשונה· חובה");
  });

  it("the back button closes the sheet, and 'manage qualifications' replaces it with the dialog", () => {
    const ui = tab();
    ui.click(ui.get("post-requirements-p1"));
    pressBack();
    ui.click(ui.get("posts-add-fab")); // any event draws again
    expect(ui.has("bottom-sheet")).toBe(false);
    ui.click(ui.get("post-requirements-p1"));
    expect(ui.has(`requirement-row-${DRIVER}`)).toBe(true);
    ui.click(ui.button("ניהול הסמכות"));
    expect(ui.has("bottom-sheet")).toBe(false);
    expect(getAtom(manageQualificationsOpenState)).toBe(true);
  });
});

describe("the team's list", () => {
  it("back goes from a qualification's page to the list, and from the list out of the dialog", () => {
    setAtoms((set) => {
      set(shiftState, team());
      set(manageQualificationsOpenState, true);
    });
    const ui = mount(<ManageQualificationsDialogHost />);
    const openNow = () => (useBackToClose as jest.Mock).mock.calls.slice(-2).map(([isOpen]) => isOpen);
    expect(openNow()).toEqual([true, false]);
    ui.click(ui.get(`qualification-row-${DRIVER}`));
    expect(openNow()).toEqual([true, true]);
    const { mock } = useBackToClose as jest.Mock;
    const search = ui.get("qualification-staff-search");
    mock.calls[mock.calls.length - 1][1]();
    ui.type(search, ""); // renders again
    expect(ui.has(`qualification-row-${DRIVER}`)).toBe(true);
    expect(openNow()).toEqual([true, false]);
    expect(getAtom(manageQualificationsOpenState)).toBe(true);
    mock.calls[mock.calls.length - 2][1]();
    expect(getAtom(manageQualificationsOpenState)).toBe(false);
  });
});
