/** The one control that opens a post's requirements, in the time view, on a card head and in the week grid. */
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../../hooks/useIsMobile", () => ({ useIsMobile: () => false }));
jest.mock("../../../hooks/useScrollMore", () => ({ useScrollMore: () => ({}) }));
jest.mock("react-dom", () => ({ ...jest.requireActual("react-dom"), createPortal: (node: unknown) => node }));
jest.mock("@/components/ui/tooltip", () => {
  const show = ({ children }: { children: unknown }) => children;
  return { Tooltip: show, TooltipTrigger: show, TooltipContent: () => null };
});
jest.mock("react-i18next", () => {
  const { heText } = require("../__fixtures__/mount");
  return { useTranslation: () => ({ t: heText, i18n: { language: "he" } }) };
});
jest.mock("recoil", () => require("../__fixtures__/mount").recoilMock());

import type { ReactElement } from "react";
import { trackEvent } from "../../../lib/analytics";
import type { Post } from "../../../models";
import { shiftState } from "../../../stores/shiftStore";
import { PositionCardHead } from "../../schedule/PositionCardHead";
import { TimeViewPostRow } from "../../schedule/TimeViewPostRow";
import { WeeklyRosterGrid } from "../../WeeklyRosterGrid";
import { getAtom, mount, setAtoms } from "../__fixtures__/mount";
import { DRIVER, ROSTER, team } from "../__fixtures__/team";
import { RequirementsPopoverHost } from "../RequirementsPopover";

const POPOVER = "requirements-popover";
const none = () => {};

const posts = () => getAtom(shiftState).rosters.find((r) => r.id === ROSTER)!.posts;

/** Reads the roster on every render, as the real parents do. */
const views: Record<string, () => ReactElement> = {
  "time-row": () => (
    <>
      {posts().map((p, i) => (
        <TimeViewPostRow key={p.id} postId={p.id} postName={p.value} requirements={p.requirements} postIndex={i} shiftIndex={0}
          assignedUser={null} isHighlighted={false} isLocked={false} onPostRename={none} renamePencil />
      ))}
      <RequirementsPopoverHost />
    </>
  ),
  "position-card": () => (
    <>
      {posts().map((p) => (
        <PositionCardHead key={p.id} postId={p.id} name={p.value} requirements={p.requirements} onRename={none}
          onDeleteSingle={none} isLocked={false} renamePencil />
      ))}
      <RequirementsPopoverHost />
    </>
  ),
  // brings its own popover: the day view, which has the other one, is not on screen
  "week-grid": () => (
    <WeeklyRosterGrid posts={posts() as Post[]} hours={[]} assignments={[]} userShiftData={[]} endTime=""
      customCellDisplayNames={{}} startDate="2026-01-04" />
  ),
};

beforeAll(() => {
  (globalThis as { document?: unknown }).document = { body: {} };
});
afterAll(() => {
  delete (globalThis as { document?: unknown }).document;
});
beforeEach(() => {
  (trackEvent as jest.Mock).mockClear();
  setAtoms((set) => set(shiftState, team()));
});

describe.each(Object.keys(views))("%s", (source) => {
  const View = () => views[source]();
  const screen = () => {
    const ui = mount(<View />);
    return { ui, button: (postId: string) => ui.get(`requirements-post-${postId}`) };
  };

  it.each([
    ["with requirements", "p1", "משלוחים", source === "position-card" ? "requirement-chips" : "requirement-marker"],
    ["without requirements", "p3", "קופה", null],
  ])("%s: opens that post's popover, and only that", (_name, postId, name, shows) => {
    const { ui, button } = screen();
    const inside = button(postId).children.map((c) => (typeof c === "string" ? c : c.props["data-testid"]));
    expect(inside).toEqual([shows ?? undefined]);
    // the row, card head and cell handlers never see it
    expect(ui.click(button(postId)).stopPropagation).toHaveBeenCalledTimes(1);
    expect(ui.get(POPOVER).props["aria-label"]).toBe(`דרישות: ${name}`);
    expect(["p1", "p2", "p3"].filter((id) => button(id).props["aria-expanded"])).toEqual([postId]);
  });

  it("sends one event when it opens, none when it closes, without names or ids", () => {
    const { ui, button } = screen();
    ui.click(button("p3"));
    ui.click(button("p3"));
    expect(ui.has(POPOVER)).toBe(false);
    expect((trackEvent as jest.Mock).mock.calls).toEqual([["requirements-open", { source }]]);
  });

  it("the first requirement: the same button now shows it, still open", () => {
    const { ui, button } = screen();
    ui.click(button("p3"));
    const required = ui.all((n) => n.type === "input")[2]; // נהג: לא, עדיף, חובה
    ui.fire(required, "onChange");
    expect(posts().find((p) => p.id === "p3")!.requirements).toEqual([{ qualificationId: DRIVER, level: "required" }]);
    expect(button("p3").props).toMatchObject({
      "aria-label": "דרישות: קופה. חובה: נהג",
      title: "חובה: נהג",
      "aria-expanded": true,
    });
  });
});
