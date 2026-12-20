import { Button } from "@/components/elements/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";
import { colors } from "@/constants/colors";
import { trackEvent } from "@/lib/analytics";
import tumbleweedIcon from "../../assets/tumbleweed.svg";
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconCheck, IconX } from "@tabler/icons-react";
import { Constraint, UserShiftData } from "../models";
import { UniqueString } from "../models/index";
import { DayTabStrip } from "./DayTabStrip";
import { getRosterColor } from "./RosterSwitcher";
import { AvailabilityCopyBar } from "./AvailabilityCopyBar";
import { getDisplayTime } from "../service/weeklyScheduleUtils";
import { getTodayISO } from "../service/dayLabelUtils";
import { useAvailabilityEditing } from "./useAvailabilityEditing";
import { AvailabilityHeatmapCompact } from "./AvailabilityHeatmapCompact";
import { BulkAvailabilityConfirmDialog } from "./BulkAvailabilityConfirmDialog";

interface AvailabilityHeatmapProps {
  posts: UniqueString[];
  hours: UniqueString[];
  endTime?: string; // currently unused; reserved for future hour-end label rendering
  userShiftData: UserShiftData[];
  onConstraintsChange: (userId: string, newConstraints: Constraint[][]) => void;
  onShowToast?: (message: string, type?: "success" | "error" | "info") => void;
  onResetAvailability?: (userIds: string[]) => void;
  className?: string;
  /**
   * PROTOTYPE (layout variants A/B/C): render the compact map (fixed-size cells, quick actions
   * in the title row, content-height). Off (the default) renders the classic map unchanged.
   */
  compact?: boolean;
  /** Compact map only (short viewport): close button in the title row. */
  onClose?: () => void;
  /** Compact map only (short viewport): 72px bottom padding so the floating solve button never covers the last row. */
  floatingClearance?: boolean;
}

export function AvailabilityHeatmap({ compact = false, onClose, floatingClearance = false, ...props }: AvailabilityHeatmapProps) {
  if (compact) {
    return (
      <AvailabilityHeatmapCompact
        posts={props.posts}
        hours={props.hours}
        userShiftData={props.userShiftData}
        onConstraintsChange={props.onConstraintsChange}
        onShowToast={props.onShowToast}
        className={props.className}
        onClose={onClose}
        floatingClearance={floatingClearance}
      />
    );
  }
  return <ClassicAvailabilityHeatmap {...props} />;
}

function ClassicAvailabilityHeatmap({
  posts,
  hours,
  userShiftData,
  onConstraintsChange,
  onShowToast,
  onResetAvailability,
  className = "",
}: Omit<AvailabilityHeatmapProps, "compact">) {
  const { t } = useTranslation();
  const {
    state,
    activeRoster,
    startDate,
    isWeekly,
    activeStaffIds,
    totalStaff,
    activeCount,
    perUserConstraints,
    selectedDay,
    setSelectedDay,
    daySlice,
    displayHours,
    dayIndicators,
    toggleAvailabilityCell,
    togglePostRowAvailability,
    toggleHourColumnAvailability,
    pendingBulk,
    requestBulk,
    confirmBulk,
    cancelBulk,
    toggleDayAvailability,
    handleCopyAvailability,
  } = useAvailabilityEditing({ posts, hours, userShiftData, onConstraintsChange, onShowToast });
  const [view, setView] = useState<"heatmap" | "actions">("heatmap");
  const [isResetDialogOpen, setIsResetDialogOpen] = useState(false);

  const activeStaffKey = activeStaffIds.join(",");
  useEffect(() => {
    setView("heatmap");
  }, [activeStaffKey]);

  // Empty state
  if (activeCount === 0) {
    return (
      <div
        data-testid="availability-heatmap"
        className={`w-full flex-1 min-h-0 flex flex-col border border-border rounded-lg p-4 overflow-hidden ${className}`}
      >
        <div className="flex items-baseline gap-3 flex-none">
          <h3 className="text-lg font-semibold flex items-center gap-2">
            {t("availability")}
            {state.rosters.length > 1 && activeRoster.name && (
              <span className="text-xs font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2 h-2 rounded-full flex-shrink-0"
                  style={{
                    backgroundColor: getRosterColor(
                      state.rosters.findIndex((r) => r.id === state.activeRosterId)
                    ),
                  }}
                />
                {activeRoster.name}
              </span>
            )}
          </h3>
          <span className="text-sm text-muted-foreground">{t("pickTeammate")}</span>
        </div>
        <div className="h-full flex-1 flex flex-col items-center justify-center gap-2">
          <img
            src={tumbleweedIcon}
            alt=""
            className="h-8 w-8 opacity-55"
          />
          <h4 className="font-semibold text-base">{t("pickTeammate")}</h4>
          <p className="text-sm text-muted-foreground text-center max-w-xs">
            {t("pickTeammateDescription")}
          </p>
        </div>
      </div>
    );
  }

  const isSingle = activeCount === 1;
  const singleStaff = isSingle
    ? userShiftData.find((u) => u.user.id === activeStaffIds[0])?.user
    : null;

  return (
    <div
      data-testid="availability-heatmap"
      className={`w-full flex-1 min-h-0 flex flex-col border border-border rounded-lg p-4 overflow-hidden ${className}`}
    >
      <div className="h-10 flex items-center justify-between px-2 flex-none">
        <h3 className="text-lg font-semibold flex items-center gap-2">
          {isSingle && singleStaff
            ? t("userAvailability", { name: singleStaff.name })
            : t("availabilityCountHeader", {
                count: activeCount,
                total: totalStaff,
              })}
          {state.rosters.length > 1 && activeRoster.name && (
            <span className="text-xs font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded inline-flex items-center gap-1.5">
              <span
                className="inline-block w-2 h-2 rounded-full flex-shrink-0"
                style={{
                  backgroundColor: getRosterColor(
                    state.rosters.findIndex((r) => r.id === state.activeRosterId)
                  ),
                }}
              />
              {activeRoster.name}
            </span>
          )}
          {!isSingle && (
            <span className="text-xs font-semibold bg-primary-soft text-primary px-2 py-0.5 rounded-full tabular-nums">
              {activeCount} / {totalStaff}
            </span>
          )}
        </h3>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-control border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => setView("heatmap")}
              className={`h-7 text-xs px-3 rounded-control transition-colors ${
                view === "heatmap"
                  ? "bg-foreground text-background font-semibold"
                  : "text-muted-foreground hover:bg-accent"
              }`}
            >
              {t("heatmapToggle")}
            </button>
            <button
              type="button"
              onClick={() => setView("actions")}
              className={`h-7 text-xs px-3 rounded-control transition-colors ${
                view === "actions"
                  ? "bg-foreground text-background font-semibold"
                  : "text-muted-foreground hover:bg-accent"
              }`}
            >
              {t("actionsToggle")}
            </button>
          </div>
        </div>
      </div>

      {view === "actions" ? (
        <div className="flex-1 overflow-auto p-2">
          <div className="grid grid-cols-2 gap-2">
            <Button
              onClick={() => {
                requestBulk("available");
                setView("heatmap");
              }}
              variant="outline"
              className="bg-background border-border text-foreground hover:bg-accent rounded-control h-12 text-sm"
            >
              {t("allAvailable")}
            </Button>
            <Button
              onClick={() => {
                requestBulk("unavailable");
                setView("heatmap");
              }}
              variant="outline"
              className="bg-background border-border text-foreground hover:bg-accent rounded-control h-12 text-sm"
            >
              {t("allUnavailable")}
            </Button>
            {isWeekly && (
              <>
                <Button
                  onClick={() => {
                    requestBulk("weekdays");
                    setView("heatmap");
                  }}
                  variant="outline"
                  className="bg-background border-border text-foreground hover:bg-accent rounded-control h-12 text-sm"
                >
                  {t("weekdaysOnly")}
                </Button>
                <Button
                  onClick={() => {
                    requestBulk("weekends");
                    setView("heatmap");
                  }}
                  variant="outline"
                  className="bg-background border-border text-foreground hover:bg-accent rounded-control h-12 text-sm"
                >
                  {t("weekendsOnly")}
                </Button>
              </>
            )}
          </div>
        </div>
      ) : (
      <div className="flex-1 min-w-0 overflow-x-auto overflow-y-auto">
        <div className="p-2 relative w-max min-w-full">
          <div
            className="grid gap-1 grid-cols-[max-content_repeat(var(--hours),minmax(var(--hour-min),1fr))]"
            style={{
              "--hours": displayHours.length,
              "--hour-min": "3.5rem",
            } as React.CSSProperties}
          >
            {isWeekly && (
              <>
                <div />
                <div className="mb-1 space-y-2" style={{ gridColumn: "2 / -1" }}>
                  <DayTabStrip
                    startDate={startDate || getTodayISO()}
                    selectedDay={selectedDay}
                    onDayChange={setSelectedDay}
                    dayIndicators={dayIndicators}
                  />
                  <div className="flex items-center gap-2">
                    <AvailabilityCopyBar
                      startDate={startDate || getTodayISO()}
                      sourceDayIndex={selectedDay}
                      onCopy={handleCopyAvailability}
                    />
                    <div className="flex gap-1">
                      <Button
                        onClick={() => toggleDayAvailability(selectedDay, true)}
                        variant="outline"
                        className="h-7 text-[11px] px-3 rounded-control bg-background border-border hover:bg-accent"
                      >
                        {t("allDayAvailable")}
                      </Button>
                      <Button
                        onClick={() => toggleDayAvailability(selectedDay, false)}
                        variant="outline"
                        className="h-7 text-[11px] px-3 rounded-control bg-background border-border hover:bg-accent"
                      >
                        {t("allDayUnavailable")}
                      </Button>
                    </div>
                  </div>
                </div>
              </>
            )}
            {/* Header row */}
            <div className="py-2 ps-3 pe-2 flex justify-start items-center">
              <div className={colors.text.default}>{t("post")}</div>
            </div>
            {displayHours.map((hour, localIndex) => {
              const flatIndex = daySlice.start + localIndex;
              let allFull = true;
              for (let p = 0; p < posts.length; p++) {
                for (const id of activeStaffIds) {
                  const c = perUserConstraints[id]?.[p]?.[flatIndex];
                  if (c?.availability === false) {
                    allFull = false;
                    break;
                  }
                }
                if (!allFull) break;
              }
              return (
                <div
                  key={hour.id}
                  className={`font-semibold p-2 text-center relative group ${colors.text.default}`}
                >
                  <span dir="ltr">{isWeekly ? getDisplayTime(hour.value) : hour.value}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleHourColumnAvailability(flatIndex);
                    }}
                    className={`absolute end-1 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200 border-2 ${
                      allFull
                        ? "bg-foreground border-background hover:bg-foreground/80"
                        : "bg-background border-border hover:bg-accent"
                    }`}
                    title={t("toggleHourColumnAvailability")}
                  >
                    {allFull ? (
                      <IconX className="w-3 h-3 text-background" stroke={3} />
                    ) : (
                      <IconCheck className="w-3 h-3 text-foreground" stroke={3} />
                    )}
                  </button>
                </div>
              );
            })}

            {/* Data rows */}
            {posts.map((post, postIndex) => {
              let postAllFull = true;
              for (let h = daySlice.start; h < daySlice.end; h++) {
                for (const id of activeStaffIds) {
                  const c = perUserConstraints[id]?.[postIndex]?.[h];
                  if (c?.availability === false) {
                    postAllFull = false;
                    break;
                  }
                }
                if (!postAllFull) break;
              }
              return (
                <React.Fragment key={post.id}>
                  <div className="py-2 px-1 pe-2 flex items-center justify-start relative group overflow-hidden max-w-[10rem]">
                    <span className="truncate px-1 font-medium text-start">
                      {post.value}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePostRowAvailability(postIndex);
                      }}
                      className={`absolute end-4 w-6 h-6 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200 border-2 ${
                        postAllFull
                          ? "bg-foreground border-background hover:bg-foreground/80"
                          : "bg-background border-border hover:bg-accent"
                      }`}
                      title={t("togglePostAvailability")}
                    >
                      {postAllFull ? (
                        <IconX className="w-4 h-4 text-background" stroke={3} />
                      ) : (
                        <IconCheck className="w-4 h-4 text-foreground" stroke={3} />
                      )}
                    </button>
                  </div>
                  {displayHours.map((hour, localIndex) => {
                    const flatIndex = daySlice.start + localIndex;
                    let nAvail = 0;
                    for (const id of activeStaffIds) {
                      const c = perUserConstraints[id]?.[postIndex]?.[flatIndex];
                      if (c?.availability !== false) nAvail++;
                    }
                    const allAvail = nAvail === activeCount;
                    return (
                      <div
                        key={`${post.id}-${hour.id}`}
                        className={`p-2 min-h-9 cursor-pointer flex items-center justify-center rounded-md transition-opacity duration-200 ${
                          allAvail
                            ? `${colors.available.default} ${colors.available.hover}`
                            : nAvail === 0
                            ? `${colors.unavailable.default} ${colors.unavailable.hover}`
                            : "bg-primary-soft text-primary border border-primary"
                        }`}
                        onClick={() => toggleAvailabilityCell(postIndex, flatIndex)}
                      >
                        {isSingle ? (
                          allAvail ? (
                            <IconCheck className="w-4 h-4 text-background" stroke={3} />
                          ) : (
                            <IconX className="w-4 h-4 text-destructive" stroke={3} />
                          )
                        ) : (
                          <span className="text-xs font-semibold tabular-nums" dir="ltr">
                            {nAvail}/{activeCount}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </div>
          {!isSingle && (
            <div className="flex flex-wrap items-center gap-3 px-1 pt-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className={`inline-block w-3 h-3 rounded ${colors.available.default}`} />
                {t("legendFull")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 h-3 rounded bg-primary-soft border border-primary" />
                {t("legendPartial")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className={`inline-block w-3 h-3 rounded ${colors.unavailable.default}`} />
                {t("legendEmpty")}
              </span>
            </div>
          )}
        </div>
      </div>
      )}
      <BulkAvailabilityConfirmDialog
        action={pendingBulk}
        count={activeCount}
        onCancel={cancelBulk}
        onConfirm={confirmBulk}
      />
      {onResetAvailability && (
        <Dialog open={isResetDialogOpen} onOpenChange={setIsResetDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("resetAllAvailabilityTitle")}</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-4">
              <p>{t("resetAllAvailabilityDescription")}</p>
              <div className="flex justify-start gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsResetDialogOpen(false)}
                >
                  {t("cancel")}
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => {
                    onResetAvailability(activeStaffIds);
                    trackEvent("reset-availability", { userCount: activeStaffIds.length });
                    setIsResetDialogOpen(false);
                  }}
                >
                  {t("resetAllAvailabilityTitle")}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
