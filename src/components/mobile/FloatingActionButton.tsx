import { useState } from "react";
import { IconCheck, IconLoader2 } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { ProgressFill, ProgressLabel, StopMark, type DayProgress } from "../FindScheduleProgress";
import { findScheduleLabelKey, isGreenFindScheduleState, type FindScheduleButtonState } from "../findScheduleButtonState";

interface FloatingActionButtonProps {
  onClick: () => void;
  /**
   * The one state the pill shows (findScheduleButtonState): its colour, label, check, aria and title
   * are all read from it in the same render. "optimal": a check before the label and a pulse on tap.
   */
  state: FindScheduleButtonState;
  title?: string;
  /** A weekly roster being solved day by day (shown only while `loading`): "Day n of 7" and a fill. */
  progress?: DayProgress | null;
  /** The roster is weekly: the day label's width is reserved so the pill keeps its width. */
  weekly?: boolean;
  /** Stops the run (a tap on the pill while `loading`); with it, the busy pill shows a stop mark. */
  onStop?: () => void;
  /** Stop was tapped and the run is ending: "Stopping…", taps do nothing. */
  stopping?: boolean;
}

/** The phone's floating "find a schedule" pill (same look and states as the desktop button). */
export function FloatingActionButton({
  onClick,
  state,
  title = "Optimize",
  progress = null,
  weekly = false,
  onStop,
  stopping = false,
}: FloatingActionButtonProps) {
  const { t } = useTranslation();
  // Bumped on each tap while optimal; used as a key to replay the pulse.
  const [pulse, setPulse] = useState(0);
  const loading = state === "running";
  const optimal = state === "optimal";
  const disabled = !isGreenFindScheduleState(state);
  const label = t(findScheduleLabelKey(state));
  const dayProgress = loading ? progress : null;
  const canStop = loading && !!onStop;
  const isStopping = canStop && stopping;
  const busyText = canStop ? t(isStopping ? "stoppingSchedule" : "stopFindingSchedule") : undefined;
  return (
    <button
      type="button"
      data-testid="find-schedule-button"
      onClick={() => {
        if (loading) {
          if (canStop && !isStopping) onStop!();
          return;
        }
        if (disabled) {
          if (optimal) setPulse((n) => n + 1);
          return;
        }
        onClick();
      }}
      title={busyText ?? title}
      aria-disabled={(disabled && !loading) || isStopping ? "true" : undefined}
      aria-busy={loading ? "true" : undefined}
      aria-label={busyText ?? (dayProgress ? t("optimizingDay", { day: dayProgress.day, total: dayProgress.total }) : undefined)}
      className={`fixed bottom-[calc(120px+env(safe-area-inset-bottom,0px))] end-4 z-10 shadow-lg inline-flex items-center justify-center gap-2 h-12 px-5 rounded-full text-sm font-semibold whitespace-nowrap overflow-hidden isolate outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background ${
        loading
          ? `bg-[#2a9350] text-[#ffffff] ${canStop && !isStopping ? "cursor-pointer active:scale-[0.98]" : "cursor-progress"}`
          : disabled
            ? "bg-muted text-muted-foreground cursor-default"
            : "bg-[#2a9350] text-[#ffffff] hover:brightness-95 active:scale-[0.98]"
      }`}
    >
      <ProgressFill progress={dayProgress} />
      {loading && <IconLoader2 size={16} className="animate-spin" />}
      {optimal ? (
        <span
          key={pulse}
          data-testid="optimal-pulse"
          className={`inline-flex items-center gap-2 ${pulse > 0 ? "animate-nudge motion-reduce:animate-none" : ""}`}
        >
          <IconCheck size={16} aria-hidden className="text-emerald-600 dark:text-emerald-400" />
          {label}
        </span>
      ) : (
        <ProgressLabel label={label} progress={dayProgress} weekly={weekly} stopping={isStopping} />
      )}
      {canStop && <StopMark stopping={isStopping} />}
    </button>
  );
}
