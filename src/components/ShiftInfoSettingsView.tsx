import { useRef, useState } from "react";
import { useRecoilValue } from "recoil";
import { useTranslation } from "react-i18next";
import { IconTrash } from "@tabler/icons-react";
import { SavedRange, UniqueString } from "../models/index";
import { shiftState, getActiveRosterFromState } from "../stores/shiftStore";
import { useScheduleMode } from "../hooks/useScheduleMode";
import { TimeInput } from "./TimeInput";
import { useLevels } from "../hooks/useLevels";
import { useQualificationGap } from "../hooks/useQualificationGap";
import { useIntensityChange } from "../hooks/useIntensityChange";
import { useSavedRanges } from "../hooks/useSavedRanges";
import { IntensityPanel } from "./IntensityPanel";
import { NewRangeForm } from "./NewRangeForm";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./elements/dialog";
import { Button } from "./elements/button";
import { useRecoilState } from "recoil";
import { updateActiveRoster } from "../stores/shiftStore";
import { generateDynamicHours, generateWeeklyDynamicHours } from "../service/shiftManagerUtils";
import { isolated } from "../service/qualifications";
import { findByHours, SAVED_RANGES_MAX } from "../service/savedRanges";

// The menu's values besides the built-in keys.
const NOT_SAVED = "not-saved";
const NEW_RANGE = "new-range";
const savedValue = (id: string) => `saved:${id}`;

export interface ShiftInfoSettingsViewProps {
  startHour: string;
  endHour: string;
  className?: string;
  onStartTimeChange?: (startTime: string) => void;
  onEndTimeChange?: (endTime: string) => void;
  posts?: UniqueString[];
  showToastWithAction: (
    message: string,
    actionLabel: string,
    onAction: () => void,
    duration?: number,
    onClose?: () => void
  ) => string;
  dismissToast: (id: string) => void;
}

export function ShiftInfoSettingsView({
  startHour,
  endHour,
  className = "",
  onStartTimeChange,
  onEndTimeChange,
  posts = [],
  showToastWithAction,
  dismissToast,
}: ShiftInfoSettingsViewProps) {
  const { t } = useTranslation();
  const shiftData = useRecoilValue(shiftState);
  const [, setShiftData] = useRecoilState(shiftState);
  const activeRoster = getActiveRosterFromState(shiftData);
  const { levels, selectedLevel, currentLevel, setLevel, opHours } = useLevels();
  const { levelGap } = useQualificationGap();
  const { scheduleMode, startDate, switchTo7D, switchTo24H, updateStartDate } = useScheduleMode();

  const localStartTime = activeRoster.startTime || startHour;
  const localEndTime = activeRoster.endTime || endHour;
  const staffCount = shiftData.userShiftData?.length || 0;

  // --- Activity ranges: the menu follows the hours ---
  const { builtIns, ranges, remove: removeRange } = useSavedRanges();
  const [namingRange, setNamingRange] = useState(false);
  const rangeSelectRef = useRef<HTMLSelectElement>(null);
  const hours = { start: localStartTime, end: localEndTime };
  const builtIn = findByHours(builtIns, hours);
  const savedRange = builtIn ? undefined : findByHours(ranges, hours);
  const rangesFull = ranges.length >= SAVED_RANGES_MAX;

  // --- Intensity change (confirm + undo) ---
  const intensity = useIntensityChange({
    showToastWithAction,
    dismissToast,
    posts,
    startTime: localStartTime,
    endTime: localEndTime,
    scheduleMode,
    surface: "desktop",
    setLevel,
    toastMessage: (n) => t("intensityChanged", { count: n }),
    undoLabel: t("undo"),
  });

  // --- Time changes (unchanged path) ---
  const applyTimeChange = (newStart: string, newEnd: string) => {
    const currentShiftCount = shiftData.selectedShiftCount;
    const newHours = scheduleMode === "7d"
      ? generateWeeklyDynamicHours(newStart, newEnd, posts.length, staffCount, currentShiftCount)
      : generateDynamicHours(newStart, newEnd, posts.length, staffCount, currentShiftCount);

    setShiftData((prev) => {
      const roster = getActiveRosterFromState(prev);
      const activeRosterId = prev.activeRosterId;

      const updatedUserShiftData = (prev.userShiftData || []).map((userData) => {
        const updatedConstraints = (roster.posts || []).map((post) => {
          return newHours.map((hour, hourIndex) => {
            const existingConstraint = userData.constraints?.[roster.posts?.indexOf(post) || 0]?.[hourIndex];
            return existingConstraint || { postID: post.id, hourID: hour.id, availability: true };
          });
        });
        return {
          ...userData,
          constraints: updatedConstraints,
          constraintsByRoster: { ...userData.constraintsByRoster, [activeRosterId]: updatedConstraints },
        };
      });

      const shouldClearAssignments = roster.hours?.length !== newHours.length;
      const clearedAssignments = shouldClearAssignments
        ? (roster.posts || []).map(() => newHours.map(() => null))
        : roster.assignments;

      return {
        ...updateActiveRoster(prev, (r) => ({
          ...r,
          startTime: newStart,
          endTime: newEnd,
          hours: newHours,
          assignments: clearedAssignments,
        })),
        userShiftData: updatedUserShiftData,
      };
    });
  };

  const handleRangeChange = (value: string) => {
    if (value === NEW_RANGE) {
      setNamingRange(true);
      return;
    }
    const range = builtIns.find((r) => r.key === value) ?? ranges.find((r) => savedValue(r.id) === value);
    if (!range) return;
    applyTimeChange(range.start, range.end);
    onStartTimeChange?.(range.start);
    onEndTimeChange?.(range.end);
  };

  const closeNaming = () => {
    setNamingRange(false);
    rangeSelectRef.current?.focus();
  };

  const deleteRange = ({ id, name }: SavedRange) => {
    const undo = removeRange(id);
    rangeSelectRef.current?.focus(); // the trash button is gone
    if (undo) showToastWithAction(t("rangeDeleted", { name: isolated(name) }), t("undo"), undo);
  };

  const handleManualTimeChange = (type: "start" | "end", time: string) => {
    if (type === "start") {
      applyTimeChange(time, localEndTime);
      onStartTimeChange?.(time);
    } else {
      applyTimeChange(localStartTime, time);
      onEndTimeChange?.(time);
    }
  };

  return (
    <div className={`flex flex-col gap-1 p-2 ${className}`}>
      {/* Schedule Mode toggle */}
      <div className="flex-shrink-0">
        <div className="border border-border rounded-lg px-2 py-1.5">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-semibold text-muted-foreground">{t("scheduleMode", { defaultValue: "Schedule Mode" })}</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex bg-muted rounded-control overflow-hidden">
              <button
                className={`px-3 py-1 text-xs font-medium transition-colors ${scheduleMode === "24h" ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => switchTo24H()}
              >
                24H
              </button>
              <button
                className={`px-3 py-1 text-xs font-medium transition-colors ${scheduleMode === "7d" ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => switchTo7D()}
              >
                7D
              </button>
            </div>
            {scheduleMode === "7d" && (
              <input
                type="date"
                value={startDate || ""}
                onChange={(e) => updateStartDate(e.target.value)}
                className="text-xs border border-border rounded px-1.5 py-0.5 bg-background"
              />
            )}
          </div>
        </div>
      </div>

      {/* Time range input */}
      <div className="flex-shrink-0">
        <div className="border border-border rounded-lg px-2 py-1.5">
          <div className="flex items-center gap-2">
            <select
              ref={rangeSelectRef}
              data-testid="activity-range-select"
              aria-label={t("activityRange")}
              value={builtIn?.key ?? (savedRange ? savedValue(savedRange.id) : NOT_SAVED)}
              onChange={(e) => handleRangeChange(e.target.value)}
              className="min-w-0 max-w-[10rem] text-ellipsis px-1.5 py-0.5 border border-border rounded text-sm bg-background text-foreground cursor-pointer"
            >
              {/* the closed menu's text for hours without a name; never a choice */}
              {!builtIn && !savedRange && (
                <option value={NOT_SAVED} hidden disabled>
                  {t("rangeNotSaved")}
                </option>
              )}
              {builtIns.map((r) => (
                <option key={r.key} value={r.key}>{r.name}</option>
              ))}
              {ranges.map((r) => (
                <option key={r.id} value={savedValue(r.id)}>{r.name}</option>
              ))}
              <option value={NEW_RANGE} disabled={rangesFull}>
                {rangesFull ? t("rangesFull", { max: SAVED_RANGES_MAX }) : t("rangeNew")}
              </option>
            </select>
            {savedRange && (
              <button
                type="button"
                data-testid="delete-range"
                aria-label={t("rangeDelete", { name: savedRange.name })}
                title={t("rangeDelete", { name: savedRange.name })}
                onClick={() => deleteRange(savedRange)}
                className="-ms-1 grid h-6 w-6 flex-none place-items-center rounded-control text-muted-foreground transition-colors hover:bg-destructive hover:text-white"
              >
                <IconTrash size={14} />
              </button>
            )}
            <TimeInput
              value={localStartTime}
              onChange={(time) => handleManualTimeChange("start", time)}
              className="flex-1"
            />
            <span className="text-muted-foreground font-medium icon-flip">→</span>
            <TimeInput
              value={localEndTime}
              onChange={(time) => handleManualTimeChange("end", time)}
              className="flex-1"
            />
            <span className="text-xs font-medium text-primary whitespace-nowrap" dir="ltr">
              {opHours}hr
            </span>
          </div>
          {namingRange && <NewRangeForm start={localStartTime} end={localEndTime} onDone={closeNaming} />}
          {/* Capacity indicator */}
          {selectedLevel && (
            <div className={`flex items-center gap-2 text-[10px] mt-1 ${selectedLevel.feasible ? "text-muted-foreground" : "text-red-500"}`}>
              <span>{t("capacityCovers", { staff: staffCount, capacity: selectedLevel.availableSlots })}</span>
              <span className="text-muted-foreground/50">|</span>
              <span>{t("capacityNeeded", { posts: posts.length, shifts: selectedLevel.shifts, needed: selectedLevel.neededSlots })}</span>
              {!selectedLevel.feasible && <span>⚠</span>}
            </div>
          )}
        </div>
      </div>

      {/* Shift Intensity (Level Slider) */}
      <div className="flex-shrink-0">
        <div className="border border-border rounded-lg p-2 space-y-1">
          <IntensityPanel
            levels={levels}
            selectedLevel={selectedLevel}
            currentLevel={currentLevel}
            qualificationGap={levelGap}
            postsCount={posts.length}
            staffCount={staffCount}
            onLevelChange={intensity.requestLevelChange}
            variant="desktop"
          />
        </div>
      </div>

      {/* Confirm dialog for shift count change */}
      <Dialog
        open={intensity.confirmState.open}
        onOpenChange={(open) => {
          if (!open) intensity.cancelConfirm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("intensityConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("intensityConfirmBody", {
                count: intensity.confirmState.pending?.shifts ?? 0,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={intensity.cancelConfirm}>
              {t("intensityConfirmCancel")}
            </Button>
            <Button onClick={intensity.acceptConfirm}>
              {t("intensityConfirmAccept")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
