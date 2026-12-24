import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import {
  IconArrowLeft,
  IconArrowRight,
  IconAlertTriangle,
  IconBrandWhatsapp,
  IconFileTypePdf,
  IconLink,
  IconLoader2,
  IconMessage,
} from "@tabler/icons-react";
import type { RosterState, UserShiftData } from "@/models";
import { useLiveShare } from "@/hooks/useLiveShare";
import { liveLinkUrl, type LiveShareErrorCode } from "@/lib/liveShareDrive";
import { trackEvent } from "@/lib/analytics";
import {
  buildLinkShareText,
  buildWhatsAppUrl,
  shouldAutoPublish,
  whatsAppLinkEntry,
  whatsAppLinkStep,
  type LinkFlowState,
} from "@/lib/whatsAppShare";

interface WhatsAppShareStepProps {
  /** The roster the link is for (the first selected one, as in the live link section). */
  roster: RosterState | undefined;
  userShiftData: UserShiftData[];
  locale: string;
  showRosterName: boolean;
  /** Phones with the Web Share API share through the system sheet instead of wa.me. */
  nativeShare: boolean;
  /** The second option shares the PDF files, not text (from sharesFilesOnThisDevice in SharePopup). */
  textSharesFiles: boolean;
  /** Back to the share options (the popup returns focus to the WhatsApp row). */
  onBack: () => void;
  /** The original WhatsApp share, unchanged. Called inside the click. */
  onText: () => void;
  /** Close the share popup after sending. */
  onDone: () => void;
}

const PRIMARY_BUTTON =
  "flex items-center justify-center gap-2 w-full min-h-[44px] px-3 text-sm font-medium rounded-control bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-60 disabled:pointer-events-none transition-colors";
const SECONDARY_BUTTON =
  "flex items-center justify-center gap-2 w-full min-h-[44px] px-3 text-sm rounded-control border border-border hover:bg-accent disabled:opacity-60 disabled:pointer-events-none transition-colors";
const OPTION_BUTTON =
  "flex items-start gap-3 w-full min-h-[56px] px-3 py-3 text-start rounded-lg border border-border hover:bg-accent transition-colors";

const ERROR_KEYS: Record<LiveShareErrorCode, string> = {
  DRIVE_TOKEN_EXPIRED: "liveLinkErrorExpired",
  SHEETS_API_DISABLED: "liveLinkErrorDisabled",
  NOT_FOUND: "liveLinkErrorGeneric",
  WRONG_ACCOUNT: "liveLinkErrorWrongAccount",
  FAILED: "liveLinkErrorGeneric",
};

function Spinner() {
  return <IconLoader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />;
}

/**
 * The WhatsApp option's second step inside the share popup: choose Link (the live link) or Text
 * (the original share). Link reuses useLiveShare for sign-in, create and publish, then ends on a
 * real wa.me link so the browser's pop-up blocker never sees an asynchronous window.open.
 */
export function WhatsAppShareStep({
  roster,
  userShiftData,
  locale,
  showRosterName,
  nativeShare,
  textSharesFiles,
  onBack,
  onText,
  onDone,
}: WhatsAppShareStepProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<"choose" | "link">("choose");
  const [focusTarget, setFocusTarget] = useState<"heading" | "linkOption">("heading");
  const [signInFailed, setSignInFailed] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const linkOptionRef = useRef<HTMLButtonElement>(null);
  const triedPublishRef = useRef(false);
  const doneTimer = useRef<ReturnType<typeof setTimeout>>();

  const live = useLiveShare(roster, userShiftData, locale, {
    // Sign-in cancelled or failed: back to the two options (a plain message only on failure).
    onSignInEnded: (outcome) => {
      setSignInFailed(outcome === "failed");
      setFocusTarget("linkOption");
      setMode("choose");
    },
  });

  const flow: LinkFlowState = {
    signedIn: live.signedIn,
    hasRecord: !!live.record,
    hasUnpublishedChanges: live.hasUnpublishedChanges,
    busy: live.busy,
    error: live.error,
  };
  const step = whatsAppLinkStep(flow);
  const url = live.record ? liveLinkUrl(live.record.fileId) : "";
  const message = buildLinkShareText(url, roster?.name, (vars) => t("whatsAppLinkMessage", vars));
  const errorText =
    live.error && live.error !== "DRIVE_TOKEN_EXPIRED"
      ? t(ERROR_KEYS[live.error], { email: live.record?.ownerEmail })
      : null;
  const BackIcon = i18n.dir() === "rtl" ? IconArrowRight : IconArrowLeft;

  // Focus moves into each step (its heading), or back to the Link option when returning to it.
  useEffect(() => {
    if (focusTarget === "linkOption") linkOptionRef.current?.focus();
    else headingRef.current?.focus();
  }, [mode, focusTarget]);

  useEffect(() => () => clearTimeout(doneTimer.current), []);

  // After a sign-in that happened inside this flow, a link that is behind is updated on its own.
  // Only once per visit, so a failure shows its error instead of retrying in a loop.
  useEffect(() => {
    if (mode !== "link") return;
    if (shouldAutoPublish(flow, triedPublishRef.current)) {
      triedPublishRef.current = true;
      void live.run("publish");
    }
  });

  /** Sends the link. Must run inside a click: wa.me in a new tab, or the system share sheet. */
  const sendLink = (immediate: boolean) => {
    trackEvent("whatsapp-link-shared", { immediate });
    if (!nativeShare) {
      window.open(buildWhatsAppUrl(message), "_blank");
      onDone();
      return;
    }
    navigator.share({ text: message }).then(onDone, (err: unknown) => {
      if ((err as { name?: string } | null)?.name === "AbortError") return;
      window.open(buildWhatsAppUrl(message), "_blank");
      onDone();
    });
  };

  const handleChooseLink = () => {
    setSignInFailed(false);
    if (whatsAppLinkEntry(flow) === "openNow") {
      sendLink(true);
      return;
    }
    triedPublishRef.current = false;
    // Already signed in with a link that is behind: choosing Link is the consent to update it.
    if (shouldAutoPublish(flow, false)) {
      triedPublishRef.current = true;
      void live.run("publish");
    }
    setFocusTarget("heading");
    setMode("link");
  };

  const handleBackFromLink = () => {
    if (live.waitingForSignIn) live.cancelSignIn();
    setFocusTarget("linkOption");
    setMode("choose");
  };

  const header = (title: string, onBackClick: () => void) => (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onBackClick}
        aria-label={t("back")}
        title={t("back")}
        className="inline-flex flex-none items-center justify-center size-10 rounded-control text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
      >
        <BackIcon size={18} aria-hidden="true" />
      </button>
      <h3
        id="whatsapp-step-title"
        ref={headingRef}
        tabIndex={-1}
        className="text-sm font-semibold outline-none"
      >
        {title}
      </h3>
    </div>
  );

  if (mode === "choose") {
    return (
      <section aria-labelledby="whatsapp-step-title" className="space-y-3">
        {header(t("whatsAppChooseTitle"), onBack)}
        {signInFailed && (
          <p role="alert" className="text-xs text-destructive">
            {t("liveLinkSignInFailed")}
          </p>
        )}
        <div className="space-y-2">
          <OptionButton
            buttonRef={linkOptionRef}
            icon={<IconLink size={20} aria-hidden="true" />}
            title={t("whatsAppOptionLink")}
            description={t("whatsAppOptionLinkDesc")}
            onClick={handleChooseLink}
          />
          {/* The original share: text on wa.me, or the PDF files on phones with the share sheet. */}
          {textSharesFiles ? (
            <OptionButton
              icon={<IconFileTypePdf size={20} aria-hidden="true" />}
              title={t("whatsAppOptionPdf")}
              description={t("whatsAppOptionPdfDesc")}
              onClick={onText}
            />
          ) : (
            <OptionButton
              icon={<IconMessage size={20} aria-hidden="true" />}
              title={t("whatsAppOptionText")}
              description={t("whatsAppOptionTextDesc")}
              onClick={onText}
            />
          )}
        </div>
      </section>
    );
  }

  // Link sends via a real anchor (or the share sheet on phones), clicked by the user, so no pop-up
  // blocker applies. Closing waits a tick so the anchor is still in the page when it navigates.
  const sendButton = nativeShare ? (
    <button type="button" onClick={() => sendLink(false)} className={PRIMARY_BUTTON}>
      <IconBrandWhatsapp size={18} aria-hidden="true" />
      <span>{t("whatsAppSendLink")}</span>
    </button>
  ) : (
    <a
      href={buildWhatsAppUrl(message)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => {
        trackEvent("whatsapp-link-shared", { immediate: false });
        doneTimer.current = setTimeout(onDone, 0);
      }}
      className={PRIMARY_BUTTON}
    >
      <IconBrandWhatsapp size={18} aria-hidden="true" />
      <span>{t("whatsAppSendLink")}</span>
    </a>
  );

  return (
    <section aria-labelledby="whatsapp-step-title" className="space-y-3 text-sm">
      {header(t("whatsAppOptionLink"), handleBackFromLink)}

      {showRosterName && roster && (
        <p className="text-xs text-muted-foreground">{t("liveLinkFor", { name: roster.name || t("schedule") })}</p>
      )}

      {step === "signIn" && (
        <div className="space-y-3">
          <p className="text-muted-foreground">
            {live.error === "DRIVE_TOKEN_EXPIRED" ? t("liveLinkErrorExpired") : t("liveLinkSignInWhy")}
          </p>
          <button onClick={live.signIn} disabled={live.waitingForSignIn} className={PRIMARY_BUTTON}>
            {live.waitingForSignIn && <Spinner />}
            <span>{live.error === "DRIVE_TOKEN_EXPIRED" ? t("liveLinkSignInAgain") : t("liveLinkSignIn")}</span>
          </button>
        </div>
      )}

      {(step === "confirmCreate" || step === "creating") && (
        <div className="space-y-3">
          <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
            <IconAlertTriangle size={16} className="mt-0.5 flex-none" aria-hidden="true" />
            <span>{t("liveLinkPublicWarning")}</span>
          </p>
          <button onClick={() => live.run("create")} disabled={step === "creating"} className={PRIMARY_BUTTON}>
            {step === "creating" && <Spinner />}
            <span>{step === "creating" ? t("liveLinkCreating") : t("liveLinkCreate")}</span>
          </button>
        </div>
      )}

      {(step === "publishing" || step === "error") && (
        <div className="space-y-3">
          <p className="text-muted-foreground">{t("whatsAppLinkWillUpdate")}</p>
          <button onClick={() => live.run("publish")} disabled={step === "publishing"} className={PRIMARY_BUTTON}>
            {step === "publishing" && <Spinner />}
            <span>{step === "publishing" ? t("liveLinkPublishing") : t("liveLinkPublish")}</span>
          </button>
        </div>
      )}

      {step === "ready" && (
        <div className="space-y-3">
          <input
            readOnly
            value={url}
            dir="ltr"
            aria-label={t("liveLinkUrlLabel")}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full h-10 rounded-lg bg-muted/50 px-3 text-xs text-muted-foreground text-ellipsis outline-none"
          />
          {sendButton}
        </div>
      )}

      {errorText && (
        <div className="space-y-2">
          <p role="alert" className="text-xs text-destructive">
            {errorText}
          </p>
          <button type="button" onClick={onText} className={SECONDARY_BUTTON}>
            {textSharesFiles ? t("whatsAppSendAsPdf") : t("whatsAppSendAsText")}
          </button>
        </div>
      )}
    </section>
  );
}

function OptionButton({
  icon,
  title,
  description,
  onClick,
  buttonRef,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  onClick: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  // Both lines sit inside the button, so both are its accessible name.
  return (
    <button type="button" ref={buttonRef} onClick={onClick} className={OPTION_BUTTON}>
      <span className="mt-0.5 flex-none text-muted-foreground">{icon}</span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}
