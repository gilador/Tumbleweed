/**
 * The 16px drag line between the roster region (its previous sibling) and the staff row (its next
 * sibling), inside their column (its parent). Positions are measured from the staff row's bottom
 * edge, so dragging up makes the staff row taller.
 */
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { STAFF_ROW_MIN_HEIGHT, clampStaffRowHeight, maxStaffRowHeight } from "./staffRowHeight";

const KEY_STEP = 16;

interface StaffRowResizeHandleProps {
  /** Called on every change (pointer moves and key presses); the parent stores the value each time. */
  onResize: (px: number) => void;
  onDraggingChange: (dragging: boolean) => void;
  dragging: boolean;
  /** Changes whenever the stored height does, so the measured height is refreshed. */
  height: number | null;
}

export function StaffRowResizeHandle({ onResize, onDraggingChange, dragging, height }: StaffRowResizeHandleProps) {
  const { t } = useTranslation();
  const draggingRef = useRef(false);
  const offsetRef = useRef(0);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState({ now: STAFF_ROW_MIN_HEIGHT, max: STAFF_ROW_MIN_HEIGHT });

  // Keep aria-valuenow / aria-valuemax in step with the real sizes (window resizes included).
  useEffect(() => {
    const column = el?.parentElement;
    const staffRow = el?.nextElementSibling as HTMLElement | null;
    if (!column || !staffRow) return;
    const measure = () => {
      const now = Math.round(staffRow.getBoundingClientRect().height);
      const max = Math.round(maxStaffRowHeight(column.getBoundingClientRect().height));
      setMeasured((m) => (m.now === now && m.max === max ? m : { now, max }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    observer.observe(staffRow);
    return () => observer.disconnect();
  }, [el, height]);

  const columnOf = (target: HTMLElement) => target.parentElement as HTMLElement;
  const staffRowOf = (target: HTMLElement) => target.nextElementSibling as HTMLElement;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== undefined && e.button !== 0) return;
    const rect = staffRowOf(e.currentTarget).getBoundingClientRect();
    offsetRef.current = rect.bottom - e.clientY - rect.height;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onDraggingChange(true);
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const rect = staffRowOf(e.currentTarget).getBoundingClientRect();
    const columnHeight = columnOf(e.currentTarget).getBoundingClientRect().height;
    onResize(clampStaffRowHeight(Math.round(rect.bottom - e.clientY - offsetRef.current), columnHeight));
  };

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    onDraggingChange(false);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // capture already gone
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const columnHeight = columnOf(e.currentTarget).getBoundingClientRect().height;
    let next: number | null = null;
    if (e.key === "ArrowUp") next = measured.now + KEY_STEP;
    else if (e.key === "ArrowDown") next = measured.now - KEY_STEP;
    else if (e.key === "Home") next = STAFF_ROW_MIN_HEIGHT;
    else if (e.key === "End") next = maxStaffRowHeight(columnHeight);
    if (next === null) return;
    e.preventDefault();
    onResize(clampStaffRowHeight(Math.round(next), columnHeight));
  };

  return (
    <div
      ref={setEl}
      role="separator"
      aria-orientation="horizontal"
      tabIndex={0}
      aria-label={t("resizeStaffArea")}
      aria-valuemin={STAFF_ROW_MIN_HEIGHT}
      aria-valuemax={measured.max}
      aria-valuenow={measured.now}
      data-testid="staff-row-resize"
      data-dragging={dragging ? "true" : undefined}
      className="group flex h-4 flex-none cursor-row-resize touch-none select-none flex-col items-stretch justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={onKeyDown}
    >
      <span
        aria-hidden="true"
        className={`h-0.5 w-full rounded-full group-hover:bg-border group-focus-visible:bg-foreground/40 ${
          dragging ? "bg-foreground/40" : "bg-transparent"
        }`}
      />
    </div>
  );
}
