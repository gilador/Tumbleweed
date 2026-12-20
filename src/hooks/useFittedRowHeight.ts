import { useLayoutEffect, useState, type RefObject } from "react";
import { flooredRowHeight, rowsListHeight } from "../service/fitRowHeight";

const DEFAULT_HEAD_HEIGHT = 33;
const DEFAULT_CARD_BORDERS = 2;

/**
 * Row height (px) that makes a whole number of rows fill the cards' room exactly, or null when
 * disabled, without ResizeObserver, or before the first measurement.
 *
 * The room is the scroller (`containerRef`), which fills the roster's area under its toolbar; its
 * height is set by the layout, never by the cards, so resizing the rows cannot change what is
 * measured next.
 */
export function useFittedRowHeight(
  containerRef: RefObject<HTMLElement>,
  enabled: boolean,
  rowCount: number
): number | null {
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container || typeof ResizeObserver === "undefined") {
      setHeight(null);
      return;
    }

    const measure = () => {
      const cs = getComputedStyle(container);
      const head = container.querySelector<HTMLElement>(".m-shift-block > .head");
      const card = container.querySelector<HTMLElement>(".m-shift-block");
      // Fractional sizes on purpose (getBoundingClientRect, not clientHeight/offsetHeight): the
      // roster's box is often a half pixel tall, and a rounded-up height would make the rows
      // half a pixel too tall in total, which leaves the list scrollable by that half pixel.
      const headHeight = head ? head.getBoundingClientRect().height : DEFAULT_HEAD_HEIGHT;
      let cardBorders = DEFAULT_CARD_BORDERS;
      if (card) {
        const ccs = getComputedStyle(card);
        cardBorders = (parseFloat(ccs.borderTopWidth) || 0) + (parseFloat(ccs.borderBottomWidth) || 0);
      }
      const listHeight = rowsListHeight({
        roomHeight: container.getBoundingClientRect().height,
        scrollerChrome:
          (parseFloat(cs.borderTopWidth) || 0) +
          (parseFloat(cs.borderBottomWidth) || 0) +
          (parseFloat(cs.paddingTop) || 0) +
          (parseFloat(cs.paddingBottom) || 0),
        headHeight,
        cardBorders,
      });
      const next = flooredRowHeight(listHeight, rowCount);
      setHeight((prev) => (prev === next ? prev : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => {
      observer.disconnect();
      setHeight(null);
    };
  }, [containerRef, enabled, rowCount]);

  return enabled ? height : null;
}
