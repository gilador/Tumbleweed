import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { IconBrandGoogleDrive, IconX } from "@tabler/icons-react";
import type { CloudSyncStatus } from "../App";
import { useAuth, isGoogleAuthAvailable } from "../lib/auth";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";
import { Button } from "@/components/elements/button";

const DRIVE_CONNECT_DISMISSED_KEY = "tumbleweed-drive-connect-dismissed";

type DriveConnectReason = "not-connected" | "token-expired" | "permission-error";

const CONTENT = {
  "not-connected": {
    iconColor: "text-primary",
    short: "drivePromptShort",
    title: "drivePromptTitle",
    desc: "drivePromptDesc",
    cta: "drivePromptConnect",
    showPrivacy: true,
  },
  "token-expired": {
    iconColor: "text-amber-500",
    short: "driveTokenExpiredTitle",
    title: "driveTokenExpiredTitle",
    desc: "driveTokenExpiredDesc",
    cta: "driveTokenExpiredReconnect",
    showPrivacy: false,
  },
  "permission-error": {
    iconColor: "text-red-500",
    short: "drivePermissionTitle",
    title: "drivePermissionTitle",
    desc: "drivePermissionDesc",
    cta: "drivePermissionGrant",
    showPrivacy: false,
  },
} as const;

/**
 * notice: for the toast stack, or null (see usePinnedNotices).
 * pending: the person is not connected and has put the invitation away.
 */
export const DriveNoticeContext = createContext<{ notice: ReactNode; pending: boolean }>({ notice: null, pending: false });

/** The red dot leading to where Drive can still be connected. */
export function DrivePendingDot({ testId, className = "" }: { testId: string; className?: string }) {
  if (!useContext(DriveNoticeContext).pending) return null;
  return (
    <span
      data-testid={testId}
      aria-hidden="true"
      className={`h-2 w-2 flex-none rounded-full ring-2 ring-background bg-red-500 ${className}`}
    />
  );
}

interface DriveConnectProps {
  reason: DriveConnectReason;
  onConnect: () => void;
  onDismiss: () => void;
}

function DriveNotice({ reason, onConnect, onDismiss }: DriveConnectProps) {
  const { t } = useTranslation();
  const { iconColor, short, cta } = CONTENT[reason];
  // on a phone the invitation is one short row: its button says it all. A problem keeps its text
  const brief = reason === "not-connected";
  return (
    <div
      role="status"
      data-testid="drive-notice"
      className={`pointer-events-auto bg-background text-foreground border border-border ${brief ? "rounded-full" : "rounded-2xl lg:rounded-full"} shadow-lg ps-3 pe-1 py-1 flex flex-wrap items-center gap-x-2 w-fit max-w-full lg:w-max lg:max-w-none`}
    >
      <div className="flex items-center gap-2 py-1">
        <IconBrandGoogleDrive size={18} className={`flex-shrink-0 ${iconColor}`} aria-hidden="true" />
        <span className={`text-sm font-medium ${brief ? "hidden lg:inline" : ""}`}>{t(short)}</span>
      </div>
      <div className="flex items-center ms-auto">
        <button
          type="button"
          onClick={onConnect}
          className="underline font-semibold text-sm hover:opacity-80 transition-opacity min-h-[44px] min-w-[44px] px-2 whitespace-nowrap"
        >
          {t(cta)}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("closeToast")}
          className="inline-flex items-center justify-center h-11 w-11 rounded-full hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          <IconX size={16} />
        </button>
      </div>
    </div>
  );
}

function DriveConnectDialog({ reason, onConnect, onDismiss }: DriveConnectProps) {
  const { t } = useTranslation();
  const { iconColor, title, desc, cta, showPrivacy } = CONTENT[reason];
  return (
    <Dialog open={true} onOpenChange={(open) => { if (!open) onDismiss(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex justify-center mb-2">
            <IconBrandGoogleDrive size={36} className={iconColor} />
          </div>
          <DialogTitle className="text-center">{t(title)}</DialogTitle>
          <DialogDescription className="text-center">{t(desc)}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button variant="default" className="px-8" onClick={onConnect}>
            {t(cta)}
          </Button>
          <Button variant="outline" className="px-8" onClick={onDismiss}>
            {t("drivePromptSkip")}
          </Button>
        </DialogFooter>
        {showPrivacy && (
          <p className="text-[10px] text-muted-foreground/60 text-center">
            {t("drivePromptPrivacy")}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Connecting to Drive: a bottom notice when the app brings it up, a dialog when the person asks for it. */
export function useDriveConnect(cloudSyncStatus: CloudSyncStatus) {
  const { isAuthenticated, signInWithGoogle } = useAuth();
  const [dismissed, setDismissed] = useState(() =>
    localStorage.getItem(DRIVE_CONNECT_DISMISSED_KEY) === "true"
  );
  const [asked, setAsked] = useState(false);
  const showDialog = useCallback(() => setAsked(true), []);

  let reason: DriveConnectReason | null = null;
  if (cloudSyncStatus === "token-expired") {
    reason = "token-expired";
  } else if (cloudSyncStatus === "permission-error") {
    reason = "permission-error";
  } else if (!isAuthenticated) {
    reason = "not-connected";
  }

  // once connected, a later problem is the app's to bring up again: the notice, not the dialog
  useEffect(() => {
    if (!reason) setAsked(false);
  }, [reason]);

  if (!isGoogleAuthAvailable || !reason) return { notice: null, dialog: null, pending: false, showDialog };

  const dismissForGood = () => {
    localStorage.setItem(DRIVE_CONNECT_DISMISSED_KEY, "true");
    setDismissed(true);
  };
  const connect = () => {
    signInWithGoogle();
    dismissForGood();
  };
  const closeDialog = () => {
    setDismissed(true);
    setAsked(false);
  };

  return {
    notice: !asked && !dismissed && (
      <DriveNotice
        reason={reason}
        onConnect={connect}
        onDismiss={reason === "not-connected" ? dismissForGood : () => setDismissed(true)}
      />
    ),
    dialog: asked && <DriveConnectDialog reason={reason} onConnect={connect} onDismiss={closeDialog} />,
    pending: reason === "not-connected" && dismissed && !asked,
    showDialog,
  };
}
