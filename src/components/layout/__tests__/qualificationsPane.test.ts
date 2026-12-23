/** The qualifications pane's room rule and its remembered choice. */
import {
  AVAILABILITY_MIN_WIDTH,
  QUALIFICATIONS_PANE_KEY,
  QUALIFICATIONS_PANE_WIDTH,
  qualificationsPaneFits,
  readQualificationsPaneOpen,
  writeQualificationsPaneOpen,
} from "../qualificationsPane";

describe("room for the open pane", () => {
  it("staff (288), availability (220 at least), the pane and two 16px gaps", () => {
    const least = 288 + 16 + AVAILABILITY_MIN_WIDTH + 16 + QUALIFICATIONS_PANE_WIDTH;
    expect(AVAILABILITY_MIN_WIDTH).toBe(220);
    expect(qualificationsPaneFits(least)).toBe(true);
    expect(qualificationsPaneFits(least - 1)).toBe(false);
    expect(qualificationsPaneFits(0)).toBe(false);
  });

  it("a 1280px window with the assistant column untouched has it (its row is just under 795px)", () => {
    expect(qualificationsPaneFits(794.9)).toBe(true);
  });
});

describe("the remembered choice", () => {
  const store = new Map<string, string>();
  const g = globalThis as { localStorage?: unknown };
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const use = (storage: unknown) => Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
  beforeEach(() => {
    store.clear();
    use({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });
  afterAll(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete g.localStorage;
  });

  it("open when nothing is stored", () => {
    expect(readQualificationsPaneOpen()).toBe(true);
  });

  it("reads back what was written, under its own key", () => {
    writeQualificationsPaneOpen(false);
    expect(store.get(QUALIFICATIONS_PANE_KEY)).toBe("collapsed");
    expect(QUALIFICATIONS_PANE_KEY).toBe("ui.qualificationsPane");
    expect(readQualificationsPaneOpen()).toBe(false);
    writeQualificationsPaneOpen(true);
    expect(readQualificationsPaneOpen()).toBe(true);
  });

  it.each(["", "false", "0", "COLLAPSED", "{}"])("an unknown value (%p) is open", (value) => {
    store.set(QUALIFICATIONS_PANE_KEY, value);
    expect(readQualificationsPaneOpen()).toBe(true);
  });

  it("storage that throws: open, and writing is ignored", () => {
    const fail = () => {
      throw new Error("denied");
    };
    use({ getItem: fail, setItem: fail });
    expect(readQualificationsPaneOpen()).toBe(true);
    expect(() => writeQualificationsPaneOpen(false)).not.toThrow();
  });
});
