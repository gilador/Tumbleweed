/** The staff box's header on desktop: the quiet tools at the row's end and the "more" menu; the legacy header and the phone's sort menu stay as they were. */
const mockEffects: (() => void | (() => void))[] = [];
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useEffect: (effect: () => void | (() => void)) => void mockEffects.push(effect),
}));
jest.mock("react-i18next", () => {
  const { heText, locale } = require("../qualifications/__fixtures__/mount");
  const sort = locale("he").staffSort;
  const t = (key: string, options?: Record<string, unknown>) =>
    key.startsWith("staffSort.") ? sort[key.slice("staffSort.".length)] : heText(key, options);
  return { useTranslation: () => ({ t, i18n: { language: "he" } }) };
});
jest.mock("recoil", () => require("../qualifications/__fixtures__/mount").recoilMock());
jest.mock("@/components/elements/dialog", () => ({
  ...require("../qualifications/__fixtures__/mount").dialogMock,
  DialogFooter: "div",
}));
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));

import { readFileSync } from "fs";
import { resolve } from "path";
import type { ComponentProps } from "react";
import { shiftState } from "../../stores/shiftStore";
import { mount, setAtoms, textOf, type Node } from "../qualifications/__fixtures__/mount";
import { team } from "../qualifications/__fixtures__/team";
import { StaffSectionHeader, StaffSortMenu } from "../StaffSectionHeader";

type Ui = ReturnType<typeof mount>;
const SORTS = ["שם: א–ת", "שם: ת–א", "הכי הרבה שיבוצים קודם", "הכי מעט שיבוצים קודם"];
const TOOLS = ["staff-manage-qualifications", "staff-search-toggle", "staff-more"];
const read = (file: string) => readFileSync(resolve(__dirname, "..", file), "utf8");

const onSortChange = jest.fn();
const onClearAll = jest.fn();
const listeners = new Map<string, (event: unknown) => void>();
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");

beforeAll(() =>
  Object.defineProperty(globalThis, "document", {
    value: {
      activeElement: null,
      addEventListener: (type: string, run: (event: unknown) => void) => listeners.set(type, run),
      removeEventListener: (type: string) => listeners.delete(type),
    },
    configurable: true,
  })
);
afterAll(() => {
  if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
  else delete (globalThis as { document?: unknown }).document;
});
beforeEach(() => {
  jest.clearAllMocks();
  listeners.clear();
  setAtoms((set) => set(shiftState, team()));
});

/** The current layouts' header: arrangement C passes `qualificationsButton={false}`, the short window `narrow`. */
const desktop = (props: Partial<ComponentProps<typeof StaffSectionHeader>> = {}) =>
  mount(
    <StaffSectionHeader
      staffCount={4}
      avgShifts={0}
      allUserIds={[]}
      onBulkDelete={() => {}}
      stacked
      compact
      hideSelectionBar
      sortMode="name-desc"
      onSortChange={onSortChange}
      onClearAll={onClearAll}
      {...props}
    />
  );
const inside = (root: Node): Node[] => root.children.flatMap((c) => (typeof c === "string" ? [] : [c, ...inside(c)]));
const classes = (node: Node) => String(node.props.className).split(/\s+/);
const items = (ui: Ui) => inside(ui.get("staff-more-menu")).filter((n) => /^menuitem/.test(n.props.role ?? ""));

/** Opens the menu with stand-ins for its elements, and runs its effects: the document's listeners are then in `listeners`. */
function openMenu(ui: Ui) {
  mockEffects.length = 0;
  ui.click(ui.get("staff-more"));
  const button = ui.get("staff-more");
  const wrap = ui.all((n) => n.children.includes(button))[0];
  const focus = jest.fn();
  (button.ref as { current: unknown }).current = { focus };
  (wrap.ref as { current: unknown }).current = { contains: (target: unknown) => target === "inside" };
  mockEffects.forEach((run) => run());
  /** Sends a document event, then renders again. */
  const send = (type: string, event: Record<string, unknown>) => {
    const sent = { preventDefault: jest.fn(), defaultPrevented: false, ...event };
    listeners.get(type)!(sent);
    ui.fire(ui.get("staff-more-menu"), "onKeyDown", { key: "Shift" });
    return sent;
  };
  return { focus, send };
}

describe("the tools", () => {
  it("short window: the title, then Qualifications (with its word), Search and More at the row's end", () => {
    const ui = desktop({ narrow: true });
    const row = ui.get("staff-controls-row");
    expect(row.children.map((c) => (c as Node).type)).toEqual(["h2", "div"]);
    expect(textOf(row.children[0])).toBe("צוות");
    const tools = row.children[1] as Node;
    expect(classes(tools)).toContain("ms-auto");
    expect(inside(tools).filter((n) => n.type === "button").map((n) => n.props["data-testid"])).toEqual(TOOLS);
    expect(TOOLS.map((id) => textOf(ui.get(id)))).toEqual(["הסמכות", "", ""]);
    expect(ui.has("staff-sort")).toBe(false);
    expect(ui.has("staff-clear")).toBe(false);
  });

  it("arrangement C: Search then More, and no Qualifications button (the pane is the way in)", () => {
    const ui = desktop({ qualificationsButton: false });
    const tools = ui.get("staff-controls-row").children[1] as Node;
    expect(classes(tools)).toContain("ms-auto");
    expect(inside(tools).filter((n) => n.type === "button").map((n) => n.props["data-testid"])).toEqual(TOOLS.slice(1));
    expect(ui.text()).not.toContain("הסמכות");
  });

  it("ShiftManager keeps the button only where there is no pane: the short window", () => {
    const page = read("ShiftManager.tsx");
    const header = page.slice(page.indexOf("<StaffSectionHeader"), page.indexOf("/>", page.indexOf("<StaffSectionHeader")));
    expect(header).toContain("qualificationsButton={isShort}");
    expect(header).toContain("narrow={isShort}");
  });

  it("are quiet: no border class (index.css fills and raises those), muted until hovered, with a focus ring", () => {
    const ui = desktop();
    for (const id of TOOLS) {
      const own = classes(ui.get(id));
      expect(own.filter((c) => /^(border|shadow|bg-)/.test(c))).toEqual([]);
      expect(own).toEqual(
        expect.arrayContaining(["h-7", "text-muted-foreground", "hover:bg-muted", "hover:text-foreground", "focus-visible:ring-2"])
      );
    }
    for (const id of TOOLS.slice(1)) expect(classes(ui.get(id))).toContain("w-7");
  });

  it("an open search row or menu shows on its button", () => {
    const ui = desktop();
    for (const id of TOOLS.slice(1)) {
      expect(ui.get(id).props["aria-expanded"]).toBe(false);
      ui.click(ui.get(id));
      expect(ui.get(id).props["aria-expanded"]).toBe(true);
      expect(classes(ui.get(id))).toEqual(expect.arrayContaining(["bg-muted", "text-foreground"]));
      expect(classes(ui.get(id))).not.toContain("text-muted-foreground");
    }
  });
});

describe('the "more" menu', () => {
  it("a named menu button; the sort choices under their heading, a divider, then removing everyone", () => {
    const ui = desktop();
    expect(ui.get("staff-more").props).toMatchObject({
      "aria-label": "פעולות נוספות",
      title: "פעולות נוספות",
      "aria-haspopup": "menu",
    });
    expect(ui.has("staff-more-menu")).toBe(false);
    openMenu(ui);
    const menu = ui.get("staff-more-menu");
    expect(menu.props.role).toBe("menu");
    expect(items(ui).map(textOf)).toEqual([...SORTS, "הסרת כל אנשי הצוות"]);
    expect(items(ui).map((n) => n.props.role)).toEqual([...SORTS.map(() => "menuitemradio"), "menuitem"]);
    expect(items(ui).map((n) => n.props["aria-checked"])).toEqual([false, true, false, false, undefined]);
    const [group, divider, clear] = menu.children as Node[];
    expect(textOf(group.children[0])).toBe("מיון אנשי הצוות");
    expect(group.props["aria-labelledby"]).toBe((group.children[0] as Node).props.id);
    expect(divider.props.role).toBe("separator");
    expect(clear.props["data-testid"]).toBe("staff-clear");
    expect(classes(clear)).toContain("text-destructive");
  });

  it("choosing a sort applies it, closes the menu and returns the focus", () => {
    const ui = desktop();
    const { focus } = openMenu(ui);
    ui.click(items(ui)[2]);
    expect(onSortChange.mock.calls).toEqual([["assignments-desc"]]);
    expect(onClearAll).not.toHaveBeenCalled();
    expect(ui.has("staff-more-menu")).toBe(false);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("removing everyone asks first (onClearAll opens the confirmation) and closes the menu", () => {
    const ui = desktop();
    openMenu(ui);
    ui.click(ui.get("staff-clear"));
    expect(onClearAll).toHaveBeenCalledTimes(1);
    expect(ui.has("staff-more-menu")).toBe(false);
  });

  it("with no staff: the sort choices only, and no divider", () => {
    const ui = desktop({ staffCount: 0 });
    openMenu(ui);
    expect(items(ui).map(textOf)).toEqual(SORTS);
    expect(inside(ui.get("staff-more-menu")).filter((n) => n.props.role === "separator")).toEqual([]);
  });

  it("Escape closes it, returns the focus and is not passed on to the page", () => {
    const ui = desktop();
    const { focus, send } = openMenu(ui);
    const sent = send("keydown", { key: "Escape" });
    expect(sent.preventDefault).toHaveBeenCalled();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(ui.has("staff-more-menu")).toBe(false);
  });

  it("a press outside closes it, one inside does not", () => {
    const ui = desktop();
    const { send } = openMenu(ui);
    send("mousedown", { target: "inside" });
    expect(ui.has("staff-more-menu")).toBe(true);
    send("mousedown", { target: "outside" });
    expect(ui.has("staff-more-menu")).toBe(false);
  });

  it("Up and Down go round all the items, the last one too", () => {
    const ui = desktop();
    openMenu(ui);
    const doc = document as unknown as { activeElement: unknown };
    const stops = items(ui).map((n) => ({ role: n.props.role, focus() { doc.activeElement = this; } }));
    const menu = ui.get("staff-more-menu");
    (menu.ref as { current: unknown }).current = {
      querySelectorAll: (selector: string) => stops.filter((s) => selector.includes(`"${s.role}"`)),
    };
    const press = (key: string) => {
      ui.key(ui.get("staff-more-menu"), key);
      return stops.indexOf(doc.activeElement as (typeof stops)[number]);
    };
    doc.activeElement = stops[3];
    expect([press("ArrowDown"), press("ArrowDown"), press("ArrowUp")]).toEqual([4, 0, 4]);
  });
});

it("the legacy header: the title's own row, the bordered pill, and none of the tools", () => {
  const onAdd = jest.fn();
  const ui = mount(
    <StaffSectionHeader staffCount={4} avgShifts={1} onAdd={onAdd} allUserIds={[]} onBulkDelete={() => {}} />
  );
  const row = ui.get("staff-controls-row");
  expect(row.props.className).toBe("flex items-center gap-2 flex-none px-1 pb-2");
  const buttons = ui.all((n) => n.type === "button");
  expect(buttons.map(textOf)).toEqual(["הוסף"]);
  expect(buttons[0].props.className).toBe(
    "inline-flex items-center gap-1 h-[26px] px-3 rounded-control border border-border bg-background text-foreground text-xs font-medium hover:bg-muted"
  );
  ui.click(buttons[0]);
  expect(onAdd).toHaveBeenCalledTimes(1);
});

it("the phone's sort menu: only the four choices, 44px each, opening from the button's end", () => {
  const ui = mount(
    <StaffSortMenu value="name-asc" onChange={onSortChange} triggerClassName="phone" iconSize={18} menuAlign="end" itemClassName="min-h-[44px]" />
  );
  expect(ui.get("staff-sort").props).toMatchObject({ className: "phone", "aria-label": "מיון אנשי הצוות", "aria-expanded": false });
  ui.click(ui.get("staff-sort"));
  const menu = ui.get("staff-sort-menu");
  expect(menu.props.className).toBe(
    "absolute top-full end-0 mt-1 w-max min-w-[10rem] bg-popover text-popover-foreground border rounded-lg shadow-lg z-50 p-1"
  );
  const choices = menu.children as Node[];
  expect(choices.map(textOf)).toEqual(SORTS);
  for (const choice of choices) {
    expect(choice.props.role).toBe("menuitemradio");
    expect(choice.props.className).toBe(
      "flex w-full items-center gap-2 px-2 py-1.5 rounded-md text-sm text-start whitespace-nowrap hover:bg-accent focus:bg-accent focus:outline-none min-h-[44px]"
    );
  }
  ui.click(choices[1]);
  expect(onSortChange.mock.calls).toEqual([["name-desc"]]);
  expect(ui.has("staff-sort-menu")).toBe(false);
});
