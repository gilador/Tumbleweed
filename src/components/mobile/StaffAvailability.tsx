import { useMemo, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { UserShiftData, Constraint } from "../../models";
import { Post, UniqueString } from "../../models/index";
import { IconArrowLeft, IconCheck, IconLock, IconX } from "@tabler/icons-react";
import { shiftState, getActiveRosterFromState } from "../../stores/shiftStore";
import { RosterSwitcher } from "../RosterSwitcher";
import { DayTabStrip, DayIndicator } from "../DayTabStrip";
import { AvailabilityCopyBar } from "../AvailabilityCopyBar";
import { getDaySlice, getDisplayTime, getShiftEndTime } from "../../service/weeklyScheduleUtils";
import { getTodayISO, getWeekdayIndices, getWeekendIndices } from "../../service/dayLabelUtils";
import { trackEvent } from "../../lib/analytics";
import { formatTimeRange } from "../../lib/formatTimeRange";
import { BulkAvailabilityConfirmDialog } from "../BulkAvailabilityConfirmDialog";
import { useBackToClose } from "../../hooks/useBackToClose";
import { hasCustomAvailability, type BulkAvailabilityAction } from "../availabilityHeatmapHelpers";
import { useQualificationNames } from "../../hooks/useQualifications";
import { PersonQualificationsPart } from "../qualifications/PersonQualificationsPart";
import { lockedPostNeeds, withoutLockedPosts } from "../qualifications/personLockedPosts";

interface StaffAvailabilityProps {
  userId: string;
  userShiftData: UserShiftData[];
  posts: Post[];
  hours: UniqueString[];
  onBack: () => void;
  onUpdateConstraints: (userId: string, newConstraints: Constraint[][]) => void;
}

/** The person's screen: their qualifications, then their availability, one card per post. */
export function StaffAvailability({
  userId,
  userShiftData,
  posts: allPosts,
  hours,
  onBack,
  onUpdateConstraints: onUpdateAllConstraints,
}: StaffAvailabilityProps) {
  const { t, i18n } = useTranslation();
  const dir: "ltr" | "rtl" = i18n.language === "he" ? "rtl" : "ltr";
  const shiftStateValue = useRecoilValue(shiftState);
  const activeRoster = getActiveRosterFromState(shiftStateValue);
  const scheduleMode = activeRoster.scheduleMode;
  const startDate = activeRoster.startDate;
  const [selectedDay, setSelectedDay] = useState(0);
  const isWeekly = scheduleMode === "7d";
  const daySlice = isWeekly ? getDaySlice(hours.length, selectedDay) : { start: 0, end: hours.length };

  const person = useMemo(
    () => userShiftData.filter((u) => u.user.id === userId),
    [userShiftData, userId]
  );
  // Everything below edits the open posts only: a post index is the place among them, and a locked
  // post's availability is never read or written (see withoutLockedPosts).
  const { nameOf, inOrder } = useQualificationNames();
  const needs = lockedPostNeeds(allPosts, person.map((u) => u.user));
  const isLocked = needs.map((ids) => ids.length > 0);
  const {
    posts,
    userShiftData: [userData],
    onConstraintsChange: onUpdateConstraints,
  } = withoutLockedPosts(
    { posts: allPosts, hours, userShiftData: person, onConstraintsChange: onUpdateAllConstraints },
    activeRoster.id,
    isLocked
  );
  const allLocked = allPosts.length > 0 && posts.length === 0;

  const toggleSlot = useCallback(
    (postIndex: number, hourIndex: number) => {
      if (!userData) return;
      const newConstraints = userData.constraints.map((postConstraints, pi) =>
        postConstraints.map((c, hi) =>
          pi === postIndex && hi === hourIndex
            ? { ...c, availability: !c.availability }
            : c
        )
      );
      onUpdateConstraints(userId, newConstraints);
    },
    [userData, userId, onUpdateConstraints]
  );

  const togglePost = useCallback(
    (postIndex: number) => {
      if (!userData) return;
      const dayConstraints = userData.constraints[postIndex].slice(daySlice.start, daySlice.end);
      const allAvailable = dayConstraints.every((c) => c.availability);
      const newConstraints = userData.constraints.map((pc, pi) =>
        pi === postIndex
          ? pc.map((c, hi) =>
              hi >= daySlice.start && hi < daySlice.end ? { ...c, availability: !allAvailable } : c
            )
          : pc
      );
      onUpdateConstraints(userId, newConstraints);
    },
    [userData, userId, onUpdateConstraints, daySlice.start, daySlice.end]
  );

  const setAll = useCallback(
    (available: boolean) => {
      if (!userData) return;
      const newConstraints = userData.constraints.map((postConstraints) =>
        postConstraints.map((c) => ({ ...c, availability: available }))
      );
      onUpdateConstraints(userId, newConstraints);
      trackEvent("staff-bulk-action", {
        action: available ? "all-available" : "all-unavailable",
      });
    },
    [userData, userId, onUpdateConstraints]
  );

  const setDaysOnly = useCallback(
    (action: "weekdays" | "weekends") => {
      if (!userData) return;
      const isWeekendsOnly = action === "weekends";
      if (!isWeekly) {
        // 24h: no day axis. Weekdays-only → all available; weekends-only → all unavailable.
        const allAvailable = !isWeekendsOnly;
        const newConstraints = userData.constraints.map((postConstraints) =>
          postConstraints.map((c) => ({ ...c, availability: allAvailable }))
        );
        onUpdateConstraints(userId, newConstraints);
        trackEvent("staff-bulk-action", {
          action: isWeekendsOnly ? "weekends-only" : "weekdays-only",
        });
        return;
      }
      const weekStart = startDate || getTodayISO();
      const availableDays = isWeekendsOnly ? getWeekendIndices(weekStart) : getWeekdayIndices(weekStart);
      const daySlices = Array.from({ length: 7 }, (_, dayIdx) =>
        getDaySlice(hours.length, dayIdx)
      );
      const dayForHour = (hIdx: number): number => {
        for (let d = 0; d < daySlices.length; d++) {
          if (hIdx >= daySlices[d].start && hIdx < daySlices[d].end) return d;
        }
        return -1;
      };
      const newConstraints = userData.constraints.map((postCons) =>
        postCons.map((c, hIdx) => ({
          ...c,
          availability: availableDays.includes(dayForHour(hIdx)),
        }))
      );
      onUpdateConstraints(userId, newConstraints);
      trackEvent("staff-bulk-action", {
        action: isWeekendsOnly ? "weekends-only" : "weekdays-only",
      });
    },
    [userData, userId, onUpdateConstraints, isWeekly, startDate, hours.length]
  );

  // The four quick actions overwrite every shift: when that would wipe a custom pattern, ask first.
  const [pendingBulk, setPendingBulk] = useState<BulkAvailabilityAction | null>(null);
  // The phone's back button closes this confirmation first (then the screen itself, see MobileShell).
  useBackToClose(pendingBulk !== null, () => setPendingBulk(null));
  const runBulk = (action: BulkAvailabilityAction) => {
    if (action === "available") setAll(true);
    else if (action === "unavailable") setAll(false);
    else setDaysOnly(action);
  };
  const requestBulk = (action: BulkAvailabilityAction) => {
    if (!userData) return;
    if (hasCustomAvailability([userData.constraints], posts.length, hours.length)) setPendingBulk(action);
    else runBulk(action);
  };

  if (!userData) {
    return (
      <div className="px-4 py-4">
        <button onClick={onBack} className="flex items-center gap-2 min-h-[44px]">
          <IconArrowLeft size={20} className="icon-flip" />
          <span>{t("back")}</span>
        </button>
        <p className="text-center text-muted-foreground mt-8">{t("staffNotFound")}</p>
      </div>
    );
  }

  const buildTimeRangeLabel = (hourIndex: number): string => {
    const rawStart = hours[hourIndex]?.value || "";
    const startTime = isWeekly ? getDisplayTime(rawStart) : rawStart;
    // The last shift of a day ends at the roster's end time (see getShiftEndTime).
    const end = getShiftEndTime(hours, hourIndex, activeRoster.endTime);
    return formatTimeRange(startTime, end || undefined, dir);
  };

  const handleCopyAvailability = (targetDayIndices: number[]) => {
    if (!userData) return;
    const sourceSlice = getDaySlice(hours.length, selectedDay);
    const newConstraints = userData.constraints.map((postCons) => {
      const newPostCons = [...postCons];
      const sourcePattern = newPostCons.slice(sourceSlice.start, sourceSlice.end);
      for (const targetDay of targetDayIndices) {
        const targetSlice = getDaySlice(hours.length, targetDay);
        for (let i = 0; i < sourcePattern.length; i++) {
          if (newPostCons[targetSlice.start + i]) {
            newPostCons[targetSlice.start + i] = {
              ...newPostCons[targetSlice.start + i],
              availability: sourcePattern[i].availability,
            };
          }
        }
      }
      return newPostCons;
    });
    onUpdateConstraints(userId, newConstraints);
  };

  // Compute day indicators from this user's constraints
  const dayIndicators: DayIndicator[] | undefined = isWeekly && userData && !allLocked
    ? Array.from({ length: 7 }, (_, dayIdx) => {
        const slice = getDaySlice(hours.length, dayIdx);
        const dayConstraints = userData.constraints.flatMap(
          (postCons) => postCons.slice(slice.start, slice.end)
        );
        const allAvail = dayConstraints.every((c) => c?.availability !== false);
        const noneAvail = dayConstraints.every((c) => !c?.availability);
        return allAvail ? "full" as const : noneAvail ? "empty" as const : "partial" as const;
      })
    : undefined;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border flex-none">
        <button
          onClick={onBack}
          aria-label={t("back")}
          className="p-2 -ms-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
        >
          <IconArrowLeft size={20} className="icon-flip" />
        </button>
        <h1 dir="auto" className="min-w-0 truncate text-lg font-bold">{userData.user.name}</h1>
        <div className="flex-1" />
        <RosterSwitcher />
      </div>

      {/* Both parts scroll together: with many qualifications the posts keep their room on a small phone */}
      <div className="min-h-0 flex-1 overflow-y-auto">
      <PersonQualificationsPart userIds={[userId]} touch />

      <h2 className="px-4 pt-3.5 text-[15px] font-semibold leading-[22px]">{t("availability")}</h2>

      {/* Day tabs for weekly mode; they stay at the top while the posts scroll */}
      {isWeekly && (
        <>
          <div className="sticky top-0 z-10 bg-background px-4 py-2">
            <DayTabStrip
              startDate={startDate || getTodayISO()}
              selectedDay={selectedDay}
              onDayChange={setSelectedDay}
              dayIndicators={dayIndicators}
            />
          </div>
          <AvailabilityCopyBar
            startDate={startDate || getTodayISO()}
            sourceDayIndex={selectedDay}
            onCopy={handleCopyAvailability}
            className="px-4"
          />
        </>
      )}

      {/* Bulk actions */}
      <div className={`flex flex-col gap-2 px-4 pb-3 ${isWeekly ? "pt-3" : "pt-2"}`}>
        <div className="flex gap-2">
          <button
            onClick={() => requestBulk("available")}
            disabled={allLocked}
            className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-control border border-border text-sm min-h-[44px] hover:bg-accent disabled:opacity-50"
          >
            <IconCheck size={16} className="text-green-600" />
            {t("allAvailable")}
          </button>
          <button
            onClick={() => requestBulk("unavailable")}
            disabled={allLocked}
            className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-control border border-border text-sm min-h-[44px] hover:bg-accent disabled:opacity-50"
          >
            <IconX size={16} className="text-red-500" />
            {t("allUnavailable")}
          </button>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => requestBulk("weekdays")}
            disabled={allLocked}
            className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-control border border-border text-sm min-h-[44px] hover:bg-accent disabled:opacity-50"
          >
            {t("weekdaysOnly")}
          </button>
          <button
            onClick={() => requestBulk("weekends")}
            disabled={allLocked}
            className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-control border border-border text-sm min-h-[44px] hover:bg-accent disabled:opacity-50"
          >
            {t("weekendsOnly")}
          </button>
        </div>
      </div>

      {/* Post sections */}
      <div className="px-4 pb-4 space-y-4">
        {allPosts.map((post, i) => {
          if (isLocked[i]) {
            // Not a disabled button: there is nothing to press until the person is qualified.
            return (
              <div key={post.id} data-testid="availability-post-locked" className="rounded-lg border border-border overflow-hidden">
                <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-3 gap-y-0.5 bg-muted/50 px-4 py-3">
                  <span className="min-w-0 break-words text-sm font-semibold text-foreground/70">{post.value}</span>
                  <span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                    <IconLock size={14} aria-hidden="true" className="flex-none" />
                    <span className="min-w-0 break-words">
                      {t("postNeeds", { name: inOrder(needs[i]).map(nameOf).join(", ") })}
                    </span>
                  </span>
                </div>
                <div className="divide-y divide-border">
                  {hours.slice(daySlice.start, daySlice.end).map((hour, localIndex) => (
                    <div
                      key={hour.id}
                      data-testid="availability-slot-locked"
                      className="flex min-h-[48px] items-center justify-between px-4 text-muted-foreground/70"
                    >
                      <span className="text-sm">{buildTimeRangeLabel(daySlice.start + localIndex)}</span>
                      <span
                        aria-hidden="true"
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-[repeating-linear-gradient(135deg,hsl(var(--muted)/0.5)_0_4px,hsl(var(--border))_4px_5px)]"
                      >
                        <IconLock size={14} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          }
          const postIndex = posts.indexOf(post);
          const allPostConstraints = userData.constraints[postIndex] || [];
          const dayConstraints = allPostConstraints.slice(daySlice.start, daySlice.end);
          const availableCount = dayConstraints.filter((c) => c.availability).length;
          const allAvailable = availableCount === dayConstraints.length;

          return (
            <div key={post.id} className="rounded-lg border border-border overflow-hidden">
              {/* Post header — tap to toggle all the shown slots */}
              <button
                onClick={() => togglePost(postIndex)}
                className="flex items-center justify-between w-full px-4 py-3 bg-muted/50 min-h-[44px]"
              >
                <span className="text-sm font-semibold">{post.value}</span>
                <span className="text-xs text-muted-foreground">
                  {availableCount}/{dayConstraints.length}
                  {allAvailable && " \u2713"}
                </span>
              </button>

              {/* Time slot rows */}
              <div className="divide-y divide-border">
                {dayConstraints.map((constraint, localIndex) => {
                  const flatIndex = daySlice.start + localIndex;
                  return (
                    <button
                      key={`${post.id}-${flatIndex}`}
                      onClick={() => toggleSlot(postIndex, flatIndex)}
                      aria-label={`${post.value}, ${buildTimeRangeLabel(flatIndex)}: ${t(constraint.availability ? "available" : "unavailable")}`}
                      className="flex items-center justify-between w-full px-4 min-h-[48px] hover:bg-accent/50 transition-colors"
                    >
                      <span className="text-sm">{buildTimeRangeLabel(flatIndex)}</span>
                      <span
                        className={`flex items-center justify-center w-8 h-8 rounded-full ${
                          constraint.availability
                            ? "bg-green-100 text-green-700"
                            : "bg-red-50 text-red-400"
                        }`}
                      >
                        {constraint.availability ? (
                          <IconCheck size={16} />
                        ) : (
                          <IconX size={16} />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      </div>

      <BulkAvailabilityConfirmDialog
        action={pendingBulk}
        count={1}
        onCancel={() => setPendingBulk(null)}
        onConfirm={() => {
          if (pendingBulk) runBulk(pendingBulk);
          setPendingBulk(null);
        }}
      />
    </div>
  );
}
