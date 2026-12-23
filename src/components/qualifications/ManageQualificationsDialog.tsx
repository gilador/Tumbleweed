import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilState } from "recoil";
import { Button } from "@/components/elements/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/elements/dialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useBackToClose } from "../../hooks/useBackToClose";
import { useIsMobile } from "../../hooks/useIsMobile";
import { manageQualificationsOpenState } from "../../hooks/useManageQualificationsDialog";
import { QualificationsContent, useQualificationPages } from "./QualificationsContent";
import { QualificationsInfo } from "./QualificationsInfo";

/**
 * The top edge stays put and the dialog grows downwards, so going between the list and a page (or
 * filtering) does not move the header. It opens with a short slide from there. A long list scrolls
 * inside; the dialog itself scrolls only in a window too short for the rest.
 */
const FRAME =
  "top-[10dvh] flex max-h-[80dvh] translate-y-0 flex-col overflow-y-auto focus:outline-none " +
  "data-[state=open]:!slide-in-from-top-2 data-[state=closed]:!slide-out-to-top-2 " +
  "[@media(max-height:500px)]:top-2 [@media(max-height:500px)]:max-h-[calc(100dvh-1rem)]";

/** Shows the dialog when useManageQualificationsDialog().open() was called and the pane could not take it. Mounted once, in App.tsx. */
export function ManageQualificationsDialogHost() {
  const [open, setOpen] = useRecoilState(manageQualificationsOpenState);
  return <ManageQualificationsDialog open={open} onOpenChange={setOpen} />;
}

/**
 * "ניהול הסמכות": the team's list, with where each one is used, and a field to add to it. A row opens
 * that qualification's page in place of the list (QualificationsContent, which the pane shares).
 */
export function ManageQualificationsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const pages = useQualificationPages();
  const [wasOpen, setWasOpen] = useState(open);

  // Each opening starts on the list. Not reset on closing: the page would turn while it fades out.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) pages.reset();
  }

  // The phone's back button: from a page to the list, from the list out of the dialog (not of the app).
  useBackToClose(open, () => onOpenChange(false), isMobile);
  useBackToClose(open && !!pages.current, pages.backToList, isMobile);

  // The first row takes the focus, not what is above it; with no rows, the field. On a phone with no
  // rows, neither does, so the keyboard stays down.
  const focusOnOpen = (e: Event) => {
    const content = e.currentTarget as HTMLElement;
    const target = content.querySelector<HTMLElement>("ul button") ?? (isMobile ? content : content.querySelector<HTMLElement>("input"));
    if (!target) return;
    e.preventDefault();
    target.focus();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="manage-qualifications"
        className={FRAME}
        onOpenAutoFocus={focusOnOpen}
        onEscapeKeyDown={(e) => {
          // Esc leaves the page's action, then the page, then the dialog
          if (pages.escape()) e.preventDefault();
        }}
      >
        <QualificationsContent
          pages={pages}
          header={
            <DialogHeader className="flex-none">
              {/* clear of the close button, on both sides where the title is centred (phone) */}
              <div className="flex items-center justify-center gap-1 px-6 sm:justify-start sm:px-0">
                <DialogTitle>{t("manageQualifications")}</DialogTitle>
                {/* the dialog is mounted outside the app's providers */}
                <TooltipProvider delayDuration={0}>
                  <QualificationsInfo />
                </TooltipProvider>
              </div>
              <DialogDescription>{t("manageQualificationsHint")}</DialogDescription>
            </DialogHeader>
          }
          footer={
            <div className="flex flex-none justify-start">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                {t("qualificationsClose")}
              </Button>
            </div>
          }
        />
      </DialogContent>
    </Dialog>
  );
}
