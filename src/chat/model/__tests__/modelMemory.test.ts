import type { EngineStatus } from "../engineTypes";
import { HIDDEN_DESKTOP_MS, IDLE_MS, watchModelMemory } from "../modelMemory";

function setup({ handheld = false, phase = { phase: "ready" } as EngineStatus, hidden = false } = {}) {
  let now = 1_000;
  let status = phase;
  let isHidden = hidden;
  let nextId = 1;
  let releases = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const statusListeners = new Set<(s: EngineStatus) => void>();
  const visibilityListeners = new Set<() => void>();
  const setStatus = (s: EngineStatus) => {
    status = s;
    statusListeners.forEach((l) => l(s));
  };
  const memory = watchModelMemory(
    {
      status: () => status,
      subscribe: (l) => {
        statusListeners.add(l);
        return () => statusListeners.delete(l);
      },
      release: async () => {
        releases++;
        setStatus({ phase: "asleep" });
      },
    },
    {
      now: () => now,
      setTimeout: (fn, ms) => {
        timers.set(nextId, { at: now + ms, fn });
        return nextId++;
      },
      clearTimeout: (id) => void timers.delete(id as number),
      hidden: () => isHidden,
      onVisibilityChange: (l) => {
        visibilityListeners.add(l);
        return () => visibilityListeners.delete(l);
      },
      handheld: () => handheld,
    },
  );
  const runDue = () => {
    for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > now || !timers.has(id)) continue;
      timers.delete(id);
      t.fn();
    }
  };
  return {
    memory,
    setStatus,
    releases: () => releases,
    listeners: () => statusListeners.size + visibilityListeners.size + timers.size,
    /** Time passes in steps, as timers see it. */
    pass(ms: number) {
      for (let left = ms; left > 0; left -= 1_000) {
        now += Math.min(1_000, left);
        runDue();
      }
    },
    /** The computer slept: the clock moved and no timer ran until now. */
    jump(ms: number) {
      now += ms;
      runDue();
    },
    setHidden(value: boolean, { told = true } = {}) {
      isHidden = value;
      if (told) visibilityListeners.forEach((l) => l());
    },
  };
}

it("the times Gilad approved", () => {
  expect([IDLE_MS, HIDDEN_DESKTOP_MS]).toEqual([120_000, 30_000]);
});

describe("visible", () => {
  it("frees the memory after 2 minutes unused, not before", () => {
    const t = setup();
    t.pass(119_999);
    expect(t.releases()).toBe(0);
    t.pass(1);
    expect(t.releases()).toBe(1);
  });

  it("use starts the 2 minutes again", () => {
    const t = setup();
    t.pass(100_000);
    t.memory.used();
    t.pass(119_999);
    expect(t.releases()).toBe(0);
    t.pass(1);
    expect(t.releases()).toBe(1);
  });

  it("a command in progress is never cut off, and its end starts the 2 minutes", () => {
    const t = setup();
    t.memory.setBusy(true);
    t.pass(300_000);
    expect(t.releases()).toBe(0);
    t.memory.setBusy(false);
    t.pass(119_999);
    expect(t.releases()).toBe(0);
    t.pass(1);
    expect(t.releases()).toBe(1);
  });

  it("becoming ready counts as use", () => {
    const t = setup({ phase: { phase: "starting" } });
    t.pass(300_000);
    expect(t.releases()).toBe(0);
    t.setStatus({ phase: "ready" });
    t.pass(119_999);
    expect(t.releases()).toBe(0);
    t.pass(1);
    expect(t.releases()).toBe(1);
  });

  it("a laptop that slept frees the memory on waking", () => {
    const t = setup();
    t.jump(3_600_000);
    expect(t.releases()).toBe(1);
  });
});

describe("a hidden desktop tab", () => {
  it("frees the memory after 30 s", () => {
    const t = setup();
    t.setHidden(true);
    t.pass(29_999);
    expect(t.releases()).toBe(0);
    t.pass(1);
    expect(t.releases()).toBe(1);
  });

  it("a return before that keeps it", () => {
    const t = setup();
    t.setHidden(true);
    t.pass(29_000);
    t.setHidden(false);
    t.pass(60_000);
    expect(t.releases()).toBe(0);
  });

  it("a command in progress finishes first", () => {
    const t = setup();
    t.memory.setBusy(true);
    t.setHidden(true);
    t.pass(60_000);
    expect(t.releases()).toBe(0);
    t.memory.setBusy(false);
    expect(t.releases()).toBe(1);
  });

  it("a tab that was opened hidden counts from its opening", () => {
    const t = setup({ hidden: true });
    t.pass(30_000);
    expect(t.releases()).toBe(1);
  });
});

describe("a hidden phone or tablet app", () => {
  it.each([
    ["ready", { phase: "ready" }, false],
    ["during a command", { phase: "ready" }, true],
    ["while the model starts", { phase: "starting" }, false],
  ] as const)("frees the memory at once: %s", (_name, phase, busy) => {
    const t = setup({ handheld: true, phase });
    t.memory.setBusy(busy);
    t.setHidden(true);
    expect(t.releases()).toBe(1);
  });

  it("a return the page was not told about does not free the memory of a model that wakes", () => {
    const t = setup({ handheld: true, phase: { phase: "asleep" } });
    t.setHidden(true);
    t.setHidden(false, { told: false });
    t.setStatus({ phase: "starting", waking: true });
    t.setStatus({ phase: "ready" });
    expect(t.releases()).toBe(0);
  });

  it("also when the model becomes ready while hidden", () => {
    const t = setup({ handheld: true, phase: { phase: "downloading", loadedBytes: 1, totalBytes: 2 } });
    t.setHidden(true);
    expect(t.releases()).toBe(0);
    t.setStatus({ phase: "starting" });
    expect(t.releases()).toBe(1);
  });
});

it.each([
  { phase: "idle" },
  { phase: "downloading", loadedBytes: 1, totalBytes: 2 },
  { phase: "needsConsent", slow: null },
  { phase: "needsDownload" },
  { phase: "error", message: "x" },
  { phase: "asleep" },
] satisfies EngineStatus[])("nothing to free in $phase", (phase) => {
  for (const handheld of [false, true]) {
    const t = setup({ handheld, phase });
    t.setHidden(true);
    t.pass(300_000);
    expect(t.releases()).toBe(0);
  }
});

it("stop leaves nothing behind", () => {
  const t = setup();
  t.pass(1_000);
  t.memory.stop();
  expect(t.listeners()).toBe(0);
  t.pass(300_000);
  expect(t.releases()).toBe(0);
});
