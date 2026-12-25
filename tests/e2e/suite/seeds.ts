import type {
  Post,
  PostRequirement,
  Qualification,
  RequirementLevel,
  RosterState,
  UniqueString,
  UserShiftData,
} from "../../../src/models";
import { createEmptyRoster } from "../../../src/models";
import { encodeFlatHour } from "../../../src/service/weeklyScheduleUtils";
import type { PersistedShiftData } from "../../../src/stores/shiftStore";

// Seeds name people, posts and qualifications by their names; ids are given in order: staff-1, post-1
// (roster-2-post-1 in the second roster), qualification-1, roster-1.

export interface SeedPost {
  name: string;
  /** Qualification names. */
  required?: string[];
  preferred?: string[];
}

export interface SeedPerson {
  name: string;
  /** Qualification names. */
  qualifications?: string[];
  /** Post name -> shift indexes this person cannot do, in the first roster. Everything else is available. */
  unavailable?: Record<string, number[]>;
}

export interface SeedRoster {
  name?: string;
  posts: (string | SeedPost)[];
  /** Default "24h". */
  mode?: "24h" | "7d";
  /** Shifts per day (default 2); the day must divide into them in quarters of an hour. */
  shifts?: number;
  startTime?: string;
  endTime?: string;
  /** "7d" only. Default Sunday 2026-05-03. */
  startDate?: string;
  /** Post name -> the person in each shift, in order (a week: day after day); missing shifts are empty. */
  assignments?: Record<string, (string | null)[]>;
}

export interface Seed extends SeedRoster {
  staff: (string | SeedPerson)[];
  /** The team's qualification names. */
  qualifications?: string[];
  /** More rosters, after the first one, which is the open one. */
  rosters?: SeedRoster[];
}

function minutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function buildHours(mode: "24h" | "7d", shifts: number, startTime: string, endTime: string): UniqueString[] {
  const start = minutes(startTime);
  const length = (minutes(endTime) - start + 24 * 60) % (24 * 60) || 24 * 60;
  const times = Array.from({ length: shifts }, (_, i) => {
    const at = start + (i * length) / shifts;
    return `${String(Math.floor(at / 60) % 24).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
  });
  if (mode === "24h") return times.map((value, i) => ({ id: `hour-${i + 1}`, value }));
  return Array.from({ length: 7 }, (_, day) =>
    times.map((time, i) => ({ id: `d${day}-h${i}`, value: encodeFlatHour(day, time) }))
  ).flat();
}

function idFinder(kind: string, items: { id: string; name: string }[]) {
  return (name: string) => {
    const found = items.find((item) => item.name === name);
    if (!found) throw new Error(`Seed: no ${kind} named "${name}"`);
    return found.id;
  };
}

function buildRequirements(post: SeedPost, qualificationId: (name: string) => string): PostRequirement[] {
  const at = (level: RequirementLevel) => (name: string) => ({ qualificationId: qualificationId(name), level });
  return [...(post.required ?? []).map(at("required")), ...(post.preferred ?? []).map(at("preferred"))].sort((a, b) =>
    a.qualificationId.localeCompare(b.qualificationId)
  );
}

/** A saved app state for `openApp({ seed })`. */
export function seedRoster({ staff, qualifications = [], rosters: moreRosters = [], ...first }: Seed): PersistedShiftData {
  const team: Qualification[] = qualifications.map((name, i) => ({ id: `qualification-${i + 1}`, name }));
  const qualificationId = idFinder("qualification", team);
  const people = staff.map((person, i): SeedPerson & { id: string } => ({
    id: `staff-${i + 1}`,
    ...(typeof person === "string" ? { name: person } : person),
  }));
  const personId = idFinder("person", people);

  const rosters = [first, ...moreRosters].map((roster, i): RosterState => {
    const { mode = "24h", shifts = 2, startTime = "08:00", endTime = "16:00", startDate = "2026-05-03" } = roster;
    const hours = buildHours(mode, shifts, startTime, endTime);
    const posts = roster.posts.map((p, n): Post => {
      const post = typeof p === "string" ? { name: p } : p;
      const requirements = buildRequirements(post, qualificationId);
      return {
        id: i === 0 ? `post-${n + 1}` : `roster-${i + 1}-post-${n + 1}`,
        value: post.name,
        ...(requirements.length > 0 && { requirements }),
      };
    });
    const postId = idFinder("post", posts.map((p) => ({ id: p.id, name: p.value })));
    Object.keys(roster.assignments ?? {}).forEach(postId);
    return {
      ...createEmptyRoster(roster.name ?? "", `roster-${i + 1}`),
      posts,
      hours,
      assignments: posts.map((p) =>
        hours.map((_, h) => {
          const name = roster.assignments?.[p.value]?.[h];
          return name ? personId(name) : null;
        })
      ),
      scheduleMode: mode,
      startTime,
      endTime,
      startDate: mode === "7d" ? startDate : null,
    };
  });

  const firstPostId = idFinder("post", rosters[0].posts.map((p) => ({ id: p.id, name: p.value })));
  people.forEach((person) => Object.keys(person.unavailable ?? {}).forEach(firstPostId));

  const userShiftData = people.map(({ id, name, qualifications: held, unavailable }): UserShiftData => {
    const constraintsByRoster = Object.fromEntries(
      rosters.map((roster, i) => [
        roster.id,
        roster.posts.map((post) =>
          roster.hours.map((hour, h) => ({
            postID: post.id,
            hourID: hour.id,
            availability: i > 0 || !unavailable?.[post.value]?.includes(h),
          }))
        ),
      ])
    );
    return {
      user: { id, name, ...(held?.length && { qualificationIds: held.map(qualificationId).sort() }) },
      constraints: constraintsByRoster[rosters[0].id],
      constraintsByRoster,
      totalAssignments: 0,
    };
  });

  return {
    rosters,
    activeRosterId: rosters[0].id,
    userShiftData,
    ...(team.length > 0 && { qualifications: team }),
    hasInitialized: true,
    selectedShiftCount: first.shifts ?? 2,
  };
}

/** Thirty people, "Alex 01" to "Alex 30": more than any staff list shows at once. A "Member 31" sorts last. */
export const LONG_TEAM = Array.from({ length: 30 }, (_, i) => `Alex ${String(i + 1).padStart(2, "0")}`);

export const HEBREW_NAME = "נועה לוי";

/** Two posts, two shifts and the four people they need: "Find a schedule" can fill it. */
export function solvableRoster(overrides: Partial<Seed> = {}): PersistedShiftData {
  return seedRoster({ staff: ["Emma", "Liam", "Olivia", HEBREW_NAME], posts: ["Kitchen", "Bar"], ...overrides });
}

/** The same team over a week, one shift a day. */
export function solvableWeek(overrides: Partial<Seed> = {}): PersistedShiftData {
  return solvableRoster({ mode: "7d", shifts: 1, ...overrides });
}
