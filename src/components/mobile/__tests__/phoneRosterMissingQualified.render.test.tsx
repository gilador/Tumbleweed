/** The phone says why find schedule is grey: the roster screen's notice and the Staff tab's red dot. */
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn(), analyticsAvailable: () => false }));
jest.mock("../../../../assets/tumbleweed.svg", () => "tumbleweed.svg");
jest.mock("../../../lib/auth", () => ({ useAuth: () => ({ isAuthenticated: false, user: null, signInWithGoogle: jest.fn(), signOut: jest.fn() }) }));
jest.mock("../../DemoBar", () => ({ DemoBar: () => null }));
jest.mock("../../SyncStatusIcon", () => ({ SyncStatusIcon: () => null }));
jest.mock("react-dom", () => ({ ...jest.requireActual("react-dom"), createPortal: () => null }));
jest.mock("@/components/ui/tooltip", () => {
  const show = ({ children }: { children: unknown }) => children;
  return { TooltipProvider: show, Tooltip: show, TooltipTrigger: show, TooltipContent: show };
});
jest.mock("react-i18next", () => {
  const he = jest.requireActual("../../../locales/he.json");
  const t = (key: string, o: Record<string, unknown> = {}) =>
    String(he[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(o[name]));
  return { useTranslation: () => ({ t, i18n: { language: "he", dir: () => "rtl" } }) };
});

import { renderToStaticMarkup } from "react-dom/server";
import { RecoilRoot } from "recoil";
import type { RequirementLevel } from "../../../models";
import { setPeopleQualification, setPostRequirement } from "../../../service/qualifications";
import { shiftState, type ShiftState } from "../../../stores/shiftStore";
import { team, DRIVER, ROSTER } from "../../qualifications/__fixtures__/team";
import { MobileShell } from "../MobileShell";

const MISSING = "חסרים בעלי הסמכה ״\u2068נהג\u2069״";

/**
 * One post (משלוחים) that needs a driver, two shifts a day, and one driver among four people (דנה):
 * enough for the lightest arrangement of a daily roster, one short for the roster's own shifts.
 */
function state({ level = "required" as RequirementLevel, weekly = false, assigned = false } = {}): ShiftState {
  const s = team();
  const hours = Array.from({ length: weekly ? 14 : 2 }, (_, i) => ({ id: `h${i}`, value: i % 2 ? "13:00" : "08:00" }));
  const roster = {
    ...s.rosters[0],
    posts: [{ id: "p1", value: "משלוחים" }],
    hours,
    assignments: [hours.map((_, i) => (assigned && i === 0 ? "u1" : null))],
    startTime: "08:00",
    endTime: "18:00",
    ...(weekly ? { scheduleMode: "7d" as const } : {}),
  };
  const one = { ...s, selectedShiftCount: 2, rosters: [roster, s.rosters[1]] };
  return setPostRequirement(setPeopleQualification(one, ["u3"], DRIVER, false), ROSTER, "p1", DRIVER, level);
}

function phone(s: ShiftState) {
  const html = renderToStaticMarkup(<RecoilRoot initializeState={({ set }) => set(shiftState, s)}><MobileShell /></RecoilRoot>);
  const tag = (id: string) => html.match(new RegExp(`<[^>]*data-testid="${id}"[^>]*>([^<]*)`));
  return {
    notice: tag("roster-missing-qualified"),
    setupLine: tag("setup-need-staff"),
    staffDot: tag("tab-dot-staff")?.[0] ?? null,
    pill: tag("find-schedule-button")![0],
    html,
  };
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

it("one driver for two shifts: a notice above the shift times, the Staff dot and a grey pill", () => {
  const { notice, setupLine, staffDot, pill, html } = phone(state());
  expect(notice![0]).toContain('role="status"');
  expect(notice![0]).not.toContain("truncate");
  expect(notice![1]).toBe(`${MISSING}: 1`);
  // the setup card is up but has nothing to say about qualifications
  expect(html).toContain('data-testid="setup-checklist"');
  expect(setupLine).toBeNull();
  expect(staffDot).toContain('data-kind="warning"');
  expect(pill).toContain('aria-disabled="true"');
  expect(html.indexOf('data-testid="roster-missing-qualified"')).toBeLessThan(html.indexOf('data-testid="setup-checklist"'));
});

it("stays after the setup is over", () => {
  expect(phone(state({ assigned: true })).notice![1]).toBe(`${MISSING}: 1`);
});

it("a second driver removes the notice and the dot", () => {
  const { notice, staffDot, pill } = phone(setPeopleQualification(state(), ["u4"], DRIVER, true));
  expect(notice).toBeNull();
  expect(staffDot).toBeNull();
  expect(pill).not.toContain("aria-disabled");
});

it("a preferred qualification says nothing", () => {
  const { notice, staffDot } = phone(state({ level: "preferred" }));
  expect(notice).toBeNull();
  expect(staffDot).toBeNull();
});

it("with no staff at all it says nothing: the screen asks for staff first", () => {
  const { notice, setupLine } = phone({ ...state(), userShiftData: [] });
  expect(notice).toBeNull();
  expect(setupLine).toBeNull();
});

it("during setup, the card's own qualification line is the only one", () => {
  const { notice, setupLine, staffDot } = phone(setPeopleQualification(state(), ["u1"], DRIVER, false));
  expect(setupLine![1]).toContain(MISSING);
  expect(notice).toBeNull();
  expect(staffDot).toContain('data-kind="warning"');
});

it("a weekly roster: the card's line during setup, the notice afterwards, neither once fixed", () => {
  const setup = phone(state({ weekly: true }));
  expect(setup.setupLine![1]).toContain(MISSING);
  expect(setup.notice).toBeNull();

  const after = phone(state({ weekly: true, assigned: true }));
  expect(after.notice![1]).toContain(MISSING);
  expect(after.setupLine).toBeNull();
  expect(after.staffDot).toContain('data-kind="warning"');
  expect(after.pill).toContain('aria-disabled="true"');

  const fixed = phone(setPeopleQualification(state({ weekly: true, assigned: true }), ["u4"], DRIVER, true));
  expect(fixed.notice).toBeNull();
  expect(fixed.staffDot).toBeNull();
});
