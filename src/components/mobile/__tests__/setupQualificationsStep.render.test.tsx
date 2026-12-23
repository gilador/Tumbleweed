/** The setup card's optional third step, qualifications: its states, Skip and what it offers. */
jest.mock("react-i18next", () => {
  const { heText } = require("../../qualifications/__fixtures__/mount");
  return { useTranslation: () => ({ t: heText, i18n: { language: "he" } }) };
});
jest.mock("recoil", () => require("../../qualifications/__fixtures__/mount").recoilMock());
jest.mock("@/components/elements/dialog", () => ({
  ...require("../../qualifications/__fixtures__/mount").dialogMock,
  DialogDescription: "p",
  DialogFooter: "div",
}));
jest.mock("@/components/elements/button", () => ({ Button: "button" }));
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../../../hooks/useBackToClose", () => ({ useBackToClose: jest.fn() }));
jest.mock("../../SharePopup", () => ({ SharePopup: () => null }));
jest.mock("../ShiftTimesCard", () => ({ ShiftTimesCard: () => null }));
jest.mock("../FloatingActionButton", () => ({ FloatingActionButton: () => null }));

import { shiftState, type ShiftState } from "../../../stores/shiftStore";
import { heText, mount, setAtoms, textOf, type Node } from "../../qualifications/__fixtures__/mount";
import { ROSTER, team } from "../../qualifications/__fixtures__/team";
import { AssignmentsTab } from "../AssignmentsTab";

const stored = new Map<string, string>();
beforeAll(() => {
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
  };
});
afterAll(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
beforeEach(() => stored.clear());

const none = () => {};

/** One post, four people, two shifts a day: posts and staff are done. */
function card({ posts = true, staff = true, qualifications = false } = {}) {
  const s = team();
  const hours = [{ id: "h0", value: "08:00" }, { id: "h1", value: "13:00" }];
  const roster = {
    ...s.rosters[0],
    id: ROSTER,
    posts: posts ? [{ id: "p1", value: "בר" }] : [],
    hours,
    assignments: posts ? [[null, null]] : [],
    startTime: "08:00",
    endTime: "18:00",
  };
  const state: ShiftState = {
    ...s,
    rosters: [roster],
    userShiftData: staff ? s.userShiftData : [],
    qualifications: qualifications ? s.qualifications : [],
  };
  setAtoms((set) => set(shiftState, state));
  const onGoToTab = jest.fn();
  const ui = mount(
    <AssignmentsTab
      posts={roster.posts}
      hours={hours}
      assignments={roster.assignments}
      userShiftData={state.userShiftData!}
      endTime="18:00"
      customCellDisplayNames={{}}
      isOptimizeDisabled={false}
      isAlreadyOptimized={false}
      optimizeButtonTitle=""
      onOptimize={async () => {}}
      onAssignmentChange={none}
      onClearAll={none}
      showInfo={none}
      showToastWithAction={() => ""}
      dismissToast={none}
      onGoToTab={onGoToTab}
    />
  );
  const step = (id: string) => ui.get(`setup-step-${id}`);
  const states = () => ["posts", "staff", "qualifications", "assign"].map((id) => step(id).props["data-state"]);
  const hint = (key: string) => ui.all((n: Node) => n.type === "p" && textOf(n) === heText(key)).length;
  const progress = () => textOf(ui.get("setup-progress"));
  return { ui, step, states, hint, progress, onGoToTab };
}

it.each([
  ["posts", { posts: false }, ["current", "done", "todo", "todo"]],
  ["staff", { staff: false }, ["done", "current", "todo", "todo"]],
])("todo, and marked optional, while %s are missing", (_, options, expected) => {
  const c = card(options);
  expect(c.states()).toEqual(expected);
  expect(textOf(c.step("qualifications"))).toContain("אופציונלי");
  expect(c.ui.has("setup-skip")).toBe(false);
  expect(c.hint("setupQualificationsHint")).toBe(0);
  expect(c.hint("emptyAssignmentsHint")).toBe(0);
});

it("current: add and skip, its own hint, and nothing about assigning", () => {
  const c = card();
  expect(c.states()).toEqual(["done", "done", "current", "todo"]);
  expect(c.step("qualifications").props["aria-current"]).toBe("step");
  expect(c.progress()).toBe("2 מתוך 4");
  expect(textOf(c.ui.get("setup-next"))).toBe("הוספת הסמכות");
  expect(textOf(c.ui.get("setup-skip"))).toBe("דילוג");
  expect(c.hint("setupQualificationsHint")).toBe(1);
  expect(c.hint("emptyAssignmentsHint")).toBe(0);
  c.ui.click(c.ui.get("setup-next"));
  expect(c.onGoToTab).toHaveBeenCalledWith("qualifications");
});

it("Skip: the step is skipped, progress moves, assign is current; remembered after a remount", () => {
  const c = card();
  c.ui.click(c.ui.get("setup-skip"));
  for (const after of [c, card()]) {
    expect(after.states()).toEqual(["done", "done", "skipped", "current"]);
    expect(after.progress()).toBe("3 מתוך 4");
    expect(textOf(after.step("qualifications"))).toBe("הסמכותאופציונלידולג");
    expect(after.ui.has("setup-next")).toBe(false);
    expect(after.ui.has("setup-skip")).toBe(false);
    expect(after.hint("emptyAssignmentsHint")).toBe(1);
    expect(after.hint("setupQualificationsHint")).toBe(0);
  }
});

it("done once the team has a qualification, also after a skip", () => {
  stored.set("tw-setup-qualifications-skipped", "1");
  const c = card({ qualifications: true });
  expect(c.states()).toEqual(["done", "done", "done", "current"]);
  expect(c.progress()).toBe("3 מתוך 4");
  expect(textOf(c.step("qualifications"))).toBe("הסמכותבוצע");
  expect(c.hint("emptyAssignmentsHint")).toBe(1);
});
