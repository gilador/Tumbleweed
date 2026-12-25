import { renderToStaticMarkup } from "react-dom/server";
import { en, he } from "../model/strings";

// No DOM renderer in this package: the two hooks are replaced by a tiny harness so the component
// can be called like a function while fake timers drive its interval.
let stateValue = 0;
let cleanup: (() => void) | undefined;
jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("react", () => {
  const actual = jest.requireActual("react");
  return {
    ...actual,
    useState: (init: unknown) => [stateValue ?? init, (v: number) => void (stateValue = v)],
    useEffect: (fn: () => (() => void) | void) => {
      if (!cleanup) {
        const c = fn();
        cleanup = typeof c === "function" ? c : () => {};
      }
    },
  };
});

import { ReadingLine } from "../ChatPanel";

const html = (T = en) => renderToStaticMarkup(ReadingLine({ T, dir: "ltr" }) as never);

beforeEach(() => {
  jest.useFakeTimers();
  stateValue = 0;
  cleanup = undefined;
});
afterEach(() => jest.useRealTimers());

describe("timed reading text", () => {
  it("English and Hebrew", () => {
    expect(en.readingTimed(12)).toBe("Reading… 12s");
    expect(he.readingTimed(12)).toBe("בקריאה… 12 שנ׳");
    expect(en.readingSlow).toBe("Reading is slow on this device. You can keep waiting.");
    expect(he.readingSlow).toBe("במכשיר הזה הקריאה איטית. אפשר להמשיך לחכות.");
  });
});

describe("reading line", () => {
  it("shows plain text before 5 s and the seconds after", () => {
    expect(html()).toContain("Reading…");
    ReadingLine({ T: en, dir: "ltr" });
    jest.advanceTimersByTime(4000);
    expect(html()).not.toContain("4s");
    expect(html()).toContain(">Reading…<");
    jest.advanceTimersByTime(1000);
    const h = html();
    expect(h).toContain("Reading… 5s");
    expect(h).toContain("tabular-nums");
    expect(h).not.toContain("chat-reading-slow");
    jest.advanceTimersByTime(7000);
    expect(html(he)).toContain("בקריאה… 12 שנ׳");
  });
  it("adds the slow note after 30 s", () => {
    ReadingLine({ T: en, dir: "ltr" });
    jest.advanceTimersByTime(29000);
    expect(html()).not.toContain("chat-reading-slow");
    jest.advanceTimersByTime(1000);
    const h = html();
    expect(h).toContain("Reading… 30s");
    expect(h).toContain("Reading is slow on this device. You can keep waiting.");
  });
  it("clears the interval on unmount", () => {
    ReadingLine({ T: en, dir: "ltr" });
    expect(jest.getTimerCount()).toBe(1);
    cleanup?.();
    expect(jest.getTimerCount()).toBe(0);
  });
});
