import { useSyncExternalStore } from "react";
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
import { useBackToClose } from "../hooks/useBackToClose";
import { useIsMobile } from "../hooks/useIsMobile";
import { closeDemoMessage, getDemoMessage, subscribeDemoMessage, type DemoBlocked } from "../lib/demoActions";
import { DEMO_LIMITS } from "../lib/demoMode";
import { OpenFullAppLink } from "./DemoBar";

const FIRST_LINE: Record<DemoBlocked, { key: string; max?: number }> = {
  people: { key: "demo.limitPeople", max: DEMO_LIMITS.people },
  posts: { key: "demo.limitPosts", max: DEMO_LIMITS.posts },
  qualifications: { key: "demo.limitQualifications", max: DEMO_LIMITS.qualifications },
  rosters: { key: "demo.limitRosters" },
  "name-length": { key: "demo.limitName", max: DEMO_LIMITS.nameLength },
  share: { key: "demo.share" },
  assistant: { key: "demo.assistant" },
};

/** The one message behind everything the demo does not do: openDemoMessage (lib/demoActions) opens it. Mounted once, in App.tsx. */
export function DemoFullAppDialog() {
  const { t } = useTranslation();
  const { open, what } = useSyncExternalStore(subscribeDemoMessage, getDemoMessage, getDemoMessage);
  useBackToClose(open, closeDemoMessage, useIsMobile());
  if (what === null) return null;
  const { key, max } = FIRST_LINE[what];
  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeDemoMessage()}>
      <DialogContent
        data-testid="demo-message"
        // above the phone's assistant and the popovers, where some of the blocked actions are
        overlayClassName="z-[1010]"
        className="z-[1010] focus:outline-none sm:max-w-md"
        // Not a button: the Enter that saved a too long name would go on to press it
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
        // Esc closes this only, not also what it opened from
        onEscapeKeyDown={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle className="px-6 leading-snug sm:ps-0">{t(key, { max })}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-1.5">
              {what === "assistant" && <p>{t("demo.assistantDownload")}</p>}
              <p>{t("demo.invitation")}</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={closeDemoMessage}>
            {t("demo.keepTrying")}
          </Button>
          <OpenFullAppLink from="message" />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
