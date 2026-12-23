/** The requirements popover: what opens it, what closes it, where it goes. */
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("react-dom", () => ({ ...jest.requireActual("react-dom"), createPortal: (node: unknown) => node }));
jest.mock("react-i18next", () => {
  const { heText, locale } = require("../__fixtures__/mount");
  const menu = locale("he").contextMenu;
  const t = (key: string, options?: Record<string, unknown>) =>
    key.startsWith("contextMenu.") ? menu[key.slice("contextMenu.".length)] : heText(key, options);
  return { useTranslation: () => ({ t, i18n: { language: "he" } }) };
});
jest.mock("recoil", () => require("../__fixtures__/mount").recoilMock());
jest.mock("@/components/elements/dialog", () => require("../__fixtures__/mount").dialogMock);
jest.mock("@/components/ui/tooltip", () => require("../__fixtures__/mount").tooltipMock);

import { readFileSync } from "fs";
import { resolve } from "path";
import { getAtom, locale, mount, setAtoms, textOf } from "../__fixtures__/mount";
import { DRIVER, ROSTER, team } from "../__fixtures__/team";
import { contextMenuState, type ContextMenuKind } from "../../../stores/contextMenuStore";
import { shiftState } from "../../../stores/shiftStore";
import { ContextMenuRoot } from "../../schedule/ContextMenu";
import { PositionCardHead } from "../../schedule/PositionCardHead";
import { ManageQualificationsDialogHost } from "../ManageQualificationsDialog";
import { popoverUnder, requirementsPopoverState, RequirementsPopoverHost } from "../RequirementsPopover";

beforeAll(() => {
  (globalThis as { document?: unknown }).document = { body: {} };
});
afterAll(() => {
  delete (globalThis as { document?: unknown }).document;
});
beforeEach(() => setAtoms((set) => set(shiftState, team())));

const POPOVER = "requirements-popover";
const head = (postId: string, name: string) => (
  <PositionCardHead postId={postId} name={name} onRename={() => {}} onDeleteSingle={() => {}} isLocked={false} renamePencil />
);
const screen = () =>
  mount(
    <>
      {head("p1", "משלוחים")}
      {head("p3", "קופה")}
      <RequirementsPopoverHost />
      <ManageQualificationsDialogHost />
    </>
  );
const shield = (ui: ReturnType<typeof mount>, postId: string) => ui.get(`requirements-post-${postId}`);

describe("the shield button", () => {
  it("opens the post's editor in a named dialog, and closes it again", () => {
    const ui = screen();
    expect(ui.has(POPOVER)).toBe(false);
    ui.click(shield(ui, "p1"));
    expect(ui.get(POPOVER).props).toMatchObject({ role: "dialog", "aria-label": "דרישות: משלוחים" });
    expect(ui.has("requirements-editor")).toBe(true);
    expect([shield(ui, "p1"), shield(ui, "p3")].map((b) => b.props["aria-expanded"])).toEqual([true, false]);
    ui.click(shield(ui, "p1"));
    expect(ui.has(POPOVER)).toBe(false);
  });

  it("does not also click the card head", () => {
    const ui = screen();
    expect(ui.click(shield(ui, "p1")).stopPropagation).toHaveBeenCalled();
  });

  it("a change in the popover is written to that post", () => {
    const ui = screen();
    ui.click(shield(ui, "p3"));
    // the first row (נהג, first in the team's list): לא, עדיף, חובה
    const [, , required] = ui.all((n) => n.type === "input");
    ui.fire(required, "onChange");
    const post = getAtom(shiftState).rosters.find((r) => r.id === ROSTER)!.posts.find((p) => p.id === "p3")!;
    expect(post.requirements).toEqual([{ qualificationId: DRIVER, level: "required" }]);
  });
});

describe("closing", () => {
  it("when the manage dialog opens (a popover sits above dialogs)", () => {
    const ui = screen();
    ui.click(shield(ui, "p1"));
    ui.click(ui.get("requirement-manage"));
    expect(ui.has(POPOVER)).toBe(false);
    expect(ui.all((n) => n.type === "dialog-content")).toHaveLength(1);
  });

  it("nothing is shown for a post that is gone", () => {
    setAtoms((set) => {
      set(shiftState, team());
      set(requirementsPopoverState, { postId: "p-gone", anchorEl: null });
    });
    expect(mount(<RequirementsPopoverHost />).has(POPOVER)).toBe(false);
  });

  it("Esc (after the new name field had its turn) and a click outside", () => {
    const source = readFileSync(resolve(__dirname, "../RequirementsPopover.tsx"), "utf8");
    expect(source).toMatch(/if \(e\.key !== "Escape" \|\| e\.defaultPrevented\) return;\s*e\.preventDefault\(\);\s*onClose\(\);/);
    expect(source).toMatch(/popoverRef\.current\?\.contains\(e\.target\)\) return;/);
  });
});

describe("the context menu", () => {
  const menu = (kind: ContextMenuKind, targetId: string) => {
    setAtoms((set) => {
      set(shiftState, team());
      set(contextMenuState, { kind, targetId, anchorEl: null, x: 40, y: 60, assignPopoverOpen: false });
    });
    return mount(
      <>
        <ContextMenuRoot handlers={{ onCopyName: () => {}, onDelete: () => {} }} />
        <RequirementsPopoverHost />
      </>
    );
  };

  it('a post\'s menu has "דרישות…", which opens the popover where the menu was', () => {
    const ui = menu("posts", "p1");
    ui.click(ui.button("דרישות…"));
    expect(ui.all((n) => n.props.role === "menu")).toEqual([]);
    expect(ui.get(POPOVER).props["aria-label"]).toBe("דרישות: משלוחים");
    expect(getAtom(requirementsPopoverState)).toMatchObject({ postId: "p1", point: { x: 40, y: 60 } });
  });

  it("a person's menu does not have it", () => {
    const items = menu("staff", "u1").all((n) => n.props.role === "menuitem").map(textOf);
    expect(items).not.toContain("דרישות…");
  });

  it("the label exists in both languages, with the same keys", () => {
    const [he, en] = (["he", "en"] as const).map((l) => locale(l).contextMenu as Record<string, string>);
    expect(en.requirements).toBe("Requirements…");
    expect(Object.keys(en).sort()).toEqual(Object.keys(he).sort());
  });
});

describe("popoverUnder", () => {
  const anchor = { left: 500, right: 744, top: 100, bottom: 144 };
  const base = { anchor, width: 288, height: 300, viewportW: 1000, viewportH: 800 };

  it("starts at the anchor's start side in both directions", () => {
    expect(popoverUnder({ ...base, rtl: false })).toEqual({ left: 500, top: 148 });
    expect(popoverUnder({ ...base, rtl: true })).toEqual({ left: 456, top: 148 });
  });

  it("stays on screen: pushed in from the side, above when there is no room below", () => {
    expect(popoverUnder({ ...base, rtl: false, anchor: { ...anchor, left: 900, right: 990 } }).left).toBe(708);
    expect(popoverUnder({ ...base, rtl: true, anchor: { ...anchor, left: 0, right: 100 } }).left).toBe(4);
    expect(popoverUnder({ ...base, rtl: true, anchor: { ...anchor, top: 600, bottom: 644 } }).top).toBe(296);
  });
});
