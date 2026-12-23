/** The phone's Qualifications tab: its place in the bar, and its screen. */
jest.mock("react-i18next", () => {
  const { locale, heText } = require("../../qualifications/__fixtures__/mount");
  const chat = locale("he").chat;
  const t = (key: string, options?: Record<string, unknown>) =>
    key.startsWith("chat.") ? chat[key.slice("chat.".length)] : heText(key, options);
  return { useTranslation: () => ({ t, i18n: { language: "he" } }) };
});
jest.mock("recoil", () => require("../../qualifications/__fixtures__/mount").recoilMock());
// outside a dialog its parts throw
jest.mock("@/components/elements/dialog", () => {
  const outside = () => {
    throw new Error("a dialog's part outside a dialog");
  };
  return { DialogTitle: outside, DialogDescription: outside };
});
jest.mock("@/components/ui/tooltip", () => require("../../qualifications/__fixtures__/mount").tooltipMock);
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../../hooks/useBackToClose", () => ({ useBackToClose: jest.fn() }));

import { readFileSync } from "fs";
import { resolve } from "path";
import { useBackToClose } from "../../../hooks/useBackToClose";
import { shiftState } from "../../../stores/shiftStore";
import { getAtom, mount, setAtoms, textOf } from "../../qualifications/__fixtures__/mount";
import { BARTENDER, DRIVER, team } from "../../qualifications/__fixtures__/team";
import { AssistantPeek } from "../AssistantPeek";
import { MobileTabBar, type TabId } from "../MobileTabBar";
import { QualificationsTab } from "../QualificationsTab";

type Ui = ReturnType<typeof mount>;

describe("the bar", () => {
  const onTabChange = jest.fn();
  beforeEach(() => jest.clearAllMocks());
  const bar = (activeTab: TabId) =>
    mount(<MobileTabBar activeTab={activeTab} onTabChange={onTabChange} />);
  const items = (ui: Ui) => ui.all((n) => n.type === "button");
  const active = (ui: Ui) =>
    items(ui).filter((n) => n.props.className.split(" ").includes("text-primary")).map(textOf);

  it("four items, all tabs; qualifications is the last, and the assistant is not in the bar", () => {
    const ui = bar("assignments");
    expect(items(ui).map(textOf)).toEqual(["שיבוצים", "עמדות", "צוות", "הסמכות"]);
    expect(ui.has("tab-assistant")).toBe(false);
  });

  it("a press asks for the qualifications tab, which can be the active one", () => {
    const ui = bar("assignments");
    ui.click(ui.button("הסמכות"));
    expect(onTabChange.mock.calls).toEqual([["qualifications"]]);
    expect(active(bar("qualifications"))).toEqual(["הסמכות"]);
  });

  it("the assistant is still an action, never the active item", () => {
    const onOpen = jest.fn();
    const strip = mount(<AssistantPeek onOpen={onOpen} open={false} onPull={jest.fn()} onPullCancel={jest.fn()} />);
    strip.click(strip.get("tab-assistant"));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onTabChange).not.toHaveBeenCalled();
    expect(active(strip)).toEqual([]);
    for (const tab of ["assignments", "settings", "staff", "qualifications"] as const) {
      expect(active(bar(tab))).toHaveLength(1);
      expect(active(bar(tab))).not.toContain("כתבו לעוזר");
    }
  });

  it("the shell shows the screen for it, and never puts a dot on it", () => {
    const shell = readFileSync(resolve(__dirname, "../MobileShell.tsx"), "utf8");
    expect(shell).toContain('tab === "qualifications") setRoute({ screen: "qualifications" })');
    expect(shell).toMatch(/route\.screen === "qualifications" && \([\s\S]{0,150}<QualificationsTab \/>/);
    expect(shell).not.toMatch(/(highlight|warning)Tabs\.push\("qualifications"\)/);
  });
});

describe("the screen", () => {
  beforeEach(() => (useBackToClose as jest.Mock).mockClear());
  const screen = (qualifications = team().qualifications) => {
    setAtoms((set) => set(shiftState, { ...team(), qualifications }));
    return mount(<QualificationsTab />);
  };
  const titles = (ui: Ui) => ui.all((n) => n.type === "h1").map(textOf);
  const lastBack = () => (useBackToClose as jest.Mock).mock.calls.slice(-1)[0] as [boolean, () => void];
  const focused = (ui: Ui) => ui.all((n) => n.props.autoFocus === true);

  it("the title with its info button, the field and the list; nothing takes the focus", () => {
    const ui = screen();
    expect(titles(ui)).toEqual(["הסמכות"]);
    expect(ui.has("qualifications-info")).toBe(true);
    expect(ui.has("qualification-new-form")).toBe(true);
    expect(ui.all((n) => /^qualification-row-/.test(n.props["data-testid"] ?? ""))).toHaveLength(
      team().qualifications!.length
    );
    expect(focused(ui)).toEqual([]);
    // on the list, back is not the tab's
    expect(lastBack()[0]).toBe(false);
  });

  it("no qualifications: says what to do, under the field", () => {
    const ui = screen([]);
    expect(textOf(ui.get("qualifications-empty"))).toContain("אין עדיין הסמכות");
    expect(ui.has("qualification-new-form")).toBe(true);
    expect(focused(ui)).toEqual([]);
  });

  it("a row opens its page: the name is the title, with rename, delete and the staff", () => {
    const ui = screen();
    ui.click(ui.get(`qualification-row-${BARTENDER}`));
    expect(titles(ui)).toEqual(["ברמן"]);
    expect(ui.has("qualification-new-form")).toBe(false);
    expect(ui.labelled("שינוי שם הסמכה: ברמן")).toBeTruthy();
    expect(ui.labelled("מחיקת הסמכה: ברמן")).toBeTruthy();
    ui.click(ui.get("qualification-staff-u4"));
    expect(getAtom(shiftState).userShiftData.find((u) => u.user.id === "u4")!.user.qualificationIds).toContain(BARTENDER);
  });

  it("the arrow, the phone's back button and Esc return to the list", () => {
    const ui = screen();
    const row = () => ui.get(`qualification-row-${DRIVER}`);
    const esc = () => ui.key(ui.get("qualifications-tab"), "Escape");
    ui.click(row());
    ui.click(ui.get("qualification-back"));
    expect(titles(ui)).toEqual(["הסמכות"]);

    ui.click(row());
    const [isOpen, back] = lastBack();
    expect(isOpen).toBe(true);
    back();
    ui.key(ui.get("qualifications-tab"), "Shift"); // any event draws again
    expect(titles(ui)).toEqual(["הסמכות"]);

    ui.click(row());
    ui.click(ui.labelled("מחיקת הסמכה: נהג"));
    esc();
    expect(ui.has(`qualification-delete-${DRIVER}`)).toBe(false);
    expect(titles(ui)).toEqual(["נהג"]);
    esc();
    expect(titles(ui)).toEqual(["הסמכות"]);
    expect(esc().stopPropagation).not.toHaveBeenCalled();
  });
});
