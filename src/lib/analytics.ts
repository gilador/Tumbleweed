import posthog from "posthog-js";
import { getSetting } from "./settings";
import { isDemo, type DemoLanguage } from "./demoMode";

export type CoreEventMap = {
  "schedule-created": { postCount: number };
  "optimizer-run": { staffCount: number; constraintCount: number; durationMs: number };
  "optimizer-run-multi": { staffCount: number; constraintCount: number; durationMs: number };
  "schedule-published": { filledSlots: number; totalSlots: number };
  "staff-invited": { count: number };
  "availability-received": { dayCount: number };
  "weekly-view-opened": { mode: "7d" };
  "pdf-downloaded": { type: "roster" | "staff"; rosterCount: number };
  "whatsapp-shared": { type: "roster" | "staff" };
  /** The live link sent to WhatsApp; `immediate` when it went out in the same click as choosing it. */
  "whatsapp-link-shared": { immediate: boolean };
  "live-link-created": { mode: "24h" | "7d" };
  "live-link-published": { mode: "24h" | "7d"; recreated: boolean };
  "live-link-stopped": Record<string, never>;
  "live-link-failed": {
    action: "create" | "publish" | "stop";
    code: "DRIVE_TOKEN_EXPIRED" | "SHEETS_API_DISABLED" | "NOT_FOUND" | "WRONG_ACCOUNT" | "FAILED";
  };
  "schedule-view-mode-changed": { from: "24h" | "7d"; to: "24h" | "7d" };
  "multi-select-start": {
    kind: "staff" | "posts";
    entry: "row-click" | "checkbox" | "cmd-a" | "select-all";
  };
  "multi-select-cancel": {
    kind: "staff" | "posts";
    via: "cancel" | "deselect-all" | "kind-switch";
  };
  "post-rename": { from: string; to: string };
  "post-add": { totalAfter: number };
  "post-delete-single": Record<string, never>;
  "post-delete-bulk": { count: number };
  "user-delete-single": Record<string, never>;
  "user-delete-bulk": { count: number };
  "cmd-a-select-all": { kind: "staff" | "posts"; count: number };
  "intensity-change": {
    from: number;
    to: number;
    surface: "desktop" | "mobile";
    confirmed: boolean;
  };
  "intensity-confirm-cancel": {
    from: number;
    to: number;
    surface: "desktop" | "mobile";
  };
  "intensity-undo-click": {
    from: number;
    to: number;
    surface: "desktop" | "mobile";
  };
  "group-toggle-change": {
    from: "time" | "position";
    to: "time" | "position";
  };
  "staff-detail-open": { staffId: string };
  "staff-detail-back": Record<string, never>;
  "staff-multi-select-entered": { source: "mobile-edit-delete" };
  "staff-bulk-action": {
    action: "all-available" | "all-unavailable" | "weekdays-only" | "weekends-only";
  };
  "reset-availability": { userCount: number };
  "user-rename-start": { surface: "desktop" | "mobile" };
  "staff-scroll-top": { surface: "desktop" | "mobile" };
  "context-menu-open": { kind: "staff" | "posts" };
  "context-menu-action": {
    kind: "staff" | "posts";
    action: "select" | "assign-worker" | "rename" | "delete" | "copy-name" | "qualifications" | "requirements";
  };
  "qualifications-manage-open": { source: "staff-header" | "picker" | "requirements" | "strip" | "setup" };
  "qualification-add": { totalAfter: number };
  "qualification-rename": Record<string, never>;
  /** How many people held it, and how many posts (of all rosters) required or preferred it. */
  "qualification-delete": { peopleCount: number; postCount: number };
  /** `count`: the people it changed (those who already held it, or did not, are not counted). */
  "qualification-grant": { count: number };
  "qualification-revoke": { count: number };
  /** The requirements editor opened from a post's own button (the menu's item is a context-menu-action). */
  "requirements-open": { source: "time-row" | "position-card" | "week-grid" };
  "post-requirement-set": { level: "required" | "preferred" | "none" };
  "hour-strip-click": { chipIndex: number };
  "horizontal-scroll-start": Record<string, never>;
  "schedule-grid-chevron-click": { direction: "start" | "end" };
  /** Once per load of the demo; `inline` in the landing page's window, `full` on a page of its own. */
  "demo-opened": { surface: "inline" | "full"; language: DemoLanguage };
  /** The full-app message opened: which limit, or which feature the demo does not have. */
  "demo-blocked": {
    what: "people" | "posts" | "qualifications" | "rosters" | "name-length" | "share" | "assistant";
  };
  "demo-reset": Record<string, never>;
  "demo-open-full-app": { from: "bar" | "message" };
  /** The first of each kind per load of the demo. */
  "demo-action": { kind: "add-person" | "add-post" | "add-qualification" | "find-schedule" | "edit-availability" };
};

type CoreEventName = keyof CoreEventMap;

/** The only events the demo sends: its clicks would mix into the product's numbers. */
const DEMO_EVENTS: readonly CoreEventName[] = [
  "demo-opened",
  "demo-blocked",
  "demo-reset",
  "demo-open-full-app",
  "demo-action",
];

let initialized = false;

export function initAnalytics() {
  const key = import.meta.env.VITE_POSTHOG_KEY;
  const host = import.meta.env.VITE_POSTHOG_HOST || "https://eu.i.posthog.com";

  if (!key) return;

  const debugMode = !isDemo && getSetting("shareDebugInfo");

  posthog.init(key, {
    api_host: host,
    ui_host: "https://eu.posthog.com",
    persistence: debugMode ? "localStorage+cookie" : "memory",
    ip: debugMode,
    disable_session_recording: !debugMode,
    respect_dnt: true,
    property_denylist: debugMode ? [] : ["$ip"],
    autocapture: !isDemo,
    capture_pageview: !isDemo,
    capture_pageleave: !isDemo,
  });

  initialized = true;
}

export function enableDebugMode(email: string, teamId: string) {
  if (!initialized || isDemo) return;
  posthog.identify(email, { email, teamId });
  posthog.set_config({
    persistence: "localStorage+cookie",
    ip: true,
    disable_session_recording: false,
    property_denylist: [],
  });
}

export function disableDebugMode() {
  if (!initialized) return;
  posthog.reset();
  posthog.set_config({
    persistence: "memory",
    ip: false,
    disable_session_recording: true,
    property_denylist: ["$ip"],
  });
}

export function setSuperProperties(props: Record<string, string>) {
  if (!initialized) return;
  posthog.register(props);
}

export function trackEvent<E extends CoreEventName>(
  event: E,
  properties: CoreEventMap[E]
) {
  if (!initialized || (isDemo && !DEMO_EVENTS.includes(event))) return;
  posthog.capture(event, properties);
}
