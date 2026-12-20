/**
 * WhatsApp sharing helpers, kept free of React so they can be tested in node.
 *
 * Two kinds of message go to WhatsApp: the roster as plain text (the original option) and the
 * live link to the roster's Google Sheet. Both go through `buildWhatsAppUrl`.
 */

const WHATSAPP_BASE = "https://wa.me/?text=";

/** The wa.me address that opens WhatsApp with `text` ready to send. */
export function buildWhatsAppUrl(text: string): string {
  return `${WHATSAPP_BASE}${encodeURIComponent(text)}`;
}

/**
 * The message for the link option: the roster name on the first line (when it has one), then the
 * link on its own line. Without a name it is just the link. `withName` formats the localized line
 * pair, e.g. t("whatsAppLinkMessage", { name, url }).
 */
export function buildLinkShareText(
  url: string,
  rosterName: string | undefined | null,
  withName: (vars: { name: string; url: string }) => string
): string {
  const name = rosterName?.trim();
  return name ? withName({ name, url }) : url;
}

/** What the link flow knows at any moment (from useLiveShare). */
export interface LinkFlowState {
  signedIn: boolean;
  hasRecord: boolean;
  hasUnpublishedChanges: boolean;
  busy: "create" | "publish" | "stop" | null;
  /** Any live-link error code, or null. */
  error: string | null;
}

/** The screen the link flow shows. */
export type WhatsAppLinkStep =
  | "signIn" // no Google token: sign in, then continue by itself
  | "confirmCreate" // no link yet: show the public notice and the create button
  | "creating"
  | "publishing" // the sheet is behind the roster: publishing the update
  | "error" // publishing the update failed (create errors stay on confirmCreate)
  | "ready"; // the link matches the roster: send it

/**
 * Pressing "Link" when everything is already in place (signed in, link exists, up to date) sends it
 * in that same click, so WhatsApp opens without a pop-up blocker in the way. Otherwise the flow
 * runs inside the popup.
 */
export function whatsAppLinkEntry(s: LinkFlowState): "openNow" | "flow" {
  return s.signedIn && s.hasRecord && !s.hasUnpublishedChanges && !s.busy ? "openNow" : "flow";
}

export function whatsAppLinkStep(s: LinkFlowState): WhatsAppLinkStep {
  if (s.busy === "create") return "creating";
  if (s.busy === "publish") return "publishing";
  if (!s.signedIn) return "signIn";
  if (!s.hasRecord) return "confirmCreate";
  if (s.hasUnpublishedChanges) return s.error ? "error" : "publishing";
  return "ready";
}

/**
 * Publish the update automatically (choosing "Link" is the consent), but only once per visit to the
 * link step, so a failure shows its error instead of retrying in a loop. An error left from an
 * earlier visit does not block it: choosing "Link" again is a new attempt.
 */
export function shouldAutoPublish(s: LinkFlowState, alreadyTried: boolean): boolean {
  return !alreadyTried && s.signedIn && s.hasRecord && s.hasUnpublishedChanges && !s.busy;
}
