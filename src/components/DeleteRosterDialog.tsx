import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RosterState } from "../models";
import { stopLiveLink } from "@/lib/liveShareDrive";
import { getLiveLink } from "@/service/liveShare/liveLinkStore";
import { Button } from "@/components/elements/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";

interface DeleteRosterDialogProps {
  /** The roster to delete; null while the dialog is closed. */
  roster: RosterState | null;
  onClose: () => void;
  onDelete: (rosterId: string) => void;
}

/** Asks before a roster is deleted, and stops its live link first when it has one. */
export function DeleteRosterDialog({ roster, onClose, onDelete }: DeleteRosterDialogProps) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<"ask" | "stopping" | "stopFailed">("ask");
  // Counts closings, so a stop that ends after the dialog was closed (the phone's back button) does nothing.
  const closings = useRef(0);
  const rosterId = roster?.id;
  const hasLiveLink = !!rosterId && getLiveLink(rosterId) !== null;
  const stopping = phase === "stopping";

  useEffect(() => {
    setPhase("ask");
    return () => {
      closings.current++;
    };
  }, [rosterId]);

  const deleteRoster = () => {
    if (rosterId) onDelete(rosterId);
    onClose();
  };

  const stopThenDelete = async (id: string) => {
    const opened = closings.current;
    setPhase("stopping");
    try {
      await stopLiveLink(id);
    } catch {
      if (closings.current === opened) setPhase("stopFailed");
      return;
    }
    if (closings.current === opened) deleteRoster();
  };

  const handleDelete = () => {
    if (rosterId && hasLiveLink && phase !== "stopFailed") void stopThenDelete(rosterId);
    else deleteRoster();
  };

  return (
    <Dialog open={roster !== null} onOpenChange={(open) => !open && !stopping && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("deleteRosterTitle", { name: roster?.name || t("roster") })}</DialogTitle>
          <DialogDescription>{t("deleteRosterDescription")}</DialogDescription>
          {hasLiveLink && phase !== "stopFailed" && (
            <p className="text-sm text-muted-foreground">{t("deleteRosterLiveLinkNote")}</p>
          )}
        </DialogHeader>
        {phase === "stopFailed" && (
          <p role="alert" className="text-xs text-destructive">
            {t("deleteRosterLiveLinkFailed")}
          </p>
        )}
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={onClose} disabled={stopping} size="sm">
            {t("cancel")}
          </Button>
          <Button
            variant="destructive"
            data-testid="roster-delete-confirm"
            onClick={handleDelete}
            disabled={stopping}
            size="sm"
          >
            {phase === "stopFailed" ? t("deleteRosterAnyway") : t("deleteRosterConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
