/** Changing qualifications by clicking and typing: the picker, the requirements editor, the dialog. */
jest.mock("react-i18next", () => require("../__fixtures__/mount").i18nMock);
jest.mock("recoil", () => require("../__fixtures__/mount").recoilMock());
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("@/components/elements/dialog", () => require("../__fixtures__/mount").dialogMock);
jest.mock("@/components/ui/tooltip", () => require("../__fixtures__/mount").tooltipMock);

import { readFileSync } from "fs";
import { resolve } from "path";
import { getAtom, locale, mount, setAtoms, textOf } from "../__fixtures__/mount";
import { BARTENDER, DRIVER, FIRST_AID, LEAD, ROSTER, team } from "../__fixtures__/team";
import { trackEvent } from "../../../lib/analytics";
import { shiftState } from "../../../stores/shiftStore";
import { manageQualificationsOpenState } from "../../../hooks/useManageQualificationsDialog";
import { QualificationPicker } from "../QualificationPicker";
import { RequirementsEditor } from "../RequirementsEditor";
import { ManageQualificationsDialogHost } from "../ManageQualificationsDialog";

beforeEach(() => {
  (trackEvent as jest.Mock).mockClear();
  setAtoms((set) => set(shiftState, team()));
});

const held = (userId: string) =>
  getAtom(shiftState).userShiftData.find((u) => u.user.id === userId)!.user.qualificationIds ?? [];
const names = () => (getAtom(shiftState).qualifications ?? []).map((q) => q.name);
const requirements = (postId: string) => getAtom(shiftState).rosters[0].posts.find((p) => p.id === postId)!.requirements;

type Ui = ReturnType<typeof mount>;
const errorText = (ui: Ui) =>
  ui.has("qualification-name-error") ? textOf(ui.get("qualification-name-error")) : null;

describe("QualificationPicker", () => {
  const FILTER = "סינון הסמכות";
  const title = (ui: Ui) => ui.all((n) => n.type === "h3")[0];
  const options = (ui: Ui) => ui.all((n) => n.props.role === "checkbox").map((n) => [textOf(n), n.props["aria-checked"]]);
  const option = (ui: Ui, id: string) => ui.get(`qualification-option-${id}`);

  it("the title says whose qualifications these are", () => {
    const one = title(mount(<QualificationPicker userIds={["u1"]} />));
    expect([textOf(one), one.props.title]).toEqual(["הסמכות: דנה", "הסמכות: דנה"]);
    expect(textOf(title(mount(<QualificationPicker userIds={["u1", "u2", "u3"]} />)))).toBe("הסמכות לאנשי צוות: 3");
  });

  it("one person: what they hold first, ticked; a click toggles and the rows stay put", () => {
    const ui = mount(<QualificationPicker userIds={["u1"]} />);
    expect(options(ui)).toEqual([["נהג", true], ["אחראי משמרת", true], ["ברמן", false], ["עזרה ראשונה", false]]);
    ui.click(option(ui, DRIVER));
    ui.click(option(ui, FIRST_AID));
    expect(options(ui)).toEqual([["נהג", false], ["אחראי משמרת", true], ["ברמן", false], ["עזרה ראשונה", true]]);
    expect(held("u1")).toEqual([FIRST_AID, LEAD]);
  });

  it("several people: n/N; a click gives it to all, and takes it from all when all hold it", () => {
    const people = ["u1", "u2", "u3"];
    const ui = mount(<QualificationPicker userIds={people} />);
    expect(options(ui)[0]).toEqual(["נהג2/3", "mixed"]);
    ui.click(option(ui, DRIVER));
    expect(options(ui)[0]).toEqual(["נהג3/3", true]);
    expect(people.every((id) => held(id).includes(DRIVER))).toBe(true);
    ui.click(option(ui, DRIVER));
    expect(options(ui)[0]).toEqual(["נהג0/3", false]);
    expect(people.some((id) => held(id).includes(DRIVER))).toBe(false);
  });

  it("the field filters; a new name can be created and is given to everyone selected", () => {
    const ui = mount(<QualificationPicker userIds={["u2", "u4"]} />);
    ui.type(ui.labelled(FILTER), "אחר");
    expect(options(ui).map(([text]) => text)).toEqual(["אחראי משמרת0/2"]);
    ui.type(ui.labelled(FILTER), " מלצר ");
    expect(options(ui)).toEqual([]);
    expect(textOf(ui.get("qualification-create"))).toBe("יצירת הסמכה חדשה: ״מלצר״");
    ui.click(ui.get("qualification-create"));
    expect(names()).toEqual(["נהג", "ברמן", "אחראי משמרת", "עזרה ראשונה", "מלצר"]);
    expect(ui.labelled(FILTER).props.value).toBe("");
    expect(options(ui).slice(-1)).toEqual([["מלצר2/2", true]]);
  });

  it("offers to create only a name that no row matches, or says why it cannot be one", () => {
    const ui = mount(<QualificationPicker userIds={["u1"]} />);
    const typed = (value: string) => {
      ui.type(ui.labelled(FILTER), value);
      return [errorText(ui), ui.has("qualification-create")];
    };
    expect(typed("")).toEqual([null, false]);
    expect(typed("   ")).toEqual([null, false]);
    expect(typed("א".repeat(25))).toEqual(["עד 24 תווים", false]);
    expect(typed("ברמן")).toEqual([null, false]);
    // the existing one is right there to tick
    expect(options(ui)).toEqual([["ברמן", false]]);
    // a possible new name, but part of an existing one
    expect(typed("משמרת")).toEqual([null, false]);
    expect(typed("ברמנ")).toEqual([null, true]);
  });

  it("Enter: ticks the exact match, creates when nothing matches, otherwise changes nothing", () => {
    const ui = mount(<QualificationPicker userIds={["u4"]} />);
    const enter = (value: string) => {
      ui.type(ui.labelled(FILTER), value);
      ui.key(ui.labelled(FILTER), "Enter");
    };
    enter("נ");
    expect(held("u4")).toEqual([]);
    enter("נהג");
    expect(held("u4")).toEqual([DRIVER]);
    enter("טבח");
    expect(names()).toContain("טבח");
    expect(held("u4")).toHaveLength(2);
  });

  it("an unknown qualification they hold can only be taken away", () => {
    setAtoms((set) => {
      const state = team();
      state.userShiftData[3].user.qualificationIds = ["q-gone"];
      set(shiftState, state);
    });
    const ui = mount(<QualificationPicker userIds={["u4"]} />);
    expect(options(ui)[0]).toEqual(["הסמכה לא מזוהה", true]);
    ui.click(option(ui, "q-gone"));
    expect(held("u4")).toEqual([]);
    expect(options(ui)).toHaveLength(4);
  });

  it("'+ new qualification' adds to the team's list, gives it to everyone selected and closes the form", () => {
    const ui = mount(<QualificationPicker userIds={["u2", "u4"]} />);
    expect(ui.has("qualification-new-form")).toBe(false);
    ui.type(ui.labelled(FILTER), "נהג");
    ui.click(ui.button("הסמכה חדשה"));
    expect(textOf(ui.get("qualification-new-form"))).toContain("נשמרת ברשימת הצוות, לכל הסידורים");
    ui.type(ui.labelled("הסמכה חדשה"), "נהג");
    ui.fire(ui.get("qualification-new-form"), "onSubmit");
    expect(errorText(ui)).toBe("ההסמכה כבר קיימת");
    ui.type(ui.labelled("הסמכה חדשה"), "מלצר");
    ui.fire(ui.get("qualification-new-form"), "onSubmit");
    expect(names().slice(-1)).toEqual(["מלצר"]);
    expect(ui.has("qualification-new-form")).toBe(false);
    // the filter is cleared, so the new row shows
    expect(options(ui).slice(-1)).toEqual([["מלצר2/2", true]]);
  });

  it("Esc in the new name closes only the form", () => {
    const ui = mount(<QualificationPicker userIds={["u1"]} />);
    ui.click(ui.button("הסמכה חדשה"));
    expect(ui.key(ui.labelled("הסמכה חדשה"), "Escape").stopPropagation).toHaveBeenCalled();
    expect(ui.has("qualification-new-form")).toBe(false);
    expect(ui.has("qualification-new")).toBe(true);
  });

  it("a team without qualifications: no filter, and the form for the first one is open", () => {
    setAtoms((set) => {
      const { qualifications: _none, ...bare } = team();
      set(shiftState, { ...bare, userShiftData: [bare.userShiftData[3]] });
    });
    const ui = mount(<QualificationPicker userIds={["u4"]} />);
    const filters = () => ui.all((n) => n.props["aria-label"] === FILTER).length;
    expect(ui.text()).toContain("אין עדיין הסמכות בצוות");
    expect(filters()).toBe(0);
    ui.type(ui.labelled("הסמכה חדשה"), "מלצר");
    ui.fire(ui.get("qualification-new-form"), "onSubmit");
    expect(options(ui)).toEqual([["מלצר", true]]);
    expect(filters()).toBe(1);
    expect(ui.text()).not.toContain("אין עדיין הסמכות בצוות");
  });

  it("manage qualifications closes the container and opens the dialog", () => {
    const onClose = jest.fn();
    const ui = mount(<QualificationPicker userIds={["u1"]} onClose={onClose} />);
    ui.click(ui.button("ניהול הסמכות"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(getAtom(manageQualificationsOpenState)).toBe(true);
    expect(trackEvent).toHaveBeenCalledWith("qualifications-manage-open", { source: "picker" });
  });
});

describe("RequirementsEditor", () => {
  const rows = (ui: Ui) =>
    ui.all((n) => n.props.role === "radiogroup").map((g) => [
      g.props["aria-label"],
      ui.all((n) => n.type === "input" && n.props.type === "radio")
        .filter((r) => textOfGroup(g).includes(r))
        .find((r) => r.props.checked)!.props.value,
    ]);
  const textOfGroup = (group: { children: unknown[] }): unknown[] =>
    group.children.flatMap((c) => (typeof c === "string" ? [] : [c, ...textOfGroup(c as { children: unknown[] })]));
  const choose = (ui: Ui, id: string, value: string) => {
    const inRow = textOfGroup(ui.get(`requirement-row-${id}`));
    ui.fire(ui.all((n) => n.type === "input" && n.props.value === value && inRow.includes(n))[0], "onChange");
  };

  it("the title, what is set first (required, preferred), then the rest; and what the levels mean", () => {
    const ui = mount(<RequirementsEditor rosterId={ROSTER} postId="p1" />);
    expect(textOf(ui.all((n) => n.type === "h3")[0])).toBe("דרישות: משלוחים");
    expect(rows(ui)).toEqual([
      ["נהג", "required"],
      ["עזרה ראשונה", "preferred"],
      ["ברמן", "none"],
      ["אחראי משמרת", "none"],
    ]);
    expect(ui.text()).toContain("חובה: רק בעלי ההסמכה ישובצו");
  });

  it("changes a level at once; לא removes it; the rows stay put", () => {
    const ui = mount(<RequirementsEditor rosterId={ROSTER} postId="p1" />);
    choose(ui, DRIVER, "preferred");
    choose(ui, FIRST_AID, "none");
    choose(ui, LEAD, "required");
    expect(requirements("p1")).toEqual([
      { qualificationId: LEAD, level: "required" },
      { qualificationId: DRIVER, level: "preferred" },
    ]);
    expect(rows(ui).map(([name]) => name)).toEqual(["נהג", "עזרה ראשונה", "ברמן", "אחראי משמרת"]);
  });

  it("a new qualification in place: validated, then a row at לא", () => {
    const ui = mount(<RequirementsEditor rosterId={ROSTER} postId="p3" />);
    ui.click(ui.button("הסמכה חדשה"));
    ui.fire(ui.get("qualification-new-form"), "onSubmit");
    expect(errorText(ui)).toBe("צריך שם להסמכה");
    ui.type(ui.labelled("הסמכה חדשה"), "נהג");
    expect(errorText(ui)).toBeNull();
    ui.fire(ui.get("qualification-new-form"), "onSubmit");
    expect(errorText(ui)).toBe("ההסמכה כבר קיימת");
    ui.type(ui.labelled("הסמכה חדשה"), "מלצר");
    ui.fire(ui.get("qualification-new-form"), "onSubmit");
    expect(rows(ui).slice(-1)).toEqual([["מלצר", "none"]]);
    expect(ui.has("qualification-new-form")).toBe(false);
    expect(requirements("p3")).toBeUndefined();
  });

  it("Esc in the new name closes only the form", () => {
    const ui = mount(<RequirementsEditor rosterId={ROSTER} postId="p3" />);
    ui.click(ui.button("הסמכה חדשה"));
    const event = ui.key(ui.labelled("הסמכה חדשה"), "Escape");
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(ui.has("qualification-new-form")).toBe(false);
  });

  it("an unknown requirement still shows, and can be removed", () => {
    setAtoms((set) => {
      const state = team();
      state.rosters[0].posts[2].requirements = [{ qualificationId: "q-gone", level: "required" }];
      set(shiftState, state);
    });
    const ui = mount(<RequirementsEditor rosterId={ROSTER} postId="p3" />);
    expect(rows(ui)[0]).toEqual(["הסמכה לא מזוהה", "required"]);
    choose(ui, "q-gone", "none");
    expect(requirements("p3")).toBeUndefined();
    expect(rows(ui)).toHaveLength(4);
  });

  it("manage qualifications closes the container and opens the dialog; a post that is gone shows nothing", () => {
    const onClose = jest.fn();
    const ui = mount(<RequirementsEditor rosterId={ROSTER} postId="p1" onClose={onClose} />);
    ui.click(ui.button("ניהול הסמכות"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(getAtom(manageQualificationsOpenState)).toBe(true);
    expect(trackEvent).toHaveBeenCalledWith("qualifications-manage-open", { source: "requirements" });
    expect(mount(<RequirementsEditor rosterId={ROSTER} postId="gone" />).all(() => true)).toEqual([]);
  });
});

describe("ManageQualificationsDialog", () => {
  const openDialog = () => {
    setAtoms((set) => {
      set(shiftState, team());
      set(manageQualificationsOpenState, true);
    });
    return mount(<ManageQualificationsDialogHost />);
  };
  /** The dialog on one qualification's page, reached by pressing its row. */
  const openPage = (id: string, ui = openDialog()) => {
    ui.click(ui.get(`qualification-row-${id}`));
    return ui;
  };
  const isOnPage = (ui: Ui, id: string) => ui.has(`qualification-page-${id}`);
  const isOnList = (ui: Ui) => ui.has("qualification-new-form") && ui.has(`qualification-row-${DRIVER}`);

  it("closed until opened, and closes", () => {
    expect(mount(<ManageQualificationsDialogHost />).all(() => true)).toEqual([]);
    const ui = openDialog();
    expect(ui.has("manage-qualifications")).toBe(true);
    ui.click(ui.button("סגירה"));
    expect(ui.has("manage-qualifications")).toBe(false);
  });

  it("says it is one list for all rosters", () => {
    expect(openDialog().all((n) => n.type === "p").map(textOf)).toContain("רשימה אחת לכל הסידורים");
  });

  it("each row says where it is used", () => {
    const ui = openDialog();
    expect(textOf(ui.get(`qualification-row-${DRIVER}`))).toBe("נהגאנשי צוות: 2 · עמדות: 2");
    expect(textOf(ui.get(`qualification-row-${LEAD}`))).toBe("אחראי משמרתאנשי צוות: 1 · עמדות: 0");
  });

  it("a row is one button that opens the page; nothing is renamed or deleted from the list", () => {
    const ui = openDialog();
    expect(ui.get(`qualification-row-${DRIVER}`).type).toBe("button");
    expect(ui.all((n) => n.type === "ul")[0].children).toHaveLength(4);
    expect(ui.all((n) => n.type === "button" && /^(שינוי שם|מחיקת) /.test(n.props["aria-label"] ?? ""))).toEqual([]);
    openPage(DRIVER, ui);
    expect(isOnPage(ui, DRIVER)).toBe(true);
    expect(isOnList(ui)).toBe(false);
    expect(ui.all((n) => n.type === "h2").map(textOf)).toEqual(["נהג"]);
    const description = ui.all((n) => n.type === "p")[0];
    expect([textOf(description), description.props.title]).toEqual(["עמדות: 2", "חובה: 1 · עדיף: 1"]);
  });

  it("renames on the page: a bad name says why, a good one is saved", () => {
    const ui = openPage(BARTENDER);
    ui.click(ui.labelled("שינוי שם הסמכה: ברמן"));
    const field = () => ui.all((n) => n.type === "input" && n.props["aria-label"] === "שינוי שם הסמכה: ברמן")[0];
    const form = () => ui.all((n) => n.type === "form")[0];
    ui.type(field(), "נהג");
    ui.fire(form(), "onSubmit");
    expect(errorText(ui)).toBe("ההסמכה כבר קיימת");
    expect(names()[1]).toBe("ברמן");
    ui.type(field(), "ברמן ראשי");
    ui.fire(form(), "onSubmit");
    expect(names()[1]).toBe("ברמן ראשי");
    expect(ui.all((n) => n.type === "h2").map(textOf)).toEqual(["ברמן ראשי"]);
    // the pencil takes the focus back
    expect(ui.labelled("שינוי שם הסמכה: ברמן ראשי").props.autoFocus).toBe(true);
    ui.click(ui.button("סיום"));
    expect(textOf(ui.get(`qualification-row-${BARTENDER}`))).toContain("ברמן ראשי");
  });

  it("leaving the field saves a good name and drops a bad one", () => {
    const ui = openPage(BARTENDER);
    const leaveWith = (from: string, to: string) => {
      const label = `שינוי שם הסמכה: ${from}`;
      ui.click(ui.labelled(label));
      ui.type(ui.labelled(label), to);
      ui.fire(ui.labelled(label), "onBlur");
    };
    leaveWith("ברמן", " ");
    expect(names()[1]).toBe("ברמן");
    leaveWith("ברמן", "מוזג");
    expect(names()[1]).toBe("מוזג");
  });

  it("delete asks first, says what it removes, and can be cancelled; then it is back on the list", () => {
    const ui = openPage(BARTENDER);
    ui.click(ui.labelled("מחיקת הסמכה: ברמן"));
    expect(textOf(ui.get(`qualification-delete-${BARTENDER}`))).toContain(
      "למחוק את ״ברמן״? ההסמכה תוסר מאנשי צוות: 2 ומעמדות: 1"
    );
    ui.click(ui.button("ביטול"));
    expect(names()).toContain("ברמן");
    expect(isOnPage(ui, BARTENDER)).toBe(true);
    ui.click(ui.labelled("מחיקת הסמכה: ברמן"));
    ui.click(ui.get("qualification-delete-confirm"));
    expect(names()).toEqual(["נהג", "אחראי משמרת", "עזרה ראשונה"]);
    expect(JSON.stringify(getAtom(shiftState))).not.toContain(BARTENDER);
    expect(isOnList(ui)).toBe(true);
    expect(ui.has(`qualification-row-${BARTENDER}`)).toBe(false);
  });

  it("Esc leaves the question or the rename, then the page, and only then closes the dialog", () => {
    const ui = openPage(BARTENDER);
    const esc = () => ui.fire(ui.get("manage-qualifications"), "onEscapeKeyDown").preventDefault;
    ui.click(ui.labelled("מחיקת הסמכה: ברמן"));
    expect(esc()).toHaveBeenCalled();
    expect(ui.has(`qualification-delete-${BARTENDER}`)).toBe(false);
    ui.click(ui.labelled("שינוי שם הסמכה: ברמן"));
    ui.type(ui.labelled("שינוי שם הסמכה: ברמן"), "מוזג");
    expect(esc()).toHaveBeenCalled();
    expect(names()[1]).toBe("ברמן");
    expect(isOnPage(ui, BARTENDER)).toBe(true);
    expect(esc()).toHaveBeenCalled();
    expect(isOnList(ui)).toBe(true);
    expect(esc()).not.toHaveBeenCalled();
  });

  it("leaving the name field for the trash keeps the trash's question", () => {
    const ui = openPage(BARTENDER);
    ui.click(ui.labelled("שינוי שם הסמכה: ברמן"));
    const field = ui.all((n) => n.type === "input" && n.props["aria-label"] === "שינוי שם הסמכה: ברמן")[0];
    ui.click(ui.labelled("מחיקת הסמכה: ברמן"));
    ui.fire(field, "onBlur");
    expect(ui.has(`qualification-delete-${BARTENDER}`)).toBe(true);
  });

  it("'done' and the back button return to the list, whose row takes the focus back", () => {
    const ui = openDialog();
    const focused = () => ui.all((n) => n.props.autoFocus === true).map((n) => n.props["data-testid"]);
    expect(focused()).toEqual([]);
    openPage(LEAD, ui);
    expect(focused()).toEqual(["qualification-back"]); // not the search field: no keyboard on a phone
    ui.click(ui.button("סיום"));
    expect(isOnList(ui)).toBe(true);
    expect(focused()).toEqual([`qualification-row-${LEAD}`]);
    openPage(DRIVER, ui);
    ui.click(ui.labelled("חזרה לרשימת ההסמכות"));
    expect(isOnList(ui)).toBe(true);
    expect(focused()).toEqual([`qualification-row-${DRIVER}`]);
  });

  it("a page whose qualification is gone from the list gives way to the list", () => {
    const ui = openPage(BARTENDER);
    const now = getAtom(shiftState);
    setAtoms((set) => {
      set(shiftState, { ...now, qualifications: now.qualifications!.filter((q) => q.id !== BARTENDER) });
      set(manageQualificationsOpenState, true);
    });
    ui.type(ui.get("qualification-staff-search"), "ד");
    expect(isOnList(ui)).toBe(true);
  });

  describe("who holds it", () => {
    const staffRows = (ui: Ui) =>
      ui
        .all((n) => n.props.role === "checkbox")
        .map((n) => [n.props["data-testid"].replace("qualification-staff-", ""), n.props["aria-checked"]]);
    const search = (ui: Ui, text: string) => ui.type(ui.get("qualification-staff-search"), text);

    it("holders first and ticked, then the others, each by name", () => {
      const ui = openPage(BARTENDER);
      // by name: אדם (u3), בן (u2), דנה (u1), מאיה (u4)
      expect(staffRows(ui)).toEqual([["u3", true], ["u2", true], ["u1", false], ["u4", false]]);
      expect(textOf(ui.get("qualification-staff-u4"))).toContain("מאיה");
    });

    it("a tick gives it and a second one takes it away, at once, and the rows stay put", () => {
      const ui = openPage(BARTENDER);
      ui.click(ui.get("qualification-staff-u4"));
      expect(held("u4")).toEqual([BARTENDER]);
      ui.click(ui.get("qualification-staff-u2"));
      expect(held("u2")).toEqual([]);
      expect(held("u3").slice().sort()).toEqual([DRIVER, BARTENDER, FIRST_AID].sort());
      expect(staffRows(ui)).toEqual([["u3", true], ["u2", false], ["u1", false], ["u4", true]]);
      ui.click(ui.get("qualification-staff-u4"));
      expect(held("u4")).toEqual([]);
      ui.click(ui.get("qualification-staff-u1"));
      ui.click(ui.button("סיום"));
      expect(textOf(ui.get(`qualification-row-${BARTENDER}`))).toBe("ברמןאנשי צוות: 2 · עמדות: 1");
      // the next visit takes the order anew
      expect(staffRows(openPage(BARTENDER, ui))).toEqual([["u3", true], ["u1", true], ["u2", false], ["u4", false]]);
    });

    it("the search narrows the list, and says when nobody matches", () => {
      const ui = openPage(BARTENDER);
      search(ui, " מא ");
      expect(staffRows(ui)).toEqual([["u4", false]]);
      search(ui, "זזז");
      expect(staffRows(ui)).toEqual([]);
      expect(textOf(ui.get("qualification-staff-none"))).toBe("לא נמצאו אנשי צוות");
      search(ui, "");
      expect(staffRows(ui)).toHaveLength(4);
    });

    it("no staff: says so, with no search", () => {
      setAtoms((set) => {
        set(shiftState, { ...team(), userShiftData: [] });
        set(manageQualificationsOpenState, true);
      });
      const ui = openPage(BARTENDER, mount(<ManageQualificationsDialogHost />));
      expect(ui.text()).toContain("אין צוות עדיין");
      expect(ui.has("qualification-staff-search")).toBe(false);
    });
  });

  it("adds to the list", () => {
    const ui = openDialog();
    ui.type(ui.labelled("הסמכה חדשה"), "מלצר");
    ui.fire(ui.get("qualification-new-form"), "onSubmit");
    expect(names().slice(-1)).toEqual(["מלצר"]);
    expect(ui.labelled("הסמכה חדשה").props.value).toBe("");
  });

  const add = (ui: Ui, name: string) => {
    ui.type(ui.labelled("הסמכה חדשה"), name);
    ui.fire(ui.get("qualification-new-form"), "onSubmit");
  };
  const openEmpty = () => {
    setAtoms((set) => {
      set(shiftState, { ...team(), qualifications: [] });
      set(manageQualificationsOpenState, true);
    });
    return mount(<ManageQualificationsDialogHost />);
  };
  /** The test ids of the form, the list's place and the close button, in DOM order. */
  const order = (ui: Ui) =>
    ui
      .all((n) => n.type === "form" || n.type === "ul" || n.type === "button" || !!n.props["data-testid"])
      .map((n) => (n.type === "ul" ? "list" : textOf(n) === "סגירה" ? "close" : n.props["data-testid"]))
      .filter((id) => ["qualification-new-form", "list", "qualifications-empty", "close"].includes(id));

  it("the field comes before the list, so the list grows below it", () => {
    expect(order(openDialog())).toEqual(["qualification-new-form", "list", "close"]);
    expect(order(openEmpty())).toEqual(["qualification-new-form", "qualifications-empty", "close"]);
  });

  it("an empty list says what to do, until the first one is added", () => {
    const ui = openEmpty();
    expect(textOf(ui.get("qualifications-empty"))).toBe(
      "אין עדיין הסמכות" + "כתבו שם למעלה, למשל ״ברמן״ או ״נהג״. אחר כך נותנים אותה לאנשי צוות ודורשים אותה בעמדות"
    );
    add(ui, "מלצר");
    expect(ui.has("qualifications-empty")).toBe(false);
    expect(ui.all((n) => n.type === "li").map(textOf)).toEqual(["מלצראנשי צוות: 0 · עמדות: 0"]);
  });

  it("scrolls the added row into view, and only it", () => {
    const ui = openDialog();
    const revealed = () => ui.all((n) => n.type === "li" && !!n.ref);
    expect(isOnList(ui)).toBe(true);
    expect(revealed()).toEqual([]);
    add(ui, "מלצר");
    expect(revealed().map(textOf)).toEqual(["מלצראנשי צוות: 0 · עמדות: 0"]);
    const scrollIntoView = jest.fn();
    (revealed()[0].ref as (el: unknown) => void)({ scrollIntoView });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  describe("focus on opening", () => {
    /** What the dialog focuses, given the first row's button (if any) in it. */
    const open = (ui: Ui, rowButton: object | null) => {
      const content = { focus: jest.fn(), querySelector: () => rowButton };
      const event = ui.fire(ui.get("manage-qualifications"), "onOpenAutoFocus", { currentTarget: content });
      return { content, prevented: event.preventDefault };
    };
    const onPhone = () => {
      (global as { window?: unknown }).window = { matchMedia: () => ({ matches: true }) };
    };
    afterEach(() => {
      delete (global as { window?: unknown }).window;
    });

    it("the first row's button, not the field above it", () => {
      const button = { focus: jest.fn() };
      expect(open(openDialog(), button).prevented).toHaveBeenCalled();
      expect(button.focus).toHaveBeenCalled();
    });

    it("desktop with no rows: left to the dialog, which starts in the field", () => {
      expect(open(openEmpty(), null).prevented).not.toHaveBeenCalled();
    });

    it("phone with no rows: the dialog itself, so no keyboard comes up", () => {
      onPhone();
      const { content, prevented } = open(openEmpty(), null);
      expect(prevented).toHaveBeenCalled();
      expect(content.focus).toHaveBeenCalled();
    });
  });

  it("the host is mounted once, with the dialogs desktop and phone share", () => {
    const app = readFileSync(resolve(__dirname, "../../../App.tsx"), "utf8");
    expect(app.match(/<ManageQualificationsDialogHost \/>/g)).toHaveLength(1);
    const shared = app.slice(app.indexOf("const dialogs = ("), app.indexOf("const footer"));
    expect(shared).toContain("<ManageQualificationsDialogHost />");
    expect(app.match(/\{dialogs\}/g)).toHaveLength(2);
  });
});

describe("texts", () => {
  it("both languages have the same keys", () => {
    const keys = (o: object, at = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? keys(v, `${at}${k}.`) : [at + k]));
    expect(keys(locale("he")).sort()).toEqual(keys(locale("en")).sort());
  });
});
