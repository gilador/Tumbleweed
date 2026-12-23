import { useRef, type MouseEvent, type PointerEvent } from "react";

/** The finger moves this far before a press becomes a drag; anything shorter is still a tap (as in Chrome on Android). */
export const DRAG_SLOP_PX = 15;
/** The assistant's strip, pulled up at least this far, opens the drawer. */
export const PULL_OPEN_PX = 60;
/** The drawer, pulled down at least this part of its height, closes. */
export const PULL_CLOSE_PART = 0.25;
/** A release at this speed or faster decides by its direction alone. */
export const FLICK_PX_PER_MS = 0.5;
/** The release speed is measured over the last moments of the drag, so a pause before letting go is no flick. */
const SPEED_WINDOW_MS = 100;
/** A click this soon after a drag is the end of the drag. */
const DRAG_CLICK_MS = 300;

export interface DragSample {
  /** How far the finger is from where it started, positive in the drag's direction. */
  distance: number;
  time: number;
}

export interface DragEnd {
  distance: number;
  /** Speed at the release in px/ms, positive in the drag's direction. */
  speed: number;
  /** The browser took the gesture away: nothing was decided. */
  cancelled: boolean;
}

export function isDrag(distance: number, sideways: number): boolean {
  return distance >= DRAG_SLOP_PX && distance > Math.abs(sideways);
}

export function releaseSpeed(samples: DragSample[], releasedAt: number): number {
  const recent = samples.filter((s) => releasedAt - s.time <= SPEED_WINDOW_MS);
  if (recent.length < 2) return 0;
  const first = recent[0];
  const elapsed = releasedAt - first.time;
  return elapsed > 0 ? (recent[recent.length - 1].distance - first.distance) / elapsed : 0;
}

function passes({ distance, speed, cancelled }: DragEnd, threshold: number): boolean {
  if (cancelled) return false;
  if (Math.abs(speed) >= FLICK_PX_PER_MS) return speed > 0;
  return distance >= threshold;
}

/** The strip was pulled up and released: does the drawer open? */
export const pullOpens = (end: DragEnd): boolean => passes(end, PULL_OPEN_PX);

/** The open drawer was pulled down and released: does it close? */
export const pullCloses = (end: DragEnd, sheetHeight: number): boolean => passes(end, sheetHeight * PULL_CLOSE_PART);

interface Press {
  pointerId: number;
  x: number;
  y: number;
  dragging: boolean;
  samples: DragSample[];
}

/**
 * Pointer handlers for a one-finger drag up or down. The element needs `touch-none`, or the browser
 * takes the gesture for scrolling. A drag never ends in a click on the element, and never starts on a
 * button inside it.
 */
export function useVerticalDrag(
  direction: "up" | "down",
  { onMove, onEnd }: { onMove: (distance: number) => void; onEnd: (end: DragEnd) => void }
) {
  const press = useRef<Press | null>(null);
  const endedAt = useRef(-Infinity);

  const sampleOf = (e: PointerEvent, from: Press): DragSample => ({
    distance: direction === "up" ? from.y - e.clientY : e.clientY - from.y,
    time: e.timeStamp,
  });

  const finish = (e: PointerEvent, cancelled: boolean) => {
    const current = press.current;
    if (!current || current.pointerId !== e.pointerId) return;
    press.current = null;
    if (!current.dragging) return;
    endedAt.current = e.timeStamp;
    const last = cancelled ? current.samples[current.samples.length - 1] : sampleOf(e, current);
    onEnd({
      distance: last.distance,
      speed: cancelled ? 0 : releaseSpeed([...current.samples, last], last.time),
      cancelled,
    });
  };

  return {
    onPointerDown: (e: PointerEvent) => {
      if (press.current || !e.isPrimary || e.button !== 0) return;
      const button = (e.target as Element).closest("button");
      if (button && button !== e.currentTarget) return;
      endedAt.current = -Infinity;
      const start = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, dragging: false };
      press.current = { ...start, samples: [{ distance: 0, time: e.timeStamp }] };
    },
    onPointerMove: (e: PointerEvent) => {
      const current = press.current;
      if (!current || current.pointerId !== e.pointerId) return;
      const sample = sampleOf(e, current);
      current.samples = [...current.samples.filter((s) => sample.time - s.time <= SPEED_WINDOW_MS), sample];
      if (!current.dragging) {
        if (!isDrag(sample.distance, e.clientX - current.x)) return;
        current.dragging = true;
        // keeps a mouse's moves coming too; a finger's always do
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      onMove(sample.distance);
    },
    onPointerUp: (e: PointerEvent) => finish(e, false),
    onPointerCancel: (e: PointerEvent) => finish(e, true),
    // a press that left before it became a drag is over
    onPointerLeave: () => {
      if (press.current && !press.current.dragging) press.current = null;
    },
    onClickCapture: (e: MouseEvent) => {
      if (!(e.timeStamp - endedAt.current < DRAG_CLICK_MS)) return;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
