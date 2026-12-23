/** The assistant's strip above the phone's tab bar, and the rules of pulling it (and the drawer it opens). */
jest.mock("react-i18next", () => {
  const { locale } = require("../../qualifications/__fixtures__/mount");
  const chat = locale("he").chat;
  return { useTranslation: () => ({ t: (key: string) => chat[key.slice("chat.".length)] }) };
});

import { mount, textOf } from "../../qualifications/__fixtures__/mount";
import { AssistantPeek } from "../AssistantPeek";
import {
  DRAG_SLOP_PX,
  FLICK_PX_PER_MS,
  PULL_CLOSE_PART,
  PULL_OPEN_PX,
  isDrag,
  pullCloses,
  pullOpens,
  releaseSpeed,
} from "../useVerticalDrag";

const onOpen = jest.fn();
const onPull = jest.fn();
const onPullCancel = jest.fn();
beforeEach(() => jest.clearAllMocks());
const strip = (open = false) =>
  mount(<AssistantPeek onOpen={onOpen} open={open} onPull={onPull} onPullCancel={onPullCancel} />);

describe("the strip", () => {
  it("is one button with the icon and the text, named by the assistant's label", () => {
    const ui = strip();
    const buttons = ui.all((n) => n.type === "button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toBe(ui.get("tab-assistant"));
    expect(textOf(buttons[0])).toBe("כתבו לעוזר");
    expect(buttons[0].props["aria-label"]).toBe("פתיחת עוזר השיבוץ");
    expect(buttons[0].props["aria-haspopup"]).toBe("dialog");
    expect(ui.has("tab-assistant-icon")).toBe(true);
    expect(ui.all((n) => /\btwinkle-extra\b/.test(n.props.className ?? ""))).toHaveLength(2);
  });

  it("is 40px tall and leaves the finger's moves to the app", () => {
    const classes = strip().get("tab-assistant").props.className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["h-10", "w-full", "flex-none", "touch-none"]));
  });

  it("says whether the drawer is open", () => {
    expect(strip(false).get("tab-assistant").props["aria-expanded"]).toBe(false);
    expect(strip(true).get("tab-assistant").props["aria-expanded"]).toBe(true);
  });

  it("a tap opens the drawer", () => {
    const ui = strip();
    ui.click(ui.get("tab-assistant"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("pulling the strip", () => {
  /** Presses, goes through the given heights above the start (one every 200ms: no flick), and lets go or loses the finger. */
  function pull(heights: number[], end: "onPointerUp" | "onPointerCancel" = "onPointerUp") {
    const ui = strip();
    const button = () => ui.get("tab-assistant");
    const element = { closest: () => element, setPointerCapture: jest.fn() };
    const at = (up: number, timeStamp: number) => ({
      pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 800 - up, timeStamp, target: element, currentTarget: element,
    });
    ui.fire(button(), "onPointerDown", at(0, 0));
    heights.forEach((up, i) => ui.fire(button(), "onPointerMove", at(up, (i + 1) * 200)));
    const released = (heights.length + 1) * 200;
    ui.fire(button(), end, at(heights[heights.length - 1], released));
    return { ui, button, released };
  }

  it("the drawer follows the finger, and far enough up it opens", () => {
    pull([20, 40, 90]);
    expect(onPull.mock.calls).toEqual([[20], [40], [90]]);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onPullCancel).not.toHaveBeenCalled();
  });

  it("let go too low, or taken by the browser, it goes back", () => {
    pull([20, 40]);
    pull([20, 200, 30]);
    pull([20, 200], "onPointerCancel");
    expect(onOpen).not.toHaveBeenCalled();
    expect(onPullCancel).toHaveBeenCalledTimes(3);
  });

  it("a finger that trembled is a tap, not a pull", () => {
    pull([5, 9]);
    expect(onPull).not.toHaveBeenCalled();
    expect(onPullCancel).not.toHaveBeenCalled();
  });

  it("the click that ends a pull does not open; a later one does", () => {
    const { ui, button, released } = pull([20, 40]);
    const ending = ui.fire(button(), "onClickCapture", { timeStamp: released + 1 });
    expect(ending.stopPropagation).toHaveBeenCalled();
    const later = ui.fire(button(), "onClickCapture", { timeStamp: released + 1000 });
    expect(later.stopPropagation).not.toHaveBeenCalled();
  });
});

describe("the rules", () => {
  const end = (distance: number, speed = 0, cancelled = false) => ({ distance, speed, cancelled });

  it("a drag starts past the slop, and only when it is more up or down than sideways", () => {
    expect(isDrag(DRAG_SLOP_PX - 1, 0)).toBe(false);
    expect(isDrag(DRAG_SLOP_PX, 0)).toBe(true);
    expect(isDrag(30, 40)).toBe(false);
    expect(isDrag(30, -40)).toBe(false);
    expect(isDrag(-50, 0)).toBe(false);
  });

  it("the strip opens past 60px, or on a flick up", () => {
    expect(PULL_OPEN_PX).toBe(60);
    expect(pullOpens(end(59))).toBe(false);
    expect(pullOpens(end(60))).toBe(true);
    expect(pullOpens(end(20, FLICK_PX_PER_MS))).toBe(true);
    expect(pullOpens(end(300, -FLICK_PX_PER_MS))).toBe(false); // thrown back down
    expect(pullOpens(end(300, 2, true))).toBe(false);
  });

  it("the drawer closes past a quarter of its height, or on a flick down", () => {
    expect(PULL_CLOSE_PART).toBe(0.25);
    expect(pullCloses(end(179), 720)).toBe(false);
    expect(pullCloses(end(180), 720)).toBe(true);
    expect(pullCloses(end(20, FLICK_PX_PER_MS), 720)).toBe(true);
    expect(pullCloses(end(400, -FLICK_PX_PER_MS), 720)).toBe(false);
    expect(pullCloses(end(400, 2, true), 720)).toBe(false);
  });

  it("the speed is that of the last 100ms: a pause before letting go is no flick", () => {
    const quick = [{ distance: 0, time: 0 }, { distance: 40, time: 40 }];
    expect(releaseSpeed(quick, 40)).toBe(1);
    expect(releaseSpeed([...quick, { distance: 40, time: 400 }], 400)).toBe(0);
    expect(releaseSpeed([{ distance: 80, time: 0 }, { distance: 20, time: 60 }], 60)).toBe(-1);
    expect(releaseSpeed([], 0)).toBe(0);
  });
});
