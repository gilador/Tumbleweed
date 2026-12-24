// Per-person data (name, qualifications) must survive the schedule-mode switch and
// undo, and a picked person is assigned by id, not by name.
import { readFileSync } from "fs";
import { resolve } from "path";

jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));

// The hooks under test only use useRecoilState, so a plain holder stands in for it.
let mockState: any;
jest.mock("recoil", () => ({
  ...jest.requireActual("recoil"),
  useRecoilState: () => [
    mockState,
    (update: (prev: any) => any) => {
      mockState = update(mockState);
    },
  ],
}));

import { useScheduleMode } from "../useScheduleMode";
import { useAssignmentHandlers } from "../useAssignmentHandlers";
import { captureSnapshot, restoreSnapshot } from "../useIntensityChange";
import { getActiveRosterFromState } from "../../stores/shiftStore";
import { createEmptyRoster, User } from "../../models/index";

const posts = [{ id: "post-0", value: "בר" }];
const hours = [
  { id: "hour-1", value: "08:00" },
  { id: "hour-2", value: "13:00" },
];

function buildState(users: User[]): any {
  const roster = createEmptyRoster("Test", "roster-1");
  roster.posts = posts;
  roster.hours = hours;
  roster.assignments = [[null, null]];
  return {
    rosters: [roster],
    activeRosterId: "roster-1",
    userShiftData: users.map((user) => ({
      user,
      constraints: [
        hours.map((h) => ({ postID: "post-0", hourID: h.id, availability: true })),
      ],
      constraintsByRoster: {},
      totalAssignments: 0,
    })),
    selectedShiftCount: 2,
  };
}

const editUser = (id: string, patch: Partial<User>) => {
  mockState = {
    ...mockState,
    userShiftData: mockState.userShiftData.map((u: any) =>
      u.user.id === id ? { ...u, user: { ...u.user, ...patch } } : u
    ),
  };
};

describe("weekly -> daily -> weekly", () => {
  it("keeps the current person and restores the cached availability", () => {
    mockState = buildState([{ id: "u1", name: "דנה" }]);
    useScheduleMode().switchTo7D();
    // Mark one weekly cell unavailable, on a day the daily view does not show.
    mockState.userShiftData[0].constraints[0][3].availability = false;
    const weekly = mockState.userShiftData[0].constraints;

    useScheduleMode().switchTo24H();
    editUser("u1", { name: "דנה כהן", qualificationIds: ["q1"] });
    useScheduleMode().switchTo7D();

    const person = mockState.userShiftData[0];
    expect(person.user).toEqual({ id: "u1", name: "דנה כהן", qualificationIds: ["q1"] });
    expect(person.constraints).toEqual(weekly);
    expect(person.constraintsByRoster["roster-1"]).toEqual(weekly);
  });
});

describe("assigning a picked person", () => {
  const twins = [
    { id: "u1", name: "דנה" },
    { id: "u2", name: "דנה" },
  ];

  it("assigns the second of two people with the same name", () => {
    mockState = buildState(twins);
    useAssignmentHandlers().handleAssignmentNameUpdate(0, 1, "דנה", "u2");
    expect(getActiveRosterFromState(mockState).assignments[0][1]).toBe("u2");
  });

  it("still stores a name that matches no person as a custom cell name", () => {
    mockState = buildState(twins);
    useAssignmentHandlers().handleAssignmentNameUpdate(0, 1, "אורח");
    const roster = getActiveRosterFromState(mockState);
    expect(roster.assignments[0][1]).toBeNull();
    expect(roster.customCellDisplayNames?.["0-1"]).toBe("אורח");
  });

  it("an empty name removes the person from the cell and leaves no custom name", () => {
    mockState = buildState(twins);
    useAssignmentHandlers().handleAssignmentNameUpdate(0, 1, "דנה", "u2");
    useAssignmentHandlers().handleAssignmentNameUpdate(0, 1, "");
    const roster = getActiveRosterFromState(mockState);
    expect(roster.assignments[0][1]).toBeNull();
    expect(roster.customCellDisplayNames).toEqual({});
  });

  it("every picker in the table view passes the picked person's id", () => {
    const table = readFileSync(
      resolve(__dirname, "../../components/AvailabilityTableView.tsx"),
      "utf8"
    );
    expect(table).toContain("users[nextIdx].name, users[nextIdx].id)");
    expect(table).toContain("assignShiftIndex, name, userId ?? undefined)");
    expect(table).toContain("pi, si, name, userId ?? undefined)");
    expect(table).toContain("onAssignmentEdit?.(postIndex, hourIndex, newUserName, userId)");
  });
});

describe("undo of a shift-count change", () => {
  it("restores the grids but keeps each person's current details", () => {
    const state = buildState([{ id: "u1", name: "דנה" }]);
    const snapshot = captureSnapshot(state);
    const current = { id: "u1", name: "דנה כהן", qualificationIds: ["q1"] };
    const after = {
      ...state,
      userShiftData: [{ ...state.userShiftData[0], user: current, constraints: [[]] }],
    };

    const restored = restoreSnapshot(after, snapshot);

    expect(restored.userShiftData[0].user).toEqual(current);
    expect(restored.userShiftData[0].constraints).toEqual(state.userShiftData[0].constraints);
    expect(getActiveRosterFromState(restored).hours).toEqual(hours);
  });
});
