import { useContext, useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { IconRefresh, IconBrandGoogleDrive, IconExternalLink } from "@tabler/icons-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { LAST_LOCAL_SAVE_KEY, LAST_CLOUD_SAVE_KEY } from "../lib/localStorageUtils";
import { shiftState } from "../stores/shiftStore";
import { useSyncChecksums } from "../hooks/useSyncChecksums";
import { CloudSyncContext, TriggerSyncContext, ShowDrivePromptContext } from "../App";
import { DriveFileSyncContext, type FileSyncState } from "../lib/driveSyncContext";
import { deriveSync, type DerivedSync } from "../service/driveSync/fileState";
import { useAuth, isGoogleAuthAvailable } from "../lib/auth";
import { useIsMobile } from "../hooks/useIsMobile";

// Keep the type export for backward compat (shiftStore imports it)
export type SyncStatus = "synced" | "out-of-sync" | "syncing" | "idle" | "no-optimised";

function useFormatRelative() {
  const { t } = useTranslation();

  return (iso: string | null): string => {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      const now = new Date();
      const isToday = d.toDateString() === now.toDateString();
      const time = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      if (isToday) return `${t("today")}, ${time}`;
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      if (d.toDateString() === yesterday.toDateString()) return `${t("yesterday")}, ${time}`;
      return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
    } catch {
      return "—";
    }
  };
}

function shortChecksum(full: string | null): string {
  if (!full) return "—";
  return full.substring(0, 7);
}

function SyncTimestamps({
  currentChecksum,
  localChecksum,
  now,
}: {
  currentChecksum: string | null;
  localChecksum: string | null;
  now: string;
}) {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const cloudSyncStatus = useContext(CloudSyncContext);
  const showDrivePrompt = useContext(ShowDrivePromptContext);
  const formatRelative = useFormatRelative();
  const fileSync = useContext(DriveFileSyncContext);

  const localSave = localStorage.getItem(LAST_LOCAL_SAVE_KEY);
  const cloudSave = localStorage.getItem(LAST_CLOUD_SAVE_KEY);

  let cloudDisplay: React.ReactNode;
  if (!isAuthenticated) {
    cloudDisplay = <div>{t("cloudSync")}: <span className="text-muted-foreground/60">{t("notSynced")}</span></div>;
  } else if (cloudSyncStatus === "permission-error") {
    cloudDisplay = <div>{t("cloudSync")}: {(
      <span className="text-red-500">
        {t("permissionError")}
        <button
          onClick={() => showDrivePrompt?.()}
          className="inline-flex items-center ms-1 text-primary hover:text-primary/80"
          title={t("drivePromptConnect")}
        >
          <IconExternalLink size={12} />
        </button>
      </span>
    )}</div>;
  } else {
    // Each roster has its own Drive file, and the staff list its own: the open roster's and the staff list's state.
    cloudDisplay = (
      <>
        <div>{t("cloudSync")}: <span dir="ltr">{formatRelative(cloudSave)}</span></div>
        <div className="ps-2">{t("syncThisRoster")}: {t(FILE_STATE_LABEL[fileSync.activeRoster])}</div>
        <div className="ps-2">{t("syncStaffList")}: {t(FILE_STATE_LABEL[fileSync.team])}</div>
        {/* Drive files the last sync skipped (unreadable, or from a newer app version) */}
        {(fileSync.problems ?? []).map((p) => (
          <div key={p.key} className="ps-2 text-amber-600">
            {t(
              p.kind === "newer-version" ? "syncProblemNewer" : p.kind === "old-app-writing" ? "syncProblemOldApp" : "syncProblemUnreadable",
              { file: p.name?.trim() || p.fileName }
            )}
          </div>
        ))}
      </>
    );
  }

  return (
    <div className="text-xs space-y-0.5">
      <div>{t("lastSync")}</div>
      <div>{t("currentState")}: <span dir="ltr">({shortChecksum(currentChecksum)}) {formatRelative(now)}</span></div>
      <div>{t("localSync")}: <span dir="ltr">({shortChecksum(localChecksum)}) {formatRelative(localSave)}</span></div>
      {cloudDisplay}
    </div>
  );
}

const FILE_STATE_LABEL: Record<FileSyncState, string> = {
  idle: "notSynced",
  syncing: "syncStateSyncing",
  synced: "syncStateSynced",
  pending: "syncStatePending",
  conflict: "syncStateConflict",
  error: "syncStateError",
};

const COLORS = {
  green: "#16a34a",
  yellow: "#eab308",
  red: "#dc2626",
} as const;

function useDerivedSync(savedLocally: boolean | null): { sync: DerivedSync; animating: boolean } {
  const { isAuthenticated } = useAuth();
  const cloudSyncStatus = useContext(CloudSyncContext);
  const fileSync = useContext(DriveFileSyncContext);

  const sync = deriveSync({ savedLocally, isAuthenticated, cloudSyncStatus, fileSync });
  return { sync, animating: sync !== "drive-error" && cloudSyncStatus === "syncing" };
}

function SyncCircleIcon({ size, sync, animating }: {
  size: number;
  sync: DerivedSync;
  animating: boolean;
}) {
  const r = 9;
  const cx = 12;
  const cy = 12;

  const leftColor = sync === "drive-error" ? COLORS.green : sync === "out-of-sync" ? COLORS.yellow : COLORS.green;
  const rightColor = sync === "drive-error" ? COLORS.red : sync === "full" ? COLORS.green : COLORS.yellow;
  const centerIcon: "check" | "question" | "exclamation" =
    sync === "drive-error" ? "exclamation" : sync === "out-of-sync" ? "question" : "check";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g
        className={animating ? "animate-spin" : ""}
        style={{
          transformOrigin: "12px 12px",
          animationDuration: animating ? "1.5s" : undefined,
        }}
      >
        <circle
          cx={cx} cy={cy} r={r}
          stroke={leftColor} strokeWidth="2" fill="none"
          strokeDasharray="2.83 2.83"
          mask="url(#left-mask)"
        />
        <circle
          cx={cx} cy={cy} r={r}
          stroke={rightColor} strokeWidth="2" fill="none"
          strokeDasharray="2.83 2.83"
          mask="url(#right-mask)"
        />
      </g>
      {centerIcon === "check" && (
        <path d="M9 12l2 2l4 -4" stroke={COLORS.green} strokeWidth="2" fill="none" />
      )}
      {centerIcon === "question" && (
        <text x={cx} y={cy + 1} textAnchor="middle" dominantBaseline="middle"
          fill={COLORS.yellow} fontSize="12" fontWeight="bold" fontFamily="sans-serif">?</text>
      )}
      {centerIcon === "exclamation" && (
        <text x={cx} y={cy + 1} textAnchor="middle" dominantBaseline="middle"
          fill={COLORS.red} fontSize="13" fontWeight="bold" fontFamily="sans-serif">!</text>
      )}
      <defs>
        <mask id="left-mask">
          <rect x="0" y="0" width="12" height="24" fill="white" />
        </mask>
        <mask id="right-mask">
          <rect x="12" y="0" width="12" height="24" fill="white" />
        </mask>
      </defs>
    </svg>
  );
}

interface SyncStatusIconProps {
  status?: SyncStatus;
  size?: number;
}

/** While the tooltip or popover is open, the "current" clock ticks. Closed, it stays still. */
function useNowWhileOpen(open: boolean): string {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    if (!open) return;
    setNow(new Date().toISOString());
    const id = setInterval(() => setNow(new Date().toISOString()), 1000);
    return () => clearInterval(id);
  }, [open]);
  return now;
}

export function SyncStatusIcon({ size = 18 }: SyncStatusIconProps) {
  const isMobile = useIsMobile();
  // One result for the icon and the tooltip. A second hook in the tooltip never finished.
  const checksums = useSyncChecksums();
  const { sync, animating } = useDerivedSync(checksums.savedLocally);

  if (isMobile) {
    return <MobileSyncPopover size={size} sync={sync} animating={animating} current={checksums.current} saved={checksums.saved} />;
  }

  return <DesktopSyncIcon size={size} sync={sync} animating={animating} current={checksums.current} saved={checksums.saved} />;
}

function DesktopSyncIcon({ size, sync, animating, current, saved }: {
  size: number;
  sync: DerivedSync;
  animating: boolean;
  current: string | null;
  saved: string | null;
}) {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const cloudSyncStatus = useContext(CloudSyncContext);
  const triggerSync = useContext(TriggerSyncContext);
  const showDrivePrompt = useContext(ShowDrivePromptContext);
  const recoil = useRecoilValue(shiftState);
  const isOptimized = !!recoil.optimizationSignature;
  const [open, setOpen] = useState(false);
  const now = useNowWhileOpen(open);
  // The connect prompt has something to say only in these cases; any other failure is retried.
  const needsConnect =
    isGoogleAuthAvailable && (!isAuthenticated || cloudSyncStatus === "token-expired" || cloudSyncStatus === "permission-error");

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button
          onClick={() => needsConnect ? showDrivePrompt?.() : triggerSync?.()}
          className="cursor-pointer"
          disabled={animating}
          aria-label={t("syncStatus")}
        >
          <SyncCircleIcon size={size} sync={sync} animating={animating} />
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {isOptimized && (
          <p className="text-xs font-medium mb-1">{t("hintOptimized")}</p>
        )}
        <SyncTimestamps currentChecksum={current} localChecksum={saved} now={now} />
        {(needsConnect || sync === "drive-error") && (
          <p className="text-xs text-primary mt-1">{t(needsConnect ? "drivePromptConnect" : "syncNow")}</p>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function MobileSyncPopover({ size, sync, animating, current, saved }: {
  size: number;
  sync: DerivedSync;
  animating: boolean;
  current: string | null;
  saved: string | null;
}) {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const triggerSync = useContext(TriggerSyncContext);
  const showDrivePrompt = useContext(ShowDrivePromptContext);
  const recoil = useRecoilValue(shiftState);
  const isOptimized = !!recoil.optimizationSignature;
  const [open, setOpen] = useState(false);
  const now = useNowWhileOpen(open);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside as any);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside as any);
    };
  }, [open]);

  const handleSync = () => {
    triggerSync?.();
  };

  return (
    <div className="relative" ref={popoverRef}>
      <button onClick={() => setOpen(!open)} aria-label={t("syncStatus")} className="p-1">
        <SyncCircleIcon size={size} sync={sync} animating={animating} />
      </button>
      {open && (
        <div className="absolute end-0 top-full mt-1 z-50 rounded-md border bg-popover px-3 py-2 text-popover-foreground shadow-md whitespace-nowrap space-y-2">
          {isOptimized && (
            <p className="text-xs font-medium">{t("hintOptimized")}</p>
          )}
          <SyncTimestamps currentChecksum={current} localChecksum={saved} now={now} />
          <div className="flex items-center gap-2 text-xs font-medium">
            {(isAuthenticated || !isGoogleAuthAvailable) ? (
              <button
                onClick={handleSync}
                disabled={animating}
                className="flex items-center gap-1.5 px-3 py-1 rounded-control bg-muted hover:bg-accent text-primary disabled:opacity-50 active:scale-95 transition-all"
              >
                <IconRefresh size={14} className={animating ? "animate-spin" : ""} />
                {t("syncNow")}
              </button>
            ) : (
              <button
                onClick={() => { showDrivePrompt?.(); setOpen(false); }}
                className="flex items-center gap-1.5 px-3 py-1 rounded-control bg-muted hover:bg-accent text-primary active:scale-95 transition-all"
              >
                <IconBrandGoogleDrive size={14} />
                {t("drivePromptConnect")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
