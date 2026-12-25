import type { CaptureResult, PostHogConfig, Properties } from "posthog-js";
import type { CoreEventMap } from "./analytics";
import { analyticsId, mayCount } from "./analyticsConsent";

type KnownKeys<T> = keyof { [K in keyof T as string extends K ? never : K]: T[K] };
type EventProperty = { [E in keyof CoreEventMap]: KnownKeys<CoreEventMap[E]> }[keyof CoreEventMap];

// Every property of our own events. Adding one to CoreEventMap does not compile until it is listed here:
// check that it is not a name, a text or an id.
const EVENT_PROPERTIES: Record<EventProperty, true> = {
  action: true,
  chipIndex: true,
  code: true,
  confirmed: true,
  constraintCount: true,
  count: true,
  dayCount: true,
  direction: true,
  durationMs: true,
  entry: true,
  filledSlots: true,
  from: true,
  immediate: true,
  kind: true,
  language: true,
  layout: true,
  level: true,
  mode: true,
  peopleCount: true,
  placement: true,
  postCount: true,
  recreated: true,
  rosterCount: true,
  source: true,
  staffCount: true,
  to: true,
  totalAfter: true,
  totalSlots: true,
  type: true,
  userCount: true,
  via: true,
  what: true,
};

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

const ALLOWED = new Set<string>([
  ...Object.keys(EVENT_PROPERTIES),
  ...UTM,
  "token",
  "app",
  "surface",
  "env",
  "locale",
  "$process_person_profile",
  "$session_id",
  "$current_url",
  "$host",
  "$pathname",
  "$referrer",
  "$referring_domain",
  "$browser",
  "$browser_language",
  "$device_type",
  "$os",
  "$screen_width",
  "$screen_height",
  "$viewport_width",
  "$viewport_height",
  "$prev_pageview_pathname",
  "$prev_pageview_duration",
  "$lib",
]);

/** Which Tumbleweed an event comes from. The landing page's counterpart is in scripts/add-landing-page.mjs. */
export function analyticsEnv({ devSite, devServer }: { devSite: boolean; devServer: boolean }): "prod" | "dev" | "local" {
  if (devSite) return "dev";
  return devServer ? "local" : "prod";
}

/** The page's address without its hash and without any query but the campaign tags. */
function pageAddress(address: string): string {
  const url = new URL(address);
  const query = new URLSearchParams([...url.searchParams].filter(([name]) => UTM.includes(name))).toString();
  return url.origin + url.pathname + (query && `?${query}`);
}

/** Only the site a visitor came from: the rest of a referrer can carry what they looked at there. */
function siteOf(referrer: unknown): string {
  const site = typeof referrer === "string" && /^https?:\/\/[^/]+/.exec(referrer);
  return site ? `${site[0]}/` : "$direct";
}

/** The last step before anything leaves the browser: drops what was not agreed to or is not on the list. */
export function onlyAllowed(event: CaptureResult | null): CaptureResult | null {
  if (!event) return null;
  const isVisit = event.event === "$pageview" || event.event === "$pageleave";
  if (!isVisit && event.event.startsWith("$")) return null;
  if (!mayCount(isVisit ? "visits" : "usage")) return null;

  const properties: Properties = {};
  for (const [name, value] of Object.entries(event.properties)) {
    if (ALLOWED.has(name) && value !== null && value !== undefined) properties[name] = value;
  }
  properties.distinct_id = analyticsId();
  properties.$geoip_disable = true;
  properties.$current_url = pageAddress(event.properties.$current_url);
  properties.$referrer = siteOf(event.properties.$referrer);
  return { uuid: event.uuid, event: event.event, properties, timestamp: event.timestamp };
}

export const POSTHOG_OPTIONS: Partial<PostHogConfig> = {
  ui_host: "https://eu.posthog.com",

  // The library keeps nothing in the browser: our own id goes on each event in onlyAllowed.
  persistence: "memory",
  person_profiles: "never",
  respect_dnt: true,

  capture_pageview: true,
  capture_pageleave: true,
  // The shortest queue it allows, so that little is still waiting when the visitor turns counting off.
  // Not request_batching: false: 1.364.1 then loses the page leave, because it does not use sendBeacon for it.
  request_queue_config: { flush_interval_ms: 250 },
  before_send: onlyAllowed,

  autocapture: false,
  rageclick: false,
  capture_heatmaps: false,
  capture_dead_clicks: false,
  capture_exceptions: false,
  capture_performance: false,
  disable_scroll_properties: true,
  disable_session_recording: true,
  disable_surveys: true,
  disable_product_tours: true,
  disable_conversations: true,
  disable_web_experiments: true,
  opt_in_site_apps: false,
  logs: { captureConsoleLogs: false },
  // No feature flags, no remote settings and no extra scripts: the project's settings cannot turn anything on.
  advanced_disable_flags: true,
  disable_external_dependency_loading: true,
};
