import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/elements/button";
import { getLocalLoadState, subscribeLocalLoadState } from "../lib/localLoadState";

/**
 * Blocks the app when the saved roster was written by a newer build ("newer") or its
 * schemaVersion cannot be read ("malformed"). Refresh reloads the page; the app-update worker is a later change.
 */
export function NewerDataScreen() {
  const { t } = useTranslation();
  const loadState = useSyncExternalStore(subscribeLocalLoadState, getLocalLoadState);
  if (loadState !== "newer" && loadState !== "malformed") return null;
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-background p-6"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="newer-data-title"
    >
      <div className="max-w-md space-y-4 text-center">
        <p id="newer-data-title" className="text-base font-medium">
          {loadState === "malformed" ? t("savedDataUnreadable") : t("newerDataBlocked")}
        </p>
        <Button type="button" className="px-8" onClick={() => window.location.reload()}>
          {t("newerDataRefresh")}
        </Button>
      </div>
    </div>
  );
}
