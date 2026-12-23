// The roster opens grouped by post (עמדה), and the post button comes first in the switch.
import { readFileSync } from "fs";
import { join } from "path";
import { readChoice } from "../mobile/useRememberedChoice";

const read = (...p: string[]) => readFileSync(join(__dirname, "..", ...p), "utf8");
const TOGGLE = read("schedule", "GroupToggle.tsx");
const MANAGER = read("ShiftManager.tsx");
const TABLE = read("AvailabilityTableView.tsx");
const TAB = read("mobile", "AssignmentsTab.tsx");

describe("desktop roster grouping", () => {
  it("defaults to position", () => {
    expect(MANAGER).toContain('const [rosterGroupBy, setRosterGroupBy] = useState<GroupBy>("position");');
    expect(TABLE).toContain('const [ownGroupBy, setOwnGroupBy] = useState<GroupBy>("position");');
  });

  it("puts the position button before the time button", () => {
    const post = TOGGLE.indexOf('data-group="post"');
    expect(post).toBeGreaterThan(-1);
    expect(TOGGLE.indexOf('data-group="time"')).toBeGreaterThan(post);
  });
});

describe("phone roster grouping", () => {
  const choices = ["post", "time"] as const;
  const g = globalThis as unknown as { localStorage?: unknown };
  afterEach(() => {
    delete g.localStorage;
  });

  it("defaults to post", () => {
    expect(TAB).toContain('GROUP_BY_CHOICES: readonly GroupBy[] = ["post", "time"];');
    expect(TAB).toContain('useRememberedChoice<GroupBy>("tw-roster-group-by", GROUP_BY_CHOICES, "post")');
    g.localStorage = { getItem: () => null };
    expect(readChoice("tw-roster-group-by", choices, "post")).toBe("post");
  });

  it("puts the post button before the time button", () => {
    const group = TAB.indexOf('data-testid="roster-group-toggle"');
    const post = TAB.indexOf('onClick={() => setGroupBy("post")}', group);
    expect(post).toBeGreaterThan(group);
    expect(TAB.indexOf('onClick={() => setGroupBy("time")}', group)).toBeGreaterThan(post);
  });

  it("keeps a saved time choice over the default", () => {
    g.localStorage = { getItem: () => "time" };
    expect(readChoice("tw-roster-group-by", choices, "post")).toBe("time");
  });
});
