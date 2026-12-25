import { useState, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilState, useRecoilValue } from "recoil";
import { shiftState, getActiveRosterFromState } from "../../stores/shiftStore";
import { useShiftManagerInitialization } from "../../hooks/useShiftManagerInitialization";
import { useShiftOptimization } from "../../hooks/useShiftOptimization";
import { useUserHandlers } from "../../hooks/useUserHandlers";
import { usePostHandlers } from "../../hooks/usePostHandlers";
import { useAssignmentHandlers } from "../../hooks/useAssignmentHandlers";
import { useToast } from "../../hooks/useToast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ToastManager } from "../Toast";
import { DemoBar } from "../DemoBar";
import { useAppUpdateNotice } from "../AppUpdateNotice";
import { MobileTabBar, TabId } from "./MobileTabBar";
import { MobileTopBar } from "./MobileTopBar";
import { AssistantDrawer, type AssistantDrawerHandle } from "./AssistantDrawer";
import { AssistantPeek } from "./AssistantPeek";
import { SettingsTab } from "./SettingsTab";
import { StaffTab } from "./StaffTab";
import { StaffAvailability } from "./StaffAvailability";
import { AssignmentsTab } from "./AssignmentsTab";
import { QualificationsTab } from "./QualificationsTab";
import { BulkSelectionBar } from "../BulkSelectionBar";
import { useLevels } from "../../hooks/useLevels";
import { useQualificationGap } from "../../hooks/useQualificationGap";
import { progressForRoster } from "../../service/dayMarks";
import { needsMoreStaffToCover, canCoverRoster, computeOpHours, rosterDays } from "../../service/shiftLevels";
import { useSetupDone } from "./useSetupDone";
import { revealStaffIdState, useMultiSelect } from "../../stores/selectionStore";
import { trackEvent } from "../../lib/analytics";
import { scrollRowToCentre } from "../../hooks/useScrollMore";
import { SCROLL_EPSILON } from "../../service/scrollMore";
import { useBackToClose } from "../../hooks/useBackToClose";

/**
 * Tablets held upright also get the phone shell: the tab content is capped to a comfortable reading
 * width and centred (rows do not stretch edge to edge); the top and bottom bars stay full width.
 */
export const MOBILE_COLUMN = "mx-auto w-full max-w-2xl";

export type MobileRoute =
  | { screen: "settings" }
  | { screen: "staff" }
  | { screen: "staff-availability"; userId: string }
  | { screen: "assignments" }
  | { screen: "qualifications" };

export function MobileShell() {
  const { t } = useTranslation();
  const [route, setRoute] = useState<MobileRoute>({ screen: "assignments" });
  const [recoilState] = useRecoilState(shiftState);
  const activeRoster = getActiveRosterFromState(recoilState);
  // Keep shifts in step with posts/staff on every tab (its auto-apply effect regenerates hours).
  useLevels();
  const { gapFor } = useQualificationGap();
  // Amber dot = still needs setup: no posts -> Posts tab ("settings"), no staff -> Staff tab.
  // Red dot = needs attention: Staff tab when the roster cannot be covered or the last optimisation failed.
  const highlightTabs: TabId[] = [];
  const warningTabs: TabId[] = [];
  const postCount = (activeRoster.posts || []).length;
  const staffCount = (recoilState.userShiftData || []).length;
  // Once a first roster was ever set (remembered on this device) the setup flow is over for good.
  const [setupDone, markSetupDone] = useSetupDone();
  const hasAnyAssignments = (activeRoster.assignments || []).some((post) =>
    (post ?? []).some((userId) => userId != null)
  );
  const days = rosterDays(activeRoster.scheduleMode);
  const setupComplete =
    postCount > 0 &&
    staffCount > 0 &&
    canCoverRoster(computeOpHours(activeRoster.startTime, activeRoster.endTime), postCount, staffCount, days) &&
    hasAnyAssignments;
  useEffect(() => {
    if (!setupDone && setupComplete) markSetupDone();
  }, [setupDone, setupComplete, markSetupDone]);
  if (!setupDone && postCount === 0) highlightTabs.push("settings");
  if (!setupDone && staffCount === 0) highlightTabs.push("staff");
  // The red "needs more staff" dot is not part of the setup flow: it stays after setup. Too few
  // qualified people count too: for the lightest arrangement (one shift a day) like the headcount,
  // and for the roster's own shifts, which is what keeps the find schedule button grey.
  if (
    staffCount > 0 &&
    postCount > 0 &&
    (needsMoreStaffToCover(activeRoster.startTime, activeRoster.endTime, postCount, staffCount, days) ||
      gapFor(days) !== null ||
      gapFor(activeRoster.hours?.length ?? 0) !== null ||
      recoilState.optimizationFailed === true)
  ) warningTabs.push("staff");

  useShiftManagerInitialization();
  const { toasts, removeToast, showSuccess, showError, showInfo, showActionable } = useToast();
  const updateNotice = useAppUpdateNotice();

  const {
    optimizeProgress,
    optimizingRosterId,
    isOptimizeDisabled,
    isAlreadyOptimized,
    optimizeButtonTitle,
    handleOptimize,
    stopOptimize,
    isStopping,
  } = useShiftOptimization(
    false, // never in global edit mode on mobile
    showSuccess,
    showError,
    showInfo
  );

  const {
    addUser,
    updateUserConstraints,
    updateUserName,
    removeUsers,
    handleUserSelect,
  } = useUserHandlers();

  const {
    addPost,
    handlePostEdit,
    savePostEdit,
    handleRemovePosts,
    editingPostId,
    setEditingPostId,
    editingPostName,
    setEditingPostName,
  } = usePostHandlers();

  const { handleAssignmentChange, handleClearAllAssignments } =
    useAssignmentHandlers();

  const handleAddPost = useCallback(() => {
    const postName = addPost();
    if (postName === null) return;
    showSuccess(t("postWasAdded", { name: postName }), 3000, postName);
  }, [addPost, showSuccess, t]);

  const handleAddUser = useCallback(() => {
    const userName = addUser();
    if (userName === null) return;
    showSuccess(t("userWasAddedToStaff", { name: userName }), 3000, userName);
  }, [addUser, showSuccess, t]);

  const activeTab: TabId =
    route.screen === "settings"
      ? "settings"
      : route.screen === "staff" || route.screen === "staff-availability"
      ? "staff"
      : route.screen === "qualifications"
      ? "qualifications"
      : "assignments";

  const isDrillDown = route.screen === "staff-availability";

  const { inMulti, exitMulti } = useMultiSelect();
  const inStaffMulti = inMulti("staff");
  const [showMultiSlot, setShowMultiSlot] = useState(false);
  useEffect(() => {
    if (inStaffMulti) setShowMultiSlot(true);
  }, [inStaffMulti]);

  const staffListRef = useRef<HTMLDivElement | null>(null);
  const staffScrollTopRef = useRef(0);
  const [staffScrolled, setStaffScrolled] = useState(false);
  const revealStaffId = useRecoilValue(revealStaffIdState);
  // Read by the restore below, which must not run again when the reveal is done.
  const revealPendingRef = useRef(false);
  revealPendingRef.current =
    revealStaffId !== null && (recoilState.userShiftData || []).some((u) => u.user.id === revealStaffId);

  const scrollStaffToTop = () => staffListRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  const centreStaffRow = (userId: string) =>
    scrollRowToCentre(staffListRef.current, `[data-staff-row-id="${CSS.escape(userId)}"]`);

  // Restore staff-list scroll on round-trip back from drill-down. Chromium
  // auto-scrolls a focused descendant into view when its ancestor toggles
  // display:none → block, which clobbers native scrollTop preservation. The
  // ref is updated by the staff list's onScroll listener; the rAF re-applies
  // the saved value after the browser's auto-scroll has run. Not while StaffTab is about to go to a
  // person who was just added: the list then keeps the position that gives.
  useEffect(() => {
    if (route.screen === "staff" && staffListRef.current) {
      const el = staffListRef.current;
      if (revealPendingRef.current) {
        staffScrollTopRef.current = el.scrollTop;
        setStaffScrolled(el.scrollTop > SCROLL_EPSILON);
        return;
      }
      const target = staffScrollTopRef.current;
      el.scrollTop = target;
      setStaffScrolled(el.scrollTop > SCROLL_EPSILON);
      const raf = requestAnimationFrame(() => {
        el.scrollTop = target;
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [route.screen]);

  // Assignment assistant drawer: mounted closed (hidden) shortly after the app starts, so the model is
  // already loading, or ready, before the user opens the assistant; the first open also mounts it.
  // It stays mounted while closed so the conversation and loaded model survive.
  // Opening it does not change the route.
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantMounted, setAssistantMounted] = useState(false);
  const assistantTriggerRef = useRef<HTMLButtonElement | null>(null);
  const assistantDrawerRef = useRef<AssistantDrawerHandle | null>(null);
  const handleOpenAssistant = useCallback(() => {
    setAssistantMounted(true);
    setAssistantOpen(true);
  }, []);
  const handleCloseAssistant = useCallback(() => {
    setAssistantOpen(false);
    // Focus returns to the strip that opened the drawer.
    assistantTriggerRef.current?.focus();
  }, []);
  // The strip is being pulled up: the drawer rises with the finger. If it was never mounted (data saving),
  // it is now, and joins the pull as soon as it is there.
  const handlePullAssistant = useCallback((distance: number) => {
    setAssistantMounted(true);
    assistantDrawerRef.current?.pullTo(distance);
  }, []);
  const handleCancelPull = useCallback(() => assistantDrawerRef.current?.cancelPull(), []);
  // Warm-up: once the browser is idle after start-up, mount the closed drawer so the chat and its
  // model load in the background. Skipped when the browser asks to save data (the model then loads
  // on the first open, as before).
  useEffect(() => {
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    if (saveData) return;
    const warm = () => setAssistantMounted(true);
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warm, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(id);
  }, []);

  const handleTabChange = (tab: TabId) => {
    if (tab === "settings") setRoute({ screen: "settings" });
    else if (tab === "staff") setRoute({ screen: "staff" });
    else if (tab === "assignments") setRoute({ screen: "assignments" });
    else if (tab === "qualifications") setRoute({ screen: "qualifications" });
  };

  const handleNavigateToAvailability = (userId: string) => {
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }
    handleUserSelect(userId);
    trackEvent("staff-detail-open", { staffId: userId });
    setRoute({ screen: "staff-availability", userId });
  };

  const handleBack = () => {
    if (route.screen === "staff-availability") {
      if (
        typeof document !== "undefined" &&
        document.activeElement instanceof HTMLElement
      ) {
        document.activeElement.blur();
      }
      trackEvent("staff-detail-back", {});
      setRoute({ screen: "staff" });
    }
  };

  // The phone's back button closes the staff member's availability screen and leaves staff multi-select
  // instead of leaving the app. Switching tabs adds no history entries.
  useBackToClose(route.screen === "staff-availability", handleBack);
  useBackToClose(inStaffMulti, exitMulti);

  return (
    <TooltipProvider delayDuration={0}>
    <div className="flex flex-col bg-background" style={{ height: "100dvh" }}>
      <DemoBar />
      {/* Persistent top bar -- on the four tabs, not on the staff drill-down (it has its own header) */}
      {route.screen !== "staff-availability" && <MobileTopBar />}

      {/* Main content */}
      <div className="flex-1 min-h-0 relative">
        {route.screen === "settings" && (
          <div className="absolute inset-0 overflow-y-auto">
            <div className={MOBILE_COLUMN}>
            <SettingsTab
              posts={activeRoster.posts || []}
              onAddPost={handleAddPost}
              onRemovePost={(postId) => handleRemovePosts([postId])}
              onEditPost={handlePostEdit}
              editingPostId={editingPostId}
              setEditingPostId={setEditingPostId}
              editingPostName={editingPostName}
              setEditingPostName={setEditingPostName}
              savePostEdit={savePostEdit}
            />
            </div>
          </div>
        )}
        {/* Staff list — kept mounted while drill-down is open to preserve scroll position. */}
        {(route.screen === "staff" || route.screen === "staff-availability") && (
          <div
            ref={staffListRef}
            className="absolute inset-0 overflow-y-auto"
            style={{ display: route.screen === "staff" ? "block" : "none" }}
            onScroll={(e) => {
              if (route.screen === "staff") {
                staffScrollTopRef.current = e.currentTarget.scrollTop;
                setStaffScrolled(e.currentTarget.scrollTop > SCROLL_EPSILON);
              }
            }}
          >
            <div className={MOBILE_COLUMN}>
            <StaffTab
              userShiftData={recoilState.userShiftData || []}
              assignments={activeRoster.assignments || []}
              onSelectUser={handleNavigateToAvailability}
              onAddUser={handleAddUser}
              onUpdateUserName={updateUserName}
              onClearAll={() => {
                // Same as desktop's clear-all: the bulk delete with every staff id, then no selection is left.
                removeUsers((recoilState.userShiftData || []).map((u) => u.user.id));
                exitMulti();
              }}
              scrolled={staffScrolled}
              onScrollToTop={scrollStaffToTop}
              onCentreUser={centreStaffRow}
            />
            </div>
          </div>
        )}
        {route.screen === "staff-availability" && (
          <div className="absolute inset-0">
            <div className={`${MOBILE_COLUMN} h-full`}>
            <StaffAvailability
              userId={route.userId}
              userShiftData={recoilState.userShiftData || []}
              posts={activeRoster.posts || []}
              hours={activeRoster.hours || []}
              onBack={handleBack}
              onUpdateConstraints={updateUserConstraints}
            />
            </div>
          </div>
        )}
        {route.screen === "assignments" && (
          <div className="absolute inset-0 overflow-y-auto">
            <div className={MOBILE_COLUMN}>
            <AssignmentsTab
              onGoToTab={handleTabChange}
              setupDone={setupDone}
              onOpenAssistant={handleOpenAssistant}
              posts={activeRoster.posts || []}
              hours={activeRoster.hours || []}
              assignments={activeRoster.assignments || []}
              userShiftData={recoilState.userShiftData || []}
              endTime={activeRoster.endTime || "18:00"}
              customCellDisplayNames={activeRoster.customCellDisplayNames || {}}
              isOptimizeDisabled={isOptimizeDisabled}
              isAlreadyOptimized={isAlreadyOptimized}
              optimizeButtonTitle={optimizeButtonTitle}
              onOptimize={handleOptimize}
              optimizeProgress={optimizeProgress}
              dayProgress={progressForRoster(optimizeProgress, optimizingRosterId, activeRoster.id)}
              onStopOptimize={stopOptimize}
              isStoppingOptimize={isStopping}
              optimizingRosterId={optimizingRosterId}
              onAssignmentChange={handleAssignmentChange}
              onClearAll={handleClearAllAssignments}
              showInfo={showInfo}
              showToastWithAction={showActionable}
              dismissToast={removeToast}
            />
            </div>
          </div>
        )}

        {route.screen === "qualifications" && (
          <div className="absolute inset-0">
            <div className={`${MOBILE_COLUMN} h-full`}>
            <QualificationsTab />
            </div>
          </div>
        )}

        {/* Toasts -- anchored to the bottom of the content area, so they sit above the tab/bulk bars */}
        <ToastManager toasts={toasts} onRemoveToast={removeToast} anchor="container" aboveFab={route.screen === "assignments"} pinned={updateNotice} />
      </div>

      {/* Bulk selection bar -- replaces tab bar while staff multi-select is active */}
      {showMultiSlot && (
        <div className="flex-none border-t border-border bg-background">
          <BulkSelectionBar
            kind="staff"
            total={(recoilState.userShiftData || []).length}
            allIds={(recoilState.userShiftData || []).map((u) => u.user.id)}
            onBulkDelete={(ids) => {
              removeUsers(ids);
              exitMulti();
            }}
            inline={false}
            onExitComplete={() => setShowMultiSlot(false)}
          />
        </div>
      )}

      {/* The assistant's strip and the tab bar under it -- hidden during drill-down and during staff multi-select */}
      {!isDrillDown && !showMultiSlot && (
        <>
          <AssistantPeek
            ref={assistantTriggerRef}
            onOpen={handleOpenAssistant}
            open={assistantOpen}
            onPull={handlePullAssistant}
            onPullCancel={handleCancelPull}
          />
          <MobileTabBar
            activeTab={activeTab}
            onTabChange={handleTabChange}
            highlightTabs={highlightTabs}
            warningTabs={warningTabs}
          />
        </>
      )}

      {/* Assignment assistant drawer -- covers the strip and the tab bar; mounted closed soon after start-up (or on the first open), then kept */}
      {assistantMounted && (
        <AssistantDrawer
          ref={assistantDrawerRef}
          open={assistantOpen}
          onClose={handleCloseAssistant}
          peekRef={assistantTriggerRef}
        />
      )}
    </div>
    </TooltipProvider>
  );
}
