import { useCallback, useEffect, useMemo, useRef } from "react";
import { shouldCancelOnMove } from "./useLongPress";

/**
 * Long press for finger and pen only: the desktop layout's right-click menus (staff rows, positions) open
 * this way on touch screens. A mouse is ignored (it has the right click).
 *
 * The press fires after TOUCH_LONG_PRESS_MS unless the finger moves more than TOUCH_MOVE_TOLERANCE_PX,
 * lifts, the browser takes the touch for scrolling (pointercancel) or anything scrolls. After it fires,
 * the touchend and the click that would follow are swallowed (so the row's tap action does not run and the
 * menu is not closed by the synthetic mouse events), and the browser's own long-press context menu
 * (Android) is reported by isTouchContextMenu so the row can ignore it.
 */

export const TOUCH_LONG_PRESS_MS = 500;
export const TOUCH_MOVE_TOLERANCE_PX = 10;
/** How long after firing the follow-up touchend / click / contextmenu are swallowed. */
export const TOUCH_LONG_PRESS_SUPPRESS_MS = 700;

export interface PressPoint {
  x: number;
  y: number;
}

export interface PressDown {
  pointerType: string;
  isPrimary: boolean;
  clientX: number;
  clientY: number;
  target: EventTarget | null;
}

export function isTouchLikePointer(pointerType: string): boolean {
  return pointerType === "touch" || pointerType === "pen";
}

export interface TouchLongPressController {
  pointerDown(e: PressDown): void;
  pointerMove(e: { clientX: number; clientY: number }): void;
  pointerUp(): void;
  cancel(): void;
  /** A touch press is being held (not yet fired). */
  isPressing(): boolean;
  /** The long press fired a moment ago: swallow the follow-up events. */
  justFired(): boolean;
  dispose(): void;
}

export interface TouchLongPressOptions {
  onLongPress: (point: PressPoint, target: EventTarget | null) => void;
  threshold?: number;
  moveTolerance?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  /** Subscribes to scrolling anywhere; returns the unsubscribe. */
  onAnyScroll?: (fn: () => void) => () => void;
}

const defaultOnAnyScroll = (fn: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};
  const options: AddEventListenerOptions = { capture: true, passive: true };
  window.addEventListener("scroll", fn, options);
  return () => window.removeEventListener("scroll", fn, options);
};

export function createTouchLongPress(options: TouchLongPressOptions): TouchLongPressController {
  const threshold = options.threshold ?? TOUCH_LONG_PRESS_MS;
  const moveTolerance = options.moveTolerance ?? TOUCH_MOVE_TOLERANCE_PX;
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>));
  const onAnyScroll = options.onAnyScroll ?? defaultOnAnyScroll;

  let timer: unknown = null;
  let start: (PressPoint & { target: EventTarget | null }) | null = null;
  let stopScroll: (() => void) | null = null;
  let firedAt = -Infinity;

  const reset = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    start = null;
    if (stopScroll) stopScroll();
    stopScroll = null;
  };

  return {
    pointerDown(e) {
      reset();
      if (!e.isPrimary || !isTouchLikePointer(e.pointerType)) return;
      start = { x: e.clientX, y: e.clientY, target: e.target };
      stopScroll = onAnyScroll(reset);
      timer = setTimer(() => {
        const pressed = start;
        timer = null;
        reset();
        if (pressed === null) return;
        firedAt = now();
        options.onLongPress({ x: pressed.x, y: pressed.y }, pressed.target);
      }, threshold);
    },
    pointerMove(e) {
      if (start === null) return;
      if (shouldCancelOnMove(start, { x: e.clientX, y: e.clientY }, moveTolerance)) reset();
    },
    pointerUp() {
      reset();
    },
    cancel() {
      reset();
    },
    isPressing() {
      return start !== null;
    },
    justFired() {
      return now() - firedAt < TOUCH_LONG_PRESS_SUPPRESS_MS;
    },
    dispose() {
      reset();
    },
  };
}

export interface TouchLongPressHandlers {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  onPointerCancel: (e: React.PointerEvent) => void;
  onTouchEnd: (e: React.TouchEvent) => void;
  onClickCapture: (e: React.MouseEvent) => void;
}

/**
 * Spread `handlers` on the element; in its onContextMenu, return early when `isTouchContextMenu()` is true
 * (the browser's own long-press menu on Android, which this hook replaces).
 */
export function useTouchLongPress(
  onLongPress: (point: PressPoint, target: EventTarget | null) => void
): { handlers: TouchLongPressHandlers; isTouchContextMenu: () => boolean } {
  const callbackRef = useRef(onLongPress);
  callbackRef.current = onLongPress;

  const controller = useMemo(
    () => createTouchLongPress({ onLongPress: (point, target) => callbackRef.current(point, target) }),
    []
  );

  useEffect(() => () => controller.dispose(), [controller]);

  const handlers = useMemo<TouchLongPressHandlers>(
    () => ({
      onPointerDown: (e) =>
        controller.pointerDown({
          pointerType: e.pointerType,
          isPrimary: e.isPrimary,
          clientX: e.clientX,
          clientY: e.clientY,
          target: e.target,
        }),
      onPointerMove: (e) => controller.pointerMove(e),
      onPointerUp: () => controller.pointerUp(),
      onPointerCancel: () => controller.cancel(),
      onTouchEnd: (e) => {
        // cancels the synthetic mousedown/click after the press (the menu closes on an outside mousedown)
        if (controller.justFired() && e.cancelable) e.preventDefault();
      },
      onClickCapture: (e) => {
        if (controller.justFired()) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
    }),
    [controller]
  );

  const isTouchContextMenu = useCallback(
    () => controller.isPressing() || controller.justFired(),
    [controller]
  );

  return { handlers, isTouchContextMenu };
}
