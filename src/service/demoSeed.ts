import { createEmptyRoster, type Post, type RosterState, type UniqueString, type UserShiftData } from "../models";
import type { DemoLanguage } from "../lib/demoMode";
import type { PersistedShiftData } from "../stores/shiftStore";
import { getTodayISO } from "./dayLabelUtils";
import { setPeopleQualification, setPostRequirement } from "./qualifications";
import { getDefaultConstraints } from "./shiftManagerUtils";
import { encodeFlatHour } from "./weeklyScheduleUtils";

const ROSTER_ID = "demo-roster";
const CHEF_ID = "demo-qualification-chef";
const BARTENDER_ID = "demo-qualification-bartender";
const SHIFT_TIMES = ["08:00", "13:00", "18:00"];
const DAY_END = "23:00";

const PEOPLE = [
  { id: "demo-ava", en: "Ava", he: "אווה" },
  { id: "demo-ben", en: "Ben", he: "בן" },
  { id: "demo-chloe", en: "Chloe", he: "קלואי" },
  { id: "demo-ethan", en: "Ethan", he: "איתן" },
  { id: "demo-james", en: "James", he: "ג׳יימס" },
  { id: "demo-liam", en: "Liam", he: "ליאם" },
  { id: "demo-lucas", en: "Lucas", he: "לוקאס" },
  { id: "demo-mia", en: "Mia", he: "מיה" },
  { id: "demo-noah", en: "Noah", he: "נוח" },
  { id: "demo-olivia", en: "Olivia", he: "אוליביה" },
];
const CHEFS = ["demo-ethan", "demo-james", "demo-lucas", "demo-olivia"];
const BARTENDERS = ["demo-liam", "demo-mia"];

const POSTS = [
  { id: "demo-kitchen", en: "Kitchen", he: "מטבח" },
  { id: "demo-floor", en: "Floor", he: "שירות" },
  { id: "demo-host", en: "Host", he: "אירוח" },
];

/** What the demo starts from on every load: a small restaurant's week, starting today, with nobody assigned yet. */
export function buildDemoState(language: DemoLanguage): PersistedShiftData {
  const posts: Post[] = POSTS.map((post) => ({ id: post.id, value: post[language] }));
  const hours: UniqueString[] = Array.from({ length: 7 }, (_, day) =>
    SHIFT_TIMES.map((time, i) => ({ id: `demo-d${day}-h${i}`, value: encodeFlatHour(day, time) }))
  ).flat();
  const roster: RosterState = {
    ...createEmptyRoster("Corner Bistro", ROSTER_ID),
    posts,
    hours,
    assignments: posts.map(() => hours.map(() => null)),
    scheduleMode: "7d",
    startTime: SHIFT_TIMES[0],
    endTime: DAY_END,
    startDate: getTodayISO(),
  };
  const userShiftData: UserShiftData[] = PEOPLE.map((person) => ({
    user: { id: person.id, name: person[language] },
    constraints: getDefaultConstraints(posts, hours),
    constraintsByRoster: { [ROSTER_ID]: getDefaultConstraints(posts, hours) },
    totalAssignments: 0,
  }));
  const state: PersistedShiftData = {
    rosters: [roster],
    activeRosterId: ROSTER_ID,
    userShiftData,
    qualifications: [
      { id: CHEF_ID, name: language === "he" ? "שף" : "Chef" },
      { id: BARTENDER_ID, name: language === "he" ? "ברמן" : "Bartender" },
    ],
    hasInitialized: true,
    selectedShiftCount: SHIFT_TIMES.length,
    optimizationSignature: null,
  };
  const withPeople = setPeopleQualification(
    setPeopleQualification(state, CHEFS, CHEF_ID, true),
    BARTENDERS,
    BARTENDER_ID,
    true
  );
  return setPostRequirement(withPeople, ROSTER_ID, "demo-kitchen", CHEF_ID, "required");
}
