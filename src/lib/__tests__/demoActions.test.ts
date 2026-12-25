/** The demo's limits and its one message; the real app has neither. */
let mockDemo = true;
jest.mock("../analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../demoMode", () => ({
  ...jest.requireActual("../demoMode"),
  get isDemo() {
    return mockDemo;
  },
}));

type Actions = typeof import("../demoActions");
let actions: Actions;
let events: unknown[][];

beforeEach(() => {
  mockDemo = true;
  jest.isolateModules(() => {
    actions = jest.requireActual<Actions>("../demoActions");
    events = jest.mocked(jest.requireMock<typeof import("../analytics")>("../analytics").trackEvent).mock.calls;
  });
  events.length = 0;
});

it.each([
  ["people", 14],
  ["posts", 6],
  ["qualifications", 5],
  ["rosters", 1],
] as const)("%s: %i and no more", (kind, limit) => {
  expect(actions.demoLimitReached(kind, limit - 1)).toBe(false);
  expect(actions.getDemoMessage().open).toBe(false);
  expect(actions.demoLimitReached(kind, limit)).toBe(true);
  expect(actions.getDemoMessage()).toEqual({ open: true, what: kind });
  expect(events).toEqual([["demo-blocked", { what: kind }]]);
});

it("clips a name to 30 characters, counting an emoji as one", () => {
  const fits = "a".repeat(29) + "🍕";
  expect(actions.limitDemoName(fits)).toBe(fits);
  expect(events).toEqual([]);
  expect(actions.limitDemoName(fits + "b")).toBe(fits);
  expect(events).toEqual([["demo-blocked", { what: "name-length" }]]);
});

it("one event each time the message opens, and its listeners hear of it", () => {
  const listener = jest.fn();
  const unsubscribe = actions.subscribeDemoMessage(listener);
  actions.openDemoMessage("share");
  actions.openDemoMessage("share"); // open already
  actions.closeDemoMessage();
  expect(actions.getDemoMessage()).toEqual({ open: false, what: "share" });
  actions.openDemoMessage("share");
  expect(events).toHaveLength(2);
  expect(listener).toHaveBeenCalledTimes(3);
  unsubscribe();
  actions.closeDemoMessage();
  expect(listener).toHaveBeenCalledTimes(3);
});

it("sends only the first action of each kind", () => {
  actions.trackDemoAction("add-person");
  actions.trackDemoAction("add-person");
  actions.trackDemoAction("find-schedule");
  expect(events).toEqual([["demo-action", { kind: "add-person" }], ["demo-action", { kind: "find-schedule" }]]);
});

it("does nothing in the real app", () => {
  mockDemo = false;
  expect(actions.demoLimitReached("people", 100)).toBe(false);
  expect(actions.limitDemoName("a".repeat(100))).toHaveLength(100);
  actions.trackDemoAction("add-post");
  expect(actions.getDemoMessage().open).toBe(false);
  expect(events).toEqual([]);
});
