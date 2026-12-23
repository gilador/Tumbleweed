/** What a post requires, in the three desktop views: chips on the card head, the marker in the one-line rows. */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../hooks/useIsMobile", () => ({ useIsMobile: jest.fn(() => false) }));
jest.mock("react-i18next", () => {
  const he = jest.requireActual("../../locales/he.json");
  const t = (key: string, o: Record<string, unknown> = {}) =>
    String(he[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(o[name]));
  return { useTranslation: () => ({ t, i18n: { language: "he" } }) };
});

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecoilRoot } from "recoil";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Post } from "../../models";
import { useIsMobile } from "../../hooks/useIsMobile";
import { enterMultiPure, multiSelectState } from "../../stores/selectionStore";
import { shiftState } from "../../stores/shiftStore";
import { ROSTER, team } from "../qualifications/__fixtures__/team";
import { PostCard } from "../schedule/PostCard";
import { ShiftCard } from "../schedule/ShiftCard";
import { WeeklyRosterGrid } from "../WeeklyRosterGrid";

const TOOLTIP = "חובה: נהג · עדיף: עזרה ראשונה";
const posts: Post[] = team().rosters.find((r) => r.id === ROSTER)!.posts;
const [deliveries, , till] = posts; // משלוחים requires נהג and prefers עזרה ראשונה; קופה asks for nothing

const render = (node: ReactElement, multi = false) =>
  renderToStaticMarkup(
    <RecoilRoot
      initializeState={({ set }) => {
        set(shiftState, team());
        if (multi) set(multiSelectState, enterMultiPure([deliveries.id], "posts"));
      }}
    >
      <TooltipProvider>{node}</TooltipProvider>
    </RecoilRoot>
  );

const none = () => {};
const shared = {
  users: [],
  selectedUserId: null,
  checkedStaffIds: new Set<string>(),
  customCellDisplayNames: {},
  isLocked: false,
  onPostEdit: none,
};
const position = (post: Post, { multi = false, renamePencil = true } = {}) =>
  render(
    <PostCard {...shared} post={post} postIndex={0} shifts={[]} assignments={[]} onPostDeleteSingle={none} renamePencil={renamePencil} />,
    multi
  );
const time = (post: Post) =>
  render(
    <ShiftCard {...shared} posts={[post]} shiftIndex={0} startTime="08:00" endTime="13:00" assignments={[[null]]} renamePencil />
  );
const week = (post: Post) =>
  render(
    <WeeklyRosterGrid
      posts={[post]}
      hours={Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, value: "08:00" }))}
      assignments={[Array(7).fill(null)]}
      userShiftData={[]}
      endTime=""
      customCellDisplayNames={{}}
      startDate="2026-01-04"
    />
  );

/** The opening tag of the post's requirements button. */
const buttonOf = (html: string, postId: string) => html.match(new RegExp(`<button [^>]*requirements-post-${postId}[^>]*>`))![0];

beforeAll(() => {
  jest.spyOn(console, "error").mockImplementation(() => {}); // useLayoutEffect in a server render
});
afterAll(() => jest.restoreAllMocks());

describe("position view", () => {
  it("chips right after the name, required first, and the rename pencil after them", () => {
    const html = position(deliveries);
    const at = ["משלוחים</span>", `requirements-post-${deliveries.id}`, ">נהג<", ">עזרה ראשונה<", `rename-post-${deliveries.id}`].map(
      (part) => html.indexOf(part)
    );
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(html).toContain('data-level="required"');
    expect(html).toContain('data-level="preferred"');
  });

  it("chips wrap under the name, which gives up the 45% cap and still truncates", () => {
    const html = position(deliveries);
    expect(html).toMatch(/flex flex-1 min-w-0 flex-wrap/);
    expect(html).toMatch(/class="pos-name [^"]*truncate"/);
  });

  it("the chips are the button, named by the post and what it needs, and there only where the pencil is", () => {
    const shield = `data-testid="requirements-post-${deliveries.id}" aria-label="דרישות: משלוחים. ${TOOLTIP}" title="${TOOLTIP}"`;
    expect(position(deliveries)).toContain(shield);
    expect(position(deliveries, { renamePencil: false })).not.toContain(shield);
    expect(position(deliveries, { multi: true })).not.toContain(shield);
    expect(position(deliveries)).toMatch(/<button[^>]*requirements-post-[^>]*><span data-testid="requirement-chips"/);
    // without the button the chips are still shown
    expect(position(deliveries, { multi: true })).toContain("requirement-chips");
  });

  it("no requirements: no chips, and the name and the spacer laid out as before", () => {
    const html = position(till);
    expect(html).not.toContain("requirement-chip");
    expect(html.match(/<div class="contents">/g)).toHaveLength(2);
    expect(html).toContain("truncate max-w-[45%]");
    expect(html).toContain("pos-name-spacer");
  });

  it("no requirements: the button is there without hovering", () => {
    expect(buttonOf(position(till), till.id)).not.toContain("opacity-0");
  });
});

describe.each([
  ["time view", time],
  ["week grid", week],
])("%s", (_name, view) => {
  it("one marker with the count, in a button right after the name; the tooltip lists the requirements", () => {
    const html = view(deliveries);
    expect(html.match(/data-testid="requirement-marker"/g)).toHaveLength(1);
    expect(html).toMatch(new RegExp(`>משלוחים</span><button [^>]*><span role="img" aria-label="${TOOLTIP}" title="${TOOLTIP}"`));
    expect(buttonOf(html, deliveries.id)).toContain(`aria-label="דרישות: משלוחים. ${TOOLTIP}" title="${TOOLTIP}"`);
    expect(html).toMatch(/<\/svg>2<\/span>/);
  });

  it("no requirements: a visible, named icon button of the same width", () => {
    const html = view(till);
    const button = buttonOf(html, till.id);
    expect(html).toMatch(/>קופה<\/span><button /);
    expect(button).toContain('aria-label="דרישות: קופה" title="דרישות: קופה"');
    expect(button).not.toContain("opacity-0");
    expect(html).not.toContain("requirement-marker");
    for (const tag of [button, buttonOf(view(deliveries), deliveries.id)]) expect(tag).toMatch(/ w-7 flex-none /);
  });
});

it("the phone's week grid is unchanged", () => {
  (useIsMobile as jest.Mock).mockReturnValue(true);
  for (const post of [deliveries, till]) expect(week(post)).not.toMatch(/requirement|shield/);
  expect(week(till)).toContain("min-width:5rem");
  (useIsMobile as jest.Mock).mockReturnValue(false);
});
