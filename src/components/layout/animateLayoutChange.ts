/**
 * Layout C: maximizing / restoring the roster by sliding the real borders, as if the user dragged
 * both divider lines at once. The line above the staff row slides to the bottom and the line before
 * the assistant column slides to the end edge (240ms, ease-out); restoring slides them back to the
 * sizes the user had. Only transient styles move: the remembered (stored) sizes are never written.
 *
 * Phases:
 * - open:      the normal layout (the user's sizes; the lines can be dragged).
 * - closing:   the panes are pinned to their measured px sizes, then (armed) slide to 0.
 * - closed:    the panes are `hidden` (still mounted, so the chat and its loaded model survive)
 *              and the lines are not rendered.
 * - measuring: restoring from closed: one pre-paint render of the normal layout, to measure it.
 * - opening:   the panes start at 0, then (armed) slide to the measured sizes; then open.
 *
 * "armed" is the second, pre-paint render of a slide: the start sizes are committed first (a
 * forced reflow) without a transition, and only then the transition and the end sizes are applied,
 * so the browser animates from the right start. A toggle during a slide reverses it from where it
 * is (CSS transitions do that by themselves). Reduced motion: instant.
 *
 * While sliding, the shrinking panes keep their content at full size (clipped, so it moves with
 * the border, and fading), so nothing inside them reflows. The roster region's fitted rows
 * re-measure as it grows, as during a manual drag (ResizeObserver: at most once per frame).
 */
import type { CSSProperties } from "react";

export const SLIDE_MS = 240;
export const SLIDE_EASING = "cubic-bezier(0.2, 0, 0, 1)";
/** The divider lines' thickness (h-4 / w-4): when closed, the roster takes the line's room too. */
const LINE_PX = 16;

export type SlidePhase = "open" | "closing" | "closed" | "measuring" | "opening";

export interface PaneSizes {
  /** The staff row's full height. */
  staffPx: number;
  /** The assistant column's full width. */
  assistantPx: number;
}

export interface SlideState extends PaneSizes {
  phase: SlidePhase;
  /** The panes are at 0 (or heading there). */
  collapsed: boolean;
  /** The transition is on (see above). */
  armed: boolean;
}

export const SLIDE_OPEN: SlideState = { phase: "open", collapsed: false, armed: false, staffPx: 0, assistantPx: 0 };
export const SLIDE_CLOSED: SlideState = { ...SLIDE_OPEN, phase: "closed", collapsed: true };

export type SlideMode = "instant" | "slide";

export function chooseSlideMode(ctx: { reducedMotion: boolean; compact: boolean }): SlideMode {
  return ctx.reducedMotion || ctx.compact ? "instant" : "slide";
}

export function prefersReducedMotion(win: Window | undefined = typeof window !== "undefined" ? window : undefined) {
  return !!win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export const isSliding = (s: SlideState) => s.phase === "closing" || s.phase === "opening";

/** The maximized flag changed: where the slide goes next. `measure` reads the open panes. */
export function toggleSlide(s: SlideState, maximize: boolean, measure: () => PaneSizes): SlideState {
  if (maximize) {
    if (s.phase === "open") return { phase: "closing", collapsed: false, armed: false, ...measure() };
    if (s.phase === "opening") return { ...s, phase: "closing", collapsed: true };
    if (s.phase === "measuring") return SLIDE_CLOSED;
    return s;
  }
  if (s.phase === "closed") return { ...SLIDE_CLOSED, phase: "measuring" };
  if (s.phase === "closing") return { ...s, phase: "opening", collapsed: false };
  return s;
}

/** After the measuring render: start opening from 0 (not armed yet). */
export function afterMeasure(sizes: PaneSizes): SlideState {
  return { phase: "opening", collapsed: true, armed: false, ...sizes };
}

/** The start sizes are committed: turn the transition on and head for the end sizes. */
export function armSlide(s: SlideState): SlideState {
  if (!isSliding(s) || s.armed) return s;
  return { ...s, armed: true, collapsed: s.phase === "closing" };
}

/** The slide's time is up. */
export function settleSlide(s: SlideState): SlideState {
  if (s.phase === "closing") return SLIDE_CLOSED;
  if (s.phase === "opening") return SLIDE_OPEN;
  return s;
}

export interface SlideLook {
  /** closed: the staff row and the assistant column get `hidden` (+ aria-hidden). */
  panesHidden: boolean;
  /** The divider lines are rendered (not when closed). */
  linesShown: boolean;
  /** `data-slide` on the layout root while sliding: the lines fade and ignore the pointer (index.css). */
  dataSlide?: "collapsed" | "expanded";
  /** `data-slide-armed`: the lines' fade transition is on. */
  armed: boolean;
  /** Undefined = the normal, stored sizes apply. */
  rosterStyle?: CSSProperties;
  mainStyle?: CSSProperties;
  staffRowStyle?: CSSProperties;
  staffChildStyle?: CSSProperties;
  assistantStyle?: CSSProperties;
}

/** The transient styles of a slide. Never touches the stored sizes. */
export function slideLook(s: SlideState): SlideLook {
  if (!isSliding(s)) {
    return { panesHidden: s.phase === "closed", linesShown: s.phase !== "closed", armed: false };
  }
  const c = s.collapsed;
  const t = (props: string[]) =>
    s.armed ? props.map((p) => `${p} ${SLIDE_MS}ms ${SLIDE_EASING}`).join(", ") : undefined;
  return {
    panesHidden: false,
    linesShown: true,
    dataSlide: c ? "collapsed" : "expanded",
    armed: s.armed,
    // the roster and the main column also take their line's room, so they end exactly where they
    // will be once the lines are gone (no jump, and nothing overflows)
    rosterStyle: { marginBottom: c ? -LINE_PX : 0, transition: t(["margin-bottom"]) },
    mainStyle: { marginInlineEnd: c ? -LINE_PX : 0, transition: t(["margin-inline-end"]) },
    staffRowStyle: {
      height: c ? 0 : s.staffPx,
      opacity: c ? 0 : 1,
      overflow: "hidden",
      transition: t(["height", "opacity"]),
    },
    // the staff row's content keeps its full height (clipped, not squashed)
    staffChildStyle: { height: s.staffPx },
    assistantStyle: {
      width: c ? 0 : s.assistantPx,
      opacity: c ? 0 : 1,
      overflow: "hidden",
      transition: t(["width", "opacity"]),
      // the column's content keeps its full width (index.css)
      ["--slide-frozen-width" as string]: `${s.assistantPx}px`,
    },
  };
}
