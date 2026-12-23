import { IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";
import { Button } from "@/components/elements/button";
import {
  useMultiSelect,
  MultiSelectKind,
  cancelMultiSelectAction,
} from "../stores/selectionStore";
import { trackEvent } from "../lib/analytics";
import { useIsMobile } from "../hooks/useIsMobile";
import { useBackToClose } from "../hooks/useBackToClose";
import { PersonQualificationsPopover } from "./qualifications/PersonQualificationsPopover";

interface BulkSelectionBarProps {
  kind: MultiSelectKind;
  total: number;
  allIds: string[];
  onBulkDelete: (ids: string[]) => void;
  inline?: boolean;
  onExitComplete?: () => void;
  /**
   * Quiet one-line bar of text actions: count, All, Delete, then an icon-only cancel.
   */
  compact?: boolean;
  /**
   * compact only: the line sits at the bottom of a box. Opacity-only animations (nothing
   * moves vertically) and the buttons ignore clicks for the first 400ms after it appears.
   */
  footer?: boolean;
}

const FOOTER_CLICK_GUARD_MS = 400;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function BulkSelectionBar({
  kind,
  total,
  allIds,
  onBulkDelete,
  inline = false,
  onExitComplete,
  compact = false,
  footer = false,
}: BulkSelectionBarProps) {
  const { t } = useTranslation();
  const {
    multiSelected,
    multiSelectKind,
    enterMulti,
    exitMulti,
    setSelectedStaffId,
  } = useMultiSelect();
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  // Phone shell: the back button closes the delete confirmation instead of leaving the app.
  const inPhoneShell = useIsMobile();
  useBackToClose(isDeleteDialogOpen, () => setIsDeleteDialogOpen(false), inPhoneShell);
  const [isQualificationsOpen, setIsQualificationsOpen] = useState(false);
  const qualificationsRef = useRef<HTMLButtonElement>(null);

  const inThisMulti = multiSelectKind === kind && multiSelected !== null;
  const checkedIds: string[] = inThisMulti ? Array.from(multiSelected) : [];
  const allChecked = total > 0 && checkedIds.length >= total;

  const [isVisible, setIsVisible] = useState(inThisMulti);
  const lastLiveStateRef = useRef({ count: checkedIds.length, allChecked });

  useEffect(() => {
    if (inThisMulti) {
      setIsVisible(true);
      lastLiveStateRef.current = { count: checkedIds.length, allChecked };
    }
  }, [inThisMulti, checkedIds.length, allChecked]);

  const isFooter = footer && compact;
  const [clickGuard, setClickGuard] = useState(isFooter && isVisible);
  useEffect(() => {
    if (!isFooter || !isVisible) {
      setClickGuard(false);
      return;
    }
    setClickGuard(true);
    const timer = setTimeout(() => setClickGuard(false), FOOTER_CLICK_GUARD_MS);
    return () => clearTimeout(timer);
  }, [isFooter, isVisible]);

  // Reduced motion: no animationend will fire, so unmount right away.
  const exitingNow = !inThisMulti;
  useEffect(() => {
    if (isFooter && isVisible && exitingNow && prefersReducedMotion()) {
      setIsVisible(false);
      onExitComplete?.();
    }
  }, [isFooter, isVisible, exitingNow, onExitComplete]);

  if (!isVisible) return null;

  const isExiting = !inThisMulti;
  const displayCount = isExiting ? lastLiveStateRef.current.count : checkedIds.length;
  const displayAllChecked = isExiting ? lastLiveStateRef.current.allChecked : allChecked;

  // Both "deselect all" and "Cancel" exit the multi-select bar. Per CEO
  // directive (round 5), exiting the staff variant must also clear the
  // viewing-selection so the availability panel returns to empty/default
  // — otherwise the previously selected staff member's availability stays
  // rendered after the bar disappears.
  const performCancel = (via: "deselect-all" | "cancel") => {
    trackEvent("multi-select-cancel", { kind, via });
    const action = cancelMultiSelectAction(kind);
    if (action.clearStaffSelection) setSelectedStaffId(null);
    if (action.exit) exitMulti();
  };

  const handleSelectAll = () => {
    if (allChecked) {
      performCancel("deselect-all");
    } else {
      trackEvent("multi-select-start", { kind, entry: "select-all" });
      enterMulti(allIds, kind);
    }
  };

  const handleCancel = () => {
    performCancel("cancel");
  };

  const handleConfirmDelete = () => {
    if (kind === "posts") {
      trackEvent("post-delete-bulk", { count: checkedIds.length });
    } else {
      trackEvent("user-delete-bulk", { count: checkedIds.length });
    }
    onBulkDelete(checkedIds);
    setIsDeleteDialogOpen(false);
  };

  const confirmTitle =
    kind === "staff"
      ? t("deleteStaffConfirm", { count: checkedIds.length })
      : t("deletePostsConfirm", { count: checkedIds.length });

  const animationCls = isExiting ? "animate-slide-up pointer-events-none" : "animate-slide-down";
  const rootClass = inline
    ? `flex items-center gap-1.5 text-foreground rounded-md h-[26px] px-2 ${animationCls}`
    : `flex items-center gap-2 text-foreground rounded-[10px] px-3 py-2 ${animationCls}`;

  const countPillClass = inline
    ? "bg-foreground/10 px-2 py-0 rounded-full text-[11px] font-semibold tabular-nums leading-[18px]"
    : "bg-foreground/10 px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums";

  const labelClass = inline
    ? "text-[11px] opacity-85"
    : "text-xs opacity-85";

  const actionButtonClass = inline
    ? "bg-foreground/10 hover:bg-foreground/20 text-foreground h-[20px] px-3 rounded-control text-[11px] font-medium inline-flex items-center gap-1"
    : "bg-foreground/10 hover:bg-foreground/20 text-foreground px-3 py-1.5 rounded-control text-xs font-medium inline-flex items-center gap-1.5";

  const deleteButtonClass = inline
    ? "bg-destructive hover:brightness-110 text-destructive-foreground h-[20px] px-3 rounded-control text-[11px] font-semibold inline-flex items-center disabled:opacity-50"
    : "bg-destructive hover:brightness-110 text-destructive-foreground px-3 py-1.5 rounded-control text-xs font-semibold inline-flex items-center disabled:opacity-50";

  const iconSize = inline ? 12 : 13;

  const onAnimationEnd = () => {
    if (isExiting) {
      setIsVisible(false);
      onExitComplete?.();
    }
  };

  return (
    <>
      {compact ? (
        <div
          className={`flex items-start gap-0.5 min-h-6 min-w-0 text-xs ${
            isFooter
              ? `motion-reduce:animate-none ${isExiting ? "animate-fade-out pointer-events-none" : "animate-fade-in"}${clickGuard ? " pointer-events-none" : ""}`
              : animationCls
          }`}
          role="region"
          aria-label={t("nSelected", { count: displayCount })}
          data-testid="bulk-text-line"
          onAnimationEnd={onAnimationEnd}
        >
          {/* the staff bar has one more action: in a narrow staff box its actions take a second line */}
          <div className={`flex min-h-6 min-w-0 flex-1 items-center ${kind === "staff" ? "flex-wrap" : "gap-0.5"}`}>
          <span className="font-medium text-foreground whitespace-nowrap tabular-nums">{t("nSelected", { count: displayCount })}</span>
          {!displayAllChecked && (
            <button type="button" onClick={handleSelectAll} data-testid="bulk-select-all"
              className="h-6 px-1.5 rounded-control text-muted-foreground hover:text-foreground hover:bg-accent whitespace-nowrap">
              {t("selectAllShort")}
            </button>
          )}
          {/* compact only: the phone's bar is the other form, and this popover is the desktop one */}
          {kind === "staff" && (
            <button type="button" ref={qualificationsRef} onClick={() => setIsQualificationsOpen(!isQualificationsOpen)}
              aria-haspopup="dialog" aria-expanded={isQualificationsOpen} data-testid="bulk-qualifications"
              className="h-6 px-1 rounded-control text-muted-foreground hover:text-foreground hover:bg-accent whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {t("contextMenu.qualifications")}
            </button>
          )}
          <button type="button" onClick={() => setIsDeleteDialogOpen(true)} disabled={displayCount === 0}
            aria-label={t("deleteCount", { count: displayCount })} data-testid="bulk-delete"
            className="h-6 px-1.5 rounded-control font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-50 whitespace-nowrap">
            {t("delete")}
          </button>
          </div>
          <button type="button" onClick={handleCancel} aria-label={t("cancelSelection")} title={t("cancel")}
            className="h-6 w-6 flex-none inline-flex items-center justify-center rounded-control text-muted-foreground hover:text-foreground hover:bg-accent">
            <IconX size={14} />
          </button>
        </div>
      ) : (
      <div
        className={rootClass}
        role="region"
        aria-label={t("nSelected", { count: displayCount })}
        onAnimationEnd={onAnimationEnd}
      >
        <span className={countPillClass}>
          {displayCount}
        </span>
        <span className={`${labelClass} flex-none whitespace-nowrap`}>{t("nSelected", { count: displayCount })}</span>
        <span className="flex-1" />
        {/* One line always: the long select-all label truncates; delete and cancel never wrap. */}
        <button
          type="button"
          onClick={handleSelectAll}
          className={`${actionButtonClass} min-w-0`}
        >
          <span className="truncate">
            {displayAllChecked
              ? kind === "staff"
                ? t("deselectAllUsers")
                : t("deselectAllPosts")
              : t("selectAll")}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setIsDeleteDialogOpen(true)}
          disabled={displayCount === 0}
          className={`${deleteButtonClass} flex-none whitespace-nowrap`}
        >
          {t("deleteCount", { count: displayCount })}
        </button>
        <button
          type="button"
          onClick={handleCancel}
          aria-label={t("cancelSelection")}
          className={`${actionButtonClass} flex-none whitespace-nowrap`}
        >
          <IconX size={iconSize} />
          {t("cancel")}
        </button>
      </div>
      )}
      {isQualificationsOpen && checkedIds.length > 0 && (
        <PersonQualificationsPopover
          userIds={checkedIds}
          anchorRef={qualificationsRef}
          onClose={() => setIsQualificationsOpen(false)}
        />
      )}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmTitle}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <p className="text-muted-foreground">{t("onceDeletedNoUndo")}</p>
            <div className="flex justify-start gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsDeleteDialogOpen(false)}
              >
                {t("no")}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={handleConfirmDelete}
              >
                {t("yesPlease")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
