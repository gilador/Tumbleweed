import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RosterState, UserShiftData } from "@/models";
import { useAuth, SIGN_IN_FAILED_EVENT, type SignInFailure } from "@/lib/auth";
import { hasGoogleDriveAccess } from "@/lib/googleDrive";
import {
  assertLiveLinkOwner,
  createLiveSheet,
  getTokenEmail,
  publishLiveSheet,
  stopLiveLink,
  toLiveShareError,
  type LiveShareErrorCode,
} from "@/lib/liveShareDrive";
import { buildLiveSheetModel, computeLiveSignature } from "@/service/liveShare/liveSheetModel";
import {
  getLiveLink,
  hasUnpublishedChanges,
  nextRecord,
  setLiveLink,
  type LiveLinkRecord,
} from "@/service/liveShare/liveLinkStore";
import { trackEvent } from "@/lib/analytics";

export type LiveShareAction = "create" | "publish" | "stop";

interface Options {
  /** Called when a sign-in started here ends without a token. */
  onSignInEnded?: (outcome: SignInFailure) => void;
}

/**
 * State and actions of one roster's live link. Publishing happens only through `run`, i.e. on the
 * user's press; nothing here publishes on its own.
 */
export function useLiveShare(
  roster: RosterState | undefined,
  userShiftData: UserShiftData[],
  locale: string,
  options: Options = {}
) {
  const { signInWithGoogle } = useAuth();
  const rosterId = roster?.id;
  const [record, setRecord] = useState<LiveLinkRecord | null>(() => (rosterId ? getLiveLink(rosterId) : null));
  const [busy, setBusy] = useState<LiveShareAction | null>(null);
  const [error, setError] = useState<LiveShareErrorCode | null>(null);
  const [linkChanged, setLinkChanged] = useState(false);
  const [signedIn, setSignedIn] = useState(hasGoogleDriveAccess());
  const [waitingForSignIn, setWaitingForSignIn] = useState(false);
  const waitingRef = useRef(false);
  const retryRef = useRef<LiveShareAction | null>(null);
  const onSignInEndedRef = useRef(options.onSignInEnded);
  onSignInEndedRef.current = options.onSignInEnded;

  useEffect(() => {
    setRecord(rosterId ? getLiveLink(rosterId) : null);
    setError(null);
    setLinkChanged(false);
  }, [rosterId]);

  const signature = useMemo(
    () => (roster ? computeLiveSignature(roster, userShiftData) : ""),
    [roster, userShiftData]
  );

  const run = useCallback(
    async (action: LiveShareAction) => {
      if (!roster || busy) return;
      setError(null);
      setLinkChanged(false);
      setBusy(action);
      const current = getLiveLink(roster.id);
      try {
        if (action === "stop") {
          await stopLiveLink(roster.id);
          setRecord(null);
          trackEvent("live-link-stopped", {});
          return;
        }
        const email = await getTokenEmail();
        if (current) assertLiveLinkOwner(current, email);
        const now = new Date();
        const model = buildLiveSheetModel({
          roster,
          userShiftData,
          locale,
          now,
          previousPublishedAt: current?.lastPublishedAt ?? null,
        });
        let fileId: string;
        let recreated = false;
        if (current) {
          ({ fileId, recreated } = await publishLiveSheet(current.fileId, model));
        } else {
          fileId = await createLiveSheet(model);
        }
        // App state changes only after Google accepted everything.
        const next = nextRecord(current, fileId, now, signature, email);
        setLiveLink(roster.id, next);
        setRecord(next);
        setLinkChanged(recreated);
        if (current) trackEvent("live-link-published", { mode: roster.scheduleMode, recreated });
        else trackEvent("live-link-created", { mode: roster.scheduleMode });
      } catch (err) {
        const { code } = toLiveShareError(err);
        console.error(`[liveShare] ${action} failed:`, code);
        trackEvent("live-link-failed", { action, code });
        if (code === "DRIVE_TOKEN_EXPIRED") {
          // Sign in again, then this same action continues.
          retryRef.current = action;
          setSignedIn(false);
        }
        setError(code);
      } finally {
        setBusy(null);
      }
    },
    [roster, userShiftData, locale, signature, busy]
  );

  const runRef = useRef(run);
  runRef.current = run;

  // A token arriving (from this sign-in or anywhere else) means signed in; continue a pending retry.
  useEffect(() => {
    const onToken = () => {
      if (!hasGoogleDriveAccess()) return;
      setSignedIn(true);
      waitingRef.current = false;
      setWaitingForSignIn(false);
      setError((e) => (e === "DRIVE_TOKEN_EXPIRED" ? null : e));
      const retry = retryRef.current;
      retryRef.current = null;
      if (retry) void runRef.current(retry);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "tumbleweed_google_access_token") {
        if (e.newValue) onToken();
        else setSignedIn(false);
      }
    };
    const onFailed = (e: Event) => {
      if (!waitingRef.current) return;
      waitingRef.current = false;
      setWaitingForSignIn(false);
      onSignInEndedRef.current?.((e as CustomEvent<SignInFailure>).detail ?? "failed");
    };
    window.addEventListener("storage-token-renewed", onToken);
    window.addEventListener("storage", onStorage);
    window.addEventListener(SIGN_IN_FAILED_EVENT, onFailed);
    return () => {
      window.removeEventListener("storage-token-renewed", onToken);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SIGN_IN_FAILED_EVENT, onFailed);
    };
  }, []);

  /** Opens Google sign-in (must run inside the click). Success continues via the token event. */
  const signIn = useCallback(() => {
    waitingRef.current = true;
    setWaitingForSignIn(true);
    signInWithGoogle();
  }, [signInWithGoogle]);

  const cancelSignIn = useCallback(() => {
    waitingRef.current = false;
    setWaitingForSignIn(false);
    retryRef.current = null;
  }, []);

  return {
    record,
    signedIn,
    waitingForSignIn,
    busy,
    error,
    linkChanged,
    hasUnpublishedChanges: hasUnpublishedChanges(record, signature),
    run,
    signIn,
    cancelSignIn,
  };
}
