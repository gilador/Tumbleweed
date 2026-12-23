import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { QualificationPicker } from "./QualificationPicker";

const GAP = 4;

interface Anchor {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** True when the popover goes above its anchor: it does not fit below, and there is more room above. */
export function opensAbove(anchor: Anchor, height: number, viewportHeight: number): boolean {
  return anchor.bottom + GAP + height > viewportHeight && anchor.top > viewportHeight - anchor.bottom;
}

/** Aligned to the anchor's right edge (`alignRight`, for RTL) or left edge, and kept inside the window. */
export function popoverPosition(
  anchor: Anchor,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  { alignRight, above }: { alignRight: boolean; above: boolean }
): { left: number; top: number } {
  const left = alignRight ? anchor.right - size.width : anchor.left;
  const top = above ? anchor.top - size.height - GAP : anchor.bottom + GAP;
  return {
    left: Math.max(GAP, Math.min(left, viewport.width - size.width - GAP)),
    top: Math.max(GAP, Math.min(top, viewport.height - size.height - GAP)),
  };
}

/**
 * The desktop popover around QualificationPicker, for one person or several. Render it only while
 * open. It opens at `anchorRef` (a button) or at `point` (where the context menu was), and closes on
 * Esc, on a click outside, and when "manage qualifications" opens its dialog.
 */
export function PersonQualificationsPopover({
  userIds,
  anchorRef,
  point,
  onClose,
}: {
  userIds: string[];
  anchorRef?: React.RefObject<HTMLElement>;
  point?: { x: number; y: number };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // The anchor is measured once: ticking adds tags before the "add" button and moves it, and the rows
  // must stay under the pointer. The popover's own height changes while filtering.
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return;
    const button = anchorRef?.current;
    const { x, y } = point ?? { x: 0, y: 0 };
    const anchor: Anchor = button ? button.getBoundingClientRect() : { left: x, right: x, top: y, bottom: y };
    const alignRight = !!button && getComputedStyle(button).direction === "rtl";
    const above = opensAbove(anchor, popover.offsetHeight, window.innerHeight);
    const place = () =>
      setPos(
        popoverPosition(
          anchor,
          { width: popover.offsetWidth, height: popover.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight },
          { alignRight, above }
        )
      );
    place();
    const observer = new ResizeObserver(place);
    observer.observe(popover);
    return () => observer.disconnect();
  }, [anchorRef, point]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (!(e.target instanceof Node)) return;
      // the button that opened it closes it with its own click
      if (popoverRef.current?.contains(e.target) || anchorRef?.current?.contains(e.target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose();
      anchorRef?.current?.focus();
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose, anchorRef]);

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t("qualifications")}
      data-testid="person-qualifications-popover"
      className="fixed z-[1000] w-72 rounded-md border border-border bg-popover text-popover-foreground shadow-md"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}
    >
      <QualificationPicker userIds={userIds} onClose={onClose} />
    </div>,
    document.body
  );
}
