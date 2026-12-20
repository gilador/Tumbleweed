import { useTranslation } from "react-i18next";
import { Button } from "@/components/elements/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";
import type { BulkAvailabilityAction } from "./availabilityHeatmapHelpers";

const ACTION_LABEL_KEYS: Record<BulkAvailabilityAction, string> = {
  available: "allAvailable",
  unavailable: "allUnavailable",
  weekdays: "weekdaysOnly",
  weekends: "weekendsOnly",
};

/** Asks before an availability quick action overwrites a custom availability pattern. */
export function BulkAvailabilityConfirmDialog({
  action,
  count,
  onCancel,
  onConfirm,
}: {
  /** The pending action; null = closed. */
  action: BulkAvailabilityAction | null;
  /** How many people the action changes. */
  count: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={action !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("bulkAvailabilityTitle")}</DialogTitle>
          <DialogDescription>
            {t("bulkAvailabilityDescription", {
              action: action ? t(ACTION_LABEL_KEYS[action]) : "",
              count,
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={onCancel} size="sm">
            {t("cancel")}
          </Button>
          <Button
            variant="destructive"
            data-testid="bulk-availability-confirm"
            onClick={onConfirm}
            size="sm"
          >
            {t("bulkAvailabilityConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
