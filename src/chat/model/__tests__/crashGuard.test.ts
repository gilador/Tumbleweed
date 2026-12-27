import { crashedWhileLoading, watchForCrash, type CrashEnv } from "../crashGuard";

/** One device: what it stores outlives the pages opened on it. */
function device() {
  const stored = new Map<string, string>();
  const openPage = () => {
    let hidden = false;
    let listener: (hidden: boolean) => void = () => {};
    const env: CrashEnv = {
      storage: () => ({
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => void stored.set(key, value),
        removeItem: (key) => void stored.delete(key),
      }),
      hidden: () => hidden,
      onHiddenChange: (l) => {
        listener = l;
        return () => (listener = () => {});
      },
    };
    return {
      crashed: () => crashedWhileLoading(env),
      loading: watchForCrash(env),
      setHidden: (next: boolean) => {
        hidden = next;
        listener(next);
      },
    };
  };
  return { openPage };
}

it("a page that goes away while it loads leaves a crash for the next one", () => {
  const { openPage } = device();
  const page = openPage();
  expect(page.crashed()).toBe(false);
  page.loading(true);
  expect(openPage().crashed()).toBe(true);
});

it("a load that ends, well or not, leaves none", () => {
  const { openPage } = device();
  const page = openPage();
  page.loading(true);
  page.loading(false);
  expect(openPage().crashed()).toBe(false);
});

it("the crash stays until a load ends: opening the app again does not forget it", () => {
  const { openPage } = device();
  openPage().loading(true);
  openPage().loading(false);
  openPage().setHidden(true);
  const page = openPage();
  expect(page.crashed()).toBe(true);
  page.loading(true);
  page.loading(false);
  expect(openPage().crashed()).toBe(false);
});

it("leaving or closing the page while it loads is no crash, and coming back counts again", () => {
  const { openPage } = device();
  const page = openPage();
  page.loading(true);
  page.setHidden(true);
  expect(openPage().crashed()).toBe(false);
  page.setHidden(false);
  expect(openPage().crashed()).toBe(true);
});

it("a load in the background is not counted", () => {
  const { openPage } = device();
  const page = openPage();
  page.setHidden(true);
  page.loading(true);
  expect(openPage().crashed()).toBe(false);
});

it("without storage nothing fails and nothing is a crash", () => {
  const env: CrashEnv = {
    storage: () => {
      throw new Error("denied");
    },
    hidden: () => false,
    onHiddenChange: () => () => {},
  };
  watchForCrash(env)(true);
  expect(crashedWhileLoading(env)).toBe(false);
});
