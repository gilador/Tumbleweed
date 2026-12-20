import type { RosterState, UserShiftData } from "@/models";
import { processRtl, shapeHebrew, VISUAL_TEXT_OPTIONS } from "@/service/pdf/rtlText";
import { encodeFlatHour } from "@/service/weeklyScheduleUtils";

// Capture calls to doc.text(text, x, y, options)
type TextCall = [string, number, number, Record<string, unknown>];
const textCalls: TextCall[] = [];
const mockDoc = {
  setFontSize: jest.fn(),
  setFont: jest.fn(),
  setTextColor: jest.fn(),
  setFillColor: jest.fn(),
  setDrawColor: jest.fn(),
  setLineWidth: jest.fn(),
  rect: jest.fn(),
  line: jest.fn(),
  text: jest.fn((...args: unknown[]) => {
    textCalls.push(args as TextCall);
  }),
  // every glyph 0.55 em wide
  getStringUnitWidth: jest.fn((text: string) => [...text].length * 0.55),
  addPage: jest.fn(),
  output: jest.fn(() => new Blob()),
  internal: { pageSize: { width: 297, height: 210 }, scaleFactor: 72 / 25.4 },
  addFileToVFS: jest.fn(),
  addFont: jest.fn(),
};

jest.mock("jspdf", () => ({
  __esModule: true,
  default: jest.fn(() => mockDoc),
}));

jest.mock("@/service/pdf/registerFonts", () => ({
  registerFonts: jest.fn(),
}));

import { generateRosterPdf, getRosterPdfTitle } from "../pdf/generateRosterPdf";

const baseRoster: RosterState = {
  id: "r1",
  name: "",
  posts: [{ id: "p1", value: "Bar" }],
  hours: [{ id: "h1", value: "08:00" }],
  endTime: "18:00",
  assignments: [[null]],
  scheduleMode: "24h",
  startDate: "2026-01-01",
  customCellDisplayNames: {},
} as unknown as RosterState;

function weeklyRoster(posts: number, staff: number): { roster: RosterState; users: UserShiftData[] } {
  const hours: { id: string; value: string }[] = [];
  for (let d = 0; d < 7; d++) for (const t of ["08:00", "13:00"]) hours.push({ id: `h${d}${t}`, value: encodeFlatHour(d, t) });
  let k = 0;
  const roster = {
    ...baseRoster,
    posts: Array.from({ length: posts }, (_, i) => ({ id: `p${i}`, value: `עמדה ${i + 1}` })),
    hours,
    scheduleMode: "7d",
    startDate: "2026-12-19",
    assignments: Array.from({ length: posts }, () => hours.map(() => `u${(k++ % staff) + 1}`)),
  } as unknown as RosterState;
  const users = Array.from({ length: staff }, (_, i) => ({
    user: { id: `u${i + 1}`, name: `עובד ${i + 1}` },
  })) as unknown as UserShiftData[];
  return { roster, users };
}

const drawn = () => textCalls.map((c) => c[0]);

beforeEach(() => {
  textCalls.length = 0;
  jest.clearAllMocks();
});

describe("generateRosterPdf title", () => {
  it("uses rosterLabel as fallback when roster.name is empty (Hebrew locale)", async () => {
    await generateRosterPdf({ roster: baseRoster, userShiftData: [], locale: "he-IL", rosterLabel: "סידור" });
    expect(textCalls[0][0]).toBe(processRtl("סידור"));
  });

  it("uses roster.name when available, ignoring rosterLabel", async () => {
    // was the known failure: rosterLabel used to win over the roster's own name
    await generateRosterPdf({
      roster: { ...baseRoster, name: "Morning Shift" },
      userShiftData: [],
      locale: "he-IL",
      rosterLabel: "סידור",
    });
    expect(textCalls[0][0]).toBe("Morning Shift");
  });

  it("falls back to the app language's word for schedule", async () => {
    await generateRosterPdf({ roster: baseRoster, userShiftData: [], locale: "en-US" });
    expect(textCalls[0][0]).toBe("Schedule");
    textCalls.length = 0;
    await generateRosterPdf({ roster: baseRoster, userShiftData: [], locale: "he-IL" });
    expect(textCalls[0][0]).toBe(processRtl("סידור"));
  });

  it("weekly title follows the locale and uses an en dash in the date range only", () => {
    const { roster } = weeklyRoster(1, 1);
    expect(getRosterPdfTitle(roster, "he-IL")).toBe("סידור 19.12–25.12");
    expect(getRosterPdfTitle(roster, "en-US")).toBe("Schedule 19.12–25.12");
    expect(getRosterPdfTitle({ ...roster, name: "Kitchen" }, "en-US")).toBe("Kitchen 19.12–25.12");
    expect(getRosterPdfTitle(roster, "he-IL")).not.toContain("—");
  });
});

describe("generateRosterPdf weekly matrix", () => {
  it("fits 7 posts × 7 days × 2 shifts on one page", async () => {
    const { roster, users } = weeklyRoster(7, 14);
    await generateRosterPdf({ roster, userShiftData: users, locale: "he-IL" });
    expect(mockDoc.addPage).not.toHaveBeenCalled();
  });

  it("draws names and post names with digits intact and the space kept (Hebrew)", async () => {
    const { roster, users } = weeklyRoster(7, 14);
    await generateRosterPdf({ roster, userShiftData: users, locale: "he-IL" });
    const texts = drawn();
    expect(texts).toContain("12 דבוע"); // עובד 12
    expect(texts).toContain("10 דבוע"); // עובד 10
    expect(texts).toContain("7 הדמע"); // עמדה 7
    expect(texts).toContain("19.12 תבש"); // שבת 19.12
    expect(texts.some((t) => t.includes("21דבוע") || t.includes("דבוע21"))).toBe(false);
    expect(texts[0]).toBe(processRtl("סידור 19.12–25.12"));
  });

  it("tells jsPDF not to reorder the already-visual text", async () => {
    const { roster, users } = weeklyRoster(7, 14);
    await generateRosterPdf({ roster, userShiftData: users, locale: "he-IL" });
    for (const call of textCalls) expect(call[3]).toMatchObject(VISUAL_TEXT_OPTIONS);
  });

  it("lays out the English export left to right with the same text fix", async () => {
    const { roster, users } = weeklyRoster(7, 14);
    await generateRosterPdf({ roster, userShiftData: users, locale: "en-US" });
    const texts = drawn();
    expect(texts[0]).toBe("Schedule 19.12–25.12");
    expect(texts).toContain(shapeHebrew("עובד 12"));
    expect(texts).toContain("Post");
    const post = textCalls.find((c) => c[0] === "Post")!;
    const firstPost = textCalls.find((c) => c[0] === shapeHebrew("עמדה 1"))!;
    expect(post[1]).toBeLessThan(100); // post column on the left
    expect(firstPost[3]).toMatchObject({ align: "left" });
  });

  it("puts the post column on the right in Hebrew", async () => {
    const { roster, users } = weeklyRoster(7, 14);
    await generateRosterPdf({ roster, userShiftData: users, locale: "he-IL" });
    const post = textCalls.find((c) => c[0] === processRtl("עמדה"))!;
    expect(post[1]).toBeGreaterThan(200);
    expect(post[3]).toMatchObject({ align: "right" });
  });

  it("writes the footer once, small, on the last page", async () => {
    const { roster, users } = weeklyRoster(7, 14);
    await generateRosterPdf({ roster, userShiftData: users, locale: "he-IL" });
    expect(drawn().filter((t) => t === "Powered by Tumbleweed")).toHaveLength(1);
    expect(drawn()[drawn().length - 1]).toBe("Powered by Tumbleweed");
  });
});

describe("generateRosterPdf daily", () => {
  it("draws custom cell names and leaves unassigned cells empty", async () => {
    await generateRosterPdf({
      roster: {
        ...baseRoster,
        hours: [
          { id: "h1", value: "08:00" },
          { id: "h2", value: "13:00" },
        ],
        assignments: [[null, null]],
        customCellDisplayNames: { "0-0": "עובד 1" },
      } as unknown as RosterState,
      userShiftData: [],
      locale: "en-US",
    });
    const texts = drawn();
    expect(texts).toContain(shapeHebrew("עובד 1"));
    expect(texts).toContain("08:00–13:00");
    expect(texts).toContain("13:00–18:00");
    expect(texts).not.toContain("—");
    expect(mockDoc.addPage).not.toHaveBeenCalled();
  });
});
