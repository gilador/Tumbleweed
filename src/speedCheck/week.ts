import { createEmptyRoster, type Post, type UniqueString, type UserShiftData } from "../models";
import { getDefaultConstraints } from "../service/shiftManagerUtils";
import { encodeFlatHour } from "../service/weeklyScheduleUtils";
import type { PersistedShiftData } from "../stores/shiftStore";

const ROSTER_ID = "speed-check-roster";
const SHIFT_TIMES = ["06:00", "14:00", "22:00"];
const POSTS = ["Kitchen", "Bar", "Floor", "Host", "Grill", "Dishes", "Delivery", "Counter"];
const PEOPLE = [
  "Emma", "Liam", "Olivia", "Noah", "Ava", "Ben", "Chloe", "Ethan", "James", "Lucas",
  "Mia", "Sofia", "Daniel", "Grace", "Henry", "Isla", "Jack", "Kate", "Leo", "Maya",
  "Nina", "Oscar", "Paul", "Ruby", "Sam", "Tara", "Victor", "Wendy", "Zoe", "Adam",
];

/** The 30-person, 8-post week of docs/measurements.md: 168 shifts, everyone available, nobody assigned. */
export function speedCheckWeek(): PersistedShiftData {
  const posts: Post[] = POSTS.map((value, i) => ({ id: `post-${i + 1}`, value }));
  const hours: UniqueString[] = Array.from({ length: 7 }, (_, day) =>
    SHIFT_TIMES.map((time, i) => ({ id: `d${day}-h${i}`, value: encodeFlatHour(day, time) }))
  ).flat();
  const userShiftData: UserShiftData[] = PEOPLE.map((name, i) => ({
    user: { id: `staff-${i + 1}`, name },
    constraints: getDefaultConstraints(posts, hours),
    constraintsByRoster: { [ROSTER_ID]: getDefaultConstraints(posts, hours) },
    totalAssignments: 0,
  }));
  return {
    rosters: [
      {
        ...createEmptyRoster("Speed check", ROSTER_ID),
        posts,
        hours,
        assignments: posts.map(() => hours.map(() => null)),
        scheduleMode: "7d",
        startTime: SHIFT_TIMES[0],
        endTime: SHIFT_TIMES[0],
        startDate: "2026-12-27",
      },
    ],
    activeRosterId: ROSTER_ID,
    userShiftData,
    hasInitialized: true,
    selectedShiftCount: SHIFT_TIMES.length,
  };
}
