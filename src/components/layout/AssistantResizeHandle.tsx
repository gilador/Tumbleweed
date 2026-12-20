/**
 * The 16px drag handle between the rest of the row (its parent) and the assistant column (its next
 * sibling, at the row's END). Works in both directions: the column's width is the distance from the
 * pointer to the row's END edge, and the arrow key pointing toward the row's START widens it.
 */
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { ASSISTANT_MIN_WIDTH, clampAssistantWidth, maxAssistantWidth } from "./assistantWidth";

const KEY_STEP = 16;

interface AssistantResizeHandleProps {
  /** Called on every change (pointer moves and key presses); the parent stores the value each time. */
  onResize: (px: number) => void;
  onDraggingChange: (dragging: boolean) => void;
  dragging: boolean;
  /** Changes whenever the stored width does, so the measured width is refreshed. */
  width: number | null;
}

export function AssistantResizeHandle({ onResize, onDraggingChange, dragging, width }: AssistantResizeHandleProps) {
  const { t } = useTranslation();
  const draggingRef = useRef(false);
  const offsetRef = useRef(0);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState({ now: ASSISTANT_MIN_WIDTH, max: ASSISTANT_MIN_WIDTH });

  // Keep aria-valuenow / aria-valuemax in step with the real sizes (window resizes included).
  useEffect(() => {
    const row = el?.parentElement;
    const column = el?.nextElementSibling as HTMLElement | null;
    if (!row || !column) return;
    const measure = () => {
      const now = Math.round(column.getBoundingClientRect().width);
      const max = Math.round(maxAssistantWidth(row.getBoundingClientRect().width));
      setMeasured((m) => (m.now === now && m.max === max ? m : { now, max }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(column);
    return () => observer.disconnect();
  }, [el, width]);

  const rowOf = (target: HTMLElement) => target.parentElement as HTMLElement;

  const rawFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = rowOf(e.currentTarget).getBoundingClientRect();
    const rtl = getComputedStyle(rowOf(e.currentTarget)).direction === "rtl";
    // distance from the row's END edge (right in LTR, left in RTL)
    return { raw: rtl ? e.clientX - rect.left : rect.right - e.clientX, rowWidth: rect.width };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== undefined && e.button !== 0) return;
    const { raw } = rawFromPointer(e);
    const columnWidth = (e.currentTarget.nextElementSibling as HTMLElement).getBoundingClientRect().width;
    offsetRef.current = raw - columnWidth;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onDraggingChange(true);
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const { raw, rowWidth } = rawFromPointer(e);
    onResize(clampAssistantWidth(Math.round(raw - offsetRef.current), rowWidth));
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
    const row = rowOf(e.currentTarget);
    const rowWidth = row.getBoundingClientRect().width;
    const rtl = getComputedStyle(row).direction === "rtl";
    // the column is at the row's end, so the arrow pointing toward the start widens it
    const widen = rtl ? "ArrowRight" : "ArrowLeft";
    const narrow = rtl ? "ArrowLeft" : "ArrowRight";
    let next: number | null = null;
    if (e.key === widen) next = measured.now + KEY_STEP;
    else if (e.key === narrow) next = measured.now - KEY_STEP;
    else if (e.key === "Home") next = ASSISTANT_MIN_WIDTH;
    else if (e.key === "End") next = maxAssistantWidth(rowWidth);
    if (next === null) return;
    e.preventDefault();
    onResize(clampAssistantWidth(Math.round(next), rowWidth));
  };

  return (
    <div
      ref={setEl}
      role="separator"
      aria-orientation="vertical"
      tabIndex={0}
      aria-label={t("chat.resize")}
      aria-valuemin={ASSISTANT_MIN_WIDTH}
      aria-valuemax={measured.max}
      aria-valuenow={measured.now}
      data-testid="assistant-resize"
      data-dragging={dragging ? "true" : undefined}
      className="group flex w-4 flex-none cursor-col-resize touch-none select-none items-stretch justify-center self-stretch rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={onKeyDown}
    >
      <span
        aria-hidden="true"
        className={`w-0.5 rounded-full group-hover:bg-border group-focus-visible:bg-foreground/40 ${
          dragging ? "bg-foreground/40" : "bg-transparent"
        }`}
      />
    </div>
  );
}
