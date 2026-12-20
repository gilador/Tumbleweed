import { useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { IconCheck, IconLoader2 } from "@tabler/icons-react";
import { getCompactDayLabel, getLongDayLabel } from "@/service/dayLabelUtils";
import { horizontalFadeMask } from "@/service/scrollMore";
import { useScrollMore } from "@/hooks/useScrollMore";

export type DayIndicator = "full" | "partial" | "empty";

interface DayTabStripProps {
  startDate: string;
  selectedDay: number;
  onDayChange: (dayIndex: number) => void;
  dayIndicators?: DayIndicator[];
  highlightedDays?: Set<number>;
  /**
   * The roster's strips only (service/dayMarks): a green check after the label of each day that is
   * fully assigned, and a small spinner on the day being solved. When either is given, every chip
   * keeps the icon's room, so the strip does not jump as marks come and go.
   */
  doneDays?: Set<number>;
  busyDay?: number | null;
  /** Lower chips (24px instead of 32px), for a line of text-sized content. */
  compact?: boolean;
  className?: string;
}

export function DayTabStrip({
  startDate,
  selectedDay,
  onDayChange,
  dayIndicators,
  highlightedDays,
  doneDays,
  busyDay = null,
  compact = false,
  className = "",
}: DayTabStripProps) {
  const { t, i18n } = useTranslation();
  const showMarks = doneDays !== undefined || busyDay !== null;
  const containerRef = useRef<HTMLDivElement>(null);
  const locale = i18n.language === "he" ? "he-IL" : "en-US";
  const dir: "ltr" | "rtl" = i18n.language === "he" ? "rtl" : "ltr";
  // When the seven chips do not fit, the strip scrolls; a fade on each edge with more days behind it.
  const more = useScrollMore({
    getScroller: () => containerRef.current,
    rowSelector: null,
    fade: false,
    horizontal: true,
  });
  const edgeMask = horizontalFadeMask(more.canScrollStart, more.canScrollEnd, dir, 20);

  // Auto-scroll selected tab into view
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const activeTab = container.children[selectedDay] as HTMLElement;
    if (!activeTab) return;
    if (compact) {
      // On a line of its own content the chips normally all fit: do not slide the strip to centre
      // a chip that is already fully in view (a second movement after the highlight).
      const c = container.getBoundingClientRect();
      const a = activeTab.getBoundingClientRect();
      if (a.left >= c.left - 1 && a.right <= c.right + 1) return;
    }
    activeTab.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }, [selectedDay, compact]);

  return (
    <div
      ref={containerRef}
      className={`flex gap-1 overflow-x-auto scrollbar-hide ${className}`}
      role="tablist"
      style={edgeMask ? { maskImage: edgeMask, WebkitMaskImage: edgeMask } : undefined}
    >
      {(() => {
        const anyDotVisible = !!(highlightedDays?.size || dayIndicators?.length);
        return Array.from({ length: 7 }, (_, dayIndex) => {
        // compact ("ו׳ 18.12") so all seven fit across; the full day in the tooltip
        const label = getCompactDayLabel(startDate, dayIndex, locale);
        const longLabel = getLongDayLabel(startDate, dayIndex, locale);
        const isActive = dayIndex === selectedDay;
        const isHighlighted = highlightedDays?.has(dayIndex) ?? false;
        const indicator = dayIndicators?.[dayIndex];
        const isBusy = showMarks && busyDay === dayIndex;
        const isDone = showMarks && !isBusy && (doneDays?.has(dayIndex) ?? false);
        const chipName = isDone ? `${longLabel} · ${t("dayAssigned")}` : longLabel;

        const showDot = indicator || isHighlighted;
        const dotChar = isHighlighted
          ? "\u25CF"
          : indicator === "full" ? "\u25CF" : indicator === "partial" ? "\u25D0" : "\u25CB";

        return (
          <button
            key={dayIndex}
            role="tab"
            aria-selected={isActive}
            onClick={() => onDayChange(dayIndex)}
            title={longLabel}
            aria-label={showMarks ? chipName : undefined}
            className={`relative flex items-center justify-center px-2 ${compact ? "h-6" : "h-8"} rounded-control text-xs font-medium whitespace-nowrap transition-all duration-300 flex-shrink-0 ${
              anyDotVisible ? (compact ? "pb-1.5" : "pb-2.5") : ""
            } ${
              isActive
                ? "bg-zinc-200 text-zinc-900 font-semibold dark:bg-zinc-700 dark:text-white"
                : "bg-transparent text-muted-foreground hover:bg-muted"
            }`}
          >
            <span dir="auto" className="transition-transform duration-300 tabular-nums">{label}</span>
            {showMarks && (
              // always the icon's room, so the chip keeps its width with or without a mark
              <span aria-hidden data-testid="day-mark" className="inline-flex w-3 h-3 ms-0.5 items-center justify-center">
                {isBusy ? (
                  <IconLoader2 size={12} className="animate-spin" />
                ) : isDone ? (
                  <IconCheck size={12} stroke={3} className="text-emerald-600 dark:text-emerald-400" />
                ) : null}
              </span>
            )}
            <span
              className={`absolute ${compact ? "bottom-0" : "bottom-1"} text-[8px] leading-none transition-all duration-300 ${
                showDot
                  ? isActive ? "text-zinc-900/60 dark:text-white/70 opacity-100" : "text-muted-foreground/60 opacity-100"
                  : "opacity-0"
              }`}
            >
              {dotChar}
            </span>
          </button>
        );
      });
      })()}
    </div>
  );
}
