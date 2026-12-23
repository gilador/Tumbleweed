/** Hand edits against a post's requirements: the cell's mark, the pickers' notes and order, the banner's count. */
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("react-dom", () => ({ ...jest.requireActual("react-dom"), createPortal: (node: unknown) => node }));
jest.mock("react-i18next", () => {
  const he = jest.requireActual("../../locales/he.json");
  const t = (key: string, o: Record<string, unknown> = {}) =>
    String(he[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(o[name]));
  return { useTranslation: () => ({ t, i18n: { language: "he" } }) };
});

import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { renderToStaticMarkup } from "react-dom/server";
import { RecoilRoot, useRecoilValue } from "recoil";
import type { PostRequirement } from "../../models";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getActionHint } from "../../service/actionHint";
import { activeRosterConflictsSelector } from "../../stores/assignmentConflictsStore";
import { initialLoadState, shiftState, type ShiftState } from "../../stores/shiftStore";
import { ReassignSheet } from "../mobile/ReassignSheet";
import { AssignWorkerPopover } from "../schedule/AssignWorkerPopover";
import { candidateNoteText, conflictText } from "../schedule/ConflictIcon";
import { WhoCell } from "../schedule/WhoCell";
import { WeeklyRosterGrid } from "../WeeklyRosterGrid";

const { t } = useTranslation(); // the mock above: the real Hebrew texts, no hooks

const QUALIFICATIONS = [
  { id: "q-aid", name: "עזרה ראשונה" },
  { id: "q-drive", name: "נהג" },
];
const DRIVER: PostRequirement[] = [{ qualificationId: "q-drive", level: "required" }];

/** Two posts, one shift: מאיה (holds nothing) at משלוחים, בן (a driver) at קופה; דנה drives, תום does not. */
function state(requirements?: PostRequirement[]): ShiftState {
  const roster = initialLoadState.rosters[0];
  const person = (id: string, name: string, qualificationIds?: string[]) => ({
    user: { id, name, ...(qualificationIds && { qualificationIds }) },
    constraints: [],
    totalAssignments: 0,
  });
  return {
    ...initialLoadState,
    qualifications: QUALIFICATIONS,
    activeRosterId: roster.id,
    rosters: [
      {
        ...roster,
        posts: [{ id: "p0", value: "משלוחים", ...(requirements && { requirements }) }, { id: "p1", value: "קופה" }],
        hours: [{ id: "h0", value: "08:00" }],
        assignments: [["maya"], ["ben"]],
        customCellDisplayNames: {},
      },
    ],
    userShiftData: [
      person("maya", "מאיה"),
      person("tom", "תום"),
      person("ben", "בן", ["q-drive"]),
      person("dana", "דנה", ["q-drive"]),
    ],
  };
}

const render = (s: ShiftState, node: ReactElement) =>
  renderToStaticMarkup(
    <RecoilRoot initializeState={({ set }) => set(shiftState, s)}>
      <TooltipProvider>{node}</TooltipProvider>
    </RecoilRoot>
  );

/** The names in the order they are listed. */
const order = (html: string, names = ["מאיה", "תום", "בן", "דנה"]) =>
  [...names].sort((a, b) => html.indexOf(`>${a}<`) - html.indexOf(`>${b}<`));

describe("texts", () => {
  const conflict = (unqualified: string[], over = {}) => ({ otherPosts: [], unavailable: false, unqualified, ...over });

  it("names one or several missing qualifications, after the existing problems", () => {
    expect(conflictText(t, conflict(["q-drive"]), QUALIFICATIONS)).toBe("חסרה הסמכה: נהג");
    expect(conflictText(t, conflict(["q-aid", "q-drive"]), QUALIFICATIONS)).toBe("חסרה הסמכה: עזרה ראשונה, נהג");
    expect(conflictText(t, conflict(["q-drive"], { unavailable: true }), QUALIFICATIONS)).toBe("אין זמינות במשמרת זו · חסרה הסמכה: נהג");
    expect(candidateNoteText(t, { kind: "unqualified", unqualified: ["q-aid", "q-drive"] }, QUALIFICATIONS)).toBe("ללא הסמכה: עזרה ראשונה, נהג");
  });

  it("an id the team's list does not know reads as unknown, once", () => {
    expect(conflictText(t, conflict(["q-x"]), [])).toBe("חסרה הסמכה: הסמכה לא מזוהה");
    expect(candidateNoteText(t, { kind: "unqualified", unqualified: ["q-drive", "q-x", "q-y"] }, QUALIFICATIONS)).toBe("ללא הסמכה: נהג, הסמכה לא מזוהה");
  });

  it("the other kinds read as before", () => {
    expect(conflictText(t, conflict([], { otherPosts: ["קופה"], unavailable: true }), QUALIFICATIONS)).toBe("שיבוץ נוסף בקופה באותה משמרת · אין זמינות במשמרת זו");
    expect(candidateNoteText(t, { kind: "unavailable" }, QUALIFICATIONS)).toBe("אין זמינות");
    expect(candidateNoteText(t, { kind: "elsewhere", postName: "קופה" }, QUALIFICATIONS)).toBe("כבר בקופה");
  });
});

describe("a cell's mark", () => {
  it("the day card's cell: the amber triangle with the text in its native tooltip", () => {
    const html = render(
      state(DRIVER),
      <WhoCell pi={0} si={0} assignedUser={{ id: "maya", name: "מאיה" }} isHighlighted={false} isLocked={false}
        conflict={{ otherPosts: [], unavailable: false, unqualified: ["q-drive"] }} />
    );
    expect(html).toContain('title="חסרה הסמכה: נהג" data-testid="conflict-icon"');
  });

  const grid = (s: ShiftState) => {
    const r = s.rosters[0];
    return render(s, <WeeklyRosterGrid posts={r.posts} hours={Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, value: "08:00" }))}
      assignments={r.assignments} userShiftData={s.userShiftData} endTime="" customCellDisplayNames={{}} startDate="2026-01-04" />);
  };

  it("the week grid's cell: the same mark, and the text in the cell's label", () => {
    const html = grid(state(DRIVER));
    expect(html.match(/data-testid="conflict-icon"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="מאיה. חסרה הסמכה: נהג"');
  });

  it("no mark without a requirement, or for an unmet preference", () => {
    expect(grid(state())).not.toContain("conflict-icon");
    expect(grid(state([{ qualificationId: "q-drive", level: "preferred" }]))).not.toContain("conflict-icon");
  });
});

describe("the banner's count", () => {
  const hintFor = (s: ShiftState) => {
    let conflictCount = -1;
    function Probe() {
      conflictCount = useRecoilValue(activeRosterConflictsSelector).count;
      return null;
    }
    render(s, <Probe />);
    return getActionHint({ posts: 2, staff: 4, opHours: 8, hasAssignments: true, isOptimized: true, selectedShiftCount: 1, conflictCount }).hint;
  };

  it("includes a cell whose person is not qualified", () => {
    expect(hintFor(state(DRIVER))).toEqual({ key: "hintConflicts", count: 1 });
    expect(hintFor(state())?.key).not.toBe("hintConflicts");
  });
});

describe("pickers: qualified and free first, unqualified last with the note, all selectable", () => {
  const popover = (s: ShiftState) =>
    render(s, <AssignWorkerPopover open anchorEl={null} users={s.userShiftData.map((u) => u.user)} onSelect={() => {}} onClose={() => {}}
      slot={{ postIndex: 0, shiftIndex: 0 }} />);
  const sheet = (s: ShiftState) =>
    render(s, <ReassignSheet postIndex={0} hourIndex={0} postName="משלוחים" timeRange="" currentUserId="maya" userShiftData={s.userShiftData}
      onAssign={() => {}} onClose={() => {}} />);

  // the popover portals into document.body (createPortal is mocked to render in place)
  beforeAll(() => {
    (globalThis as { document?: unknown }).document = { body: {} };
    jest.spyOn(console, "error").mockImplementation(() => {}); // useLayoutEffect in a server render
  });
  afterAll(() => {
    delete (globalThis as { document?: unknown }).document;
    jest.restoreAllMocks();
  });

  for (const [name, picker] of [["day view popover", popover], ["phone sheet", sheet]] as const) {
    it(name, () => {
      const html = picker(state(DRIVER));
      expect(order(html)).toEqual(["דנה", "בן", "מאיה", "תום"]);
      expect(html.match(/>ללא הסמכה: נהג</g)).toHaveLength(2);
      expect(html).toContain(">כבר בקופה<");
      expect(html).not.toContain("disabled");
    });

    it(`${name}: no requirements, the same order and notes as before`, () => {
      const html = picker(state());
      expect(order(html)).toEqual(["מאיה", "תום", "דנה", "בן"]);
      expect(html.match(/data-testid="candidate-note"/g)).toHaveLength(1);
      expect(html).not.toContain("הסמכה");
      expect(html).not.toContain("amber");
    });
  }
});
