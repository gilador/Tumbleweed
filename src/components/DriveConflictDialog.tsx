import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";
import { Button } from "@/components/elements/button";
import type { DriveConflict } from "../hooks/useDrivePersistence";
import { conflictDetailLines, conflictNames, conflictTexts, type Translate } from "./driveConflictTexts";

export { conflictTexts } from "./driveConflictTexts";

interface DriveConflictDialogProps {
  conflicts: DriveConflict[];
  onResolve: (conflict: DriveConflict, choice: "drive" | "local") => void;
}

/** One question at a time: what is in conflict, why, and what each choice keeps or replaces (driveConflictTexts.ts). */
export function DriveConflictDialog({ conflicts, onResolve }: DriveConflictDialogProps) {
  const { t } = useTranslation();
  const conflict = conflicts[0];
  if (!conflict) return null;
  const tr = t as unknown as Translate;
  const { titleKey, descKey, driveKey, localKey } = conflictTexts(conflict);
  const name = conflict.name?.trim() || t("driveConflictUnnamedRoster");
  const names = conflictNames(conflict, tr);
  const details = conflictDetailLines(conflict, tr);

  return (
    <Dialog open={true} onOpenChange={() => {}}>
      <DialogContent
        className="sm:max-w-md"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {t(titleKey, { name })}
          </DialogTitle>
          <DialogDescription>
            {t(descKey, { names })}
          </DialogDescription>
        </DialogHeader>
        {details.length > 0 && (
          <ul className="text-sm text-muted-foreground space-y-1 list-disc ps-5">
            {details.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button
            variant="default"
            className="px-8"
            onClick={() => onResolve(conflict, "drive")}
          >
            {t(driveKey)}
          </Button>
          <Button
            variant="outline"
            className="px-8"
            onClick={() => onResolve(conflict, "local")}
          >
            {t(localKey)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
