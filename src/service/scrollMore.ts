/**
 * "There is more" cues for scroll areas (macOS hides scrollbars, so nothing else shows it).
 * Pure helpers; the DOM side lives in hooks/useScrollMore.
 */

/** Below this many pixels a scroll offset counts as "at the edge" (fractional sizes, zoom). */
export const SCROLL_EPSILON = 1;

export interface VerticalScrollMetrics {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  /**
   * Bottom edge of each row, in the scroller's content coordinates (0 = top of the content).
   * Omit when the area has no meaningful rows: the hidden count is then null.
   */
  rowBottoms?: number[];
}

export interface VerticalScrollMore {
  canScrollUp: boolean;
  canScrollDown: boolean;
  /** Rows not fully visible under the visible part; null when the area has no row model. */
  hiddenBelow: number | null;
}

export function computeVerticalScrollMore(m: VerticalScrollMetrics): VerticalScrollMore {
  const range = Math.max(0, m.scrollHeight - m.clientHeight);
  const top = Math.max(0, m.scrollTop);
  const canScrollUp = top > SCROLL_EPSILON;
  const canScrollDown = range > SCROLL_EPSILON && top < range - SCROLL_EPSILON;
  if (!m.rowBottoms) return { canScrollUp, canScrollDown, hiddenBelow: null };
  const visibleBottom = top + m.clientHeight + SCROLL_EPSILON;
  let hiddenBelow = 0;
  for (const bottom of m.rowBottoms) if (bottom > visibleBottom) hiddenBelow++;
  // Only padding left below (e.g. the clearance under a floating button): nothing more to show.
  return { canScrollUp, canScrollDown: canScrollDown && hiddenBelow > 0, hiddenBelow };
}

export interface HorizontalScrollMore {
  /** More content toward the inline start (left in LTR, right in RTL). */
  canScrollStart: boolean;
  /** More content toward the inline end (right in LTR, left in RTL). */
  canScrollEnd: boolean;
}

/**
 * Horizontal state, the same in LTR and RTL: browsers report RTL scrollLeft as 0 at the start
 * and negative toward the end (some older ones positive), so only its size is used.
 */
export function computeHorizontalScrollMore(
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number
): HorizontalScrollMore {
  const range = Math.max(0, scrollWidth - clientWidth);
  const offset = Math.abs(scrollLeft);
  return {
    canScrollStart: offset > SCROLL_EPSILON,
    canScrollEnd: range > SCROLL_EPSILON && offset < range - SCROLL_EPSILON,
  };
}

/**
 * Which way a horizontal scroll arrow points. The start arrow sits on the start edge and means
 * "more toward the start", so it points at that edge: left in LTR, right in RTL. The end arrow is
 * the mirror image.
 */
export function chevronPointing(side: "start" | "end", dir: "ltr" | "rtl"): "left" | "right" {
  const startIsLeft = dir === "ltr";
  if (side === "start") return startIsLeft ? "left" : "right";
  return startIsLeft ? "right" : "left";
}

/**
 * The scrollLeft delta that moves the view one step toward `side`. In RTL with the standard
 * (negative) scrollLeft, toward the end is a negative delta; in LTR it is positive.
 */
export function horizontalStep(
  side: "start" | "end",
  dir: "ltr" | "rtl",
  scrollLeft: number,
  step: number
): number {
  const writeSign = dir === "rtl" && scrollLeft <= 0 ? -1 : 1;
  return writeSign * (side === "end" ? 1 : -1) * step;
}

/** One page down: the visible height less a little overlap, at least one row. */
export function pageDownDelta(clientHeight: number): number {
  return Math.max(24, Math.round(clientHeight * 0.9));
}

export interface RowInScroller {
  scrollTop: number;
  clientHeight: number;
  /** Top edges in the viewport, as getBoundingClientRect gives them. */
  scrollerTop: number;
  rowTop: number;
  rowHeight: number;
}

/** The scrollTop that puts a row in the middle of its scroller (the browser clamps it to the ends). */
export function centredScrollTop(m: RowInScroller): number {
  return Math.max(0, m.scrollTop + m.rowTop - m.scrollerTop - (m.clientHeight - m.rowHeight) / 2);
}

/**
 * The mask that fades a horizontal scroller's inline edges that have more content behind them, or
 * "" for none. The inline start is the left edge in LTR and the right edge in RTL.
 */
export function horizontalFadeMask(
  canScrollStart: boolean,
  canScrollEnd: boolean,
  dir: "ltr" | "rtl",
  size = 28
): string {
  const fadeLeft = dir === "ltr" ? canScrollStart : canScrollEnd;
  const fadeRight = dir === "ltr" ? canScrollEnd : canScrollStart;
  if (!fadeLeft && !fadeRight) return "";
  const left = fadeLeft ? `transparent 0, #000 ${size}px` : "#000 0";
  const right = fadeRight ? `#000 calc(100% - ${size}px), transparent 100%` : "#000 100%";
  return `linear-gradient(to right, ${left}, ${right})`;
}

/**
 * The mask that fades a vertical scroller's top and/or bottom edge (only the edges with more
 * content behind them), or "" for none. Applied to the scroller itself, so it adds no element and
 * changes no size.
 */
export function verticalFadeMask(canScrollUp: boolean, canScrollDown: boolean, size = 20): string {
  if (!canScrollUp && !canScrollDown) return "";
  const top = canScrollUp ? `transparent 0, #000 ${size}px` : "#000 0";
  const bottom = canScrollDown ? `#000 calc(100% - ${size}px), transparent 100%` : "#000 100%";
  return `linear-gradient(to bottom, ${top}, ${bottom})`;
}
