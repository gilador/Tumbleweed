import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconShieldCheck, IconUser } from "@tabler/icons-react";
import { ShiftLevel } from "../service/shiftLevels";
import type { QualificationGap } from "../hooks/useQualificationGap";

export const formatHours = (d: number) => String(Number(d.toFixed(1)));

export interface IntensityPanelProps {
  /** Hide the panel's own title (when a parent header already shows it). */
  hideTitle?: boolean;
  levels: ShiftLevel[];
  selectedLevel: ShiftLevel | null;
  /**
   * The level the roster's shifts are cut into now (useLevels `currentLevel`). When it needs more
   * staff it is shown as the selected chip, blocked, with its "+N" staff gap.
   */
  currentLevel?: ShiftLevel | null;
  /**
   * The qualified people an option is missing (useQualificationGap `levelGap`). An option with enough
   * people but a gap is blocked too, marked with a shield; `level.feasible` stays headcount-only.
   */
  qualificationGap?: (level: ShiftLevel) => QualificationGap | null;
  postsCount: number;
  staffCount: number;
  onLevelChange: (level: ShiftLevel) => void;
  variant: "desktop" | "mobile";
  className?: string;
}

export function IntensityPanel({
  levels,
  selectedLevel: selectedLevelProp,
  currentLevel = null,
  qualificationGap,
  postsCount,
  staffCount,
  onLevelChange,
  variant,
  className = "",
  hideTitle = false,
}: IntensityPanelProps) {
  const { t } = useTranslation();
  const isMobile = variant === "mobile";
  const [hintIndex, setHintIndex] = useState<number | null>(null);
  useEffect(() => {
    setHintIndex(null);
  }, [levels]);
  // Blocked only by a qualification: enough people, too few of them qualified.
  const gapOf = (level: ShiftLevel) => (level.feasible ? qualificationGap?.(level) ?? null : null);
  const isBlocked = (level: ShiftLevel) => !level.feasible || gapOf(level) !== null;
  // The roster's own shifts need more (qualified) staff: that chip is the selected one (blocked), and
  // no other level is shown as chosen or described below.
  const blockedLevel = [currentLevel, selectedLevelProp].find((l) => l && isBlocked(l)) ?? null;
  const blockedSelectedIndex = blockedLevel ? levels.findIndex((l) => l.shifts === blockedLevel.shifts) : -1;
  const blockedSelected = blockedSelectedIndex >= 0 ? levels[blockedSelectedIndex] : null;
  const selectedLevel = blockedSelected ? null : selectedLevelProp;
  const feasibleLevels = levels.filter((l) => l.feasible);
  const selectedSliderIndex = blockedSelected
    ? -1
    : selectedLevel
      ? levels.indexOf(selectedLevel)
      : feasibleLevels.length > 0
        ? levels.indexOf(feasibleLevels[Math.floor(feasibleLevels.length / 2)])
        : -1;

  // Sub-block: empty / option chips
  const renderChips = () => {
    if (levels.length === 0) {
      return (
        <p className="text-xs text-muted-foreground text-center py-1">
          {t("noFeasibleSchedule")}
        </p>
      );
    }

    const renderChip = (level: ShiftLevel, i: number) => {
      const selectedBlocked = i === blockedSelectedIndex;
      const gap = gapOf(level);
      const blocked = isBlocked(level);
      const selected = (!blocked && i === selectedSliderIndex) || selectedBlocked;
      const optionLabel = t("intensityOptionLabel", {
        shifts: level.shifts,
        duration: level.duration.toFixed(1),
      });
      const ariaLabel =
        !level.feasible && level.staffGap
          ? `${optionLabel} — ${t("needMoreStaff", { count: level.staffGap })}`
          : gap
            ? `${optionLabel} — ${gap.text}`
            : optionLabel;
      const size = isMobile ? "min-w-[56px] min-h-[44px] px-3 py-1" : "min-w-[56px] min-h-[40px] px-2.5 py-0.5";
      const state = selectedBlocked
        ? "border-2 border-foreground bg-muted text-foreground cursor-not-allowed"
        : selected
        ? "bg-foreground text-background border border-transparent"
        : !blocked
          ? "border border-border bg-transparent hover:bg-muted cursor-pointer"
          : "border border-dashed border-border/50 bg-muted text-muted-foreground opacity-70 cursor-not-allowed";
      return (
        <button
          type="button"
          key={i}
          aria-label={ariaLabel}
          aria-pressed={selected ? "true" : undefined}
          aria-disabled={blocked ? "true" : undefined}
          className={`flex flex-col items-center justify-center rounded-xl leading-tight transition-colors ${size} ${state}`}
          onClick={() => {
            if (!blocked) {
              setHintIndex(null);
              onLevelChange(level);
            } else if (level.staffGap || gap) {
              setHintIndex((prev) => (prev === i ? null : i));
            }
          }}
        >
          <span className={`${isMobile ? "text-base" : "text-sm"} font-medium`} dir="ltr">
            {level.shifts}
          </span>
          <span className="text-[11px] flex items-center gap-0.5">
            {gap ? (
              <>
                <IconShieldCheck size={12} aria-hidden="true" />
                <span dir="ltr">+{gap.missing}</span>
              </>
            ) : level.feasible || !level.staffGap ? (
              t("intensityHours", { hours: formatHours(level.duration) })
            ) : (
              <>
                <IconUser size={12} aria-hidden="true" />
                <span dir="ltr">+{level.staffGap}</span>
              </>
            )}
          </span>
        </button>
      );
    };

    const single = levels.length === 1 ? levels[0] : null;
    return (
      <div className="flex flex-col gap-2">
        <span className="text-xs text-muted-foreground">{t("intensityQuestion")}</span>
        <div
          role="group"
          aria-label={t("shiftIntensity")}
          className="flex flex-wrap gap-2"
        >
          {levels.map(renderChip)}
        </div>
        {(() => {
          // The roster's own (selected) shifts, or the only option, need more staff: say how many,
          // and, when only qualified people are missing, which qualification.
          const short = blockedSelected ?? (single && isBlocked(single) ? single : null);
          const gap = short && gapOf(short);
          if (gap) {
            return (
              <span data-testid="intensity-qualification-gap" className="text-xs text-red-500">
                {gap.text}
              </span>
            );
          }
          return short?.staffGap ? (
            <span data-testid="intensity-staff-gap" className="text-xs text-red-500">
              {t("needMoreStaff", {
                count: short.staffGap,
                defaultValue: `Need ${short.staffGap} more staff`,
              })}
            </span>
          ) : null;
        })()}
      </div>
    );
  };

  // Sub-block: mobile hint for a tapped infeasible step
  const renderHint = () => {
    const level = hintIndex === null ? undefined : levels[hintIndex];
    const gap = level && gapOf(level);
    if (level && gap) {
      return (
        <p className="text-xs text-muted-foreground text-center" role="status">
          <span dir="ltr">
            {level.shifts}×{level.duration.toFixed(1)}h
          </span>{" "}
          — {gap.text}
        </p>
      );
    }
    if (!level || level.feasible || !level.staffGap) {
      if (!levels.some((l) => !l.feasible)) {
        // Only a qualification blocks options: name it here, unless the red line already does.
        const blocked = blockedSelected ? undefined : levels.find((l) => gapOf(l));
        const text = blocked && levels.length > 1 ? gapOf(blocked)?.text : undefined;
        return text ? <p className="text-xs text-muted-foreground text-center">{text}</p> : null;
      }
      return (
        <p className="text-xs text-muted-foreground text-center">
          {t("intensityBlockedNote")}
        </p>
      );
    }
    return (
      <p className="text-xs text-muted-foreground text-center" role="status">
        <span dir="ltr">
          {level.shifts}×{level.duration.toFixed(1)}h
        </span>{" "}
        —{" "}
        {t("needMoreStaffOrLessPosts", {
          staffGap: level.staffGap,
          postGap: level.postGap,
          defaultValue: `Need ${level.staffGap} more staff or ${level.postGap} fewer posts`,
        })}
      </p>
    );
  };

  // Sub-block: stats line
  const renderStats = () => {
    if (!selectedLevel) return null;
    return (
      <div
        className={`flex items-center justify-center ${isMobile ? "gap-4 text-sm" : "gap-2 text-xs"} text-muted-foreground flex-wrap`}
      >
        <span className="whitespace-nowrap">
          {t("shiftsLabel", { defaultValue: "Shifts" })}:{" "}
          <span className="font-medium text-foreground" dir="ltr">
            {selectedLevel.shifts}
          </span>
        </span>
        <span className="whitespace-nowrap">
          {t("duration")}:{" "}
          <span className="font-medium text-primary" dir="ltr">
            {selectedLevel.duration.toFixed(2)}h
          </span>
        </span>
        {selectedLevel.restBetween > 0 && (
          <span className="whitespace-nowrap">
            {t("rest")}:{" "}
            <span className="font-medium text-foreground" dir="ltr">
              {selectedLevel.restBetween.toFixed(1)}h
            </span>
          </span>
        )}
      </div>
    );
  };

  // Sub-block: how-it-works callout
  const renderHowItWorks = () => {
    if (!selectedLevel) return null;
    return (
      <div className="bg-primary/5 border border-primary/20 rounded-lg p-3">
        <div className="text-xs text-foreground space-y-1">
          <p>
            <span className="font-semibold">{t("howItWorks")}:</span>{" "}
            <span dir="ltr">
              {selectedLevel.shifts}×{selectedLevel.duration.toFixed(1)}h
            </span>{" "}
            {t("shiftsLabel").toLowerCase()} <span className="text-border-strong">·</span>{" "}
            {postsCount} {t("posts").toLowerCase()}{" "}
            <span className="text-border-strong">·</span> {staffCount}{" "}
            {t("staff").toLowerCase()}
          </p>
          <p className="text-muted-foreground">
            {t("eachWorker", { defaultValue: "Each worker" })}:{" "}
            {selectedLevel.shiftsPerWorker} {t("shiftsLabel").toLowerCase()},{" "}
            <span dir="ltr">{selectedLevel.workHours.toFixed(1)}h</span>{" "}
            {t("work", { defaultValue: "work" })}
            {selectedLevel.restBetween > 0 && (
              <>
                {" "}
                <span className="text-border-strong">·</span>{" "}
                <span dir="ltr">
                  {selectedLevel.restBetween.toFixed(1)}h
                </span>{" "}
                {t("rest").toLowerCase()}{" "}
                {t("betweenShifts", { defaultValue: "between shifts" })}
              </>
            )}
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className={`flex flex-col ${isMobile ? "gap-3" : "gap-2"} ${className}`}>
      {!hideTitle && (
        <h3
          className={`${isMobile ? "text-sm" : "text-xs"} font-semibold ${isMobile ? "" : "text-muted-foreground"}`}
        >
          {t("shiftIntensity")}
        </h3>
      )}
      {renderChips()}
      {renderHint()}
      {renderStats()}
      {renderHowItWorks()}
    </div>
  );
}
