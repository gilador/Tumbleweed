/**
 * The find-schedule button's day-by-day progress while a weekly roster is solved
 * (hooks/useShiftOptimization `optimizeProgress`), shared by the desktop button (ShiftManager) and
 * the phone's floating button (mobile/FloatingActionButton):
 *  - `ProgressFill`: a darker green layer that grows from the start side as days complete, behind
 *    the text (the button is `overflow-hidden`, positioned and `isolate`: the layer's `-z-10`
 *    puts it above the button's own background and below its text and spinner);
 *  - `ProgressLabel`: "Day 3 of 7" instead of the label while it runs, in a box as wide as the
 *    widest of its labels, so the button keeps its width as the label changes; a polite live
 *    region tells screen readers the day. `stopping`: "Stopping…" instead, until the stopped run ends;
 *  - `StopMark`: the busy button's stop affordance at its end (a thin divider and a stop icon); the
 *    whole busy button is the stop target (useShiftOptimization `stopOptimize`), so it works by
 *    tap as well as by click, with no hover needed.
 */
import { IconPlayerStopFilled } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";

export interface DayProgress {
  /** The day being solved, 1-based. */
  day: number;
  total: number;
}

export function ProgressFill({ progress }: { progress?: DayProgress | null }) {
  if (!progress || progress.total <= 0) return null;
  const done = Math.max(0, Math.min(progress.total, progress.day - 1));
  return (
    <span
      aria-hidden
      data-testid="find-schedule-progress-fill"
      className="pointer-events-none absolute inset-y-0 start-0 -z-10 bg-[#1f7a40] transition-[width] duration-200 ease-out motion-reduce:transition-none"
      style={{ width: `${(done / progress.total) * 100}%` }}
    />
  );
}

/**
 * `label` normally; "Day n of total" while `progress` is set. `weekly`: the roster can show
 * progress, so the width of the day label is reserved (a daily roster shows only `label`).
 */
export function ProgressLabel({
  label,
  progress,
  weekly,
  stopping = false,
}: {
  label: string;
  progress?: DayProgress | null;
  weekly: boolean;
  /** The user stopped the run and it is ending: "Stopping…" in the same box. */
  stopping?: boolean;
}) {
  const { t } = useTranslation();
  if (!weekly && !progress && !stopping) return <>{label}</>;
  const total = progress?.total ?? 7;
  return (
    <span className="relative inline-grid" data-testid="find-schedule-label">
      <span className="col-start-1 row-start-1 tabular-nums">
        {stopping ? t("stoppingSchedule") : progress ? t("optimizingDayShort", { day: progress.day, total: progress.total }) : label}
      </span>
      {/* the widest labels, invisible: they set the box's width */}
      <span aria-hidden className="invisible col-start-1 row-start-1">{label}</span>
      {(weekly || progress) && (
        <span aria-hidden className="invisible col-start-1 row-start-1 tabular-nums">
          {t("optimizingDayShort", { day: total, total })}
        </span>
      )}
      {stopping && <span aria-hidden className="invisible col-start-1 row-start-1">{t("stoppingSchedule")}</span>}
      {(progress || stopping) && (
        <span className="sr-only" aria-live="polite">
          {stopping ? t("stoppingSchedule") : t("optimizingDay", { day: progress!.day, total: progress!.total })}
        </span>
      )}
    </span>
  );
}

/**
 * The stop affordance at the end of the busy find-schedule button: a thin divider and a stop icon.
 * Decorative (the button's aria-label and title say "Stop the calculation"); dimmed while stopping.
 */
export function StopMark({ stopping = false }: { stopping?: boolean }) {
  return (
    <span
      aria-hidden
      data-testid="find-schedule-stop"
      className={`inline-flex items-center gap-2 transition-opacity ${stopping ? "opacity-50" : ""}`}
    >
      <span className="h-4 w-px bg-white/40" />
      <IconPlayerStopFilled size={14} />
    </span>
  );
}
