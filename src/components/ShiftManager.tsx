// ShiftManager renders desktop arrangement C (see ./layout/VariantLayout.tsx), its compact shape on a
// short viewport, or the legacy "current" layout (only for the desktop browser tests; see
// ./layout/layoutVariant.ts).
import { Button } from "@/components/elements/button";
import { useTranslation } from "react-i18next";
import { IconBrandGithub, IconCheck, IconWand, IconLoader2, IconSettings, IconUser, IconLogin, IconLogout, IconAdjustments, IconAdjustmentsFilled, IconX, IconMessage, IconArrowsMaximize, IconArrowsMinimize } from "@tabler/icons-react";
import { Card, CardContent } from "@/components/elements/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { lazy, memo, Suspense, useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useRecoilState, useRecoilValue, useSetRecoilState } from "recoil";
import tumbleweedIcon from "../../assets/tumbleweed.svg";
import { shiftState, getActiveRosterFromState, shiftScheduleInfoSelector } from "../stores/shiftStore";
import {
  useMultiSelect,
  selectedStaffIdState,
  cancelMultiSelectAction,
  staffViewClickPure,
  staffSearchState,
  revealStaffIdState,
  type StaffClickModifiers,
} from "../stores/selectionStore";
import { getActiveStaffIds } from "./availabilityHeatmapHelpers";
import { AvailabilityTableView } from "./AvailabilityTableView";
import { AvailabilityHeatmap } from "./AvailabilityHeatmap";
import { EditButton } from "./EditButton";
import { ScheduleSectionHeader, ScheduleStats, ScheduleViewToggle } from "./ScheduleSectionHeader";
import { RosterTabs } from "./RosterTabs";
import { StaffSectionHeader } from "./StaffSectionHeader";
import { BulkSelectionBar } from "./BulkSelectionBar";
import { DevChip } from "./DevChip";
import { isDemo } from "../lib/demoMode";
import { ShiftInfoSettingsView } from "./ShiftInfoSettingsView";
import { SplitScreen } from "./SplitScreen";
import { SyncStatusIcon } from "./SyncStatusIcon";
import { VerticalActionGroup } from "./VerticalActionGroup";
import { WorkerList } from "./WorkerList";
import { ContextMenuRoot } from "./schedule/ContextMenu";
import { useShiftManagerInitialization } from "../hooks/useShiftManagerInitialization";
import { useShiftOptimization } from "../hooks/useShiftOptimization";
import { useUserHandlers } from "../hooks/useUserHandlers";
import { usePostHandlers } from "../hooks/usePostHandlers";
import { useAssignmentHandlers } from "../hooks/useAssignmentHandlers";
import { useToast } from "../hooks/useToast";
import { ToastManager } from "./Toast";
import { useAppUpdateNotice } from "./AppUpdateNotice";
import { loadChatPanel } from "../chat/loadChatPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { defaultHours } from "../constants/shiftManagerConstants";

import { useAuth } from "../lib/auth";
import { SharePopup } from "./SharePopup";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { getSetting, setSetting } from "../lib/settings";
import { enableDebugMode, disableDebugMode, trackEvent } from "../lib/analytics";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { getActionHint } from "../service/actionHint";
import { shortfallFor, shortfallText } from "../service/qualifications";
import { progressForRoster } from "../service/dayMarks";
import { activeRosterConflictsSelector } from "../stores/assignmentConflictsStore";
import { escapeAction } from "../service/escapeAction";
import { countAssignments, readStaffSort, sortStaff, writeStaffSort, type StaffSortMode } from "../service/staffSort";
import { filterStaffBySearch } from "../service/staffSearch";
import { useLevels } from "../hooks/useLevels";
import { useQualificationGap } from "../hooks/useQualificationGap";
import { WeeklyRosterGrid } from "./WeeklyRosterGrid";
import type { GroupBy } from "./schedule/GroupToggle";
import { StaffScrollCue } from "./StaffScrollCue";
import { useLayoutVariant } from "./layout/layoutVariant";
import { useIsShort } from "../hooks/useIsShort";
import { VariantLayout } from "./layout/VariantLayout";
import { QualificationsPane } from "./qualifications/QualificationsPane";
import { ProgressFill, ProgressLabel, StopMark } from "./FindScheduleProgress";
import { CALCULATING_OTHER_ROSTER_KEY, findScheduleRunView } from "./findScheduleRunView";
import { findScheduleButtonState, findScheduleLabelKey, isGreenFindScheduleState } from "./findScheduleButtonState";
import { isWeeklyRoster } from "../service/rollingSolve";
import { SetupCard } from "./setup/SetupCard";
import { useSetupCard } from "./setup/useSetupCard";
// TEMPORARY colour picker

// Loaded on demand: the chat module pulls in LangGraph, which is too big for the main chunk.
// Memoized: it does not re-render on every roster write (its props are primitives / stable, except
// while the getting-started card is passed to it).
const ChatPanel = memo(lazy(loadChatPanel));

function ActionHint({ hasAssignments, isOptimized, inline = false }: {
  hasAssignments: boolean;
  isOptimized: boolean;
  /** Arrangement C: sits beside the roster header, so it may wrap/truncate instead of pushing out. */
  inline?: boolean;
}) {
  const { t } = useTranslation();
  const [recoilStateForHint] = useRecoilState(shiftState);
  const { opHours, staff, posts, days } = useLevels();
  const conflictCount = useRecoilValue(activeRosterConflictsSelector).count;
  const { shortfalls } = useQualificationGap();
  const hintRoster = getActiveRosterFromState(recoilStateForHint);

  const { hint, variant } = getActionHint({
    posts, staff, opHours, hasAssignments, isOptimized,
    selectedShiftCount: recoilStateForHint.selectedShiftCount,
    optimizationFailed: recoilStateForHint.optimizationFailed,
    conflictCount,
    days,
    shortfall: shortfallFor(shortfalls, hintRoster.hours?.length ?? 0),
  });

  let message = "";
  if (hint === null || hint.key === "hintOptimized") return null;
  if (hint.key === "hintOverCapacity") {
    message = t(hint.key, { capacity: hint.capacity, needed: hint.needed });
  } else if (hint.key === "needQualified") {
    message = shortfallText((key, options) => t(key, options), hint.shortfall, {
      qualifications: recoilStateForHint.qualifications,
      posts: hintRoster.posts ?? [],
    });
  } else if (hint.key === "hintConflicts") {
    message = t(hint.key, { count: hint.count });
  } else {
    message = t(hint.key);
  }

  if (!message) return null;

  const colors = {
    info: "text-muted-foreground bg-muted/50",
    warning: "text-amber-700 bg-amber-50 dark:text-amber-400 dark:bg-amber-950/30",
    success: "text-green-700 bg-green-50 dark:text-green-400 dark:bg-green-950/30",
  };

  return (
    <div
      className={`px-3 py-1 rounded-md text-xs ${inline ? "text-start truncate" : "text-end whitespace-nowrap"} ${colors[variant]}`}
      title={inline ? message : undefined}
    >
      {message}
    </div>
  );
}

export function ShiftManager() {
  const { t } = useTranslation();
  const { isAuthenticated, user, signInWithGoogle, signOut } = useAuth();
  const [recoilState] = useRecoilState(shiftState);
  const activeRoster = getActiveRosterFromState(recoilState);
  const scheduleInfo = useRecoilValue(shiftScheduleInfoSelector);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [shareDebugInfo, setShareDebugInfo] = useState(() => getSetting("shareDebugInfo"));
  const [showDebugDialog, setShowDebugDialog] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);


  useEffect(() => {
    if (!showUserMenu) return;
    const handleClick = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showUserMenu]);

  const [isEditing, setIsEditing] = useState(false);
  const lastCheckedUserRef = useRef<number | null>(null);
  // Current layouts, view selection: where the next Shift-click range starts.
  const staffViewAnchorRef = useRef<string | null>(null);
  // Current layouts: the staff list's display order (remembered; the stored order never changes).
  const [staffSort, setStaffSort] = useState<StaffSortMode>(readStaffSort);
  const changeStaffSort = (mode: StaffSortMode) => {
    setStaffSort(mode);
    writeStaffSort(mode);
  };
  const {
    multiSelected,
    multiSelectKind,
    inMulti,
    isMultiChecked,
    enterMulti,
    exitMulti,
    toggleInMulti,
    handleStaffRowClick,
    setSelectedStaffId,
    staffCheckMode,
    enterStaffCheckMode,
  } = useMultiSelect();
  const checkedUserIds: string[] =
    multiSelectKind === "staff" && multiSelected ? Array.from(multiSelected) : [];
  const [showShiftSettings, setShowShiftSettings] = useState(false);
  const [showChat, setShowChat] = useState(false);
  // Once opened, the panel stays mounted (hidden when closed) so its conversation survives closing.
  const [chatMounted, setChatMounted] = useState(false);
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);
  // Current layouts: the staff box's Clear asks before removing every staff member.
  const [isClearStaffDialogOpen, setIsClearStaffDialogOpen] = useState(false);
  const [pendingDeletePostId, setPendingDeletePostId] = useState<string | null>(null);
  // The row menu's Delete on one staff member asks first, like the other deletes.
  const [pendingDeleteStaffId, setPendingDeleteStaffId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [weeklyView, setWeeklyView] = useState(false);
  // Desktop, weekly roster: the shown day and the time/position grouping live here (not in the
  // roster table), so the toolbar of the week view can show them and pick a day.
  const [rosterDay, setRosterDay] = useState(0);
  const [rosterGroupBy, setRosterGroupBy] = useState<GroupBy>("position");
  useEffect(() => {
    setRosterDay(0);
  }, [activeRoster.id]);

  // Initialize the component
  useShiftManagerInitialization();

  // Use toast system
  const { toasts, removeToast, showSuccess, showError, showInfo, showActionable } = useToast();
  const updateNotice = useAppUpdateNotice();
  // Bumped on each tap of the "schedule is optimal" button; used as a key to replay the pulse.
  const [optimalPulse, setOptimalPulse] = useState(0);

  // Use optimization hook
  const { isOptimizeDisabled, isAlreadyOptimized, optimizeButtonTitle, handleOptimize, optimizeProgress, optimizingRosterId, stopOptimize, isStopping } =
    useShiftOptimization(
      isEditing,
      showSuccess,
      showError,
      showInfo
    );
  // The find-schedule button shows a run only on its own roster's tab (findScheduleRunView).
  const runView = findScheduleRunView(isOptimizing, optimizingRosterId, activeRoster.id);

  // Use user handlers
  const {
    selectedUserId,
    addUser,
    updateUserConstraints,
    updateUserName,
    removeUsers,
    removeSingleUser,
    handleUserSelect,
    resetAvailabilityForUsers,
  } = useUserHandlers();

  // Use post handlers
  const {
    checkedPostIds,
    addPost,
    handlePostEdit,
    handlePostCheck,
    handlePostUncheck,
    handleRemovePosts,
    removeSinglePost,
    justAddedPostId,
    consumeJustAddedPostId,
  } = usePostHandlers();
  void checkedPostIds;
  void handlePostCheck;
  void handlePostUncheck;

  // Use assignment handlers
  const { handleAssignmentChange, handleAssignmentNameUpdate, handleClearAllAssignments } =
    useAssignmentHandlers();

  // Handle shift settings toggle
  const handleToggleShiftSettings = () => {
    setShowShiftSettings(!showShiftSettings);
  };

  const handleCloseShiftSettings = () => {
    setShowShiftSettings(false);
  };

  // Close shift settings on Esc key
  useEffect(() => {
    if (!showShiftSettings) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      // already handled: a dialog or menu over the panel took it
      if (e.key !== "Escape" || e.defaultPrevented) return;
      handleCloseShiftSettings();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [showShiftSettings]);

  // Enhanced addPost with toast notification
  const handleAddPost = () => {
    const postName = addPost();
    if (postName === null) return;
    showSuccess(t("postWasAdded", { name: postName }), 3000, postName);
  };

  // Cmd/Ctrl+A inside schedule grid → select all visible posts; inside staff list → select all staff.
  const scheduleGridRef = useRef<HTMLDivElement>(null);
  const staffListRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.key === "a" || e.key === "A")) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (target && target.isContentEditable) return;

      const inSchedule =
        scheduleGridRef.current && target && scheduleGridRef.current.contains(target);
      const inStaff =
        staffListRef.current && target && staffListRef.current.contains(target);

      if (inSchedule) {
        const allPostIds =
          getActiveRosterFromState(recoilState).posts?.map((p) => p.id) || [];
        if (allPostIds.length === 0) return;
        e.preventDefault();
        enterMulti(allPostIds, "posts");
        trackEvent("multi-select-start", { kind: "posts", entry: "cmd-a" });
        trackEvent("cmd-a-select-all", { kind: "posts", count: allPostIds.length });
      } else if (inStaff) {
        const allUserIds =
          (recoilState.userShiftData || []).map((u) => u.user.id);
        if (allUserIds.length === 0) return;
        e.preventDefault();
        enterMulti(allUserIds, "staff");
        trackEvent("multi-select-start", { kind: "staff", entry: "cmd-a" });
        trackEvent("cmd-a-select-all", { kind: "staff", count: allUserIds.length });
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [recoilState, enterMulti]);

  // Clear justAddedPostId after a tick so PostHeadRow only auto-focuses once
  useEffect(() => {
    if (justAddedPostId) {
      const id = window.setTimeout(() => consumeJustAddedPostId(), 0);
      return () => window.clearTimeout(id);
    }
  }, [justAddedPostId, consumeJustAddedPostId]);

  // Enhanced addUser with toast notification
  const handleAddUser = () => {
    const userName = addUser();
    if (userName === null) return;
    showSuccess(t("userWasAddedToStaff", { name: userName }), 3000, userName);
  };

  const assignments =
    activeRoster.assignments ||
    (activeRoster.posts || []).map(() =>
      (activeRoster.hours || defaultHours).map(() => null)
    );

  const syncStatus = recoilState.syncStatus;
  const hasAssignments = assignments.some((post) => post.some((u) => u !== null));

  // Arrangement C; short viewport (phone held sideways): its compact shape, whatever is stored, with
  // the chat moved out of the page into a region opened from the header. "current" is the legacy
  // layout, selected only by the desktop browser tests (short wins over it).
  const isShort = useIsShort();
  const storedLayoutVariant = useLayoutVariant();
  const isCurrent = !isShort && storedLayoutVariant === "current";
  // The slim one-line bar: the short layout's full-width header, and on desktop the bar at the top of
  // the assistant column (no full-width header there). LEGACY keeps its large header.
  const slimHeader = !isCurrent;
  const assistantColumnHeader = !isCurrent && !isShort;
  // The getting-started card, at the top of the assistant column (desktop C only).
  const setupView = useSetupCard({ onAddPost: handleAddPost, onAddStaff: handleAddUser });
  const setupCard = assistantColumnHeader && setupView ? <SetupCard view={setupView} className="mb-3" /> : undefined;
  // Desktop (C) only: the roster fills the page (toggle after share; Esc undoes it last). In memory
  // only, and dropped as soon as the page leaves the desktop arrangement, so no other layout can be
  // left in this state.
  const [rosterMaximizedState, setRosterMaximized] = useState(false);
  const rosterMaximized = rosterMaximizedState && !isCurrent && !isShort;
  useEffect(() => {
    if (isCurrent || isShort) setRosterMaximized(false);
  }, [isCurrent, isShort]);
  // The button and Esc. The layout slides its borders to the new state (layout/VariantLayout.tsx;
  // instant with reduced motion); the reset above is instant. A functional update, so quick
  // repeated clicks toggle consistently.
  const changeRosterMaximized = useCallback((next?: boolean) => {
    setRosterMaximized((v) => next ?? !v);
  }, []);
  const selectedStaffId = useRecoilValue(selectedStaffIdState);
  // Current layouts: the staff box's search query (the legacy layout has no search, so it ignores it).
  const staffSearch = useRecoilValue(staffSearchState);
  const setStaffSearch = useSetRecoilState(staffSearchState);
  const revealStaffId = useRecoilValue(revealStaffIdState);
  const activeStaffIds = getActiveStaffIds(multiSelected, multiSelectKind, selectedStaffId);
  const hasAvailabilitySelection = activeStaffIds.length > 0;
  // Checkboxes and the staff selection line: the current layouts only in check mode (entered from
  // the row menu's Select); the legacy layout whenever staff multi-select is on, as before.
  const staffChecking = inMulti("staff") && (isCurrent || staffCheckMode);
  // The chat stays mounted in one detached node that is moved into whichever slot is shown (the C
  // column or the short-viewport region), so the conversation and the loaded model survive.
  const [chatHost] = useState(() => {
    const el = document.createElement("div");
    el.className = "h-full w-full";
    return el;
  });
  const chatSlotRef = useCallback(
    (slot: HTMLDivElement | null) => {
      if (slot && chatHost.parentElement !== slot) slot.appendChild(chatHost);
    },
    [chatHost]
  );

  // Short viewport: the chat region, shown in the staff column's place while open. Closed = still
  // mounted but hidden, so the conversation and the loaded model survive closing it.
  const [chatSheetOpen, setChatSheetOpen] = useState(false);
  const chatSheetRef = useRef<HTMLDivElement>(null);
  const chatSheetToggleRef = useRef<HTMLButtonElement>(null);
  const chatSheetWasOpen = useRef(false);
  useEffect(() => {
    if (!isShort) setChatSheetOpen(false);
  }, [isShort]);
  useEffect(() => {
    if (!chatSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setChatSheetOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [chatSheetOpen]);
  useEffect(() => {
    if (chatSheetOpen) {
      chatSheetWasOpen.current = true;
      const id = requestAnimationFrame(() => {
        chatSheetRef.current?.querySelector<HTMLElement>("textarea, input")?.focus();
      });
      return () => cancelAnimationFrame(id);
    }
    if (chatSheetWasOpen.current) {
      chatSheetWasOpen.current = false;
      chatSheetToggleRef.current?.focus();
    }
  }, [chatSheetOpen, isShort]);

  const actionItems = (
    <>
      <SyncStatusIcon status={syncStatus} size={18} />
      <SharePopup disabled={!hasAssignments} />
      {/* Edit mode exists only in the legacy layout (desktop browser tests). Everywhere else there is
          no mode: a double-click on a name renames it in place, and rename, select and delete are
          reached from each row (right-click menu). */}
      {isCurrent && (
        <EditButton
          isEditing={isEditing}
          onToggle={() => {
            const newIsEditing = !isEditing;
            setIsEditing(newIsEditing);
            if (newIsEditing) {
              handleUserSelect(null);
            }
          }}
        />
      )}
      <button
        onClick={handleToggleShiftSettings}
        aria-label={showShiftSettings ? t("hideShiftAdjustment") : t("showShiftAdjustment")}
        title={showShiftSettings ? t("hideShiftAdjustment") : t("showShiftAdjustment")}
        className="inline-flex items-center justify-center p-2 rounded-control hover:bg-accent"
      >
        {showShiftSettings ? (
          <IconAdjustmentsFilled size={18} />
        ) : (
          <IconAdjustments size={18} />
        )}
      </button>
    </>
  );

  // Current layouts: share sits at the end of the roster tabs row (desktop) or with the roster
  // switcher in the toolbar lead (short); the page header keeps only sync and the profile.
  const rosterTools = (
    <>
      <SharePopup disabled={!hasAssignments} />
    </>
  );

  // The header's parts: the brand, the sync icon and the profile menu (with the one user menu).
  const brandMark = (
    <>
      <DevChip>
        <img
          src={tumbleweedIcon}
          alt="Tumbleweed Icon"
          className={`${slimHeader ? "w-7 h-7" : "w-16 h-full"} dark-invert`}
        />
      </DevChip>
      <div className={`flex flex-col${slimHeader ? " min-w-0" : ""}`}>
        {slimHeader ? (
          <h1 className="text-base font-bold whitespace-nowrap truncate">{t("tumbleweed")}</h1>
        ) : (
          <>
            <h1 className="text-2xl font-bold">{t("tumbleweed")}</h1>
            <h2 className="text-md text-muted-foreground">{t("shiftManager")}</h2>
          </>
        )}
      </div>
    </>
  );

  const syncIcon = !isCurrent && (
    <div data-testid="header-sync" className="inline-flex items-center justify-center w-8 h-8">
      <SyncStatusIcon status={syncStatus} size={18} />
    </div>
  );

  const profileMenu = (
        <div className="relative" ref={userMenuRef}>
          <button
            onClick={() => setShowUserMenu((v) => !v)}
            aria-label={t("userMenu")}
            className="flex items-center gap-2 rounded-full hover:opacity-80 transition-opacity"
          >
            {isAuthenticated && user?.picture ? (
              <img
                src={user.picture}
                alt={user.name}
                className={`${slimHeader ? "w-8 h-8" : "w-10 h-10"} rounded-full border border-gray-700 dark:border-gray-300`}
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
                <IconUser size={18} className="text-muted-foreground" />
              </div>
            )}
          </button>
            {shareDebugInfo && (
              <span className="absolute top-0 right-0 w-3.5 h-3.5 bg-red-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center pointer-events-none z-10">!</span>
            )}
          {showUserMenu && (
            <div className="absolute end-0 mt-2 w-48 bg-popover text-popover-foreground rounded-lg shadow-lg border p-3 z-50 text-start">              {isAuthenticated && (
                <>
                  <div className="text-sm font-medium">{user?.name}</div>
                  <div className="text-xs text-muted-foreground truncate">{user?.email}</div>
                  <hr className="my-2" />
                </>
              )}
              <div className="flex items-center gap-2 mb-1">
                <LanguageSwitcher />
                <ThemeSwitcher />
              </div>
              <button
                onClick={() => { setShowUserMenu(false); setIsSettingsOpen(true); }}
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground w-full text-start"
              >
                <IconSettings size={16} />
                {t("Settings")}
                {shareDebugInfo && (
                  <span className="w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">!</span>
                )}
              </button>
              <a
                href="https://github.com/gilador/Tumbleweed"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground w-full text-start mt-1"
              >
                <IconBrandGithub size={16} />
                {t("sourceCode")}
              </a>
              <hr className="my-2" />
              {isAuthenticated ? (
                <button
                  onClick={() => { signOut(); setShowUserMenu(false); }}
                  className="flex items-center gap-2 text-sm text-red-500 hover:text-red-700 w-full text-start"
                >
                  <IconLogout size={16} />
                  {t("signOut")}
                </button>
              ) : (
                <button
                  onClick={() => { signInWithGoogle(); setShowUserMenu(false); }}
                  className="flex items-center gap-2 text-sm text-blue-600 hover:text-blue-800 w-full text-start"
                >
                  <IconLogin size={16} />
                  {t("signInWithGoogle")}
                </button>
              )}
              <div className="text-[10px] text-muted-foreground/50 text-center mt-2 select-none">v{__APP_VERSION__} · {__BUILD_ID__}</div>
            </div>
          )}
        </div>
  );

  // Legacy and short: a full-width header above the layout, forced LTR. Desktop: the slim bar at the
  // top of the assistant column, following the document direction (in Hebrew sync + profile sit at
  // its left, the page's end corner).
  const header = (
    <div
      id="header"
      dir={assistantColumnHeader ? undefined : "ltr"}
      data-testid={assistantColumnHeader ? "assistant-column-header" : undefined}
      className={`grid grid-cols-[auto_1fr_auto] flex-none ${
        slimHeader ? "gap-x-3 items-center h-10 mb-2" : `gap-x-4 ${isCurrent ? "items-start mb-2" : "items-center mb-4"}`
      }`}
    >
      {brandMark}
      <div className={`flex items-center ${slimHeader ? "gap-2" : isCurrent ? "gap-3" : "gap-4"}`}>
        {isShort && (
          <button
            ref={chatSheetToggleRef}
            type="button"
            onClick={() => setChatSheetOpen((open) => !open)}
            aria-controls="short-chat-panel"
            aria-expanded={chatSheetOpen}
            data-testid="chat-sheet-toggle"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-control bg-primary text-primary-foreground text-sm font-medium whitespace-nowrap"
          >
            <IconMessage size={16} />
            {t("chat.title")}
          </button>
        )}
        {!isDemo && (
          <>
            {syncIcon}
            {profileMenu}
          </>
        )}
      </div>
    </div>
  );

  const showWeeklyGrid = weeklyView && activeRoster.scheduleMode === "7d";
  const weeklyToolbar = !isCurrent && !isShort && activeRoster.scheduleMode === "7d";
  const weeklyGrid = (
    <WeeklyRosterGrid
      posts={activeRoster.posts}
      hours={activeRoster.hours || defaultHours}
      assignments={assignments}
      userShiftData={recoilState.userShiftData || []}
      endTime={activeRoster.endTime}
      customCellDisplayNames={activeRoster.customCellDisplayNames}
      startDate={activeRoster.startDate}
      selectedUserId={selectedUserId}
      highlightedUserIds={isCurrent ? undefined : activeStaffIds}
      tintHighlight={!isCurrent}
      onAssignmentChange={handleAssignmentChange}
      onAddPost={weeklyToolbar ? handleAddPost : undefined}
    />
  );
  // Desktop: the numbers sit under the roster toolbar (above the cards), not in the header line.
  const scheduleStats = (
    <ScheduleStats
      postsCount={activeRoster.posts?.length || 0}
      shiftsPerDay={scheduleInfo.shiftsCount}
      shiftDuration={scheduleInfo.shiftDuration}
    />
  );
  // Desktop, weekly roster: one toolbar row under the roster tabs in the day view AND the week
  // view, with Shift times at the same place in both (the tabs row holds only
  // roster-level things). The day view's row is the roster table's own (rosterToolbar); the week
  // view's is `weekToolbar` below, built with the same classes so nothing moves when switching.
  // Day view: [day | week] [Shift times] [time | position] [days]; the week view
  // has only the first two. "Add position" is the round "+" at the start of the positions list. Both clusters are 32px tall (min-h-8, the day strip's height), so the
  // controls are centred at the same height whether or not the strip is in the row.
  const toolbarStart = (
    <ScheduleViewToggle weeklyView={weeklyView} onWeeklyViewChange={setWeeklyView} />
  );
  const weekToolbar = (
    <div data-testid="week-toolbar" className="flex-none px-1 pt-2">
      <div className="d-strip-row flex items-center gap-3 flex-wrap mb-1">
        <div className="flex items-center gap-2 min-h-8">
          {toolbarStart}
          <button
            type="button"
            data-testid="shift-settings-button"
            onClick={handleToggleShiftSettings}
            aria-expanded={showShiftSettings}
            title={showShiftSettings ? t("hideShiftAdjustment") : t("showShiftAdjustment")}
            className="inline-flex items-center gap-1 h-[26px] px-3 rounded-control border border-border bg-background text-foreground text-xs font-medium hover:bg-muted"
          >
            {showShiftSettings ? <IconAdjustmentsFilled size={13} /> : <IconAdjustments size={13} />}
            {t("shiftTimes")}
          </button>
        </div>
      </div>
    </div>
  );
  // Short viewport: title, roster switcher and day/week toggle only; no stats, no action hint.
  const compactScheduleHeader = (
    <ScheduleSectionHeader
      compact
      postsCount={activeRoster.posts?.length || 0}
      shiftsPerDay={scheduleInfo.shiftsCount}
      shiftDuration={scheduleInfo.shiftDuration}
      scheduleMode={activeRoster.scheduleMode === "7d" ? "7d" : "24h"}
      weeklyView={weeklyView}
      onWeeklyViewChange={setWeeklyView}
      tools={
        <>
          {rosterTools}
          {/* The weekly grid has no toolbar, so its "Shift times" button lives here (icon only, as in
              the compact toolbar of the daily view). */}
          {showWeeklyGrid && (
            <button
              type="button"
              data-testid="shift-settings-button"
              onClick={handleToggleShiftSettings}
              aria-expanded={showShiftSettings}
              aria-label={t("shiftTimes")}
              title={showShiftSettings ? t("hideShiftAdjustment") : t("showShiftAdjustment")}
              className="inline-flex items-center gap-1 h-[26px] px-3 rounded-control border border-border bg-background text-foreground text-xs font-medium hover:bg-muted"
            >
              {showShiftSettings ? <IconAdjustmentsFilled size={13} /> : <IconAdjustments size={13} />}
            </button>
          )}
        </>
      }
    />
  );

  // The Shift Configuration overlay (glass + panel), built once; rendered in exactly one spot.
  // Current layouts: a page-level modal (fixed, centred in the window), so it always fits whatever
  // height the roster has and opening it never changes the layout. Legacy: inside the table area.
  const shiftSettingsOverlay = (
    <>
      {/* Glass overlay covering the full schedule area */}
      <div
        className={`${isCurrent ? "absolute inset-0 rounded-[inherit]" : "fixed inset-0 z-50"} backdrop-blur-[1.5px] bg-black/25 transition-all duration-300 ${
          showShiftSettings
            ? "visible opacity-100"
            : "invisible opacity-0 pointer-events-none"
        }`}
        onClick={() => handleCloseShiftSettings()}
      ></div>

      {/* Shift Adjustment panel */}
      <div
        className={`${isCurrent ? "flex justify-center items-start transition-all duration-300 z-10 w-full h-full relative" : "fixed inset-0 z-50 flex justify-center items-start overflow-y-auto p-4 transition-all duration-300"} ${
          showShiftSettings
            ? "visible opacity-100"
            : "invisible opacity-0 pointer-events-none"
        }`}
        onClick={() => handleCloseShiftSettings()}
        style={isCurrent ? { paddingTop: "0.5rem" } : undefined}
      >
        <div
          className={`w-[40rem] max-w-[calc(100%-4rem)] ${isCurrent ? "" : "my-auto "}rounded-lg border-2 border-border bg-background/90 backdrop-blur-md shadow-xl`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center px-2 pt-1 pb-1 bg-background/90 backdrop-blur-md">
            <h4 className="text-base font-semibold text-start">{t("shiftAdjustment")}</h4>
            <button
              onClick={handleCloseShiftSettings}
              aria-label={t("closeShiftAdjustment")}
              title={t("closeShiftAdjustment")}
              className="inline-flex items-center justify-center p-1 rounded-control hover:bg-accent transition-colors"
            >
              <IconX size={16} />
            </button>
          </div>
          <ShiftInfoSettingsView
            startHour={activeRoster.startTime ?? "08:00"}
            endHour={activeRoster.endTime ?? "16:00"}
            posts={activeRoster.posts || []}
            showToastWithAction={showActionable}
            dismissToast={removeToast}
          />
        </div>
      </div>
    </>
  );

  const scheduleSection = (
    <div
      className="flex flex-col min-w-0 min-h-0 mb-2 focus:outline-none"
      // C and its compact shape: fill the roster region instead of 58% of the page (legacy layout)
      style={isCurrent ? { height: "58%" } : { flex: "1 1 0%", marginBottom: 0, gap: "0.5rem" }}
      id="assignments-table"
      data-testid="schedule-section"
      ref={scheduleGridRef}
      tabIndex={-1}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget)
          (e.currentTarget as HTMLElement).focus();
      }}
    >
      {/* short viewport: the header joins the table's toolbar row; the weekly grid has none, so it gets its own row */}
      {isShort ? (
        showWeeklyGrid && (
          <div className="flex flex-none flex-wrap items-center gap-x-2 gap-y-1.5 min-w-0 [&_button]:whitespace-nowrap">
            {compactScheduleHeader}
          </div>
        )
      ) : isCurrent ? (
      <ScheduleSectionHeader
        postsCount={activeRoster.posts?.length || 0}
        shiftsPerDay={scheduleInfo.shiftsCount}
        shiftDuration={scheduleInfo.shiftDuration}
        scheduleMode={activeRoster.scheduleMode === "7d" ? "7d" : "24h"}
        weeklyView={weeklyView}
        onWeeklyViewChange={setWeeklyView}
        endSlotPlacement="end"
        endSlot={
          <ActionHint
            hasAssignments={assignments.some((post) => post.some((u) => u !== null))}
            isOptimized={isAlreadyOptimized}
            inline={false}
          />
        }
      />
      ) : (
      // desktop: no header line; the title is for screen readers only (absolute, so it takes no
      // room in the column), the notice and day/week sit in the tabs row and the numbers under the
      // roster toolbar
      <h2 className="sr-only">{t("schedule")}</h2>
      )}
      {/* desktop: one tab per roster, the box's first row; everything below belongs to the selected
          roster. Only roster-level things: the status notice (truncates first), then share and
          maximize. Day/week and Shift times are in the roster toolbar under it (weekToolbar). */}
      {!isCurrent && !isShort && (
        <RosterTabs
          status={
            <ActionHint
              hasAssignments={assignments.some((post) => post.some((u) => u !== null))}
              isOptimized={isAlreadyOptimized}
              inline
            />
          }
          end={
            <>
              {rosterTools}
              {/* after share: the roster fills the page / back to the normal view (desktop only) */}
              <button
                type="button"
                data-testid="roster-maximize-toggle"
                onClick={() => changeRosterMaximized()}
                aria-pressed={rosterMaximized}
                aria-label={rosterMaximized ? t("restoreRoster") : t("maximizeRoster")}
                title={rosterMaximized ? t("restoreRoster") : t("maximizeRoster")}
                className="h-8 w-8 rounded-control hover:bg-accent flex items-center justify-center"
              >
                {rosterMaximized ? (
                  <IconArrowsMinimize size={16} className="text-muted-foreground" />
                ) : (
                  <IconArrowsMaximize size={16} className="text-muted-foreground" />
                )}
              </button>
            </>
          }
        />
      )}
      {/* arrangement C: a flex column, so the in-flow layer below can shrink and its rows scroll once
          the roster region reaches its cap */}
      <div className="flex-1 border-primary-rounded-lg relative" style={isCurrent ? undefined : { minHeight: 0, ...(isShort ? {} : { display: "flex", flexDirection: "column" as const }) }}>
        {/* Assignment view - either weekly grid or daily table. It fills the roster's area in every
            layout: in flow in arrangement C (whose roster region has a fixed height, because the
            staff row is pinned), through an absolute layer in the legacy and compact layouts. In C
            the cards themselves are only as tall as their rows (see index.css). */}
        <div className={isCurrent || isShort ? "absolute top-0 start-0 w-full h-full" : "flex min-h-0 w-full flex-1 flex-col"}>
          {showWeeklyGrid ? (
            !isCurrent && !isShort ? (
              <>
                {weekToolbar}
                {/* same place as the day view's summary line (under its toolbar) */}
                <div data-testid="schedule-summary" className="flex-none px-1.5 mb-2">{scheduleStats}</div>
                {/* content-sized (but shrinkable; the grid scrolls inside), so the button row follows
                    a short grid and stays visible under a tall one */}
                <div className="min-h-0 flex-[0_1_auto]">{weeklyGrid}</div>
                <div data-testid="roster-footer" className="flex flex-none justify-end px-1 pt-2">{findScheduleFooter()}</div>
              </>
            ) : (
              weeklyGrid
            )
          ) : (
            <AvailabilityTableView
              key={`assignments-${
                recoilState.userShiftData
                  ?.map((u) => u.user.name)
                  .join("-") || "no-users"
              }-${
                activeRoster.posts?.map((p) => p.id).join("-") ||
                "no-posts"
              }`}
              className="h-full"
              posts={activeRoster.posts}
              hours={activeRoster.hours || defaultHours}
              endTime={activeRoster.endTime}
              users={
                recoilState.userShiftData?.map(
                  (userData) => userData.user
                ) || []
              }
              userShiftData={recoilState.userShiftData || []}
              assignments={assignments}
              customCellDisplayNames={activeRoster.customCellDisplayNames}
              selectedUserId={selectedUserId}
              highlightedUserIds={isCurrent ? undefined : activeStaffIds}
              isEditing={isEditing}
              onPostEdit={handlePostEdit}
              onPostDeleteSingle={setPendingDeletePostId}
              onAssignmentEdit={handleAssignmentNameUpdate}
              justAddedPostId={justAddedPostId}
              onAddPost={handleAddPost}
              allPostIds={activeRoster.posts?.map((p) => p.id) || []}
              onBulkDelete={handleRemovePosts}
              hasAssignments={assignments.some((post) => post.some((u) => u !== null))}
              onClearAssignments={() => setIsClearDialogOpen(true)}
              fillWidth={!isCurrent}
              assignOnClick={!isCurrent}
              toolbarLead={isShort ? compactScheduleHeader : undefined}
              floatingClearance={isShort}
              quietSelectionBar={!isCurrent}
              renamePencil={!isCurrent}
              fitRows={!isCurrent && !isShort}
              tintHighlight={!isCurrent}
              onToggleShiftSettings={!isCurrent ? handleToggleShiftSettings : undefined}
              shiftSettingsOpen={!isCurrent ? showShiftSettings : undefined}
              shiftChips={isCurrent}
              summary={!isCurrent && !isShort ? scheduleStats : undefined}
              cornerOverlay={!isCurrent && !isShort ? findScheduleFooter({ raised: true }) : undefined}
              dayProgress={isOptimizing ? progressForRoster(optimizeProgress, optimizingRosterId, activeRoster.id) : null}
              // kept here: adding or deleting a position changes the key above, which mounts the view anew
              groupBy={rosterGroupBy}
              onGroupByChange={setRosterGroupBy}
              {...(weeklyToolbar && {
                rosterToolbar: { start: toolbarStart },
                selectedDay: rosterDay,
                onSelectedDayChange: setRosterDay,
              })}
            />
          )}
        </div>

        {/* legacy: the overlay sits inside the table area */}
        {isCurrent && shiftSettingsOverlay}
      </div>
      {/* current layouts: the overlay covers the whole roster section (header row included) */}
      {!isCurrent && shiftSettingsOverlay}
    </div>
  );

  const dialogsBlock = (
    <>
      {/* Clear Dialog */}
      <Dialog open={isClearDialogOpen} onOpenChange={setIsClearDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("clearAllAssignmentsTitle")}</DialogTitle>
            <DialogDescription>
              {t("clearAllAssignmentsDescription")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button
              variant="outline"
              onClick={() => setIsClearDialogOpen(false)}
              size="sm"
            >
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                handleClearAllAssignments();
                setIsClearDialogOpen(false);
              }}
              size="sm"
            >
              {t("clear")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Clear Staff Dialog (current layouts): removes every staff member */}
      <Dialog open={isClearStaffDialogOpen} onOpenChange={setIsClearStaffDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("clearAllStaffTitle")}</DialogTitle>
            <DialogDescription>
              {t("clearAllStaffDescription", { count: recoilState.userShiftData?.length || 0 })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button
              variant="outline"
              onClick={() => setIsClearStaffDialogOpen(false)}
              size="sm"
            >
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              data-testid="staff-clear-confirm"
              onClick={() => clearAllStaff()}
              size="sm"
            >
              {t("clearAllStaffConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* One staff member's Delete (row menu): names the person, asks first */}
      <Dialog
        open={pendingDeleteStaffId !== null}
        onOpenChange={(open) => !open && setPendingDeleteStaffId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("deleteStaffConfirmTitle", {
                name:
                  recoilState.userShiftData?.find((u) => u.user.id === pendingDeleteStaffId)?.user.name ?? "",
              })}
            </DialogTitle>
            <DialogDescription>{t("deleteStaffConfirmDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" onClick={() => setPendingDeleteStaffId(null)} size="sm">
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              data-testid="staff-delete-confirm"
              size="sm"
              onClick={() => {
                const id = pendingDeleteStaffId;
                setPendingDeleteStaffId(null);
                if (!id) return;
                removeSingleUser(id);
                // drop them from the selection (the last one ends it, and check mode)
                if (isMultiChecked(id, "staff")) toggleInMulti(id);
              }}
            >
              {t("delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={pendingDeletePostId !== null}
        onOpenChange={(open) => !open && setPendingDeletePostId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("deletePostConfirmSingle")}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <p className="text-muted-foreground">{t("onceDeletedNoUndo")}</p>
            <div className="flex justify-start gap-2">
              <Button variant="outline" size="sm" onClick={() => setPendingDeletePostId(null)}>
                {t("no")}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  if (pendingDeletePostId) removeSinglePost(pendingDeletePostId);
                  setPendingDeletePostId(null);
                }}
              >
                {t("yesPlease")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings")}</DialogTitle>
            <DialogDescription>
              {t("settingsDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={shareDebugInfo}
                onChange={() => {
                  if (!shareDebugInfo) {
                    setShowDebugDialog(true);
                  } else {
                    setSetting("shareDebugInfo", false);
                    setShareDebugInfo(false);
                    disableDebugMode();
                  }
                }}
                className="rounded border-gray-300"
              />
              <span className="text-sm text-gray-700">{t("shareDebugInfo")}</span>
              {shareDebugInfo && (
                <span className="w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">!</span>
              )}
            </label>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsSettingsOpen(false)}
              size="sm"
            >
              {t("close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  const staffBulkDelete = (ids: string[]) => {
    removeUsers(ids);
    exitMulti();
  };

  // The Clear dialog's confirm: the bulk delete with every staff id, then no selection is left.
  const clearAllStaff = () => {
    staffBulkDelete((recoilState.userShiftData || []).map((u) => u.user.id));
    setSelectedStaffId(null);
    staffViewAnchorRef.current = null;
    lastCheckedUserRef.current = null;
    setIsClearStaffDialogOpen(false);
  };

  const staffHeader = (() => {
    const staffCount = recoilState.userShiftData?.length || 0;
    let totalAssignments = 0;
    if (staffCount > 0) {
      for (const postAssignments of assignments) {
        for (const assignedUserId of postAssignments) {
          if (assignedUserId !== null) totalAssignments++;
        }
      }
    }
    const avg = staffCount === 0 ? 0 : Math.round(totalAssignments / staffCount);
    const allUserIds = (recoilState.userShiftData || []).map(
      (u) => u.user.id
    );
    return (
      <StaffSectionHeader
        staffCount={staffCount}
        avgShifts={avg}
        // the current layouts add from the round "+" above the list (WorkerList's addOnTop)
        onAdd={isCurrent ? handleAddUser : undefined}
        allUserIds={allUserIds}
        onBulkDelete={staffBulkDelete}
        stacked={!isCurrent}
        compact={isShort || !isCurrent}
        narrow={isShort}
        hideSelectionBar={!isCurrent}
        sortMode={isCurrent ? undefined : staffSort}
        onSortChange={isCurrent ? undefined : changeStaffSort}
        // arrangement C has the qualifications pane instead
        qualificationsButton={isShort}
        onClearAll={isCurrent ? undefined : () => setIsClearStaffDialogOpen(true)}
      />
    );
  })();

  // The staff list as displayed: sorted in the current layouts, the stored order in the legacy one.
  // Shift ranges (view selection and check mode) follow these ids, so they match what is on screen.
  const storedStaff = recoilState.userShiftData?.map((userData) => userData.user) || [];
  const sortedStaff = isCurrent
    ? storedStaff
    : sortStaff(storedStaff, (userId) => countAssignments(assignments, userId), staffSort);
  // The staff search (current layouts) hides non-matching rows; ranges skip the hidden people too.
  const displayedStaff = isCurrent ? sortedStaff : filterStaffBySearch(sortedStaff, staffSearch, (u) => u.name);
  const displayedStaffIds = displayedStaff.map((u) => u.id);
  // A person just added whom the search hides: clear it, then the list can go to them.
  const revealIsHidden =
    revealStaffId !== null &&
    !displayedStaffIds.includes(revealStaffId) &&
    storedStaff.some((u) => u.id === revealStaffId);
  useEffect(() => {
    if (revealIsHidden) setStaffSearch("");
  }, [revealIsHidden, setStaffSearch]);

  // Current layouts, view selection (no checkboxes): plain / Ctrl(Cmd) / Shift click on a staff row.
  // One person is the single selection, several the staff set (as before), so the availability view
  // and the roster's highlight follow every selected person (getActiveStaffIds).
  const selectStaffForView = (userId: string, mods: StaffClickModifiers) => {
    const next = staffViewClickPure(activeStaffIds, userId, displayedStaffIds, staffViewAnchorRef.current, mods);
    staffViewAnchorRef.current = next.anchor;
    if (next.ids.length > 1) {
      enterMulti(next.ids, "staff");
    } else {
      exitMulti();
      setSelectedStaffId(next.ids[0] ?? null);
    }
  };

  // Current layouts: the row menu's Select enters check mode with that person checked.
  const selectStaffForCheck = (userId: string) => {
    enterStaffCheckMode(userId);
    lastCheckedUserRef.current = displayedStaffIds.indexOf(userId);
  };

  // Current layouts: the staff list's "N more ↓" cue and edge fade (StaffScrollCue)
  const workerList = (
    <StaffScrollCue enabled={!isCurrent}>
    <WorkerList
      users={displayedStaff}
      selectedUserId={selectedUserId}
      onSelectUser={(id) => {
        if (id === null) {
          // Clear viewing-selection only. We deliberately do
          // NOT exitMulti here — WorkerList sends null when
          // unchecking the currently-selected row, and other
          // rows may still be checked. toggleInMultiPure
          // already auto-exits when the set reaches empty.
          handleUserSelect(null);
        } else {
          if (multiSelectKind !== "staff" && selectedUserId === null) {
            trackEvent("multi-select-start", {
              kind: "staff",
              entry: "row-click",
            });
          }
          handleStaffRowClick(id);
        }
      }}
      onUpdateUserName={updateUserName}
      checkedUserIds={isCurrent ? checkedUserIds : activeStaffIds}
      inStaffMulti={staffChecking}
      onViewSelect={isCurrent ? undefined : selectStaffForView}
      onCheckUser={(userId, event) => {
        const currentIndex = displayedStaffIds.indexOf(userId);
        if (event?.shiftKey && lastCheckedUserRef.current !== null) {
          const start = Math.min(lastCheckedUserRef.current, currentIndex);
          const end = Math.max(lastCheckedUserRef.current, currentIndex);
          const rangeIds = displayedStaffIds.slice(start, end + 1);
          const existing = isMultiChecked(userId, "staff") || multiSelectKind === "staff"
            ? Array.from(multiSelected ?? [])
            : [];
          enterMulti(Array.from(new Set([...existing, ...rangeIds])), "staff");
          trackEvent("multi-select-start", { kind: "staff", entry: "checkbox" });
        } else if (multiSelectKind === "staff") {
          if (!multiSelected?.has(userId)) toggleInMulti(userId);
        } else {
          enterMulti([userId], "staff");
          trackEvent("multi-select-start", { kind: "staff", entry: "checkbox" });
        }
        lastCheckedUserRef.current = currentIndex;
      }}
      onUncheckUser={(userId) => {
        if (multiSelectKind === "staff" && multiSelected?.has(userId)) {
          toggleInMulti(userId);
        }
      }}
      assignments={assignments}
      hideScrollChevrons={isShort || !isCurrent}
      compactRows={isShort}
      onAdd={handleAddUser}
      addOnTop={!isCurrent}
      renamePencil={!isCurrent}
      noMatchText={!isCurrent && storedStaff.length > 0 && staffSearch.trim() !== "" ? t("searchStaffNone") : undefined}
    />
    </StaffScrollCue>
  );

  // Current layouts: the availability view's close button. Same path as the staff bar's Cancel
  // (BulkSelectionBar → cancelMultiSelectAction("staff")): clears the viewing selection and exits
  // multi-select (and check mode), which brings the roster back on the short viewport.
  const clearStaffSelection = () => {
    trackEvent("multi-select-cancel", { kind: "staff", via: "cancel" });
    const action = cancelMultiSelectAction("staff");
    if (action.clearStaffSelection) setSelectedStaffId(null);
    if (action.exit) exitMulti();
  };

  // Current layouts: Esc does the innermost thing. Overlays and text fields handle their own Esc;
  // otherwise close the shift settings, then clear the staff selection, then exit posts multi-select,
  // and last of all restore a maximized roster.
  // Latest values are read through a ref so the listener is attached once per layout.
  const escapeStateRef = useRef({
    showUserMenu,
    chatSheetOpen,
    showShiftSettings,
    staffSelected: false,
    postsSelected: false,
    rosterMaximized: false,
    clearStaffSelection,
    exitMulti,
  });
  escapeStateRef.current = {
    showUserMenu,
    chatSheetOpen,
    showShiftSettings,
    staffSelected: hasAvailabilitySelection || multiSelectKind === "staff",
    postsSelected: multiSelectKind === "posts",
    rosterMaximized,
    clearStaffSelection,
    exitMulti,
  };
  useEffect(() => {
    if (isCurrent) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const isTextField = (el: Element | null) =>
        !!el && el.closest("input, textarea, select, [contenteditable]") !== null;
      const inTextField =
        isTextField(e.target instanceof Element ? e.target : null) ||
        isTextField(document.activeElement);
      const s = escapeStateRef.current;
      if (s.showUserMenu && !inTextField) {
        setShowUserMenu(false);
        return;
      }
      const overlayOpen =
        s.chatSheetOpen ||
        document.querySelector(
          "[role=dialog], [role=alertdialog], [role=menu]"
        ) !== null;
      const action = escapeAction({
        overlayOpen,
        inTextField,
        shiftSettingsOpen: s.showShiftSettings,
        staffSelected: s.staffSelected,
        postsSelected: s.postsSelected,
        rosterMaximized: s.rosterMaximized,
      });
      if (action === "none") return;
      e.preventDefault();
      if (action === "close-shift-settings") setShowShiftSettings(false);
      else if (action === "clear-staff-selection") s.clearStaffSelection();
      else if (action === "restore-roster") changeRosterMaximized(false);
      else s.exitMulti();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isCurrent, changeRosterMaximized]);

  const heatmap = (
    <AvailabilityHeatmap
      posts={activeRoster.posts}
      hours={activeRoster.hours || defaultHours}
      endTime={activeRoster.endTime}
      userShiftData={recoilState.userShiftData || []}
      onConstraintsChange={(userId, newConstraints) =>
        updateUserConstraints(userId, newConstraints)
      }
      onShowToast={(message, type) => {
        if (type === "success") showSuccess(message);
        else if (type === "error") showError(message);
        else showInfo(message);
      }}
      onResetAvailability={resetAvailabilityForUsers}
      compact={!isCurrent}
      floatingClearance={isShort}
      onClose={isCurrent ? undefined : clearStaffSelection}
    />
  );

  /**
   * The solve action, shared by the wand (legacy, short) and the desktop "find a schedule" button.
   * While it runs, pressing the button stops it (once; "Stopping…" until the run has ended).
   */
  async function handleOptimizeClick() {
    if (isOptimizing) {
      // Stopped only from the solved roster's tab; elsewhere the button does nothing.
      if (runView.here && !isStopping) stopOptimize();
      return;
    }
    if (isOptimizeDisabled) {
      if (isAlreadyOptimized) setOptimalPulse((n) => n + 1);
      return;
    }
    setIsOptimizing(true);
    try {
      // (the run itself lets the spinner reach the screen first, after its stop is in place)
      await handleOptimize();
    } finally {
      setIsOptimizing(false);
    }
  }

  /**
   * Desktop: a light-green "Find a schedule" button at the bottom-end corner of the roster's cards
   * (floating over them, `raised`) or under the weekly grid. Already optimised: a quiet look, still
   * clickable (it explains why nothing happens). Solving: a spinner before the label and a stop
   * mark at its end; the whole button stops the run, then shows "Stopping…" until it has ended.
   * `floating`: short viewport, the page's bottom-end corner.
   */
  function findScheduleButton({ floating = false, raised = false }: { floating?: boolean; raised?: boolean } = {}) {
    // The run's look only on its own roster's tab; on another tab: disabled, "Calculating another roster…".
    // Colour, label, check, aria and title all read this one state, so they change in the same frame.
    const state = findScheduleButtonState(runView, isOptimizeDisabled, isAlreadyOptimized);
    const runHere = state === "running";
    const otherRun = state === "other-roster-running";
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            id="optimize-button"
            data-testid="find-schedule-button"
            onClick={handleOptimizeClick}
            aria-disabled={!isGreenFindScheduleState(state) || (runHere && isStopping) ? "true" : undefined}
            aria-busy={runHere ? "true" : undefined}
            aria-label={runHere ? t(isStopping ? "stoppingSchedule" : "stopFindingSchedule") : otherRun ? t(CALCULATING_OTHER_ROSTER_KEY) : undefined}
            className={`inline-flex items-center justify-center gap-2 ${floating ? "fixed bottom-4 end-4 z-10 h-10 rounded-full shadow-lg" : `h-8 rounded-control${raised ? " shadow-lg" : ""}`} ${floating ? "" : "relative "}overflow-hidden isolate px-4 text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background ${
              runHere
                ? `bg-[#2a9350] text-[#ffffff] ${isStopping ? "cursor-progress" : "cursor-pointer hover:brightness-95"}`
                : state === "ready"
                  ? "bg-[#2a9350] text-[#ffffff] hover:brightness-95 active:scale-[0.98]"
                  : "bg-muted text-muted-foreground cursor-default"
            }`}
          >
            <ProgressFill progress={runHere ? optimizeProgress : null} />
            {runHere && <IconLoader2 size={16} className="animate-spin" />}
            {state === "optimal" ? (
              <span
                key={optimalPulse}
                data-testid="optimal-pulse"
                className={`inline-flex items-center gap-2 ${optimalPulse > 0 ? "animate-nudge motion-reduce:animate-none" : ""}`}
              >
                <IconCheck size={16} aria-hidden className="text-emerald-600 dark:text-emerald-400" />
                {t(findScheduleLabelKey(state))}
              </span>
            ) : (
              <ProgressLabel label={t(findScheduleLabelKey(state))} progress={runHere ? optimizeProgress : null} weekly={isWeeklyRoster(activeRoster.hours)} stopping={runHere && isStopping} />
            )}
            {runHere && <StopMark stopping={isStopping} />}
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">
          <p>{runHere ? t(isStopping ? "stoppingSchedule" : "stopFindingSchedule") : otherRun ? t(CALCULATING_OTHER_ROSTER_KEY) : optimizeButtonTitle}</p>
        </TooltipContent>
      </Tooltip>
    );
  }

  /**
   * Desktop: the button's holder at the roster's bottom-end corner. Daily cards: floating over the
   * cards (`raised`, with a shadow; it reserves no height, so the cards fill the whole area). Weekly
   * grid: in the row under the grid. It reaches 8px past the content's end edge (-me-2, into the
   * roster area's padding, which no ancestor clips), so the button sits nearer the box's corner.
   */
  function findScheduleFooter({ raised = false }: { raised?: boolean } = {}) {
    return (
      <div data-testid="find-schedule-footer" className="flex items-center gap-2 -me-2">
        {findScheduleButton({ raised })}
      </div>
    );
  }

  /**
   * The wand of the legacy layout. `compact`: a 40px button (unused now).
   * `floating`: the legacy layout's bottom-right button.
   */
  function optimizeButton(floating: boolean, compact = false) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            id="optimize-button"
            // no stop affordance here: a click while it runs does nothing (the run goes on)
            onClick={() => {
              if (!isOptimizing) void handleOptimizeClick();
            }}
            className={`${floating ? "fixed bottom-6 right-6 z-10" : "relative"} ${compact ? "w-10 h-10" : "w-14 h-14"} rounded-full shadow-lg flex items-center justify-center transition-all ${
              isOptimizeDisabled || isOptimizing
                ? "bg-gray-500 text-gray-300 cursor-default"
                : "bg-primary text-primary-foreground hover:bg-primary/90 active:scale-95"
            }`}
          >
            {isOptimizing ? (
              <IconLoader2 size={compact ? 20 : 24} className="animate-spin" />
            ) : (
              <IconWand size={compact ? 20 : 24} className={isOptimizeDisabled ? "wand-icon-disabled" : "wand-icon"} />
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side={floating ? "left" : "top"}>
          <p>{optimizeButtonTitle}</p>
        </TooltipContent>
      </Tooltip>
    );
  }

  if (!isCurrent) {
    return (
      <TooltipProvider delayDuration={0}>
        <div className="flex flex-col h-full">
          {/* Desktop has no full-width header; its bar tops the assistant column (the slot stays, so
              nothing after it remounts) */}
          {isShort ? header : null}
          <div id="content" className="flex flex-1 min-h-0">
            <VariantLayout
              assistantHeader={isShort ? undefined : header}
              compact={isShort}
              maximized={rosterMaximized}
              chatOpen={chatSheetOpen}
              chatPanel={
                isShort && (
                  <div
                    ref={chatSheetRef}
                    id="short-chat-panel"
                    role="region"
                    aria-label={t("chat.title")}
                    data-testid="chat-sheet"
                    className={`${chatSheetOpen ? "flex" : "hidden"} relative w-[320px] flex-none min-h-0 flex-col rounded-lg border bg-card p-3`}
                  >
                    <button
                      type="button"
                      onClick={() => setChatSheetOpen(false)}
                      aria-label={t("chat.close")}
                      title={t("chat.close")}
                      data-testid="chat-sheet-close"
                      className="absolute top-2 end-2 z-10 w-8 h-8 inline-flex items-center justify-center rounded-control hover:bg-accent"
                    >
                      <IconX size={18} />
                    </button>
                    <div className="flex-1 min-h-0" ref={chatSlotRef} />
                  </div>
                )
              }
              hasSelection={hasAvailabilitySelection}
              chatSlotRef={chatSlotRef}
              staff={
                <div
                  id="staff_section"
                  data-testid="staff-section"
                  ref={staffListRef}
                  className="flex flex-col h-full min-h-0 min-w-0 rounded-lg border bg-card p-4 focus:outline-none"
                  // short viewport: 12px region padding instead of 16px
                  style={isShort ? { padding: "0.75rem" } : undefined}
                  tabIndex={-1}
                  onMouseDown={(e) => {
                    if (e.target === e.currentTarget)
                      (e.currentTarget as HTMLElement).focus();
                  }}
                >
                  {staffHeader}
                  <div className="flex-1 min-h-0 flex flex-col">{workerList}</div>
                  <div className="flex-none empty:hidden border-t border-border pt-2 mt-2" data-testid="staff-selection-footer">
                    {/* check mode only: a staff view selection never shows the line (left mounted
                        when there is no staff set, so the line can fade out after check mode ends) */}
                    {(staffCheckMode || multiSelectKind !== "staff") && (
                      <BulkSelectionBar
                        kind="staff"
                        total={recoilState.userShiftData?.length || 0}
                        allIds={(recoilState.userShiftData || []).map((u) => u.user.id)}
                        onBulkDelete={staffBulkDelete}
                        inline
                        compact
                        footer
                      />
                    )}
                  </div>
                  {/* the solve button sits at the roster's bottom-end corner (desktop) or floats (short), never over the chat */}
                </div>
              }
              roster={
                <div className={`flex flex-col flex-[3_1_0%] min-h-0 min-w-0 rounded-lg border bg-card ${isShort ? "p-3" : "p-4"}`}>
                  {scheduleSection}
                </div>
              }
              availability={heatmap}
              qualifications={(row) => <QualificationsPane {...row} />}
            />
          </div>
          {dialogsBlock}
          {createPortal(
            <Suspense fallback={null}>
              <ChatPanel variant="column" framed={!isShort} belowTitle={setupCard} />
            </Suspense>,
            chatHost
          )}
          {/* Short viewport: the one floating solve button, the page's bottom-end corner (desktop's
              is the "find a schedule" button over the roster cards' bottom-end corner) */}
          {isShort && findScheduleButton({ floating: true })}
          {/* Toast Notifications */}
          <ToastManager toasts={toasts} onRemoveToast={removeToast} pinned={updateNotice} />

          {/* Debug Info Confirmation Dialog */}
          <Dialog open={showDebugDialog} onOpenChange={setShowDebugDialog}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>{t("shareDebugInfoDialogTitle")}</DialogTitle>
                <DialogDescription>
                  {t("shareDebugInfoDialogDescription")}
                </DialogDescription>
              </DialogHeader>
              <ul className="list-disc list-inside space-y-1 text-sm text-gray-700 px-2">
                <li>{t("shareDebugInfoRisk1")}</li>
                <li>{t("shareDebugInfoRisk2")}</li>
                <li>{t("shareDebugInfoRisk3")}</li>
                <li>{t("shareDebugInfoRisk4")}</li>
              </ul>
              <p className="text-xs text-gray-500 px-2">
                {t("shareDebugInfoNote")}
              </p>
              <DialogFooter className="sm:space-x-0 gap-6 mt-4">
                <Button variant="outline" className="px-8" onClick={() => setShowDebugDialog(false)}>
                  {t("shareDebugInfoCancel")}
                </Button>
                <Button
                  className="px-8"
                  variant="destructive"
                  onClick={() => {
                    setSetting("shareDebugInfo", true);
                    setShareDebugInfo(true);
                    if (user?.email) {
                      enableDebugMode(user.email, user.email);
                    }
                    setShowDebugDialog(false);
                  }}
                >
                  {t("shareDebugInfoEnable")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <ContextMenuRoot
            handlers={{
              onCopyName: (kind, targetId) => {
                const text =
                  kind === "posts"
                    ? activeRoster.posts?.find((p) => p.id === targetId)?.value ?? ""
                    : recoilState.userShiftData?.find((u) => u.user.id === targetId)?.user.name ?? "";
                if (text && navigator.clipboard) {
                  void navigator.clipboard.writeText(text);
                }
              },
              onDelete: (kind, targetId) => {
                if (kind === "posts") setPendingDeletePostId(targetId);
                // asks first; the dialog removes them and drops them from the selection
                else setPendingDeleteStaffId(targetId);
              },
              onSelectStaff: selectStaffForCheck,
            }}
          />
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={0}>
      <div className="flex flex-col h-full">
      {header}
      <div id="content" className="flex flex-1 min-h-0 gap-2">
        <Card className="flex flex-row flex-1 min-w-0 h-full">
          <div className="flex flex-col pt-5 px-2 pb-2">
            <VerticalActionGroup className="flex-none gap-3">
              {actionItems}
              <button
                onClick={() => {
                  setChatMounted(true);
                  setShowChat((open) => !open);
                }}
                aria-label={t("chat.open")}
                title={t("chat.open")}
                data-testid="chat-open"
                className="inline-flex items-center justify-center p-2 rounded-control hover:bg-accent"
              >
                <IconMessage size={18} />
              </button>
            </VerticalActionGroup>
          </div>
          <CardContent className="flex flex-col flex-1 min-w-0 min-h-0 p-0 pb-8">
            {/* Shift Assignments - 50% */}
            {scheduleSection}

            {dialogsBlock}

            {/* Staff Section - 40% */}
            <div
              id="staff_section"
              data-testid="staff-section"
              ref={staffListRef}
              className="flex flex-col min-w-0 min-h-0 focus:outline-none pt-1"
              style={{ height: "40%" }}
              tabIndex={-1}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget)
                  (e.currentTarget as HTMLElement).focus();
              }}
            >
              {staffHeader}
              <div className="flex-1 min-h-0 px-1">
                <SplitScreen
                  id="worker-info"
                  leftWidth="18%"
                  rightWidth="82%"
                  className="h-full"
                  leftPanel={
                  <div className="h-full flex flex-col min-h-0">
                      {workerList}
                    </div>
                  }
                  rightPanel={
                    <div className="h-full flex flex-col min-h-0">
                      {heatmap}
                    </div>
                  }
                />
              </div>
            </div>
          </CardContent>
        </Card>
        {chatMounted && (
          <Suspense fallback={null}>
            <ChatPanel open={showChat} onClose={() => setShowChat(false)} />
          </Suspense>
        )}
      </div>

      {/* Optimize FAB */}
      {optimizeButton(true)}

      {/* Toast Notifications */}
      <ToastManager toasts={toasts} onRemoveToast={removeToast} pinned={updateNotice} />

      {/* Debug Info Confirmation Dialog */}
      <Dialog open={showDebugDialog} onOpenChange={setShowDebugDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("shareDebugInfoDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("shareDebugInfoDialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <ul className="list-disc list-inside space-y-1 text-sm text-gray-700 px-2">
            <li>{t("shareDebugInfoRisk1")}</li>
            <li>{t("shareDebugInfoRisk2")}</li>
            <li>{t("shareDebugInfoRisk3")}</li>
            <li>{t("shareDebugInfoRisk4")}</li>
          </ul>
          <p className="text-xs text-gray-500 px-2">
            {t("shareDebugInfoNote")}
          </p>
          <DialogFooter className="sm:space-x-0 gap-6 mt-4">
            <Button variant="outline" className="px-8" onClick={() => setShowDebugDialog(false)}>
              {t("shareDebugInfoCancel")}
            </Button>
            <Button
              className="px-8"
              variant="destructive"
              onClick={() => {
                setSetting("shareDebugInfo", true);
                setShareDebugInfo(true);
                if (user?.email) {
                  enableDebugMode(user.email, user.email);
                }
                setShowDebugDialog(false);
              }}
            >
              {t("shareDebugInfoEnable")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ContextMenuRoot
        handlers={{
          onCopyName: (kind, targetId) => {
            const text =
              kind === "posts"
                ? activeRoster.posts?.find((p) => p.id === targetId)?.value ?? ""
                : recoilState.userShiftData?.find((u) => u.user.id === targetId)?.user.name ?? "";
            if (text && navigator.clipboard) {
              void navigator.clipboard.writeText(text);
            }
          },
          onDelete: (kind, targetId) => {
            if (kind === "posts") setPendingDeletePostId(targetId);
            else setPendingDeleteStaffId(targetId);
          },
        }}
      />
      </div>
    </TooltipProvider>
  );
}
