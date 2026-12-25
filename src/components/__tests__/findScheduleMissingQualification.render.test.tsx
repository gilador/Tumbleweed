/** The find-schedule button on the real screens (desktop, short window, phone) while a required qualification is missing. */
let mockShort = false;
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn(), analyticsAvailable: () => false }));
jest.mock("../../../assets/tumbleweed.svg", () => "tumbleweed.svg");
jest.mock("../../lib/auth", () => ({ useAuth: () => ({ isAuthenticated: false, user: null, signInWithGoogle: jest.fn(), signOut: jest.fn() }) }));
jest.mock("../DemoBar", () => ({ DemoBar: () => null }));
jest.mock("../SyncStatusIcon", () => ({ SyncStatusIcon: () => null }));
jest.mock("../../hooks/useIsShort", () => ({ useIsShort: () => mockShort }));
jest.mock("react-dom", () => ({ ...jest.requireActual("react-dom"), createPortal: () => null }));
jest.mock("@/components/ui/tooltip", () => {
  const show = ({ children }: { children: unknown }) => children;
  return { TooltipProvider: show, Tooltip: show, TooltipTrigger: show, TooltipContent: show };
});
jest.mock("react-i18next", () => {
  const he = jest.requireActual("../../locales/he.json");
  const t = (key: string, o: Record<string, unknown> = {}) =>
    String(he[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(o[name]));
  return { useTranslation: () => ({ t, i18n: { language: "he", dir: () => "rtl" } }) };
});

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecoilRoot } from "recoil";
import type { RequirementLevel } from "../../models";
import { setPeopleQualification, setPostRequirement } from "../../service/qualifications";
import { shiftState, type ShiftState } from "../../stores/shiftStore";
import { MobileShell } from "../mobile/MobileShell";
import { team, DRIVER, ROSTER } from "../qualifications/__fixtures__/team";
import { ShiftManager } from "../ShiftManager";

const MISSING = "חסרים בעלי הסמכה ״\u2068נהג\u2069״: 1";

/** Two shifts, one post (משלוחים) at `level`; four people, one of them (דנה) a driver: one driver is missing. */
function state(level: RequirementLevel = "required"): ShiftState {
  const s = team();
  const roster = {
    ...s.rosters[0],
    posts: [{ id: "p1", value: "משלוחים" }],
    hours: [{ id: "h0", value: "08:00" }, { id: "h1", value: "13:00" }],
    assignments: [[null, null]],
    startTime: "08:00",
    endTime: "18:00",
  };
  const one = { ...s, selectedShiftCount: 2, rosters: [roster, s.rosters[1]] };
  return setPostRequirement(setPeopleQualification(one, ["u3"], DRIVER, false), ROSTER, "p1", DRIVER, level);
}

/** The button's opening tag, and the screen's text right after it (its label, then the desktop tooltip). */
function button(screen: ReactElement, s: ShiftState) {
  const html = renderToStaticMarkup(<RecoilRoot initializeState={({ set }) => set(shiftState, s)}>{screen}</RecoilRoot>);
  const found = html.match(/<button[^>]*data-testid="find-schedule-button"[^>]*>/g) ?? [];
  expect(found).toHaveLength(1);
  const after = html.slice(html.indexOf(found[0]!) + found[0]!.length);
  return { tag: found[0]!, after: after.slice(0, after.indexOf("</p>")).replace(/<[^>]*>/g, " ") };
}

beforeAll(() => {
  (globalThis as { document?: unknown }).document = { createElement: () => ({}), body: {} };
  // useLayoutEffect does nothing in a server render, and React says so for every component
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  delete (globalThis as { document?: unknown }).document;
  jest.restoreAllMocks();
});

describe.each([
  ["desktop", false, <ShiftManager />],
  ["short window", true, <ShiftManager />],
  ["phone", false, <MobileShell />],
])("%s", (name, short, screen) => {
  beforeEach(() => {
    mockShort = short;
  });

  const expectGrey = (tag: string) => {
    expect(tag).toContain('aria-disabled="true"');
    expect(tag).toContain("bg-muted text-muted-foreground cursor-default");
    expect(tag).not.toContain("bg-[#2a9350]");
  };
  const expectGreen = (tag: string) => {
    expect(tag).not.toContain("aria-disabled");
    expect(tag).toContain("bg-[#2a9350]");
  };

  it("a driver is missing: grey, aria-disabled, and the tooltip names the qualification", () => {
    const { tag, after } = button(screen, state());
    expectGrey(tag);
    expect(name === "phone" ? tag : after).toContain(MISSING);
  });

  it("green once a second person is granted it, or it is only preferred", () => {
    const granted = button(screen, setPeopleQualification(state(), ["u4"], DRIVER, true));
    expectGreen(granted.tag);
    expect(granted.tag + granted.after).not.toContain(MISSING);
    expectGreen(button(screen, state("preferred")).tag);
  });
});
