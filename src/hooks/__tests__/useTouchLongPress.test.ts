// useTouchLongPress: the controller is driven with fake timers (no DOM in this package's Jest env);
// the React glue is checked as source.

import { readFileSync } from "fs";
import { resolve } from "path";
import {
  createTouchLongPress,
  isTouchLikePointer,
  TOUCH_LONG_PRESS_MS,
  TOUCH_LONG_PRESS_SUPPRESS_MS,
  TOUCH_MOVE_TOLERANCE_PX,
} from "../useTouchLongPress";

function setup() {
  let t = 1000;
  const scrollFns: (() => void)[] = [];
  const onLongPress = jest.fn();
  const ctl = createTouchLongPress({
    onLongPress,
    now: () => t,
    onAnyScroll: (fn) => {
      scrollFns.push(fn);
      return () => {
        const i = scrollFns.indexOf(fn);
        if (i !== -1) scrollFns.splice(i, 1);
      };
    },
  });
  const advance = (ms: number) => {
    t += ms;
    jest.advanceTimersByTime(ms);
  };
  const down = (pointerType = "touch", x = 50, y = 60, isPrimary = true) =>
    ctl.pointerDown({ pointerType, isPrimary, clientX: x, clientY: y, target: null });
  return { ctl, onLongPress, advance, down, scrollFns };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("createTouchLongPress", () => {
  it("uses 500ms and a 10px tolerance", () => {
    expect(TOUCH_LONG_PRESS_MS).toBe(500);
    expect(TOUCH_MOVE_TOLERANCE_PX).toBe(10);
  });

  it("fires for a touch held 500ms, at the press point", () => {
    const { onLongPress, advance, down } = setup();
    down("touch", 120, 340);
    advance(499);
    expect(onLongPress).not.toHaveBeenCalled();
    advance(1);
    expect(onLongPress).toHaveBeenCalledWith({ x: 120, y: 340 }, null);
  });

  it("fires for a pen, never for a mouse or a secondary pointer", () => {
    expect(isTouchLikePointer("touch")).toBe(true);
    expect(isTouchLikePointer("pen")).toBe(true);
    expect(isTouchLikePointer("mouse")).toBe(false);
    const a = setup();
    a.down("pen");
    a.advance(600);
    expect(a.onLongPress).toHaveBeenCalledTimes(1);
    const b = setup();
    b.down("mouse");
    b.advance(600);
    expect(b.onLongPress).not.toHaveBeenCalled();
    const c = setup();
    c.down("touch", 0, 0, false);
    c.advance(600);
    expect(c.onLongPress).not.toHaveBeenCalled();
  });

  it("is cancelled by lifting the finger early", () => {
    const { ctl, onLongPress, advance, down } = setup();
    down();
    advance(300);
    ctl.pointerUp();
    advance(500);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("survives a small wobble but is cancelled by moving more than 10px", () => {
    const a = setup();
    a.down("touch", 100, 100);
    a.ctl.pointerMove({ clientX: 106, clientY: 108 }); // exactly 10px
    a.advance(500);
    expect(a.onLongPress).toHaveBeenCalledTimes(1);
    const b = setup();
    b.down("touch", 100, 100);
    b.ctl.pointerMove({ clientX: 100, clientY: 111 });
    b.advance(500);
    expect(b.onLongPress).not.toHaveBeenCalled();
  });

  it("is cancelled by pointercancel (the browser took the touch to scroll) and by any scroll", () => {
    const a = setup();
    a.down();
    a.ctl.cancel();
    a.advance(600);
    expect(a.onLongPress).not.toHaveBeenCalled();
    const b = setup();
    b.down();
    expect(b.scrollFns).toHaveLength(1);
    b.scrollFns[0]();
    b.advance(600);
    expect(b.onLongPress).not.toHaveBeenCalled();
    expect(b.scrollFns).toHaveLength(0);
  });

  it("reports the press in progress and the moment after firing (to swallow click / native menu)", () => {
    const { ctl, advance, down } = setup();
    expect(ctl.isPressing()).toBe(false);
    expect(ctl.justFired()).toBe(false);
    down();
    expect(ctl.isPressing()).toBe(true);
    advance(500);
    expect(ctl.isPressing()).toBe(false);
    expect(ctl.justFired()).toBe(true);
    ctl.pointerUp();
    expect(ctl.justFired()).toBe(true);
    advance(TOUCH_LONG_PRESS_SUPPRESS_MS);
    expect(ctl.justFired()).toBe(false);
  });

  it("stops listening to scroll once the press ends", () => {
    const { ctl, down, scrollFns } = setup();
    down();
    ctl.pointerUp();
    expect(scrollFns).toHaveLength(0);
  });
});

describe("useTouchLongPress hook (source)", () => {
  const src = readFileSync(resolve(__dirname, "../useTouchLongPress.ts"), "utf8");

  it("swallows the touchend and click after the press, and exposes the native-menu check", () => {
    expect(src).toMatch(/onTouchEnd: \(e\) => \{[\s\S]*?controller\.justFired\(\) && e\.cancelable\) e\.preventDefault\(\)/);
    expect(src).toMatch(/onClickCapture: \(e\) => \{[\s\S]*?e\.stopPropagation\(\)/);
    expect(src).toMatch(/controller\.isPressing\(\) \|\| controller\.justFired\(\)/);
  });

  it("clears the timer on unmount", () => {
    expect(src).toMatch(/useEffect\(\(\) => \(\) => controller\.dispose\(\), \[controller\]\)/);
  });
});
