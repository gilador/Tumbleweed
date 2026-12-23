/** The "what is a qualification?" button beside the title, in the pane and in the dialog. */
jest.mock("react-i18next", () => require("../__fixtures__/mount").i18nMock);
jest.mock("recoil", () => require("../__fixtures__/mount").recoilMock());
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("@/components/elements/dialog", () => require("../__fixtures__/mount").dialogMock);
jest.mock("@/components/ui/tooltip", () => require("../__fixtures__/mount").tooltipMock);

import { heText, locale, mount, setAtoms } from "../__fixtures__/mount";
import { team } from "../__fixtures__/team";
import { manageQualificationsOpenState, qualificationsPaneOpenState } from "../../../hooks/useManageQualificationsDialog";
import { shiftState } from "../../../stores/shiftStore";
import { ManageQualificationsDialogHost } from "../ManageQualificationsDialog";
import { QualificationsPane } from "../QualificationsPane";

beforeAll(() => {
  (globalThis as { window?: unknown }).window = {
    matchMedia: (query: string) => ({ matches: query.includes("reduced-motion") }),
  };
});
afterAll(() => {
  delete (globalThis as { window?: unknown }).window;
});
beforeEach(() =>
  setAtoms((set) => {
    set(shiftState, team());
    set(qualificationsPaneOpenState, true);
    set(manageQualificationsOpenState, true);
  })
);

const places = {
  pane: () => {
    setAtoms((set) => {
      set(shiftState, team());
      set(qualificationsPaneOpenState, true);
    });
    return mount(<QualificationsPane fits hidden={false} />);
  },
  dialog: () => mount(<ManageQualificationsDialogHost />),
};

describe.each(Object.entries(places))("in the %s header", (_name, show) => {
  it("a plain button with a name, not one the form or index.css takes", () => {
    const button = show().get("qualifications-info");
    expect(button.type).toBe("button");
    expect(button.props).toMatchObject({ type: "button", "aria-label": heText("qualificationsInfoLabel") });
    expect(button.props.className.split(" ")).not.toContain("border");
  });

  it("a click shows the text, another hides it", () => {
    const ui = show();
    expect(ui.has("qualifications-info-text")).toBe(false);
    ui.click(ui.get("qualifications-info"));
    expect(ui.get("qualifications-info-text").children).toEqual([heText("qualificationsInfo")]);
    ui.click(ui.get("qualifications-info"));
    expect(ui.has("qualifications-info-text")).toBe(false);
  });
});

describe.each([
  ["he", ["״ברמן״", "״נהג״"]],
  ["en", ['"Barista"', '"Driver"']],
] as const)("%s texts", (language, examples) => {
  it("the explanation and the empty list's hint give the same two examples", () => {
    const texts = locale(language);
    for (const key of ["qualificationsInfo", "qualificationsEmptyHint"]) {
      expect(String(texts[key]).match(/״[^״]+״|"[^"]+"/g)).toEqual(examples);
    }
  });
});
