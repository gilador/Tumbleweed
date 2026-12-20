import { COI_RELOAD_KEY, coiPlan, startCoiBootstrap, type CoiEnv } from "../coiBootstrap";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

function fakeServiceWorker(controller: unknown = null) {
  const handlers: (() => void)[] = [];
  let resolveReady!: () => void;
  const sw = {
    controller,
    ready: new Promise<unknown>((r) => (resolveReady = () => r({}))),
    addEventListener: (_t: "controllerchange", l: () => void) => void handlers.push(l),
    fireControllerChange: () => handlers.forEach((h) => h()),
    becomeReady: () => resolveReady(),
  };
  return sw;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("coiPlan", () => {
  it("decides from isolation, service worker support and an earlier attempt", () => {
    expect(coiPlan({ isolated: true, serviceWorker: true, attempted: true })).toBe("isolated");
    expect(coiPlan({ isolated: false, serviceWorker: false, attempted: false })).toBe("unsupported");
    expect(coiPlan({ isolated: false, serviceWorker: true, attempted: true })).toBe("already-tried");
    expect(coiPlan({ isolated: false, serviceWorker: true, attempted: false })).toBe("wait");
  });
});

describe("startCoiBootstrap", () => {
  const env = (over: Partial<CoiEnv> & { reload: jest.Mock }): CoiEnv => ({
    isolated: false,
    serviceWorker: fakeServiceWorker(),
    storage: memoryStorage(),
    ...over,
  });

  it("reloads once when the worker takes control, and marks the attempt", async () => {
    const reload = jest.fn();
    const sw = fakeServiceWorker({});
    const storage = memoryStorage();
    expect(startCoiBootstrap(env({ reload, serviceWorker: sw, storage }))).toBe("wait");
    expect(reload).not.toHaveBeenCalled();
    sw.fireControllerChange();
    sw.fireControllerChange();
    sw.becomeReady();
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.data.get(COI_RELOAD_KEY)).toBe("1");
  });

  it("reloads once when a worker is active but does not control the page", async () => {
    const reload = jest.fn();
    const sw = fakeServiceWorker(null);
    startCoiBootstrap(env({ reload, serviceWorker: sw }));
    sw.becomeReady();
    await flush();
    sw.fireControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload when a controlling worker is ready but nothing changes", async () => {
    const reload = jest.fn();
    const sw = fakeServiceWorker({});
    startCoiBootstrap(env({ reload, serviceWorker: sw }));
    sw.becomeReady();
    await flush();
    expect(reload).not.toHaveBeenCalled();
  });

  it("gives up after one attempt in the session", async () => {
    const reload = jest.fn();
    const sw = fakeServiceWorker(null);
    const plan = startCoiBootstrap(env({ reload, serviceWorker: sw, storage: memoryStorage({ [COI_RELOAD_KEY]: "1" }) }));
    expect(plan).toBe("already-tried");
    sw.fireControllerChange();
    sw.becomeReady();
    await flush();
    expect(reload).not.toHaveBeenCalled();
  });

  it("clears the mark once isolated", () => {
    const reload = jest.fn();
    const storage = memoryStorage({ [COI_RELOAD_KEY]: "1" });
    expect(startCoiBootstrap(env({ reload, isolated: true, storage }))).toBe("isolated");
    expect(storage.data.has(COI_RELOAD_KEY)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("does nothing without service workers", () => {
    const reload = jest.fn();
    expect(startCoiBootstrap(env({ reload, serviceWorker: undefined }))).toBe("unsupported");
    expect(reload).not.toHaveBeenCalled();
  });

  it("never reloads when the guard cannot be kept", async () => {
    const reload = jest.fn();
    const sw = fakeServiceWorker(null);
    // no storage at all
    expect(startCoiBootstrap(env({ reload, serviceWorker: sw, storage: undefined }))).toBe("already-tried");
    // storage that cannot be written
    const sw2 = fakeServiceWorker(null);
    const broken = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => undefined,
    };
    startCoiBootstrap(env({ reload, serviceWorker: sw2, storage: broken }));
    sw2.fireControllerChange();
    sw.becomeReady();
    sw2.becomeReady();
    await flush();
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not reload when reading the guard throws", () => {
    const reload = jest.fn();
    const sw = fakeServiceWorker(null);
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    expect(startCoiBootstrap(env({ reload, serviceWorker: sw, storage: throwing }))).toBe("already-tried");
  });
});
