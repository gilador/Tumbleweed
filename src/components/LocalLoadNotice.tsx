import { useState, useSyncExternalStore } from "react";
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
import { getLocalLoadState, getUnreadableBackup, subscribeLocalLoadState } from "../lib/localLoadState";
import { localLoadNoticeKeys } from "./localLoadNoticeKeys";

/** Said once per session when the saved roster could not be opened (lib/localLoadState). */
export function LocalLoadNotice() {
  const { t } = useTranslation();
  const loadState = useSyncExternalStore(subscribeLocalLoadState, getLocalLoadState);
  const backup = useSyncExternalStore(subscribeLocalLoadState, getUnreadableBackup);
  const [dismissed, setDismissed] = useState(false);
  const keys = localLoadNoticeKeys(loadState, backup);
  if (!keys || dismissed) return null;
  return (
    <Dialog open={true} onOpenChange={(open) => !open && setDismissed(true)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(keys.titleKey)}</DialogTitle>
          <DialogDescription>{t(keys.descKey)}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button className="px-8" onClick={() => setDismissed(true)}>
            {t("localLoadFailedOk")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
