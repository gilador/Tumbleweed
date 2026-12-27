import { useTranslation } from "react-i18next";

export type ScrollMoreUnit = "positions" | "shifts" | "people";

interface ScrollMorePillProps {
  /** Shown while there is more below; the pill unmounts at the end. */
  show: boolean;
  /** Rows hidden below, or null when the area has no row count (the pill then says just "more"). */
  count: number | null;
  /** What a row is, for the wording ("10 more positions"). */
  unit: ScrollMoreUnit;
  onClick: () => void;
  className?: string;
  "data-testid"?: string;
  /** `border` centres the pill on the parent's bottom border, half of it below; the parent must not clip it. */
  placement?: "inside" | "border";
}

const UNIT_KEYS: Record<ScrollMoreUnit, string> = {
  positions: "scrollMore.positions",
  shifts: "scrollMore.shifts",
  people: "scrollMore.people",
};

/**
 * "10 more positions ↓": a small centred pill at the bottom of a scroll area while rows are hidden
 * below it; a click scrolls one page. Absolutely positioned (its parent must be `relative`), so it
 * never takes room in, or changes the size of, the area it describes.
 */
export function ScrollMorePill({
  show,
  count,
  unit,
  onClick,
  className = "",
  "data-testid": testId = "scroll-more-pill",
  placement = "inside",
}: ScrollMorePillProps) {
  const { t } = useTranslation();
  if (!show) return null;
  const label = count !== null && count > 0 ? t(UNIT_KEYS[unit], { count }) : t("scrollMore.plain");
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={`${label}. ${t("scrollMore.action")}`}
      className={`absolute left-1/2 -translate-x-1/2 ${placement === "border" ? "bottom-0 translate-y-1/2" : "bottom-1.5"} z-10 inline-flex items-center gap-1 h-6 px-2.5 rounded-full border border-border bg-background/95 text-[11px] font-medium text-foreground shadow-sm whitespace-nowrap hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
    >
      <span>{label}</span>
      <span aria-hidden="true">↓</span>
    </button>
  );
}
