import { useState, useMemo, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import {
  IconShare,
  IconDownload,
  IconPrinter,
  IconBrandWhatsapp,
} from "@tabler/icons-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/elements/dialog";
import { Checkbox } from "@/components/elements/checkbox";
import { shiftState } from "@/stores/shiftStore";
import { generateRosterPdf, getRosterPdfFilename } from "@/service/pdf/generateRosterPdf";
import { generateStaffPdf } from "@/service/pdf/generateStaffPdf";
import type { RosterState, UserShiftData } from "@/models";
import { trackEvent } from "@/lib/analytics";
import { openDemoMessage } from "@/lib/demoActions";
import { isDemo } from "@/lib/demoMode";
import { buildScheduleShareText } from "@/lib/shareSummary";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useBackToClose } from "@/hooks/useBackToClose";
import { isGoogleAuthAvailable } from "@/lib/auth";
import { LiveLinkSection } from "@/components/LiveLinkSection";
import { WhatsAppShareStep } from "@/components/WhatsAppShareStep";
import { buildWhatsAppUrl } from "@/lib/whatsAppShare";

type ViewMode = "full" | "staff";

interface SharePopupProps {
  disabled?: boolean;
}

const isMobile =
  typeof window !== "undefined" &&
  /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

/**
 * Whether the WhatsApp "Text" option shares the PDF files through the system share sheet (phones
 * with the Web Share API) instead of opening wa.me with text. The handler and the option's label
 * both use this, so they cannot disagree.
 */
export function sharesFilesOnThisDevice(): boolean {
  return isMobile && typeof navigator.share === "function";
}

function getAssignedStaffIds(
  rosters: RosterState[],
  userShiftData: UserShiftData[]
): { id: string; name: string }[] {
  const assignedIds = new Set<string>();
  for (const roster of rosters) {
    if (!roster.assignments) continue;
    for (const postAssignments of roster.assignments) {
      for (const userId of postAssignments) {
        if (userId) assignedIds.add(userId);
      }
    }
  }
  return userShiftData
    .filter((u) => assignedIds.has(u.user.id))
    .map((u) => ({ id: u.user.id, name: u.user.name }));
}

function hasAnyAssignments(rosters: RosterState[]): boolean {
  return rosters.some((r) =>
    r.assignments?.some((post) => post.some((u) => u !== null))
  );
}

export function SharePopup({ disabled }: SharePopupProps) {
  const { t, i18n } = useTranslation();
  const state = useRecoilValue(shiftState);
  const allRosters = state.rosters;
  const activeRosterId = state.activeRosterId;
  const userShiftData = state.userShiftData || [];
  const locale = i18n.language === "he" ? "he-IL" : "en-US";

  const [open, setOpen] = useState(false);
  const [selectedRosterIds, setSelectedRosterIds] = useState<Set<string>>(
    new Set([activeRosterId])
  );
  const [viewMode, setViewMode] = useState<ViewMode>("full");
  const [selectedStaffId, setSelectedStaffId] = useState<string>("");
  // Second step of the WhatsApp option (Link or Text), shown in place of the share options.
  const [whatsAppStep, setWhatsAppStep] = useState(false);
  const whatsAppRowRef = useRef<HTMLButtonElement>(null);
  const returnFocusToWhatsApp = useRef(false);
  // Phone shell: the back button closes the dialog instead of leaving the app.
  const inPhoneShell = useIsMobile();
  useBackToClose(open, () => setOpen(false), inPhoneShell);

  // Reset state when dialog opens
  const handleOpenChange = (nextOpen: boolean) => {
    if (isDemo) {
      openDemoMessage("share");
      return;
    }
    if (nextOpen) {
      setSelectedRosterIds(new Set([activeRosterId]));
      setViewMode("full");
      setSelectedStaffId("");
      setWhatsAppStep(false);
    }
    setOpen(nextOpen);
  };

  const selectedRosters = useMemo(
    () => allRosters.filter((r) => selectedRosterIds.has(r.id)),
    [allRosters, selectedRosterIds]
  );

  const assignedStaff = useMemo(
    () => getAssignedStaffIds(selectedRosters, userShiftData),
    [selectedRosters, userShiftData]
  );

  // Auto-select first staff when switching to staff mode
  const effectiveStaffId =
    viewMode === "staff" && assignedStaff.length > 0
      ? assignedStaff.find((s) => s.id === selectedStaffId)?.id ||
        assignedStaff[0].id
      : "";

  const canExport = hasAnyAssignments(selectedRosters);

  const toggleRoster = (rosterId: string) => {
    setSelectedRosterIds((prev) => {
      const next = new Set(prev);
      if (next.has(rosterId)) {
        if (next.size > 1) next.delete(rosterId);
      } else {
        next.add(rosterId);
      }
      return next;
    });
  };

  // --- PDF generation ---

  async function generatePdfs(): Promise<{ filename: string; blob: Blob }[]> {
    if (viewMode === "staff" && effectiveStaffId) {
      const staff = assignedStaff.find((s) => s.id === effectiveStaffId);
      if (!staff) return [];
      const blob = await generateStaffPdf({
        staffName: staff.name,
        staffId: staff.id,
        rosters: selectedRosters,
        userShiftData,
        locale,
      });
      return [{ filename: `${staff.name}.pdf`, blob }];
    }

    // Full roster mode — one PDF per selected roster
    const results = await Promise.all(
      selectedRosters.map(async (roster) => {
        const blob = await generateRosterPdf({ roster, userShiftData, locale });
        return { filename: getRosterPdfFilename(roster), blob };
      })
    );
    return results;
  }

  // --- Actions ---

  const handleDownload = async () => {
    const pdfs = await generatePdfs();
    trackEvent("pdf-downloaded", { type: viewMode === "staff" ? "staff" : "roster", rosterCount: selectedRosters.length });
    for (const { filename, blob } of pdfs) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 0);
    }
    setOpen(false);
  };

  const handlePrint = async () => {
    const pdfs = await generatePdfs();
    if (pdfs.length === 0) return;
    // Open the first PDF in a new window for printing
    const blob = pdfs[0].blob;
    const url = URL.createObjectURL(blob);
    const printWindow = window.open(url);
    if (printWindow) {
      printWindow.addEventListener("load", () => {
        printWindow.print();
      });
    }
    setOpen(false);
  };

  // The WhatsApp row opens a second step (Link or Text) when the build has Google sign-in, since
  // the link lives in the user's Drive. Without it, Text is the only option, so it runs directly.
  const handleWhatsApp = () => {
    if (isGoogleAuthAvailable) setWhatsAppStep(true);
    else void handleWhatsAppText();
  };

  const closeWhatsAppStep = () => {
    setWhatsAppStep(false);
    returnFocusToWhatsApp.current = true;
  };

  useEffect(() => {
    if (!whatsAppStep && returnFocusToWhatsApp.current) {
      returnFocusToWhatsApp.current = false;
      whatsAppRowRef.current?.focus();
    }
  }, [whatsAppStep]);

  // The original WhatsApp share ("Text" in the WhatsApp step).
  const handleWhatsAppText = async () => {
    // Desktop branch: window.open must run synchronously on the same tick as
    // the click (Safari popup blocker). The unit test in
    // sharePopupWhatsAppDesktop.test.ts splits this body on the marker below
    // to enforce that contract — keep it.
    if (!sharesFilesOnThisDevice()) {
      const summary = buildScheduleShareText(selectedRosters, userShiftData, locale);
      const text = summary || t("shareSchedule");
      window.open(buildWhatsAppUrl(text), "_blank");
      trackEvent("whatsapp-shared", { type: viewMode === "staff" ? "staff" : "roster" });
      setOpen(false);
      return;
    }

    // Mobile path (unchanged): native share with the PDF file attached
    trackEvent("whatsapp-shared", { type: viewMode === "staff" ? "staff" : "roster" });
    const pdfs = await generatePdfs();
    if (pdfs.length === 0) return;
    try {
      const files = pdfs.map(
        ({ filename, blob }) => new File([blob], filename, { type: "application/pdf" })
      );
      await navigator.share({ files });
      setOpen(false);
    } catch {
      // User cancelled or share failed — fall back to download
      await handleDownload();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <button
          disabled={disabled && !isDemo}
          className="h-8 w-8 rounded-control hover:bg-accent flex items-center justify-center disabled:opacity-30 disabled:pointer-events-none"
          title={t("shareSchedule")}
        >
          <IconShare size={16} className="text-muted-foreground" />
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("shareSchedule")}</DialogTitle>
        </DialogHeader>

        {whatsAppStep ? (
          <WhatsAppShareStep
            roster={selectedRosters[0]}
            userShiftData={userShiftData}
            locale={locale}
            showRosterName={allRosters.length > 1}
            nativeShare={sharesFilesOnThisDevice()}
            textSharesFiles={sharesFilesOnThisDevice()}
            onBack={closeWhatsAppStep}
            onText={() => void handleWhatsAppText()}
            onDone={() => setOpen(false)}
          />
        ) : (
        <div className="space-y-4">
          {/* Roster selector (only show if multiple rosters) */}
          {allRosters.length > 1 && (
            <div data-testid="share-rosters" className="space-y-2">
              <label className="text-sm font-medium">{t("rosters")}</label>
              <div className="space-y-1.5">
                {allRosters.map((roster) => (
                  <label
                    key={roster.id}
                    className="flex items-center gap-2 cursor-pointer"
                  >
                    <Checkbox
                      checked={selectedRosterIds.has(roster.id)}
                      onCheckedChange={() => toggleRoster(roster.id)}
                    />
                    <span className="text-sm">
                      {roster.name || t("roster")}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* View mode toggle */}
          <div data-testid="share-view-mode" className="flex rounded-control border border-border overflow-hidden">
            <button
              onClick={() => setViewMode("full")}
              className={`flex-1 px-3 py-2 text-sm font-medium transition-colors ${
                viewMode === "full"
                  ? "bg-primary text-primary-foreground"
                  : "hover:bg-accent"
              }`}
            >
              {t("fullRoster")}
            </button>
            <button
              onClick={() => setViewMode("staff")}
              className={`flex-1 px-3 py-2 text-sm font-medium transition-colors ${
                viewMode === "staff"
                  ? "bg-primary text-primary-foreground"
                  : "hover:bg-accent"
              }`}
            >
              {t("staffMember")}
            </button>
          </div>

          {/* Staff selector */}
          {viewMode === "staff" && (
            <div data-testid="share-staff" className="rounded-md border border-border bg-background max-h-[160px] overflow-y-auto">
              {assignedStaff.length === 0 ? (
                <div className="px-3 py-2 text-sm text-muted-foreground">
                  {t("noAssignmentsToShare")}
                </div>
              ) : (
                assignedStaff.map((staff) => (
                  <button
                    key={staff.id}
                    onClick={() => setSelectedStaffId(staff.id)}
                    className={`w-full px-3 py-2 text-sm text-start transition-colors ${
                      effectiveStaffId === staff.id
                        ? "bg-primary/10 font-medium"
                        : "hover:bg-accent"
                    }`}
                  >
                    {staff.name}
                  </button>
                ))
              )}
            </div>
          )}

          {/* Actions */}
          <div data-testid="share-actions" className="space-y-1">
            {/* Live link: shown whenever the build has Google sign-in, signed in or not (the
                section itself asks to sign in). It is for ONE roster: the first selected one,
                named in the section when there are several rosters. */}
            {isGoogleAuthAvailable && (
              <LiveLinkSection
                roster={selectedRosters[0]}
                userShiftData={userShiftData}
                locale={locale}
                showRosterName={allRosters.length > 1}
              />
            )}
            <button
              onClick={handleDownload}
              disabled={!canExport}
              className="flex items-center gap-3 w-full px-3 py-2.5 text-sm rounded-control hover:bg-accent disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <IconDownload size={18} />
              <span>{t("downloadPdf")}</span>
            </button>
            <button
              onClick={handlePrint}
              disabled={!canExport}
              className="flex items-center gap-3 w-full px-3 py-2.5 text-sm rounded-control hover:bg-accent disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <IconPrinter size={18} />
              <span>{t("print")}</span>
            </button>
            <button
              ref={whatsAppRowRef}
              onClick={handleWhatsApp}
              disabled={!canExport}
              className="flex items-center gap-3 w-full px-3 py-2.5 text-sm rounded-control hover:bg-accent disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <IconBrandWhatsapp size={18} />
              <span>{t("whatsapp")}</span>
            </button>
          </div>
        </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
