import { useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { applyUpdate, isUpdateReady, subscribeUpdateReady } from "../lib/appUpdate";

/** Quiet notice. Refresh applies the waiting update; leaving it alone does not reload. */
export function AppUpdateNotice({ testId = "app-update-notice" }: { testId?: string }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      data-testid={testId}
      className="pointer-events-auto bg-background text-foreground border border-border rounded-full ps-3 pe-3 py-2 shadow-lg flex items-center gap-2 w-fit max-w-[min(500px,calc(100vw-2rem))]"
    >
      <span className="flex-1 text-sm font-medium">{t("appUpdateReady")}</span>
      <button
        type="button"
        className="flex-shrink-0 underline font-semibold text-sm hover:opacity-80 transition-opacity min-h-[44px] min-w-[44px] px-2"
        onClick={() => {
          void applyUpdate().catch(() => undefined);
        }}
      >
        {t("appUpdateRefresh")}
      </button>
    </div>
  );
}

/** For the toast stack. Null until an update (or a missing chunk) is waiting. */
export function useAppUpdateNotice(): ReactNode {
  const ready = useSyncExternalStore(subscribeUpdateReady, isUpdateReady, isUpdateReady);
  if (!ready) return null;
  return <AppUpdateNotice />;
}
