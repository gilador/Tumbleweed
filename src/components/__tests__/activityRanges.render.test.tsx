/** The activity-range menu of the shift times popover: built-in ranges, the team's own, saving and deleting one. */
jest.mock("react-i18next", () => require("../qualifications/__fixtures__/mount").i18nMock);
jest.mock("recoil", () => require("../qualifications/__fixtures__/mount").recoilMock());
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("@/components/elements/dialog", () => ({
  ...require("../qualifications/__fixtures__/mount").dialogMock,
  DialogFooter: () => null,
}));

import type { SavedRange } from "../../models";
import { getAtom, locale, mount, setAtoms, textOf } from "../qualifications/__fixtures__/mount";
import { ROSTER, team } from "../qualifications/__fixtures__/team";
import { shiftState } from "../../stores/shiftStore";
import { ShiftInfoSettingsView } from "../ShiftInfoSettingsView";

const LUNCH: SavedRange = { id: "r-1", name: "Lunch service", start: "11:00", end: "15:30" };
const BRUNCH: SavedRange = { id: "r-2", name: "Brunch", start: "10:00", end: "14:00" };
const LATE: SavedRange = { id: "r-3", name: "Late bar", start: "20:00", end: "02:00" };
const BUILT_IN = ["9 עד 5", "בוקר", "צהריים", "ערב", "24H"];
const NEW = "+ טווח חדש…";
const NOT_SAVED = "לא שמור";

const showToast = jest.fn((_message: string, _label: string, _undo: () => void) => "toast-1");

/** The popover for a roster with these hours. */
function open(start: string, end: string, savedRanges: SavedRange[] = []) {
  setAtoms((set) => {
    const base = team();
    set(shiftState, {
      ...base,
      ...(savedRanges.length > 0 ? { savedRanges } : {}),
      rosters: base.rosters.map((r) => (r.id === ROSTER ? { ...r, startTime: start, endTime: end } : r)),
    });
  });
  showToast.mockClear();
  const ui = mount(
    <ShiftInfoSettingsView startHour="08:00" endHour="16:00" showToastWithAction={showToast} dismissToast={() => {}} />
  );
  const select = () => ui.get("activity-range-select");
  const options = () => ui.all((n) => n.type === "option");
  return {
    ui,
    /** What can be chosen in the open menu. */
    choices: () => options().filter((o) => !o.props.hidden).map(textOf),
    /** What the closed menu shows. */
    shown: () => options().filter((o) => o.props.value === select().props.value).map(textOf).join(),
    pick: (label: string) => ui.type(select(), options().find((o) => textOf(o) === label)!.props.value),
    save: (name: string) => {
      ui.type(ui.labelled("שם לטווח"), name);
      ui.fire(ui.get("new-range-form"), "onSubmit");
    },
    error: () => (ui.has("new-range-error") ? textOf(ui.get("new-range-error")).replace(/[\u2068\u2069]/g, "") : null),
  };
}
const hours = () => {
  const r = getAtom(shiftState).rosters.find((x) => x.id === ROSTER)!;
  return [r.startTime, r.endTime];
};
const saved = () => getAtom(shiftState).savedRanges;

describe("the menu", () => {
  it("built-in ranges, the team's in the order added, then the new-range entry; no Custom", () => {
    const { choices } = open("09:00", "17:00", [LUNCH, BRUNCH]);
    expect(choices()).toEqual([...BUILT_IN, "Lunch service", "Brunch", NEW]);
    expect("presetCustom" in locale("he") || "presetCustom" in locale("en")).toBe(false);
  });

  it("shows the range whose hours are in the time fields", () => {
    expect(open("09:00", "17:00", [LUNCH]).shown()).toBe("9 עד 5");
    expect(open("11:00", "15:30", [LUNCH]).shown()).toBe("Lunch service");
  });

  it("hours without a name: 'not saved', which is not a choice", () => {
    const { ui, shown, choices } = open("08:15", "18:00", [LUNCH]);
    expect(shown()).toBe(NOT_SAVED);
    expect(choices()).not.toContain(NOT_SAVED);
    expect(ui.all((n) => n.type === "option" && textOf(n) === NOT_SAVED)[0].props).toMatchObject({ hidden: true, disabled: true });
  });

  it("picking a saved range sets its hours", () => {
    const { pick, shown } = open("09:00", "17:00", [LUNCH]);
    pick("Lunch service");
    expect(hours()).toEqual(["11:00", "15:30"]);
    expect(shown()).toBe("Lunch service");
  });

  it("follows the hours however they are set (the assistant, another roster)", () => {
    const { ui, shown } = open("09:00", "17:00", [LUNCH]);
    // the time picker itself is on the page's body, so its result is given here
    const edit = (start: string) =>
      setAtoms((set) => {
        const s = getAtom(shiftState);
        set(shiftState, { ...s, rosters: s.rosters.map((r) => ({ ...r, startTime: start, endTime: "15:30" })) });
      });
    edit("10:45");
    ui.fire(ui.get("activity-range-select"), "onChange", { target: { value: "" } });
    expect(shown()).toBe(NOT_SAVED);
    edit("11:00");
    ui.fire(ui.get("activity-range-select"), "onChange", { target: { value: "" } });
    expect(shown()).toBe("Lunch service");
  });

  it("ignores damaged entries", () => {
    const { choices } = open("09:00", "17:00", [null, { ...LUNCH, start: "11" }, BRUNCH] as unknown as SavedRange[]);
    expect(choices()).toEqual([...BUILT_IN, "Brunch", NEW]);
  });

  it("at 100 the last entry is off and says so", () => {
    const full = Array.from({ length: 100 }, (_, i) => ({
      id: `r-${i}`,
      name: `Range ${i}`,
      start: `${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`,
      end: "23:45",
    }));
    const last = (ranges: SavedRange[]) => open("09:00", "17:00", ranges).ui.all((n) => n.type === "option").at(-1)!;
    expect([textOf(last(full)), last(full).props.disabled]).toEqual(["מקסימום 100 טווחים", true]);
    expect([textOf(last(full.slice(1))), last(full.slice(1)).props.disabled]).toEqual([NEW, false]);
  });
});

describe("saving a range", () => {
  it("the entry opens a naming row and changes neither the hours nor what the menu shows", () => {
    const { ui, pick, shown } = open("08:15", "18:00");
    expect(ui.has("new-range-form")).toBe(false);
    const before = getAtom(shiftState);
    pick(NEW);
    expect(ui.labelled("שם לטווח").props).toMatchObject({ autoFocus: true, placeholder: "שם לטווח" });
    expect(shown()).toBe(NOT_SAVED);
    expect(getAtom(shiftState)).toBe(before);
  });

  it("saves the hours under the name, closes the row and shows the new range", () => {
    const { ui, pick, save, shown, choices } = open("08:15", "18:00", [LUNCH]);
    pick(NEW);
    save(" Brunch ");
    expect(saved()).toEqual([LUNCH, { id: expect.any(String), name: "Brunch", start: "08:15", end: "18:00" }]);
    expect(ui.has("new-range-form")).toBe(false);
    expect(shown()).toBe("Brunch");
    expect(choices().slice(-3)).toEqual(["Lunch service", "Brunch", NEW]);
    expect(hours()).toEqual(["08:15", "18:00"]);
  });

  it("uses the hours in the fields at that moment", () => {
    const { pick, save } = open("08:15", "18:00", [LUNCH]);
    pick(NEW);
    pick("Lunch service");
    save("Brunch");
    expect(saved()).toEqual([LUNCH]);
    setAtoms((set) => {
      const s = getAtom(shiftState);
      set(shiftState, { ...s, rosters: s.rosters.map((r) => ({ ...r, startTime: "10:00", endTime: "14:00" })) });
    });
    save("Brunch");
    expect(saved()![1]).toMatchObject({ name: "Brunch", start: "10:00", end: "14:00" });
  });

  it("says why a name cannot be used, once per try", () => {
    const { ui, pick, save, error } = open("08:15", "18:00", [LUNCH]);
    pick(NEW);
    expect(error()).toBeNull();
    save("  ");
    expect(error()).toBe("צריך שם לטווח");
    save("lunch SERVICE");
    expect(error()).toBe("השם הזה כבר תפוס");
    save("בוקר");
    expect(error()).toBe("השם הזה כבר תפוס");
    ui.type(ui.labelled("שם לטווח"), "B");
    expect(error()).toBeNull();
    // too long: already while typing
    ui.type(ui.labelled("שם לטווח"), "B".repeat(25));
    expect(error()).toBe("עד 24 תווים");
    expect(saved()).toEqual([LUNCH]);
  });

  it.each([
    ["09:00", "17:00", "9 עד 5"],
    ["11:00", "15:30", "Lunch service"],
  ])("hours %s to %s already have a name", (start, end, name) => {
    const { pick, save, error } = open(start, end, [LUNCH]);
    pick(NEW);
    save("Brunch");
    expect(error()).toBe(`לשעות האלה כבר יש שם: ${name}`);
    expect(saved()).toEqual([LUNCH]);
  });

  it("Escape closes only the row; Cancel closes it too", () => {
    const { ui, pick } = open("08:15", "18:00");
    pick(NEW);
    const event = ui.key(ui.get("new-range-form"), "Escape");
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(ui.has("new-range-form")).toBe(false);
    pick(NEW);
    ui.click(ui.button("ביטול"));
    expect(ui.has("new-range-form")).toBe(false);
    expect(saved()).toBeUndefined();
  });
});

describe("deleting a range", () => {
  it("the button is there only when the menu shows a saved range", () => {
    expect(open("09:00", "17:00", [LUNCH]).ui.has("delete-range")).toBe(false);
    expect(open("08:15", "18:00", [LUNCH]).ui.has("delete-range")).toBe(false);
    const { ui } = open("11:00", "15:30", [LUNCH]);
    expect(ui.labelled("מחיקת הטווח Lunch service").props.title).toBe("מחיקת הטווח Lunch service");
  });

  it("removes it at once and keeps the hours; Undo puts it back at its place", () => {
    const { ui, shown, choices, pick } = open("10:00", "14:00", [LUNCH, BRUNCH, LATE]);
    ui.click(ui.get("delete-range"));
    expect(saved()).toEqual([LUNCH, LATE]);
    expect(hours()).toEqual(["10:00", "14:00"]);
    expect(shown()).toBe(NOT_SAVED);
    expect(showToast).toHaveBeenCalledTimes(1);
    const [message, label, undo] = showToast.mock.calls[0];
    expect(message.replace(/[\u2068\u2069]/g, "")).toBe("הטווח Brunch נמחק");
    expect(label).toBe("בטל");
    undo();
    expect(saved()).toEqual([LUNCH, BRUNCH, LATE]);
    pick(NEW); // (draws again)
    expect(shown()).toBe("Brunch");
    expect(choices()).toEqual([...BUILT_IN, "Lunch service", "Brunch", "Late bar", NEW]);
  });
});
