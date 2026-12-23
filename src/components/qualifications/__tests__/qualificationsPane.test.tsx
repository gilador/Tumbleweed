/** The qualifications pane on the main screen, and where "manage qualifications" leads. */
jest.mock("react-i18next", () => require("../__fixtures__/mount").i18nMock);
jest.mock("recoil", () => require("../__fixtures__/mount").recoilMock());
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("@/components/elements/dialog", () => require("../__fixtures__/mount").dialogMock);
jest.mock("@/components/ui/tooltip", () => require("../__fixtures__/mount").tooltipMock);
jest.mock("../../layout/AssistantResizeHandle", () => ({ AssistantResizeHandle: () => null }));

import { readFileSync } from "fs";
import { resolve } from "path";
import { getAtom, mount, setAtoms, textOf } from "../__fixtures__/mount";
import { BARTENDER, DRIVER, LEAD, team } from "../__fixtures__/team";
import { trackEvent } from "../../../lib/analytics";
import {
  manageQualificationsOpenState,
  qualificationsPaneFocusState,
  qualificationsPaneOpenState,
  qualificationsPaneReadyState,
  useManageQualificationsDialog,
} from "../../../hooks/useManageQualificationsDialog";
import { shiftState } from "../../../stores/shiftStore";
import { VariantLayout } from "../../layout/VariantLayout";
import { QUALIFICATIONS_PANE_KEY } from "../../layout/qualificationsPane";
import { ManageQualificationsDialogHost } from "../ManageQualificationsDialog";
import { QualificationsPane } from "../QualificationsPane";

const store = new Map<string, string>();
beforeAll(() => {
  Object.defineProperty(globalThis, "localStorage", {
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    configurable: true,
  });
  // reduced motion (nothing slides, so one render shows the result), and not a phone
  (globalThis as { window?: unknown }).window = {
    matchMedia: (query: string) => ({ matches: query.includes("reduced-motion") }),
  };
});
afterAll(() => {
  delete (globalThis as { window?: unknown }).window;
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
const start = (more: { open?: boolean; ready?: boolean; empty?: boolean } = {}) => {
  store.clear();
  (trackEvent as jest.Mock).mockClear();
  setAtoms((set) => {
    set(shiftState, more.empty ? { ...team(), qualifications: [] } : team());
    set(qualificationsPaneOpenState, more.open ?? true);
    set(qualificationsPaneReadyState, more.ready ?? false);
  });
};
beforeEach(() => start());

type Ui = ReturnType<typeof mount>;
const PANE = "qualifications-pane";
const COLLAPSE = "qualifications-pane-collapse";
const STRIP = "qualifications-strip";
const pane = (fits: boolean | null = true) => mount(<QualificationsPane fits={fits} hidden={false} />);
const buttons = (ui: Ui) => ui.all((n) => n.type === "button");
const width = (ui: Ui) => ui.get(PANE).props.style.width;

describe("open", () => {
  it("a named region with a collapse button, the field and the list", () => {
    const ui = pane();
    expect(ui.get(PANE).props).toMatchObject({ role: "region", "aria-label": "הסמכות" });
    expect(ui.get(COLLAPSE).props).toMatchObject({
      "aria-expanded": true,
      "aria-label": "כיווץ ההסמכות",
      title: "כיווץ ההסמכות",
    });
    // index.css fills `button.border.rounded-control` in the current layouts; this one stays quiet
    expect(ui.get(COLLAPSE).props.className.split(" ")).not.toContain("border");
    expect(ui.has(STRIP)).toBe(false);
    expect(ui.all((n) => n.type === "h2").map(textOf)).toEqual(["הסמכות"]);
    expect(ui.has("qualification-new-form")).toBe(true);
    expect(width(ui)).toBe(252);
  });

  it("not the dialog's title, hint or close button", () => {
    const ui = pane();
    expect(ui.text()).not.toContain("ניהול הסמכות");
    expect(ui.text()).not.toContain("רשימה אחת לכל הסידורים");
    expect(buttons(ui).map(textOf)).not.toContain("סגירה");
  });

  it("a row: the name and how many hold it; the whole sentence is its tooltip", () => {
    const row = pane().get(`qualification-row-${DRIVER}`);
    expect(textOf(row)).toBe("נהג2");
    expect(row.props.title).toBe("אנשי צוות: 2 · עמדות: 2");
  });

  it("no qualifications: says what to do", () => {
    start({ empty: true });
    expect(textOf(pane().get("qualifications-empty"))).toContain("אין עדיין הסמכות");
  });
});

describe("collapsing", () => {
  it("the strip is one button with the word on it, and nothing else is in the pane", () => {
    start({ open: false });
    const ui = pane();
    expect(buttons(ui)).toEqual([ui.get(STRIP)]);
    expect(ui.get(STRIP).props).toMatchObject({
      "aria-expanded": false,
      "aria-label": "הצגת ההסמכות",
      title: "הצגת ההסמכות",
    });
    expect(ui.text()).toBe("הסמכות");
    expect(ui.has("qualification-new-form")).toBe(false);
    expect(width(ui)).toBe(36);
  });

  it("the button collapses it, the strip expands it, and both are remembered", () => {
    const ui = pane();
    ui.click(ui.get(COLLAPSE));
    expect(ui.has(STRIP)).toBe(true);
    expect(store.get(QUALIFICATIONS_PANE_KEY)).toBe("collapsed");
    ui.click(ui.get(STRIP));
    expect(ui.has(COLLAPSE)).toBe(true);
    expect(store.get(QUALIFICATIONS_PANE_KEY)).toBe("open");
    expect(trackEvent).not.toHaveBeenCalled();
  });
});

describe("a qualification's page", () => {
  const openPage = () => {
    const ui = pane();
    ui.click(ui.get(`qualification-row-${BARTENDER}`));
    return ui;
  };
  const esc = (ui: Ui) => ui.key(ui.all((n) => typeof n.props.onKeyDown === "function" && n.type === "div")[0], "Escape");

  it("opens in place of the list, and back returns to it", () => {
    const ui = openPage();
    expect(ui.has(`qualification-page-${BARTENDER}`)).toBe(true);
    expect(ui.has("qualification-new-form")).toBe(false);
    expect(ui.all((n) => n.type === "h3").map(textOf)).toEqual(["ברמן"]);
    expect(ui.has("qualification-staff-search")).toBe(true);
    ui.click(ui.get("qualification-back"));
    expect(ui.has(`qualification-row-${BARTENDER}`)).toBe(true);
    expect(ui.get(`qualification-row-${BARTENDER}`).props.autoFocus).toBe(true);
  });

  it("Esc leaves the action, then the page; on the list it is not the pane's, which stays open", () => {
    const ui = openPage();
    ui.click(ui.labelled("מחיקת הסמכה: ברמן"));
    expect(esc(ui).stopPropagation).toHaveBeenCalled();
    expect(ui.has(`qualification-delete-${BARTENDER}`)).toBe(false);
    expect(ui.has(`qualification-page-${BARTENDER}`)).toBe(true);
    expect(esc(ui).stopPropagation).toHaveBeenCalled();
    expect(ui.has(`qualification-row-${BARTENDER}`)).toBe(true);
    expect(esc(ui).stopPropagation).not.toHaveBeenCalled();
    expect(ui.has(COLLAPSE)).toBe(true);
  });

  it("expanding again starts on the list, and no row takes the focus from the button", () => {
    const ui = openPage();
    ui.click(ui.get(COLLAPSE));
    ui.click(ui.get(STRIP));
    // the reset is a state change while rendering, which `mount` shows on its next render
    ui.key(ui.all((n) => typeof n.props.onKeyDown === "function" && n.type === "div")[0], "Shift");
    expect(ui.has(`qualification-page-${BARTENDER}`)).toBe(false);
    expect(ui.all((n) => n.props.autoFocus === true)).toEqual([]);
  });
});

describe("no room in the row", () => {
  it("the strip, whatever was chosen; it opens the dialog and leaves the choice alone", () => {
    const ui = mount(
      <>
        <QualificationsPane fits={false} hidden={false} />
        <ManageQualificationsDialogHost />
      </>
    );
    expect(ui.has(COLLAPSE)).toBe(false);
    ui.click(ui.get(STRIP));
    expect(ui.has("manage-qualifications")).toBe(true);
    expect(ui.has(STRIP)).toBe(true);
    expect(getAtom(qualificationsPaneOpenState)).toBe(true);
    expect(store.size).toBe(0);
    expect(trackEvent).toHaveBeenCalledWith("qualifications-manage-open", { source: "strip" });
  });

  it("not open before the row is measured", () => {
    expect(pane(null).has(STRIP)).toBe(true);
  });

  it("room that comes while the dialog is open does not open the pane under it", () => {
    setAtoms((set) => {
      set(shiftState, team());
      set(manageQualificationsOpenState, true);
    });
    expect(pane(true).has(STRIP)).toBe(true);
  });
});

describe("'manage qualifications' elsewhere", () => {
  function Door() {
    const manage = useManageQualificationsDialog();
    return <button data-testid="door" onClick={() => manage.open("requirements")} />;
  }
  const press = () => {
    const ui = mount(
      <>
        <Door />
        <QualificationsPane fits hidden={false} />
        <ManageQualificationsDialogHost />
      </>
    );
    ui.click(ui.get("door"));
    return ui;
  };

  it("the pane can be shown: it expands and is asked to take the focus; no dialog", () => {
    start({ open: false, ready: true });
    const ui = press();
    expect(ui.has(COLLAPSE)).toBe(true);
    expect(ui.has("manage-qualifications")).toBe(false);
    expect(getAtom(qualificationsPaneFocusState)).toBe(1);
    expect(store.get(QUALIFICATIONS_PANE_KEY)).toBe("open");
    expect(trackEvent).toHaveBeenCalledWith("qualifications-manage-open", { source: "requirements" });
  });

  it("it cannot (another layout, no room, maximized roster): the dialog, and the choice is left alone", () => {
    start({ open: false, ready: false });
    const ui = press();
    expect(ui.has("manage-qualifications")).toBe(true);
    expect(getAtom(qualificationsPaneFocusState)).toBe(0);
    expect(getAtom(qualificationsPaneOpenState)).toBe(false);
    expect(store.size).toBe(0);
  });
});

describe("its place", () => {
  const layout = (compact: boolean, maximized = false) => {
    const slot = jest.fn((row: { fits: boolean | null; hidden: boolean }) => <QualificationsPane {...row} fits />);
    const ui = mount(
      <VariantLayout
        staff={<div data-testid="the-staff" />}
        roster={<div />}
        availability={<div data-testid="the-availability" />}
        qualifications={slot}
        hasSelection
        chatSlotRef={null}
        compact={compact}
        maximized={maximized}
      />
    );
    return { ui, slot };
  };

  it("in the staff row: staff, availability, the pane", () => {
    const { ui, slot } = layout(false);
    const places = ["the-staff", "the-availability", PANE];
    const inRow = ui.get("staff-row").children.map((box) =>
      places.filter((id) => {
        const has = (n: typeof box): boolean =>
          typeof n !== "string" && (n.props["data-testid"] === id || n.children.some(has));
        return has(box);
      })
    );
    expect(inRow).toEqual([["the-staff"], ["the-availability"], [PANE]]);
    expect(slot).toHaveBeenCalledWith({ fits: null, hidden: false });
  });

  it("is told when the roster is maximized", () => {
    expect(layout(false, true).slot).toHaveBeenCalledWith({ fits: null, hidden: true });
  });

  it("not in the short window's shape", () => {
    const { ui, slot } = layout(true);
    expect(ui.has(PANE)).toBe(false);
    expect(slot).not.toHaveBeenCalled();
  });

  it("only the current desktop layout has it: not the legacy one, not the phone", () => {
    const read = (file: string) => readFileSync(resolve(__dirname, "../../", file), "utf8");
    const page = read("ShiftManager.tsx");
    expect(page.match(/<QualificationsPane\b/g)).toHaveLength(1);
    const at = page.indexOf("<QualificationsPane");
    const legacy = page.indexOf("<SplitScreen");
    expect(at).toBeGreaterThan(page.indexOf("<VariantLayout"));
    expect(at).toBeLessThan(legacy);
    for (const file of ["mobile/MobileShell.tsx", "mobile/StaffTab.tsx", "../App.tsx"]) {
      expect(read(file)).not.toContain("QualificationsPane");
    }
  });

  it("the row's room is measured only while it is at rest: not while sliding, hidden or compact", () => {
    const source = readFileSync(resolve(__dirname, "../../layout/VariantLayout.tsx"), "utf8");
    expect(source).toContain('const measureRow = !compact && slide.phase === "open";');
    expect(source).toMatch(/qualifications && \(\s*<div className="min-h-0 flex-none" style=\{look\.staffChildStyle\}>/);
  });
});

it("the dialog's rows and page keep their own shape", () => {
  setAtoms((set) => {
    set(shiftState, team());
    set(manageQualificationsOpenState, true);
  });
  const ui = mount(<ManageQualificationsDialogHost />);
  const row = ui.get(`qualification-row-${LEAD}`);
  expect([textOf(row), row.props.title]).toEqual(["אחראי משמרתאנשי צוות: 1 · עמדות: 0", undefined]);
  ui.click(row);
  expect(ui.all((n) => n.type === "h2").map(textOf)).toEqual(["אחראי משמרת"]);
  expect(ui.button("סיום")).toBeTruthy();
});
