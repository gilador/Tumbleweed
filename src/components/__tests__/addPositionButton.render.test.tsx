/** The round "+" at the start of the positions list: beside the roster cards and in the week grid's corner. */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../hooks/useIsMobile", () => ({ useIsMobile: jest.fn(() => false) }));
let mockLanguage: "he" | "en" = "he";
jest.mock("react-i18next", () => {
  const texts = { he: jest.requireActual("../../locales/he.json"), en: jest.requireActual("../../locales/en.json") };
  const t = (key: string) => String(texts[mockLanguage][key] ?? key);
  return { useTranslation: () => ({ t, i18n: { language: mockLanguage } }) };
});
// the real button, with the props each view gives it recorded (there is no DOM here to click in)
const mockButtonProps: { onClick: () => void }[] = [];
jest.mock("../schedule/AddPositionButton", () => {
  const actual = jest.requireActual("../schedule/AddPositionButton");
  return {
    AddPositionButton: (props: { onClick: () => void }) => {
      mockButtonProps.push(props);
      return actual.AddPositionButton(props);
    },
  };
});

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecoilRoot } from "recoil";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useIsMobile } from "../../hooks/useIsMobile";
import { shiftState } from "../../stores/shiftStore";
import { ROSTER, team } from "../qualifications/__fixtures__/team";
import { AvailabilityTableView } from "../AvailabilityTableView";
import { AddPositionButton } from "../schedule/AddPositionButton";
import { WeeklyRosterGrid } from "../WeeklyRosterGrid";

const posts = team().rosters.find((r) => r.id === ROSTER)!.posts;
const hours = Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, value: "08:00" }));
const BUTTON = 'data-testid="add-position-button"';

const render = (node: ReactElement) =>
  renderToStaticMarkup(
    <RecoilRoot initializeState={({ set }) => set(shiftState, team())}>
      <TooltipProvider>{node}</TooltipProvider>
    </RecoilRoot>
  );
const table = (props: Partial<Parameters<typeof AvailabilityTableView>[0]> = {}) =>
  render(<AvailabilityTableView posts={posts} hours={hours.slice(0, 2)} endTime="18:00" onAddPost={() => {}} {...props} />);
const week = (onAddPost?: () => void, shown = posts) =>
  render(
    <WeeklyRosterGrid
      posts={shown}
      hours={hours}
      assignments={shown.map(() => Array(7).fill(null))}
      userShiftData={[]}
      endTime=""
      customCellDisplayNames={{}}
      startDate="2026-01-04"
      onAddPost={onAddPost}
    />
  );
const count = (html: string) => html.split(BUTTON).length - 1;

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
  jest.spyOn(console, "error").mockImplementation(() => {}); // useLayoutEffect in a server render
});
afterAll(() => jest.restoreAllMocks());
beforeEach(() => {
  mockLanguage = "he";
  mockButtonProps.length = 0;
});

describe.each(["position", "time"] as const)("roster cards, %s view", (groupBy) => {
  it("one button, before the scroller and outside it, and not in the toolbar", () => {
    const html = table({ groupBy });
    expect(count(html)).toBe(1);
    expect(elementWith(html, 'data-testid="schedule-controls-cluster"')).not.toContain(BUTTON);
    const scroller = elementWith(html, 'class="schedule-scroll ');
    expect(scroller).toContain(`data-card-id="${groupBy === "time" ? "shift-0" : `post-${posts[0].id}`}"`);
    expect(scroller).not.toContain(BUTTON);
    expect(html.indexOf(BUTTON)).toBeLessThan(html.indexOf(scroller));
    expect(html.indexOf(BUTTON)).toBeGreaterThan(html.indexOf('data-testid="schedule-controls-cluster"'));
  });

  it("pressing it adds a position", () => {
    const onAddPost = jest.fn();
    table({ groupBy, onAddPost });
    mockButtonProps[0].onClick();
    expect(onAddPost).toHaveBeenCalledTimes(1);
  });

  it("is absent without onAddPost", () => {
    expect(count(table({ groupBy, onAddPost: undefined }))).toBe(0);
  });
});

it("no positions: only the empty state's own add row", () => {
  const html = table({ posts: [] });
  expect(html).toContain('data-testid="posts-empty-add"');
  expect(count(html)).toBe(0);
});

it.each([
  ["he", "הוסף עמדה"],
  ["en", "Add position"],
] as const)("is a named 32px circle (%s)", (language, name) => {
  mockLanguage = language;
  const html = renderToStaticMarkup(<AddPositionButton onClick={() => {}} />);
  expect(html).toMatch(new RegExp(`^<button type="button" ${BUTTON} aria-label="${name}" title="${name}" `));
  expect(html).toMatch(/class="[^"]*\bh-8 w-8\b[^"]*\brounded-control border\b/);
  expect(html).toMatch(/<svg[^>]*width="16"/);
});

describe("week grid", () => {
  it("shows it in the corner above the positions column, only when onAddPost is given", () => {
    const onAddPost = jest.fn();
    const html = week(onAddPost);
    expect(count(html)).toBe(1);
    expect(elementWith(html, 'data-testid="weekly-corner"')).toContain(BUTTON);
    expect(html.indexOf(BUTTON)).toBeLessThan(html.indexOf("data-weekly-post-row"));
    mockButtonProps[0].onClick();
    expect(onAddPost).toHaveBeenCalledTimes(1);

    expect(count(week())).toBe(0);
    expect(week()).not.toContain("weekly-corner");
  });

  it("is there with no positions too (the grid has no empty state)", () => {
    expect(count(week(() => {}, []))).toBe(1);
  });

  it("never on the phone", () => {
    (useIsMobile as jest.Mock).mockReturnValue(true);
    expect(count(week(() => {}))).toBe(0);
    (useIsMobile as jest.Mock).mockReturnValue(false);
  });
});
