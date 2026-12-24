import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconLink, IconLoader2, IconCheck, IconAlertTriangle, IconCopy, IconExternalLink, IconLinkOff } from "@tabler/icons-react";
import type { RosterState, UserShiftData } from "@/models";
import { useLiveShare } from "@/hooks/useLiveShare";
import { liveLinkUrl, type LiveShareErrorCode } from "@/lib/liveShareDrive";
import { formatPublishTime } from "@/service/liveShare/liveSheetModel";

interface LiveLinkSectionProps {
  /** The one roster the live link is for. */
  roster: RosterState | undefined;
  userShiftData: UserShiftData[];
  locale: string;
  /** Name the roster in the panel (when the user has more than one). */
  showRosterName: boolean;
}

const PRIMARY_BUTTON =
  "flex items-center justify-center gap-2 w-full min-h-[44px] px-3 text-sm font-medium rounded-control bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-60 disabled:pointer-events-none transition-colors";
const SECONDARY_BUTTON =
  "flex items-center justify-center gap-2 min-h-[44px] px-3 text-sm rounded-control border border-border hover:bg-accent disabled:opacity-60 disabled:pointer-events-none transition-colors";
// Icon-only actions next to the link (copy, open): a 44px square with no frame.
const ICON_BUTTON =
  "inline-flex flex-none items-center justify-center size-10 rounded-control text-muted-foreground hover:bg-accent hover:text-foreground transition-colors";
const TEXT_BUTTON =
  "min-h-[44px] px-1 text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline disabled:opacity-60 disabled:pointer-events-none";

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
 * "Live link" in the share dialog: one stable link per roster to a Google Sheet in the user's own
 * Drive. Steps: sign in (if needed, then continue here), create, and later publish updates or stop.
 */
export function LiveLinkSection({ roster, userShiftData, locale, showRosterName }: LiveLinkSectionProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [signInFailed, setSignInFailed] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>();

  const live = useLiveShare(roster, userShiftData, locale, {
    // Cancel or failure: back to the normal share options (a plain message only on failure).
    onSignInEnded: (outcome) => {
      setOpen(false);
      setSignInFailed(outcome === "failed");
    },
  });

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const url = live.record ? liveLinkUrl(live.record.fileId) : "";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the field is still selectable by hand.
    }
  };

  const handleStop = async () => {
    setConfirmStop(false);
    await live.run("stop");
  };

  const handleCancelSignIn = () => {
    live.cancelSignIn();
    setOpen(false);
  };

  const errorText =
    live.error && live.error !== "DRIVE_TOKEN_EXPIRED"
      ? t(ERROR_KEYS[live.error], { email: live.record?.ownerEmail })
      : null;

  return (
    // When open, one frame wraps the option row and its panel together.
    <div className={open ? "my-1 rounded-lg border border-border overflow-hidden" : ""}>
      <button
        onClick={() => {
          setSignInFailed(false);
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        className="flex items-center gap-3 w-full px-3 py-2.5 min-h-[44px] text-sm rounded-control hover:bg-accent transition-colors"
      >
        <IconLink size={18} />
        <span>{t("liveLink")}</span>
      </button>

      {!open && signInFailed && (
        <p role="alert" className="px-3 pb-1 text-xs text-destructive">
          {t("liveLinkSignInFailed")}
        </p>
      )}

      {open && (
        <div className="space-y-3 px-3 pb-3 pt-1 text-sm">
          {showRosterName && roster && (
            <p className="text-xs text-muted-foreground">
              {t("liveLinkFor", { name: roster.name || t("schedule") })}
            </p>
          )}

          {!live.signedIn ? (
            /* Step 1: sign in, then this panel continues on its own. */
            <div className="space-y-3">
              <p className="text-muted-foreground">
                {live.error === "DRIVE_TOKEN_EXPIRED" ? t("liveLinkErrorExpired") : t("liveLinkSignInWhy")}
              </p>
              <div className="flex gap-2">
                <button onClick={live.signIn} disabled={live.waitingForSignIn} className={PRIMARY_BUTTON}>
                  {live.waitingForSignIn && <Spinner />}
                  <span>{live.error === "DRIVE_TOKEN_EXPIRED" ? t("liveLinkSignInAgain") : t("liveLinkSignIn")}</span>
                </button>
                <button onClick={handleCancelSignIn} className={SECONDARY_BUTTON}>
                  {t("cancel")}
                </button>
              </div>
            </div>
          ) : !live.record ? (
            /* Step 2: create the link. */
            <div className="space-y-3">
              <p className="text-muted-foreground">{t("liveLinkExplain")}</p>
              <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                <IconAlertTriangle size={16} className="mt-0.5 flex-none" aria-hidden="true" />
                <span>{t("liveLinkPublicWarning")}</span>
              </p>
              <button onClick={() => live.run("create")} disabled={!!live.busy} className={PRIMARY_BUTTON}>
                {live.busy === "create" && <Spinner />}
                <span>{live.busy === "create" ? t("liveLinkCreating") : t("liveLinkCreate")}</span>
              </button>
            </div>
          ) : (
            /* Step 3: the link exists. */
            <div className="space-y-2">
              {/* One soft row, no inner frames: the link, then its two icon actions. */}
              <div className="flex items-center gap-1 rounded-lg bg-muted/50 ps-3 pe-1">
                <input
                  readOnly
                  value={url}
                  dir="ltr"
                  aria-label={t("liveLinkUrlLabel")}
                  onFocus={(e) => e.currentTarget.select()}
                  className="min-w-0 flex-1 h-10 bg-transparent text-xs text-muted-foreground text-ellipsis outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  aria-label={t("liveLinkCopy")}
                  title={t("liveLinkCopy")}
                  className={ICON_BUTTON}
                >
                  {copied ? <IconCheck size={18} aria-hidden="true" /> : <IconCopy size={18} aria-hidden="true" />}
                </button>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener"
                  aria-label={t("liveLinkOpen")}
                  title={t("liveLinkOpen")}
                  className={ICON_BUTTON}
                >
                  <IconExternalLink size={18} aria-hidden="true" />
                </a>
              </div>
              {copied && (
                <p role="status" className="flex items-center gap-1 text-xs text-muted-foreground">
                  <IconCheck size={14} aria-hidden="true" />
                  {t("liveLinkCopied")}
                </p>
              )}
              {/* Status in one quiet line: when it was published and, if nothing changed since, that it is current. */}
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground">
                <span>
                  {t("liveLinkLastUpdated", { time: formatPublishTime(new Date(live.record.lastPublishedAt), locale) })}
                </span>
                {!live.hasUnpublishedChanges && live.busy !== "publish" && (
                  <span role="status" className="inline-flex items-center gap-1">
                    <IconCheck size={14} aria-hidden="true" />
                    {t("liveLinkUpToDate")}
                  </span>
                )}
              </div>
              {live.linkChanged && <p className="px-1 text-xs text-amber-700 dark:text-amber-400">{t("liveLinkChanged")}</p>}

              {(live.hasUnpublishedChanges || live.busy === "publish") && (
                <>
                  <p className="px-1 text-xs text-amber-700 dark:text-amber-400">{t("liveLinkUnpublished")}</p>
                  <button onClick={() => live.run("publish")} disabled={!!live.busy} className={PRIMARY_BUTTON}>
                    {live.busy === "publish" && <Spinner />}
                    <span>{live.busy === "publish" ? t("liveLinkPublishing") : t("liveLinkPublish")}</span>
                  </button>
                </>
              )}

              {confirmStop ? (
                <div className="space-y-2 rounded-lg bg-muted/50 p-2">
                  <p>{t("liveLinkStopConfirm")}</p>
                  <div className="flex gap-2">
                    <button
                      onClick={handleStop}
                      className={`${SECONDARY_BUTTON} flex-1 border-destructive text-destructive`}
                    >
                      {t("liveLinkStop")}
                    </button>
                    <button onClick={() => setConfirmStop(false)} className={`${SECONDARY_BUTTON} flex-1`}>
                      {t("liveLinkKeepSharing")}
                    </button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setConfirmStop(true)} disabled={!!live.busy} className={TEXT_BUTTON}>
                  {live.busy === "stop" ? (
                    <span className="flex items-center gap-2">
                      <Spinner />
                      {t("liveLinkStopping")}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <IconLinkOff size={14} aria-hidden="true" />
                      {t("liveLinkStop")}
                    </span>
                  )}
                </button>
              )}
            </div>
          )}

          {errorText && (
            <p role="alert" className="text-xs text-destructive">
              {errorText}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
