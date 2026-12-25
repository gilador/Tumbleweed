import { readFileSync } from "fs";
import { resolve } from "path";
import type { CaptureResult } from "posthog-js";

const store = new Map<string, string>();
Object.defineProperty(global, "localStorage", {
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});
const browser = { doNotTrack: null as string | null };
Object.defineProperty(global, "navigator", { value: browser, configurable: true });
Object.defineProperty(global, "window", { value: { addEventListener: jest.fn(), removeEventListener: jest.fn() } });

import {
  ANALYTICS_CONSENT_KEY,
  ANALYTICS_CONSENT_VERSION,
  ANALYTICS_ID_KEY,
  mayCount,
  readAnswer,
  saveAnalyticsChoice,
  subscribeAnalyticsConsent,
} from "../analyticsConsent";
import { analyticsEnv, onlyAllowed, POSTHOG_OPTIONS } from "../analyticsOptions";

const capture = (event: string, properties: Record<string, unknown> = {}): CaptureResult => ({
  uuid: "event-uuid",
  event,
  properties: { token: "phc_test", $current_url: "https://tumbleweed.gor84.com/app/", $referrer: "$direct", ...properties },
  $set: { email: "emma@example.test" },
  $set_once: { $initial_current_url: "https://example.test" },
});

beforeEach(() => {
  store.clear();
  browser.doNotTrack = null;
});

describe("the options given to posthog-js", () => {
  it("switch off everything it would collect by itself, and its own storage", () => {
    expect(POSTHOG_OPTIONS).toMatchObject({
      persistence: "memory",
      person_profiles: "never",
      respect_dnt: true,
      autocapture: false,
      rageclick: false,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      capture_exceptions: false,
      capture_performance: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_product_tours: true,
      disable_conversations: true,
      disable_web_experiments: true,
      advanced_disable_flags: true,
      disable_external_dependency_loading: true,
      before_send: onlyAllowed,
    });
    expect(POSTHOG_OPTIONS).not.toHaveProperty("cookieless_mode");
  });
});

describe("the env tag", () => {
  it("is dev on the dev site, local on a dev server, prod otherwise", () => {
    expect(analyticsEnv({ devSite: true, devServer: false })).toBe("dev");
    expect(analyticsEnv({ devSite: true, devServer: true })).toBe("dev");
    expect(analyticsEnv({ devSite: false, devServer: true })).toBe("local");
    expect(analyticsEnv({ devSite: false, devServer: false })).toBe("prod");
  });

  it("is on the list of what may be sent", () => {
    saveAnalyticsChoice({ visits: true, usage: true });
    expect(onlyAllowed(capture("$pageview", { env: "dev" }))!.properties.env).toBe("dev");
  });
});

describe("the answer", () => {
  it("nothing counts before it, and usage never counts without visits", () => {
    expect([mayCount("visits"), mayCount("usage")]).toEqual([false, false]);
    saveAnalyticsChoice({ visits: true, usage: false });
    expect([mayCount("visits"), mayCount("usage")]).toEqual([true, false]);
    saveAnalyticsChoice({ visits: false, usage: true });
    expect([mayCount("visits"), mayCount("usage")]).toEqual([false, false]);
  });

  it("stops counting when the version is raised, but keeps the old choices to start from", () => {
    store.set(ANALYTICS_CONSENT_KEY, JSON.stringify({ version: ANALYTICS_CONSENT_VERSION - 1, visits: true, usage: false }));
    expect(mayCount("visits")).toBe(false);
    expect(readAnswer()).toEqual({ choice: { visits: true, usage: false }, current: false });
  });

  it("does not count with Do Not Track on, whatever was answered", () => {
    saveAnalyticsChoice({ visits: true, usage: true });
    browser.doNotTrack = "1";
    expect(mayCount("visits")).toBe(false);
  });

  it("broken storage content is no answer", () => {
    store.set(ANALYTICS_CONSENT_KEY, "{oops");
    expect(readAnswer()).toBeNull();
  });

  it("tells its listeners, and removes the id when visits go off", () => {
    const listener = jest.fn();
    const stop = subscribeAnalyticsConsent(listener);
    saveAnalyticsChoice({ visits: true, usage: true });
    const id = onlyAllowed(capture("$pageview"))!.properties.distinct_id;
    expect(store.get(ANALYTICS_ID_KEY)).toBe(id);
    saveAnalyticsChoice({ visits: false, usage: false });
    expect(store.has(ANALYTICS_ID_KEY)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe("the last step before sending", () => {
  it("sends nothing and makes no id before the answer", () => {
    expect(onlyAllowed(capture("$pageview"))).toBeNull();
    expect(onlyAllowed(capture("post-add", { totalAfter: 3 }))).toBeNull();
    expect(store.size).toBe(0);
  });

  it("drops every event the library makes by itself", () => {
    saveAnalyticsChoice({ visits: true, usage: true });
    for (const event of ["$autocapture", "$identify", "$exception", "$$heatmap", "$dead_click", "$web_vitals", "$snapshot", "$set"]) {
      expect(onlyAllowed(capture(event))).toBeNull();
    }
  });

  it("keeps listed properties only, and nothing about a person", () => {
    saveAnalyticsChoice({ visits: true, usage: true });
    const sent = onlyAllowed(
      capture("post-add", {
        totalAfter: 3,
        name: "Emma",
        $el_text: "Emma",
        $ip: "1.2.3.4",
        $device_id: "device",
        $raw_user_agent: "Mozilla",
        $timezone: "Asia/Jerusalem",
        gclid: "click-id",
        ph_keyword: "searched words",
        utm_source: null,
        distinct_id: "the library's own",
      })
    )!;
    expect(sent.properties).toEqual({
      token: "phc_test",
      totalAfter: 3,
      distinct_id: store.get(ANALYTICS_ID_KEY),
      $geoip_disable: true,
      $current_url: "https://tumbleweed.gor84.com/app/",
      $referrer: "$direct",
    });
    expect(sent).not.toHaveProperty("$set");
    expect(sent).not.toHaveProperty("$set_once");
  });

  it("cuts the address to its page and campaign tags, and the referrer to its site", () => {
    saveAnalyticsChoice({ visits: true, usage: true });
    const { properties } = onlyAllowed(
      capture("$pageview", {
        $current_url: "https://tumbleweed.gor84.com/app/?diag=1&utm_source=news&fbclid=x#privacy_policy",
        $referrer: "https://search.example/results?q=emma+cohen",
      })
    )!;
    expect(properties.$current_url).toBe("https://tumbleweed.gor84.com/app/?utm_source=news");
    expect(properties.$referrer).toBe("https://search.example/");
  });
});

describe("the call sites and the landing page", () => {
  const read = (path: string) => readFileSync(resolve(__dirname, path), "utf8");

  it("post-rename and staff-detail-open carry nothing", () => {
    expect(read("../../hooks/usePostHandlers.ts")).toContain('trackEvent("post-rename", {});');
    expect(read("../../components/mobile/MobileShell.tsx")).toContain('trackEvent("staff-detail-open", {});');
  });

  it("the landing page uses the same storage entries and version", () => {
    const page = read("../../../landing/index.html");
    expect(page).toContain(`var ID_KEY = "${ANALYTICS_ID_KEY}";`);
    expect(page).toContain(`var ANSWER_KEY = "${ANALYTICS_CONSENT_KEY}";`);
    expect(page).toContain(`var VERSION = ${ANALYTICS_CONSENT_VERSION};`);
  });

  it("the question reads the same on both", () => {
    const page = read("../../../landing/index.html");
    for (const language of ["en", "he"]) {
      const strings = JSON.parse(read(`../../locales/${language}.json`));
      for (const [ours, theirs] of [
        ["analyticsTitle", "ask_title"],
        ["analyticsText", "ask_text"],
        ["analyticsVisits", "ask_visits"],
        ["analyticsVisitsHint", "ask_visits_d"],
        ["analyticsUsage", "ask_usage"],
        ["analyticsUsageHint", "ask_usage_d"],
        ["analyticsSave", "ask_save"],
      ]) {
        expect(page).toContain(`${theirs}: "${strings[ours]}"`);
      }
    }
  });
});
