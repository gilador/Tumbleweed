import { readFileSync } from "fs";
import { resolve } from "path";
import {
  DEFAULT_STAFF_SORT,
  STAFF_SORT_KEY,
  STAFF_SORT_MODES,
  countAssignments,
  readStaffSort,
  sortStaff,
  writeStaffSort,
} from "../staffSort";

const u = (id: string, name: string) => ({ id, name });
const names = (list: { name: string }[]) => list.map((x) => x.name);

describe("countAssignments", () => {
  it("counts every roster cell holding the person", () => {
    const assignments = [
      ["a", null, "b"],
      ["a", "a", null],
    ];
    expect(countAssignments(assignments, "a")).toBe(3);
    expect(countAssignments(assignments, "b")).toBe(1);
    expect(countAssignments(assignments, "c")).toBe(0);
    expect(countAssignments(undefined, "a")).toBe(0);
  });

  it("WorkerList's counter pill uses it", () => {
    const src = readFileSync(resolve(__dirname, "../../components/WorkerList.tsx"), "utf8");
    expect(src).toMatch(/import \{ countAssignments \} from "\.\.\/service\/staffSort"/);
    expect(src).toMatch(/const getAssignmentCount = \(userId: string\) => countAssignments\(assignments, userId\)/);
  });
});

describe("sortStaff", () => {
  const users = [u("1", "Member 10"), u("2", "bob"), u("3", "Member 2"), u("4", "Alice"), u("5", "Carol")];
  const counts: Record<string, number> = { "1": 2, "2": 0, "3": 5, "4": 2, "5": 0 };
  const countFor = (id: string) => counts[id] ?? 0;

  it("has four modes and defaults to most assignments first", () => {
    expect(STAFF_SORT_MODES).toEqual(["name-asc", "name-desc", "assignments-desc", "assignments-asc"]);
    expect(DEFAULT_STAFF_SORT).toBe("assignments-desc");
  });

  it("name A–Z: case-insensitive, numbers in numeric order", () => {
    expect(names(sortStaff(users, countFor, "name-asc"))).toEqual(["Alice", "bob", "Carol", "Member 2", "Member 10"]);
  });

  it("name Z–A is the reverse", () => {
    expect(names(sortStaff(users, countFor, "name-desc"))).toEqual(["Member 10", "Member 2", "Carol", "bob", "Alice"]);
  });

  it("most assignments first, ties by name A–Z", () => {
    expect(names(sortStaff(users, countFor, "assignments-desc"))).toEqual(["Member 2", "Alice", "Member 10", "bob", "Carol"]);
  });

  it("fewest assignments first, ties by name A–Z", () => {
    expect(names(sortStaff(users, countFor, "assignments-asc"))).toEqual(["bob", "Carol", "Alice", "Member 10", "Member 2"]);
  });

  it("is stable: entries equal under the mode keep their input order", () => {
    const same = [u("x", "Dana"), u("y", "dana"), u("z", "Dana")];
    for (const mode of STAFF_SORT_MODES) {
      expect(sortStaff(same, () => 1, mode).map((x) => x.id)).toEqual(["x", "y", "z"]);
    }
  });

  it("does not mutate its input and returns the same objects", () => {
    const input = [...users];
    const snapshot = input.map((x) => ({ ...x }));
    const out = sortStaff(input, countFor, "name-asc");
    expect(input).toEqual(snapshot);
    expect(input.map((x) => x.id)).toEqual(["1", "2", "3", "4", "5"]);
    expect(out).not.toBe(input);
    expect(out[0]).toBe(users[3]);
  });

  it("handles an empty list", () => {
    expect(sortStaff([], countFor, "assignments-desc")).toEqual([]);
  });
});

describe("staff sort storage", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
  });

  afterAll(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it("uses the ui.staffSort key", () => {
    expect(STAFF_SORT_KEY).toBe("ui.staffSort");
  });

  it("missing or invalid means the default", () => {
    expect(readStaffSort()).toBe("assignments-desc");
    store.set(STAFF_SORT_KEY, "bogus");
    expect(readStaffSort()).toBe("assignments-desc");
    store.set(STAFF_SORT_KEY, "");
    expect(readStaffSort()).toBe("assignments-desc");
  });

  it("round-trips every mode", () => {
    for (const mode of STAFF_SORT_MODES) {
      writeStaffSort(mode);
      expect(store.get(STAFF_SORT_KEY)).toBe(mode);
      expect(readStaffSort()).toBe(mode);
    }
  });

  it("swallows storage errors", () => {
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(readStaffSort()).toBe("assignments-desc");
    expect(() => writeStaffSort("name-asc")).not.toThrow();
  });
});
