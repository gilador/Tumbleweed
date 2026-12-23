/**
 * The desktop page arrangement (C): the roster with, under it, the staff list next to the
 * availability view and the qualifications pane; the chat column at the row's end (right in English, left in Hebrew). `compact` is the short-viewport
 * shape (phone held sideways). The legacy "current" layout is rendered by ShiftManager itself.
 *
 * Spacing: 16px between regions (gap-4), 16px inside regions (p-4). Widths step down below 1280px
 * (the `xl` breakpoint) so 1024-1279px stays usable.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import { AssistantResizeHandle } from "./AssistantResizeHandle";
import { readAssistantWidth, writeAssistantWidth } from "./assistantWidth";
import { StaffRowResizeHandle } from "./StaffRowResizeHandle";
import { readStaffRowHeight, writeStaffRowHeight } from "./staffRowHeight";
import { qualificationsPaneFits } from "./qualificationsPane";
import {
  SLIDE_CLOSED,
  SLIDE_MS,
  SLIDE_OPEN,
  afterMeasure,
  armSlide,
  chooseSlideMode,
  isSliding,
  prefersReducedMotion,
  settleSlide,
  slideLook,
  toggleSlide,
} from "./animateLayoutChange";
import type { PaneSizes, SlideState } from "./animateLayoutChange";

interface VariantLayoutProps {
  /** Staff region (header, list, selection footer); fills the height it is given. */
  staff: ReactNode;
  /** Roster region; grows to fill its column. */
  roster: ReactNode;
  /** The availability view; only rendered when someone is selected. */
  availability: ReactNode;
  /**
   * C only: the pane at the staff row's end, after the availability view. It brings its own width.
   * `fits`: the row has room for it open (null until measured); `hidden`: the row is off screen.
   */
  qualifications?: (row: { fits: boolean | null; hidden: boolean }) => ReactNode;
  hasSelection: boolean;
  /** Where the (persistent) chat panel is mounted. */
  chatSlotRef: Ref<HTMLDivElement>;
  /**
   * Short viewport (phone held sideways): a 200px staff column + the roster, tighter gaps, no
   * availability placeholder. The chat (`chatPanel`, opened from the header) takes the staff
   * column's place while open; a selection's availability view replaces the roster. Hidden regions
   * stay mounted (`hidden`), so their state survives.
   */
  compact?: boolean;
  /** compact only: the chat region (it owns the chat slot); shown instead of staff while `chatOpen`. */
  chatPanel?: ReactNode;
  chatOpen?: boolean;
  /** C only: the page's slim bar at the top of the assistant column, above the chat. */
  assistantHeader?: ReactNode;
  /**
   * C only: the roster fills the whole layout. The staff row and the assistant column are hidden
   * (`hidden`, still mounted, so the chat, its loaded model and the selection survive) and the two
   * drag lines are not rendered.
   */
  maximized?: boolean;
}

/** Shown instead of the availability view when nobody is selected: quiet, one line. */
function AvailabilityPlaceholder() {
  const { t } = useTranslation();
  return (
    <div
      data-testid="availability-placeholder"
      className="flex h-full items-center justify-center gap-3 rounded-lg border border-dashed border-border px-4 text-center text-sm text-muted-foreground"
    >
      <span className="font-semibold text-foreground">{t("availability")}</span>
      <span className="truncate">{t("availabilityPickHint")}</span>
    </div>
  );
}

export function VariantLayout({
  staff,
  roster,
  availability,
  qualifications,
  hasSelection,
  chatSlotRef,
  compact = false,
  chatPanel,
  chatOpen = false,
  assistantHeader,
  maximized = false,
}: VariantLayoutProps) {
  const [assistantWidth, setAssistantWidth] = useState<number | null>(readAssistantWidth);
  const [dragging, setDragging] = useState(false);
  const [staffRowHeight, setStaffRowHeight] = useState<number | null>(readStaffRowHeight);
  const [draggingRow, setDraggingRow] = useState(false);

  // Maximized roster: the borders slide (see ./animateLayoutChange.ts). Transient only: the stored
  // sizes above are written by the drag lines alone.
  const staffRowRef = useRef<HTMLDivElement>(null);
  const assistantRef = useRef<HTMLDivElement>(null);
  const [slide, setSlide] = useState<SlideState>(() => (maximized && !compact ? SLIDE_CLOSED : SLIDE_OPEN));
  const slideRef = useRef(slide);
  slideRef.current = slide;
  const measurePanes = (): PaneSizes => ({
    staffPx: staffRowRef.current?.getBoundingClientRect().height ?? 0,
    assistantPx: assistantRef.current?.getBoundingClientRect().width ?? 0,
  });
  useLayoutEffect(() => {
    const target = maximized && !compact;
    if (chooseSlideMode({ reducedMotion: prefersReducedMotion(), compact }) === "instant") {
      setSlide(target ? SLIDE_CLOSED : SLIDE_OPEN);
      return;
    }
    setSlide(toggleSlide(slideRef.current, target, measurePanes));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maximized, compact]);
  useLayoutEffect(() => {
    if (slide.phase === "measuring") {
      setSlide(afterMeasure(measurePanes()));
      return;
    }
    if (!isSliding(slide)) return;
    if (!slide.armed) {
      // commit the start sizes (no transition yet), then arm: the browser animates from them
      void staffRowRef.current?.offsetHeight;
      void assistantRef.current?.offsetWidth;
      setSlide(armSlide(slide));
      return;
    }
    // restarted by a reversal; the safety margin covers a late frame
    const id = window.setTimeout(() => setSlide(settleSlide), SLIDE_MS + 60);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slide]);
  const look = slideLook(slide);

  // Room for the open qualifications pane: the row's width follows the window and the assistant
  // column. Not measured while the borders slide or the row is hidden: that width is not the user's.
  const [paneFits, setPaneFits] = useState<boolean | null>(null);
  const measureRow = !compact && slide.phase === "open";
  useLayoutEffect(() => {
    if (compact) setPaneFits(null);
    const row = staffRowRef.current;
    if (!measureRow || !row) return;
    const measure = () => setPaneFits(qualificationsPaneFits(row.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [measureRow, compact]);

  if (compact) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 gap-3" data-layout="a" data-compact="true">
        {chatPanel}
        <div className={`min-h-0 w-[200px] flex-none${chatOpen ? " hidden" : ""}`}>{staff}</div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className={hasSelection ? "hidden" : "flex min-h-0 flex-1 flex-col"} data-testid="roster-region">
            {roster}
          </div>
          {hasSelection && (
            <div className="flex min-h-0 flex-1 flex-col" data-testid="availability-region">
              {availability}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex min-h-0 min-w-0 flex-1${dragging || draggingRow ? " select-none" : ""}`}
      data-layout="c"
      data-maximized={maximized ? "true" : undefined}
      data-slide={look.dataSlide}
      data-slide-armed={look.armed ? "true" : undefined}
    >
      {/* The staff row is pinned at the bottom and never leaves the screen, whatever the roster holds.
          Its height is the user's to change by dragging the line above it (16px, which is also the
          spacing): at least 180px, and at most what leaves the roster 320px (21rem = 320px + the
          line). Nothing chosen: 34% of the column, between 260px and 360px, kept inside those
          bounds. The roster takes all the remaining height; a shift card that is taller than that
          scrolls inside itself, under its own time header. Only in windows too short for the
          roster's minimum plus the staff row does this column scroll as a whole. While the shift
          shift settings panel is an overlay over the roster section: it never changes the layout.
          The column sits in a non-scrolling wrapper (it once positioned the solve button; kept so
          the DOM stays the same). */}
      <div className="relative flex min-h-0 min-w-0 flex-1" style={look.mainStyle}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
          <div
            className="flex min-h-[17rem] flex-1 flex-col"
            style={look.rosterStyle}
            data-testid="roster-region"
          >
            {roster}
          </div>
          {look.linesShown && (
            <StaffRowResizeHandle
              height={staffRowHeight}
              dragging={draggingRow}
              onDraggingChange={setDraggingRow}
              onResize={(px) => {
                setStaffRowHeight(px);
                writeStaffRowHeight(px);
              }}
            />
          )}
          {/* maximized: hidden, not unmounted (the staff list and the availability view keep their
              state); while the borders slide, transient sizes override the stored one */}
          <div
            ref={staffRowRef}
            className={`${look.panesHidden ? "hidden" : "flex"} flex-none gap-4`}
            style={{
              height:
                staffRowHeight === null
                  ? "clamp(180px, clamp(260px, 34%, 360px), calc(100% - 21rem))"
                  : `clamp(180px, ${staffRowHeight}px, calc(100% - 21rem))`,
              ...look.staffRowStyle,
            }}
            aria-hidden={look.panesHidden ? true : undefined}
            data-testid="staff-row"
          >
            <div className="min-h-0 w-[288px] flex-none" style={look.staffChildStyle}>{staff}</div>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={look.staffChildStyle}>
              {hasSelection ? availability : <AvailabilityPlaceholder />}
            </div>
            {qualifications && (
              <div className="min-h-0 flex-none" style={look.staffChildStyle}>
                {qualifications({ fits: paneFits, hidden: maximized })}
              </div>
            )}
          </div>
        </div>
      </div>
      {look.linesShown && (
        <AssistantResizeHandle
          width={assistantWidth}
          dragging={dragging}
          onDraggingChange={setDragging}
          onResize={(px) => {
            setAssistantWidth(px);
            writeAssistantWidth(px);
          }}
        />
      )}
      {/* The assistant column, at the row's end. Always this shape (header, then the chat slot) so the
          chat slot stays the same element. It must stay right after the handle, which measures its
          next sibling. Maximized roster: hidden, never unmounted (the chat and its loaded model live
          in the slot). */}
      <div
        className={`${look.panesHidden ? "hidden" : "flex"} min-h-0 flex-none flex-col`}
        style={{
          width:
            assistantWidth === null
              ? // nothing chosen yet: halfway between the narrowest (300px) and the widest
                "calc((300px + max(44%, 420px)) / 2)"
              : `clamp(300px, ${assistantWidth}px, max(44%, 420px))`,
          ...look.assistantStyle,
        }}
        ref={assistantRef}
        aria-hidden={look.panesHidden ? true : undefined}
        data-slide-pane="assistant"
      >
        {assistantHeader}
        <div className="min-h-0 flex-1" ref={chatSlotRef} />
      </div>
    </div>
  );
}
