import { gunzipSync } from "node:zlib";
import type { BrowserContext, Page, Request } from "@playwright/test";
import { expect, test as base } from "./google";

export { expect, USER } from "./google";

// What Tumbleweed sends to PostHog (docs/telemetry.md), collected by the test. The real service is never reached.

export const ID = "tumbleweed-analytics-id";
export const ANSWER = "tumbleweed-analytics-consent";
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export interface Sent {
  event: string;
  distinctId: string;
  properties: Record<string, unknown>;
  body: string;
}

const COMMON = [
  "app", "surface", "env", "locale", "$process_person_profile", "$geoip_disable", "$session_id", "$current_url", "$host",
  "$pathname", "$referrer", "$referring_domain", "$browser_language", "$screen_width", "$screen_height",
  "$viewport_width", "$viewport_height", "utm_source",
];
const APP_COMMON = [...COMMON, "token", "distinct_id", "$browser", "$device_type", "$os", "$lib"];
const LEAVE = ["$prev_pageview_pathname", "$prev_pageview_duration"];

/** Every event the tests may see, with the properties it may carry besides the common ones. */
const EVENTS: Record<"app" | "landing" | "demo", Record<string, string[]>> = {
  app: {
    $pageview: [],
    $pageleave: LEAVE,
    "post-add": ["totalAfter"],
    "post-rename": [],
    "staff-detail-open": [],
    "staff-detail-back": [],
    "user-rename-start": ["layout"],
    "optimizer-run": ["staffCount", "constraintCount", "durationMs"],
    "optimizer-run-multi": ["staffCount", "constraintCount", "durationMs"],
    "context-menu-open": ["kind"],
    "context-menu-action": ["kind", "action"],
  },
  landing: {
    $pageview: [],
    $pageleave: [...LEAVE, "$prev_pageview_max_scroll_percentage"],
    landing_section_viewed: ["section"],
    landing_cta_clicked: ["placement"],
    landing_language_switched: ["to"],
    landing_legal_opened: ["which"],
    landing_walkthrough_step: ["step"],
  },
  demo: {
    "demo-opened": ["placement", "language"],
    "demo-blocked": ["what"],
    "demo-reset": [],
    "demo-open-full-app": ["from"],
    "demo-action": ["kind"],
  },
};

export function expectOnlyAllowed(sent: Sent[], surface: "app" | "landing" | "demo", env: "prod" | "dev" | "local") {
  const common = surface === "landing" ? COMMON : APP_COMMON;
  for (const { event, properties, distinctId, body } of sent) {
    expect(Object.keys(EVENTS[surface]), "event").toContain(event);
    const allowed = [...common, ...EVENTS[surface][event]];
    expect(Object.keys(properties).filter((name) => !allowed.includes(name)), `properties of ${event}`).toEqual([]);
    expect(properties).toMatchObject({ app: "tumbleweed", surface, env, $process_person_profile: false, $geoip_disable: true });
    expect(distinctId).toMatch(UUID);
    expect(body).not.toMatch(/\$el_text|\$elements|\$set|\$ip|staff-\d|post-\d/);
    expect(JSON.parse(body)).not.toHaveProperty("$set");
  }
}

/** The events of one request: the landing page sends one at a time, posthog-js a list, compressed. */
function read(request: Request): Sent[] {
  const raw = request.postDataBuffer() ?? Buffer.from("");
  const content = JSON.parse((raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString("utf8"));
  return [content].flat().map(({ event, properties, distinct_id, ...rest }) => ({
    event,
    properties,
    distinctId: distinct_id ?? properties.distinct_id,
    body: JSON.stringify({ event, properties, distinct_id, ...rest }),
  }));
}

/** Collects what `context` sends to PostHog. A request that is not a plain event ends the test. */
export async function collect(context: BrowserContext, sent: Sent[], doNotTrack = false) {
  // robots are left out of the count, and a browser under test says it is one
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
    Object.defineProperty(Navigator.prototype, "userAgentData", { get: () => undefined });
  });
  // Playwright does not see the beacons of a closing page, nor into a Blob: send the same bytes as a request it sees
  await context.addInitScript(() => {
    const parts = new WeakMap<Blob, BlobPart>();
    window.Blob = class extends Blob {
      constructor(content: BlobPart[] = [], options?: BlobPropertyBag) {
        super(content, options);
        if (content.length === 1) parts.set(this, content[0]);
      }
    };
    Navigator.prototype.sendBeacon = function (url, data) {
      const body = data instanceof Blob ? (parts.get(data) as BodyInit) : data;
      void fetch(url, { method: "POST", body, keepalive: true }).catch(() => {});
      return true;
    };
  });
  if (doNotTrack) {
    await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "doNotTrack", { get: () => "1" }));
  }
  await context.route(/^https:\/\/[^/]*posthog\.com\//, async (route) => {
    const request = route.request();
    if (request.method() === "POST" && /^https:\/\/eu\.i\.posthog\.com\/(e|i\/v0\/e)\/(\?|$)/.test(request.url())) sent.push(...read(request));
    else sent.push({ event: `unexpected request: ${request.method()} ${request.url()}`, distinctId: "", properties: {}, body: "{}" });
    await route.fulfill({ status: 200, json: { status: 1 }, headers: { "access-control-allow-origin": "*" } }).catch(() => {});
  });
}

export const test = base.extend<{ sent: Sent[]; doNotTrack: boolean }>({
  doNotTrack: [false, { option: true }],
  sent: [
    async ({ context, doNotTrack }, use) => {
      const sent: Sent[] = [];
      await collect(context, sent, doNotTrack);
      await use(sent);
    },
    { auto: true },
  ],
});

/** The names in `sent`, in order. */
export const names = (sent: Sent[]) => sent.map((s) => s.event);

/** Everything a page keeps that is about counting, and its cookies. */
export async function kept(page: Page) {
  return page.evaluate(() => {
    const ours = (name: string) => /analytics|posthog|^ph_|^__ph|mplss|distinct|^test$|__support__/i.test(name);
    return {
      local: Object.keys(localStorage).filter(ours).sort(),
      session: Object.keys(sessionStorage).filter(ours),
      cookie: document.cookie,
    };
  });
}

/** Browser storage with the question answered. */
export const answered = (visits: boolean, usage: boolean, id?: string) => ({
  [ANSWER]: JSON.stringify({ version: 1, visits, usage }),
  ...(id && { [ID]: id }),
});

/** Long enough for anything that should not be sent to have been sent. */
export const settle = (page: Page) => page.waitForTimeout(1500);
