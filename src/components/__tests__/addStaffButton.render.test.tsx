/** The round "+" above the staff list, on the real desktop screens: arrangement C, its short shape and the legacy layout. */
let mockShort = false;
let mockLegacy = false;
let mockLanguage: "he" | "en" = "he";
const mockAddUser = jest.fn(() => "New");
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../../assets/tumbleweed.svg", () => "tumbleweed.svg");
jest.mock("../../lib/auth", () => ({ useAuth: () => ({ isAuthenticated: false, user: null, signInWithGoogle: jest.fn(), signOut: jest.fn() }) }));
jest.mock("../SyncStatusIcon", () => ({ SyncStatusIcon: () => null }));
jest.mock("../../hooks/useIsShort", () => ({ useIsShort: () => mockShort }));
jest.mock("../layout/layoutVariant", () => ({
  ...jest.requireActual("../layout/layoutVariant"),
  useLayoutVariant: () => (mockLegacy ? "current" : "c"),
}));
jest.mock("../../hooks/useUserHandlers", () => {
  const actual = jest.requireActual("../../hooks/useUserHandlers");
  return { useUserHandlers: (...args: unknown[]) => ({ ...actual.useUserHandlers(...args), addUser: mockAddUser }) };
});
jest.mock("react-dom", () => ({ ...jest.requireActual("react-dom"), createPortal: () => null }));
jest.mock("@/components/ui/tooltip", () => {
  const show = ({ children }: { children: unknown }) => children;
  return { TooltipProvider: show, Tooltip: show, TooltipTrigger: show, TooltipContent: show };
});
jest.mock("react-i18next", () => {
  const texts = { he: jest.requireActual("../../locales/he.json"), en: jest.requireActual("../../locales/en.json") };
  const t = (key: string) => String(texts[mockLanguage][key] ?? key);
  return { useTranslation: () => ({ t, i18n: { language: mockLanguage, dir: () => (mockLanguage === "he" ? "rtl" : "ltr") } }) };
});
// the real button, with the props it gets recorded (there is no DOM here to click in)
const mockButtonProps: { "data-testid": string; onClick: () => void }[] = [];
jest.mock("../RoundAddButton", () => {
  const actual = jest.requireActual("../RoundAddButton");
  return {
    RoundAddButton: (props: { "data-testid": string; onClick: () => void }) => {
      mockButtonProps.push(props);
      return actual.RoundAddButton(props);
    },
  };
});

import { renderToStaticMarkup } from "react-dom/server";
import { RecoilRoot } from "recoil";
import { staffSearchState } from "../../stores/selectionStore";
import { shiftState } from "../../stores/shiftStore";
import { team } from "../qualifications/__fixtures__/team";
import { ShiftManager } from "../ShiftManager";

const BUTTON = 'data-testid="staff-add"';
const LIST = 'data-testid="staff-section-content"';
const HEADER = 'data-testid="staff-controls-row"';
const PILL = /<button[^>]*>(?:<svg.*?<\/svg>)?הוסף<\/button>/;

const screen = ({ staff = true, search = "" } = {}) =>
  renderToStaticMarkup(
    <RecoilRoot
      initializeState={({ set }) => {
        set(shiftState, staff ? team() : { ...team(), userShiftData: [] });
        set(staffSearchState, search);
      }}
    >
      <ShiftManager />
    </RecoilRoot>
  );
const count = (html: string, marker = BUTTON) => html.split(marker).length - 1;

/** The markup of the element whose opening tag contains `marker` (divs only). */
function elementWith(html: string, marker: string): string {
  const start = html.lastIndexOf("<div", html.indexOf(marker));
  let depth = 0;
  for (const tag of html.slice(start).matchAll(/<div\b|<\/div>/g)) {
    depth += tag[0] === "</div>" ? -1 : 1;
    if (depth === 0) return html.slice(start, start + tag.index! + tag[0].length);
  }
  throw new Error(`${marker} is not closed`);
}

beforeAll(() => {
  (globalThis as { document?: unknown }).document = { createElement: () => ({}), body: {} };
  jest.spyOn(console, "error").mockImplementation(() => {}); // useLayoutEffect in a server render
});
afterAll(() => {
  delete (globalThis as { document?: unknown }).document;
  jest.restoreAllMocks();
});
beforeEach(() => {
  mockShort = false;
  mockLegacy = false;
  mockLanguage = "he";
  mockButtonProps.length = 0;
  mockAddUser.mockClear();
});

describe.each([
  ["arrangement C", false],
  ["short window", true],
])("%s", (_, short) => {
  beforeEach(() => {
    mockShort = short;
  });

  it("one button, between the header and the scrolling list, in neither; the header has no pill", () => {
    const html = screen();
    expect(count(html)).toBe(1);
    const list = elementWith(html, LIST);
    expect(list).toContain('data-testid="staff-member"');
    expect(list).not.toContain(BUTTON);
    const header = elementWith(html, HEADER);
    expect(header).toContain('data-testid="staff-more"');
    expect(header).not.toContain(BUTTON);
    expect(header).not.toMatch(PILL);
    expect(html.indexOf(HEADER)).toBeLessThan(html.indexOf(BUTTON));
    expect(html.indexOf(BUTTON)).toBeLessThan(html.indexOf(LIST));
    expect(html).toMatch(new RegExp(`<div class="[^"]*\\bjustify-center\\b[^"]*"><button type="button" ${BUTTON}`));
  });

  it("pressing it adds a staff member", () => {
    screen();
    mockButtonProps.find((p) => p["data-testid"] === "staff-add")!.onClick();
    expect(mockAddUser).toHaveBeenCalledTimes(1);
  });

  it("a search with no match keeps it, under the search row", () => {
    const html = screen({ search: "zzz" });
    expect(html).toContain('data-testid="staff-no-match"');
    expect(count(html)).toBe(1);
    expect(html.indexOf('data-testid="staff-search-row"')).toBeLessThan(html.indexOf(BUTTON));
  });

  it.each(["", "zzz"])("no staff (search: %p): only the empty state's own add row", (search) => {
    const html = screen({ staff: false, search });
    expect(count(html, 'data-testid="staff-empty-add"')).toBe(1);
    expect(html).not.toContain('data-testid="staff-no-match"');
    expect(count(html)).toBe(0);
  });
});

it.each([
  ["he", "הוספת איש צוות"],
  ["en", "Add staff member"],
] as const)("is a named 32px circle (%s)", (language, name) => {
  mockLanguage = language;
  const tag = screen().match(new RegExp(`<button[^>]*${BUTTON}[^>]*>`))![0];
  expect(tag).toContain(`aria-label="${name}" title="${name}"`);
  expect(tag).toMatch(/class="[^"]*\bh-8 w-8\b[^"]*\brounded-control border\b/);
});

it.each([true, false])("the legacy layout keeps its pill and has no round button (staff: %p)", (staff) => {
  mockLegacy = true;
  const html = screen({ staff });
  expect(elementWith(html, HEADER)).toMatch(PILL);
  expect(count(html)).toBe(0);
});
