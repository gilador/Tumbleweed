import { automaticCheck } from "../automaticCheck";

const INTERVAL = 30_000;

function setup(interval = INTERVAL) {
  const tab = { visible: true, busy: false, checks: 0 };
  const run = () => {
    if (tab.busy) return false;
    tab.checks++;
    return true;
  };
  return { tab, check: automaticCheck(run, interval, () => tab.visible) };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("automaticCheck", () => {
  it("the events of one return are one check, with none left for later", () => {
    const { tab, check } = setup();
    for (let i = 0; i < 5; i++) {
      check.request();
      jest.advanceTimersByTime(300);
    }
    expect(tab.checks).toBe(1);
    jest.advanceTimersByTime(10 * INTERVAL);
    expect(tab.checks).toBe(1);
  });

  it("returns inside the interval leave one check for its end", () => {
    const { tab, check } = setup();
    check.request();
    jest.advanceTimersByTime(10_000);
    check.request();
    jest.advanceTimersByTime(10_000);
    check.request();
    jest.advanceTimersByTime(9_999);
    expect(tab.checks).toBe(1);
    jest.advanceTimersByTime(1);
    expect(tab.checks).toBe(2);
    jest.advanceTimersByTime(10 * INTERVAL);
    expect(tab.checks).toBe(2);
  });

  it("the check left for later does not run in a hidden tab; the next return runs it at once", () => {
    const { tab, check } = setup();
    check.request();
    jest.advanceTimersByTime(10_000);
    check.request();
    tab.visible = false;
    jest.advanceTimersByTime(INTERVAL);
    expect(tab.checks).toBe(1);
    tab.visible = true;
    check.request();
    expect(tab.checks).toBe(2);
  });

  it("a check that did not run starts no waiting time", () => {
    const { tab, check } = setup();
    tab.busy = true;
    check.request();
    tab.busy = false;
    check.request();
    expect(tab.checks).toBe(1);
  });

  it("now() is never held back, and the events that come with it belong to it", () => {
    const { tab, check } = setup();
    check.request();
    jest.advanceTimersByTime(5_000);
    check.now();
    check.request();
    expect(tab.checks).toBe(2);
    jest.advanceTimersByTime(10 * INTERVAL);
    expect(tab.checks).toBe(2);
  });

  it("cancel() drops the check left for later", () => {
    const { tab, check } = setup();
    check.request();
    jest.advanceTimersByTime(10_000);
    check.request();
    check.cancel();
    jest.advanceTimersByTime(10 * INTERVAL);
    expect(tab.checks).toBe(1);
  });

  it("with no interval every event is a check", () => {
    const { tab, check } = setup(0);
    check.request();
    check.request();
    expect(tab.checks).toBe(2);
  });
});
