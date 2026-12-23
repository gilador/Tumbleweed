/** The desktop getting-started card: its steps, its buttons and when it shows. */
jest.mock("react-i18next", () => require("../../qualifications/__fixtures__/mount").i18nMock);
jest.mock("recoil", () => require("../../qualifications/__fixtures__/mount").recoilMock());
jest.mock("@/components/elements/button", () => ({ Button: "button" }));
jest.mock("../../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../focusQualificationName", () => ({ focusQualificationName: jest.fn() }));

import { readFileSync } from "fs";
import { resolve } from "path";
import { manageQualificationsOpenState } from "../../../hooks/useManageQualificationsDialog";
import { shiftState, type ShiftState } from "../../../stores/shiftStore";
import { getAtom, heText, locale, mount, setAtoms, textOf } from "../../qualifications/__fixtures__/mount";
import { ROSTER, team } from "../../qualifications/__fixtures__/team";
import { focusQualificationName } from "../focusQualificationName";
import { SetupCard } from "../SetupCard";
import { useSetupCard } from "../useSetupCard";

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
beforeEach(() => {
  stored.clear();
  jest.clearAllMocks();
});

const onAddPost = jest.fn();
const onAddStaff = jest.fn();

/** Wired as in ShiftManager (its own wiring is checked against the source below). */
function Host() {
  const view = useSetupCard({ onAddPost, onAddStaff });
  return view && <SetupCard view={view} />;
}

/** One post, four people: posts and staff are done. */
function open({ posts = 1, staff = 4, qualifications = false, assigned = false, initialized = true } = {}) {
  const s = team();
  const state: ShiftState = {
    ...s,
    hasInitialized: initialized,
    rosters: [
      {
        ...s.rosters[0],
        id: ROSTER,
        posts: Array.from({ length: posts }, (_, i) => ({ id: `p${i}`, value: `עמדה ${i}` })),
        hours: [{ id: "h0", value: "08:00" }],
        assignments: Array.from({ length: posts }, () => [assigned ? s.userShiftData![0].user.id : null]),
        startTime: "08:00",
        endTime: "18:00",
      },
    ],
    userShiftData: s.userShiftData!.slice(0, staff),
    qualifications: qualifications ? s.qualifications : [],
  };
  setAtoms((set) => set(shiftState, state));
  const ui = mount(<Host />);
  return {
    ui,
    states: () => ["posts", "staff", "qualifications", "assign"].map((id) => ui.get(`setup-step-${id}`).props["data-state"]).join(" "),
    press: (id: string) => ui.click(ui.get(id)),
  };
}

it("a named section with the steps' states, both buttons, the progress and the hint", () => {
  const { ui, states } = open();
  const card = ui.get("setup-checklist");
  expect(card.type).toBe("section");
  const title = ui.all((n) => n.props.id === card.props["aria-labelledby"]);
  expect(title.map(textOf)).toEqual(["מתחילים"]);
  expect(states()).toBe("done done current todo");
  expect(ui.get("setup-step-qualifications").props["aria-current"]).toBe("step");
  expect(textOf(ui.get("setup-step-posts"))).toBe("עמדותבוצע");
  expect(textOf(ui.get("setup-step-qualifications"))).toContain("אופציונלי");
  expect(textOf(ui.get("setup-progress"))).toBe("2 מתוך 4");
  expect(textOf(ui.get("setup-next"))).toBe("הוספת הסמכות");
  expect(textOf(ui.get("setup-skip"))).toBe("דילוג");
  expect(textOf(ui.get("setup-hint"))).toBe(heText("setupQualificationsHint"));
});

it("Skip: skipped, in words too, and remembered; assign has a hint and no button", () => {
  const first = open();
  first.press("setup-skip");
  expect(stored.get("tw-setup-qualifications-skipped")).toBe("1");
  for (const { ui, states } of [first, open()]) {
    expect(states()).toBe("done done skipped current");
    expect(textOf(ui.get("setup-step-qualifications"))).toContain("דולג");
    expect(ui.has("setup-next")).toBe(false);
    expect(ui.has("setup-skip")).toBe(false);
    expect(textOf(ui.get("setup-hint"))).toBe(heText("setupAssignHint"));
  }
});

it("each step's button does its own thing", () => {
  const noPosts = open({ posts: 0 });
  expect(noPosts.states()).toBe("current done todo todo");
  expect(textOf(noPosts.ui.get("setup-next"))).toBe("הוספת עמדות");
  expect(noPosts.ui.has("setup-skip")).toBe(false);
  noPosts.press("setup-next");
  expect(onAddPost).toHaveBeenCalledTimes(1);

  const noStaff = open({ staff: 0 });
  expect(noStaff.states()).toBe("done current todo todo");
  expect(textOf(noStaff.ui.get("setup-next"))).toBe("הוספת צוות");
  noStaff.press("setup-next");
  expect(onAddStaff).toHaveBeenCalledTimes(1);

  open().press("setup-next");
  expect(getAtom(manageQualificationsOpenState)).toBe(true);
  expect(focusQualificationName).toHaveBeenCalledTimes(1);
});

it("too few people: the staff step is current and says why", () => {
  const { ui, states } = open({ posts: 3, staff: 1 });
  expect(states()).toBe("done current todo todo");
  expect(textOf(ui.get("setup-need-staff"))).toBe(heText("needMoreStaff", { count: 2 }));
});

it.each([
  ["the roster has an assignment", { assigned: true }, false],
  ["setup was done before", {}, true],
  ["the saved data is not read yet", { initialized: false }, false],
])("hidden when %s", (_, options, done) => {
  if (done) stored.set("tw-setup-done", "1");
  expect(open(options).ui.has("setup-checklist")).toBe(false);
});

it.each(["he", "en"] as const)("%s: the hints end without a full stop, and the last one names the real button", (language) => {
  const texts = locale(language) as Record<string, string>;
  expect(texts.setupQualificationsHint).not.toMatch(/\.$/);
  expect(texts.setupAssignHint).not.toMatch(/\.$/);
  expect(texts.setupAssignHint).toContain(`"${texts.findSchedule}"`);
});

it("both locales have the same keys", () => {
  expect(Object.keys(locale("en")).sort()).toEqual(Object.keys(locale("he")).sort());
});

describe("wiring", () => {
  const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");
  const manager = read("../../ShiftManager.tsx");
  const hook = read("../useSetupCard.ts");

  it("ShiftManager: the round + buttons' handlers; under the assistant's title, in the desktop arrangement only", () => {
    expect(manager).toContain("useSetupCard({ onAddPost: handleAddPost, onAddStaff: handleAddUser })");
    expect(manager).toMatch(/const setupCard = assistantColumnHeader && setupView \? <SetupCard view=\{setupView\}/);
    expect(manager).toContain("belowTitle={setupCard}");
  });

  it("setup is marked as done by the phone's rule", () => {
    const phone = read("../../mobile/MobileShell.tsx");
    const mark = "if (!setupDone && setupComplete) markSetupDone();";
    expect(phone).toContain(mark);
    expect(hook).toContain(mark);
  });
});
