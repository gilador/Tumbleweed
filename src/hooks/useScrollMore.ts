import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  centredScrollTop,
  computeHorizontalScrollMore,
  computeVerticalScrollMore,
  horizontalStep,
  pageDownDelta,
  verticalFadeMask,
  type HorizontalScrollMore,
  type VerticalScrollMore,
} from "../service/scrollMore";

export interface ScrollMoreOptions {
  /**
   * Finds the scroll container. Read after every render, so a container owned by a child
   * component (found by a selector from the parent's own element) is picked up when it appears.
   */
  getScroller: () => HTMLElement | null;
  /**
   * What counts as one row for the "N more" count: a selector inside the scroller, `undefined`
   * for the scroller's direct children, or `null` for no count (the cue then says just "more").
   */
  rowSelector?: string | null;
  /** Fade the top/bottom edge that has more content behind it (a CSS mask on the scroller). */
  fade?: boolean;
  /** Also track horizontal overflow (canScrollStart / canScrollEnd). */
  horizontal?: boolean;
  enabled?: boolean;
}

export interface ScrollMoreState extends VerticalScrollMore, HorizontalScrollMore {
  /** Scrolls one page down. */
  pageDown: () => void;
  scrollToTop: () => void;
  /** Scrolls most of a view toward the inline start or end (RTL-aware). */
  scrollToward: (side: "start" | "end") => void;
}

const NONE: VerticalScrollMore & HorizontalScrollMore = {
  canScrollUp: false,
  canScrollDown: false,
  hiddenBelow: null,
  canScrollStart: false,
  canScrollEnd: false,
};

function same(a: VerticalScrollMore & HorizontalScrollMore, b: VerticalScrollMore & HorizontalScrollMore) {
  return (
    a.canScrollUp === b.canScrollUp &&
    a.canScrollDown === b.canScrollDown &&
    a.hiddenBelow === b.hiddenBelow &&
    a.canScrollStart === b.canScrollStart &&
    a.canScrollEnd === b.canScrollEnd
  );
}

/**
 * Smoothly centres a row in its scroller. Not `scrollIntoView`: that also scrolls everything around
 * the scroller, up to the page an iframe of the app sits in. False when there is no such row, or the
 * scroller is hidden.
 */
export function scrollRowToCentre(scroller: HTMLElement | null, rowSelector: string): boolean {
  const row = scroller?.querySelector(rowSelector);
  if (!scroller || !row || scroller.clientHeight === 0) return false;
  const rowRect = row.getBoundingClientRect();
  const top = centredScrollTop({
    scrollTop: scroller.scrollTop,
    clientHeight: scroller.clientHeight,
    scrollerTop: scroller.getBoundingClientRect().top,
    rowTop: rowRect.top,
    rowHeight: rowRect.height,
  });
  scroller.scrollTo({ top, behavior: "smooth" });
  return true;
}

/**
 * Reports whether a scroll area has more content above / below (and, optionally, to either inline
 * side) and how many rows are hidden below, from scroll events, a ResizeObserver on the area and its
 * children, and a MutationObserver for rows added or removed. It only reads layout and sets a mask
 * on the scroller (which changes no size), so it cannot feed back into the sizes it measures.
 */
export function useScrollMore({
  getScroller,
  rowSelector,
  fade = true,
  horizontal = false,
  enabled = true,
}: ScrollMoreOptions): ScrollMoreState {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [state, setState] = useState(NONE);
  const getScrollerRef = useRef(getScroller);
  getScrollerRef.current = getScroller;

  // Pick up the scroller after every commit (cheap: one lookup).
  useLayoutEffect(() => {
    const found = enabled ? getScrollerRef.current() : null;
    if (found !== el) setEl(found);
  });

  useEffect(() => {
    if (!el) {
      setState((prev) => (same(prev, NONE) ? prev : NONE));
      return;
    }
    let frame = 0;
    const measure = () => {
      frame = 0;
      let rowBottoms: number[] | undefined;
      if (rowSelector !== null) {
        const rows =
          rowSelector === undefined ? Array.from(el.children) : Array.from(el.querySelectorAll(rowSelector));
        const top = el.getBoundingClientRect().top + el.clientTop;
        rowBottoms = rows.map((r) => r.getBoundingClientRect().bottom - top + el.scrollTop);
      }
      const v = computeVerticalScrollMore({
        scrollTop: el.scrollTop,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        rowBottoms,
      });
      const h = horizontal
        ? computeHorizontalScrollMore(el.scrollLeft, el.scrollWidth, el.clientWidth)
        : { canScrollStart: false, canScrollEnd: false };
      const next = { ...v, ...h };
      if (fade) {
        const mask = verticalFadeMask(v.canScrollUp, v.canScrollDown);
        el.style.setProperty("mask-image", mask || null);
        el.style.setProperty("-webkit-mask-image", mask || null);
      }
      setState((prev) => (same(prev, next) ? prev : next));
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(measure);
    };

    measure();
    el.addEventListener("scroll", schedule, { passive: true });
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    const observeAll = () => {
      if (!resize) return;
      resize.disconnect();
      resize.observe(el);
      for (const child of Array.from(el.children)) resize.observe(child);
    };
    observeAll();
    const mutations =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            observeAll();
            schedule();
          })
        : null;
    mutations?.observe(el, { childList: true, subtree: true });

    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener("scroll", schedule);
      resize?.disconnect();
      mutations?.disconnect();
      if (fade) {
        el.style.removeProperty("mask-image");
        el.style.removeProperty("-webkit-mask-image");
      }
    };
  }, [el, rowSelector, fade, horizontal]);

  const pageDown = useCallback(() => {
    if (!el) return;
    el.scrollBy({ top: pageDownDelta(el.clientHeight), behavior: "smooth" });
  }, [el]);

  const scrollToTop = useCallback(() => {
    el?.scrollTo({ top: 0, behavior: "smooth" });
  }, [el]);

  const scrollToward = useCallback(
    (side: "start" | "end") => {
      if (!el) return;
      const dir = getComputedStyle(el).direction === "rtl" ? "rtl" : "ltr";
      el.scrollBy({ left: horizontalStep(side, dir, el.scrollLeft, el.clientWidth * 0.8), behavior: "smooth" });
    },
    [el]
  );

  return { ...state, pageDown, scrollToTop, scrollToward };
}
