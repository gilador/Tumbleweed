/** Re-seating the people of each shift for preferred qualifications (preferredSeating.ts), against brute force. */
import { preferredHits, reseatForPreferences, type SeatingRules } from "../preferredSeating";
import { eligibility } from "../qualifications";
import { assignmentsPerPerson, rosterRuleViolations } from "../rosterRules";
import type { Post, PostRequirement, UserShiftData } from "../../models";

/** A fixed-seed random generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const prefer = (...ids: string[]): PostRequirement[] => ids.map((qualificationId) => ({ qualificationId, level: "preferred" }));
const require_ = (...ids: string[]): PostRequirement[] => ids.map((qualificationId) => ({ qualificationId, level: "required" }));

const makePosts = (requirements: PostRequirement[][]): Post[] =>
  requirements.map((r, p) => ({ id: `p${p}`, value: `עמדה ${p}`, ...(r.length ? { requirements: r } : {}) }));

/** One person per list of qualification ids; `free(person, post, shift)` is their availability. */
const makeStaff = (held: string[][], posts: number, shifts: number, free: (u: number, p: number, h: number) => boolean = () => true): UserShiftData[] =>
  held.map((qualificationIds, u) => ({
    user: { id: `u${u}`, name: `U${u}`, ...(qualificationIds.length ? { qualificationIds } : {}) },
    constraints: Array.from({ length: posts }, (_, p) =>
      Array.from({ length: shifts }, (_, h) => ({ postID: `p${p}`, hourID: `h${h}`, availability: free(u, p, h) }))
    ),
    totalAssignments: 0,
  }));

/** posts x shifts of person indexes (-1: nobody) <-> posts x shifts x people */
const toResult = (who: number[][], people: number) => who.map((row) => row.map((u) => Array.from({ length: people }, (_, i) => i === u)));
const toWho = (result: boolean[][][]) => result.map((row) => row.map((cell) => cell.indexOf(true)));

const rulesFor = (staff: UserShiftData[], posts: Post[]): SeatingRules => ({
  availability: staff,
  eligible: eligibility(staff, posts),
  preferredHits: preferredHits(staff, posts),
});

const column = (who: number[][], h: number) => who.map((row) => row[h]);
const score = (seats: number[], before: number[], hits: number[][]) => ({
  hits: seats.reduce((sum, u, p) => sum + hits[u][p], 0),
  kept: seats.filter((u, p) => u === before[p]).length,
});

/** Tries every seating of the shift's people: the most preferences met, then the most seats kept. */
function bruteForce(before: number[], shift: number, rules: SeatingRules) {
  let best = { hits: -1, kept: -1 };
  const seats: number[] = [];
  const place = (left: number[]) => {
    const p = seats.length;
    if (left.length === 0) {
      const s = score(seats, before, rules.preferredHits);
      if (s.hits > best.hits || (s.hits === best.hits && s.kept > best.kept)) best = s;
      return;
    }
    for (const u of left) {
      if (!rules.eligible[u][p] || !rules.availability[u].constraints[p][shift].availability) continue;
      seats.push(u);
      place(left.filter((x) => x !== u));
      seats.pop();
    }
  };
  place(before);
  return best;
}

/** A random roster that keeps every rule, with random qualifications, requirements and availability. */
function randomCase(random: () => number, posts: number, shifts: number, people: number) {
  const ids = ["q-a", "q-b", "q-c"];
  const held = Array.from({ length: people }, () => ids.filter(() => random() < 0.4));
  const who: number[][] = Array.from({ length: posts }, () => []);
  for (let h = 0; h < shifts; h++) {
    const free = held.map((_, u) => u).filter((u) => h === 0 || !column(who, h - 1).includes(u));
    for (let p = 0; p < posts; p++) who[p].push(free.splice(Math.floor(random() * free.length), 1)[0]);
  }
  const postList = makePosts(
    who.map((seated) =>
      ids.flatMap((id) => {
        const r = random();
        if (r < 0.5) return prefer(id);
        // required only where the solver's seating already honours it
        return r < 0.75 && seated.every((u) => held[u].includes(id)) ? require_(id) : [];
      })
    )
  );
  const staff = makeStaff(held, posts, shifts, (u, p, h) => who[p][h] === u || random() < 0.7);
  return { staff, posts: postList, result: toResult(who, people), rules: rulesFor(staff, postList) };
}

describe("preferredHits", () => {
  it("counts the preferred requirements a person holds, not the required ones", () => {
    const posts = makePosts([prefer("q-a", "q-b"), [...require_("q-a"), ...prefer("q-b")], []]);
    expect(preferredHits(makeStaff([["q-a", "q-b"], ["q-a"], []], 3, 1), posts)).toEqual([
      [2, 1, 0],
      [1, 0, 0],
      [0, 0, 0],
    ]);
  });
});

describe("reseatForPreferences", () => {
  it("reaches the brute-force optimum and keeps every rule, on random rosters", () => {
    const random = rng(20261222);
    let moved = 0;
    let required = 0;
    for (let i = 0; i < 300; i++) {
      // 1 to 6 posts; every tenth case has 7
      const posts = i % 10 === 0 ? 7 : 1 + (i % 6);
      const shifts = 1 + (i % 3);
      const people = 2 * posts + Math.floor(random() * 4);
      const c = randomCase(random, posts, shifts, people);
      expect(rosterRuleViolations(c.staff, c.result, c.rules.eligible)).toEqual([]);
      const input = JSON.stringify(c.result);

      const out = reseatForPreferences(c.result, c.rules);

      expect(JSON.stringify(c.result)).toBe(input); // the solver's result is not written
      expect(reseatForPreferences(JSON.parse(input), c.rules)).toEqual(out); // deterministic
      expect(rosterRuleViolations(c.staff, out, c.rules.eligible)).toEqual([]);
      expect(assignmentsPerPerson(out, people)).toEqual(assignmentsPerPerson(c.result, people));
      const before = toWho(c.result);
      const after = toWho(out);
      for (let h = 0; h < shifts; h++) {
        expect([...column(after, h)].sort()).toEqual([...column(before, h)].sort()); // the same people, once each
        expect(score(column(after, h), column(before, h), c.rules.preferredHits)).toEqual(bruteForce(column(before, h), h, c.rules));
      }
      if (out !== c.result) moved++;
      if (c.posts.some((p) => p.requirements?.some((r) => r.level === "required"))) required++;
    }
    // the cases do exercise moves and required qualifications
    expect(moved).toBeGreaterThan(100);
    expect(required).toBeGreaterThan(30);
  });

  it("moves the preferred person to the post, and nobody who need not move", () => {
    const posts = makePosts([prefer("q-a"), [], []]);
    const staff = makeStaff([[], [], ["q-a"]], 3, 1);
    expect(toWho(reseatForPreferences(toResult([[0], [1], [2]], 3), rulesFor(staff, posts)))).toEqual([[2], [1], [0]]);
  });

  it("moves several people in a circle when a plain swap is not possible", () => {
    // person 0 cannot take post 2, so person 2 reaches post 0 only through person 1's seat
    const posts = makePosts([prefer("q-a"), [], []]);
    const staff = makeStaff([[], [], ["q-a"]], 3, 1, (u, p) => !(u === 0 && p === 2));
    expect(toWho(reseatForPreferences(toResult([[0], [1], [2]], 3), rulesFor(staff, posts)))).toEqual([[2], [0], [1]]);
  });

  it("meets one more preference even when that moves everyone", () => {
    // only the full circle (each person one post on) puts person 5 on post 0
    const n = 6;
    const posts = makePosts([prefer("q-a"), ...Array.from({ length: n - 1 }, () => [])]);
    const staff = makeStaff([[], [], [], [], [], ["q-a"]], n, 1, (u, p) => p === u || p === (u + 1) % n);
    const before = Array.from({ length: n }, (_, u) => [u]);
    expect(toWho(reseatForPreferences(toResult(before, n), rulesFor(staff, posts)))).toEqual([[5], [0], [1], [2], [3], [4]]);
  });

  it("puts a person where they meet two preferences rather than one", () => {
    const posts = makePosts([prefer("q-a"), prefer("q-a", "q-b")]);
    const staff = makeStaff([["q-a", "q-b"], []], 2, 1);
    expect(toWho(reseatForPreferences(toResult([[0], [1]], 2), rulesFor(staff, posts)))).toEqual([[1], [0]]);
  });

  it("keeps the seats on a tie, as the same object", () => {
    // both hold it, both posts prefer it: every seating scores the same
    const posts = makePosts([prefer("q-a"), prefer("q-a")]);
    const staff = makeStaff([["q-a"], ["q-a"], [], []], 2, 2);
    const result = toResult([[0, 3], [1, 2]], 4);
    expect(reseatForPreferences(result, rulesFor(staff, posts))).toBe(result);
  });

  it("returns the same object when no post prefers anything", () => {
    const posts = makePosts([require_("q-a"), []]);
    const staff = makeStaff([["q-a"], ["q-a"]], 2, 1);
    const result = toResult([[0], [1]], 2);
    expect(reseatForPreferences(result, rulesFor(staff, posts))).toBe(result);
  });

  it("does not bring in a preferred person from outside the shift", () => {
    const posts = makePosts([prefer("q-a"), []]);
    const staff = makeStaff([[], [], ["q-a"]], 2, 1);
    const result = toResult([[0], [1]], 3);
    expect(reseatForPreferences(result, rulesFor(staff, posts))).toBe(result);
  });

  it("never seats a person where they are unavailable", () => {
    const posts = makePosts([prefer("q-a"), []]);
    const result = toResult([[0], [1]], 2);
    // the preferred person cannot take the post; then: the person they would replace cannot take theirs
    for (const [person, post] of [[1, 0], [0, 1]]) {
      const staff = makeStaff([[], ["q-a"]], 2, 1, (u, p) => !(u === person && p === post));
      expect(reseatForPreferences(result, rulesFor(staff, posts))).toBe(result);
    }
  });

  it("never seats a person where they lack a required qualification", () => {
    // person 1 is preferred on post 0, but person 0 may not take post 1 in return
    const posts = makePosts([prefer("q-a"), require_("q-b")]);
    const staff = makeStaff([[], ["q-a", "q-b"]], 2, 1);
    const result = toResult([[0], [1]], 2);
    expect(reseatForPreferences(result, rulesFor(staff, posts))).toBe(result);
  });

  it("re-seats a part of a roster by the shifts it covers (firstShift), as the whole roster would be", () => {
    const random = rng(7);
    const c = randomCase(random, 5, 14, 13);
    const whole = reseatForPreferences(c.result, c.rules);
    expect(whole).not.toBe(c.result);
    for (let start = 0; start < 14; start += 2) {
      const part = c.result.map((post) => post.slice(start, start + 2));
      expect(reseatForPreferences(part, { ...c.rules, firstShift: start })).toEqual(whole.map((post) => post.slice(start, start + 2)));
    }
  });

  it("leaves a shift that is not a valid full seating as it is, and still re-seats the others", () => {
    const posts = makePosts([prefer("q-a"), []]);
    const staff = makeStaff([[], ["q-a"], []], 2, 5, (u, p, h) => !(h === 3 && u === 0 && p === 0));
    // shifts: valid, an empty post, one person twice, a seat its person is unavailable for, two people on a post
    const result = toResult([[0, -1, 1, 0, 0], [1, 1, 1, 1, 1]], 3);
    result[0][4][2] = true;
    const out = reseatForPreferences(result, rulesFor(staff, posts));
    expect(column(toWho(out), 0)).toEqual([1, 0]);
    for (let h = 1; h < 5; h++) for (let p = 0; p < 2; p++) expect(out[p][h]).toEqual(result[p][h]);
  });

  it("returns an empty result as it is", () => {
    const staff = makeStaff([["q-a"]], 1, 1);
    const rules = rulesFor(staff, makePosts([prefer("q-a")]));
    const empty: boolean[][][] = [];
    expect(reseatForPreferences(empty, rules)).toBe(empty);
  });

  it("is quick on the heavy roster: 20 posts, 58 people, 20 shifts", () => {
    const c = randomCase(rng(58), 20, 20, 58);
    const startedAt = performance.now();
    const out = reseatForPreferences(c.result, c.rules);
    // a few milliseconds in practice; the wide margin is for a busy test machine
    expect(performance.now() - startedAt).toBeLessThan(500);
    expect(out).not.toBe(c.result);
    expect(rosterRuleViolations(c.staff, out, c.rules.eligible)).toEqual([]);
  });
});
