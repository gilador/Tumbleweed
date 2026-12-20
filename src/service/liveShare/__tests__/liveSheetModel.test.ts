import { createEmptyRoster, type RosterState, type UserShiftData } from "@/models";
import { encodeFlatHour } from "@/service/weeklyScheduleUtils";
import {
  buildLiveSheetModel,
  computeLiveSignature,
  formatPublishTime,
  liveSheetDayLabel,
  META_ROWS,
} from "../liveSheetModel";

const fmt = (d: Date) => `T(${d.toISOString()})`;
const NOW = new Date("2026-12-19T12:30:00Z");

function user(id: string, name: string): UserShiftData {
  return { user: { id, name }, constraints: [], totalAssignments: 0 };
}

const USERS = [user("u1", "Dana"), user("u2", "עובד 12")];

function dailyRoster(): RosterState {
  return {
    ...createEmptyRoster("Kitchen", "r1"),
    scheduleMode: "24h",
    endTime: "18:00",
    posts: [
      { id: "p1", value: "Grill" },
      { id: "p2", value: "Bar" },
    ],
    hours: [
      { id: "h1", value: "08:00" },
      { id: "h2", value: "13:00" },
    ],
    assignments: [
      ["u1", null],
      ["u2", "u1"],
    ],
  };
}

/** A week starting Saturday 19.12.2026, two shifts a day. */
function weeklyRoster(): RosterState {
  const hours = [];
  for (let d = 0; d < 7; d++) {
    hours.push({ id: `h${d}a`, value: encodeFlatHour(d, "08:00") });
    hours.push({ id: `h${d}b`, value: encodeFlatHour(d, "13:00") });
  }
  const assignments: (string | null)[][] = [Array.from({ length: 14 }, (_, i) => (i === 0 ? "u2" : null))];
  return {
    ...createEmptyRoster("שבוע", "r2"),
    scheduleMode: "7d",
    startDate: "2026-12-19",
    endTime: "18:00",
    posts: [{ id: "p1", value: "Grill" }],
    hours,
    assignments,
    customCellDisplayNames: { "0-3": "Guest" },
  };
}

const texts = (row: { text: string }[]) => row.map((c) => c.text);

describe("buildLiveSheetModel: daily roster", () => {
  const model = buildLiveSheetModel({
    roster: dailyRoster(),
    userShiftData: USERS,
    locale: "en-US",
    now: NOW,
    previousPublishedAt: null,
    formatDateTime: fmt,
  });

  it("puts the title, update times and a spacer above the table", () => {
    expect(model.title).toBe("Kitchen");
    expect(model.rows[0][0]).toMatchObject({ text: "Kitchen", bold: true });
    expect(model.rows[1][0].text).toBe(`Last updated: T(${NOW.toISOString()})`);
    expect(model.rows[2][0].text).toBe("Previous update: none");
    expect(texts(model.rows[3]).every((t) => t === "")).toBe(true);
  });

  it("has a header with en-dash time ranges and one row per post", () => {
    expect(texts(model.rows[META_ROWS])).toEqual(["Post", "08:00–13:00", "13:00–18:00"]);
    expect(texts(model.rows[META_ROWS + 1])).toEqual(["Grill", "Dana", ""]);
    expect(texts(model.rows[META_ROWS + 2])).toEqual(["Bar", "עובד 12", "Dana"]);
    expect(model.rows).toHaveLength(META_ROWS + 3);
  });

  it("merges the title rows across the table, freezes the header, LTR in English", () => {
    expect(model.merges).toEqual(
      [0, 1, 2].map((r) => ({ startRow: r, endRow: r + 1, startCol: 0, endCol: 3 }))
    );
    expect(model.frozenRows).toBe(META_ROWS + 1);
    expect(model.frozenColumns).toBe(0);
    expect(model.rtl).toBe(false);
    expect(model.columnWidths).toHaveLength(3);
    expect(model.table).toEqual({ startRow: META_ROWS, endRow: META_ROWS + 3, startCol: 0, endCol: 3 });
  });

  it("every row has the same width", () => {
    expect(new Set(model.rows.map((r) => r.length))).toEqual(new Set([3]));
  });

  it("has no em dashes anywhere", () => {
    expect(model.rows.flat().some((c) => c.text.includes("—"))).toBe(false);
  });
});

describe("buildLiveSheetModel: later publish and Hebrew", () => {
  it("shows the previous update time and is RTL in Hebrew", () => {
    const prev = "2026-12-18T08:00:00.000Z";
    const model = buildLiveSheetModel({
      roster: dailyRoster(),
      userShiftData: USERS,
      locale: "he-IL",
      now: NOW,
      previousPublishedAt: prev,
      formatDateTime: fmt,
    });
    expect(model.rows[1][0].text).toBe(`עודכן לאחרונה: T(${NOW.toISOString()})`);
    expect(model.rows[2][0].text).toBe(`העדכון הקודם: T(${prev})`);
    expect(model.rows[META_ROWS][0].text).toBe("עמדה");
    expect(model.rtl).toBe(true);
  });

  it("says none on the first Hebrew publish", () => {
    const model = buildLiveSheetModel({
      roster: dailyRoster(),
      userShiftData: USERS,
      locale: "he-IL",
      now: NOW,
      previousPublishedAt: null,
      formatDateTime: fmt,
    });
    expect(model.rows[2][0].text).toBe("העדכון הקודם: אין");
  });

  it("falls back to a generic title when the roster has no name", () => {
    const roster = { ...dailyRoster(), name: "  " };
    const model = buildLiveSheetModel({ roster, userShiftData: USERS, locale: "he-IL", now: NOW, previousPublishedAt: null });
    expect(model.title).toBe("סידור");
  });
});

describe("buildLiveSheetModel: weekly roster", () => {
  const model = buildLiveSheetModel({
    roster: weeklyRoster(),
    userShiftData: USERS,
    locale: "he-IL",
    now: NOW,
    previousPublishedAt: null,
    formatDateTime: fmt,
  });
  const dayRow = model.rows[META_ROWS];
  const shiftRow = model.rows[META_ROWS + 1];
  const postRow = model.rows[META_ROWS + 2];

  it("is one matrix: post column + 7 days × 2 shifts", () => {
    expect(dayRow).toHaveLength(15);
    expect(dayRow[1].text).toBe("שבת 19.12");
    expect(dayRow[3].text).toBe("ראשון 20.12");
    expect(dayRow[2].text).toBe("");
    expect(shiftRow[1].text).toBe("08:00–13:00");
    expect(shiftRow[2].text).toBe("13:00–18:00");
  });

  it("merges each day header over its shifts and the corner over both header rows", () => {
    expect(model.merges).toContainEqual({ startRow: META_ROWS, endRow: META_ROWS + 1, startCol: 1, endCol: 3 });
    expect(model.merges).toContainEqual({ startRow: META_ROWS, endRow: META_ROWS + 1, startCol: 13, endCol: 15 });
    expect(model.merges).toContainEqual({ startRow: META_ROWS, endRow: META_ROWS + 2, startCol: 0, endCol: 1 });
    expect(model.frozenRows).toBe(META_ROWS + 2);
  });

  it("fills names, custom cell names and empty unassigned cells", () => {
    expect(postRow[0].text).toBe("Grill");
    expect(postRow[1].text).toBe("עובד 12");
    expect(postRow[4].text).toBe("Guest");
    expect(postRow[2].text).toBe("");
  });

  it("labels days in English with day.month", () => {
    expect(liveSheetDayLabel("2026-12-19", 0, "en-US")).toBe("Sat 19.12");
  });
});

describe("formatPublishTime", () => {
  it("is day.month.year and 24h time", () => {
    const d = new Date(2026, 11, 9, 7, 5);
    expect(formatPublishTime(d, "en-US")).toBe("09.12.2026 07:05");
    expect(formatPublishTime(d, "he-IL")).toBe("09.12.2026 07:05");
    expect(formatPublishTime(new Date(2026, 0, 1, 23, 59), "en-US")).toBe("01.01.2026 23:59");
  });
});

describe("computeLiveSignature", () => {
  it("is stable for the same roster", () => {
    expect(computeLiveSignature(dailyRoster(), USERS)).toBe(computeLiveSignature(dailyRoster(), USERS));
  });

  it("changes with assignments, names, posts, shifts and the roster name", () => {
    const base = computeLiveSignature(dailyRoster(), USERS);
    const r1 = dailyRoster();
    r1.assignments[0][1] = "u2";
    expect(computeLiveSignature(r1, USERS)).not.toBe(base);
    expect(computeLiveSignature(dailyRoster(), [user("u1", "Dana R"), USERS[1]])).not.toBe(base);
    expect(computeLiveSignature({ ...dailyRoster(), posts: [{ id: "p1", value: "Grill" }] }, USERS)).not.toBe(base);
    expect(computeLiveSignature({ ...dailyRoster(), name: "Other" }, USERS)).not.toBe(base);
    expect(computeLiveSignature({ ...dailyRoster(), endTime: "20:00" }, USERS)).not.toBe(base);
  });

  it("ignores ids that do not change what is shown", () => {
    const r = dailyRoster();
    r.posts = r.posts.map((p, i) => ({ ...p, id: `new-${i}` }));
    expect(computeLiveSignature(r, USERS)).toBe(computeLiveSignature(dailyRoster(), USERS));
  });
});
