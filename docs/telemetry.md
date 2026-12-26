# What Tumbleweed sends

With the visitor's consent, the landing page (`/`), the app (`/app/`) and the "Try it" demo (`/demo/`) send anonymous usage data to PostHog. This page lists all of it. The app's list is in `src/lib/analyticsOptions.ts`, and anything not on it is removed just before sending. The landing page builds its own payloads in the last script of `landing/index.html`. The E2E tests (`tests/e2e/suite/**/*analytics.spec.ts`) check both against their own lists.

A build without `VITE_POSTHOG_KEY` sends nothing and asks nothing. That covers builds from source and `npm run dev`, unless a key is set in the environment or in `.env.local`. The E2E tests use a fake key and never reach PostHog.

## When

Nothing is sent or stored before the visitor answers a small question, shown once on the landing page or in the app, whichever comes first. It has two switches, both on until changed:

| Layer | What it sends |
|---|---|
| Visits | page views and page leaves |
| Usage | everything else; it needs Visits |

- The answer is kept in the browser (`localStorage`, `tumbleweed-analytics-consent`) with a version. Raising `ANALYTICS_CONSENT_VERSION` (and `VERSION` in the landing page) asks everyone again; until they answer, nothing is sent
- In the app the question is a dialog. Closing it without saving stores nothing, and it is asked again on the next load. It comes before the cloud sync prompt
- The demo never asks. It goes by the answer already given on the landing page or in the app, and sends only with Usage on; without an answer, or where the browser hides the site's storage from it, it sends nothing
- What happens before the answer is decided in one place per surface: `mayCount` in `src/lib/analyticsConsent.ts`, and `mayCount` in the landing page's script
- With Do Not Track on there is no question, nothing is stored and nothing is sent

## The random ID

When the visitor agrees to Visits, the browser makes one random UUID and keeps it in `localStorage` (`tumbleweed-analytics-id`). No cookie. The landing page, the app and the demo share it, so it shows how many visitors go on to the app. It is not derived from the person, the device or the account, and turning Visits off deletes it.

If the user connected Google Drive, the ID is also a field (`analyticsId`) of `preferences.json` in their own Drive, so their devices count as one. PostHog gets the random ID only, never anything about the Google account.

- Read and written only while Visits is on. The ID on Drive wins: the browser drops its own and uses that one. The two are never linked in PostHog (no identify, alias or merge)
- Turning Visits off while connected removes the field. Another device that still has Visits on writes its ID back at its next sync
- A device that has not answered yet leaves the field as it is
- Signing out keeps the ID in the browser. The answer itself is not synced: each browser is asked once
- An app version from before this field drops it when it saves preferences; the next sync of a current version writes one again

## Added to every event

| Property | Value |
|---|---|
| `distinct_id` | the random ID |
| `app` | `"tumbleweed"` |
| `surface` | `"landing"`, `"app"` or `"demo"` |
| `env` | `"prod"` for the live site, `"dev"` for the dev-preview site (built with `VITE_DEV_SITE=1`), `"local"` for a Vite dev server started with a key |
| `locale` | the language on screen, `en` or `he` |
| `$process_person_profile` | `false`, so PostHog builds no person profile |
| `$geoip_disable` | `true`, so no location is looked up |
| `$session_id` | a random ID of this page load, kept in memory only |
| `$current_url`, `$host`, `$pathname` | the page's address, without its hash and without query values other than campaign tags |
| `$referrer`, `$referring_domain` | the site the visitor came from (its address only, not the page), or `$direct` |
| `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` | campaign tags, only when the link had them. The QR code in the settings dialog opens the app with `utm_source=qr` |
| `$browser_language`, `$screen_width`, `$screen_height`, `$viewport_width`, `$viewport_height` | browser language and sizes |
| `$browser`, `$os`, `$device_type`, `$lib`, `token` | app and demo only: browser, system, kind of device, `web`, the project's public key |

## Events: Visits

| Event | Surface | Properties |
|---|---|---|
| `$pageview` | landing, app | none |
| `$pageleave` | landing, app | `$prev_pageview_pathname`, `$prev_pageview_duration` (seconds); landing also `$prev_pageview_max_scroll_percentage` (0 to 1) |

## Events: Usage, landing page

| Event | Properties |
|---|---|
| `landing_section_viewed` | `section`: `hero`, `why`, `ai`, `privacy`, `solver`, `film`, `numbers`, `end`. Once per page view, after one second in the middle of the window |
| `landing_cta_clicked` | `placement`: `hero`, `end` |
| `landing_language_switched` | `to`: `en`, `he` |
| `landing_legal_opened` | `which`: `privacy`, `terms` |
| `landing_walkthrough_step` | `step`: the number of the step the visitor chose |

## Events: Usage, app

`CoreEventMap` in `src/lib/analytics.ts` holds the exact values. Every property is a count, a yes/no or one of a fixed set of words.

| Event | Properties |
|---|---|
| `schedule-created` | `postCount` |
| `optimizer-run`, `optimizer-run-multi` | `staffCount`, `constraintCount`, `durationMs` |
| `schedule-published` | `filledSlots`, `totalSlots` |
| `staff-invited` | `count` |
| `availability-received` | `dayCount` |
| `weekly-view-opened` | `mode` |
| `schedule-view-mode-changed`, `group-toggle-change` | `from`, `to` |
| `pdf-downloaded` | `type`, `rosterCount` |
| `whatsapp-shared` | `type` |
| `whatsapp-link-shared` | `immediate` |
| `live-link-created` | `mode` |
| `live-link-published` | `mode`, `recreated` |
| `live-link-stopped` | none |
| `live-link-failed` | `action`, `code` (one of the app's own error codes) |
| `multi-select-start` | `kind`, `entry` |
| `multi-select-cancel` | `kind`, `via` |
| `cmd-a-select-all` | `kind`, `count` |
| `post-add` | `totalAfter` |
| `post-rename`, `post-delete-single` | none |
| `post-delete-bulk`, `user-delete-bulk` | `count` |
| `user-delete-single` | none |
| `user-rename-start`, `staff-scroll-top` | `layout` |
| `intensity-change` | `from`, `to`, `layout`, `confirmed` |
| `intensity-confirm-cancel`, `intensity-undo-click` | `from`, `to`, `layout` |
| `staff-detail-open`, `staff-detail-back` | none |
| `staff-multi-select-entered` | `source` |
| `staff-bulk-action` | `action` |
| `reset-availability` | `userCount` |
| `context-menu-open` | `kind` |
| `context-menu-action` | `kind`, `action` |
| `qualifications-manage-open`, `requirements-open` | `source` |
| `qualification-add` | `totalAfter` |
| `qualification-rename` | none |
| `qualification-delete` | `peopleCount`, `postCount` |
| `qualification-grant`, `qualification-revoke` | `count` |
| `post-requirement-set` | `level` |
| `hour-strip-click` | `chipIndex` |
| `horizontal-scroll-start` | none |
| `schedule-grid-chevron-click` | `direction` |

`layout` is `desktop` or `mobile`.

## Events: Usage, demo

The demo is the app on sample data. It sends these events only: no page views, and none of the app's own events.

| Event | Properties |
|---|---|
| `demo-opened` | `placement`: `inline` (in the landing page's window), `full` (a page of its own); `language`: `en`, `he`. Once per load |
| `demo-blocked` | `what`: `people`, `posts`, `qualifications`, `rosters`, `name-length`, `share`, `assistant` |
| `demo-reset` | none |
| `demo-open-full-app` | `from`: `bar`, `message` |
| `demo-action` | `kind`: `add-person`, `add-post`, `add-qualification`, `find-schedule`, `edit-availability`. The first of each kind per load |

## What is never sent

Names of people, posts, rosters or qualifications, shifts, anything typed, text on the screen, internal IDs of staff or posts, emails, anything about the Google account. No click autocapture, heatmaps, session recording, surveys, error reports or feature flags: all are switched off in code, whatever the project's settings say.

Like any request, one to PostHog comes from an IP address and names the browser (its user agent). See the project settings below.

## Turn it off

- App: Settings → Privacy
- Landing page: `Privacy choices` at the bottom
- Do Not Track in the browser: nothing is asked, stored or sent

## PostHog project

- Region: EU (`https://eu.i.posthog.com`, or `VITE_POSTHOG_HOST`)
- "Discard client IP data" must stay on: IP addresses are then not stored
- The project is shared with another app, gas, whose events are tagged `app: "gas"` and named with a `gas_` prefix. Filter by `app = tumbleweed` in every Tumbleweed insight, including the web analytics page, and by `surface` for the landing page, the app or the demo alone
- Add `env = prod` to leave out the dev site and local servers. A production build made and opened on a developer's machine with a key counts as `prod`; its `$host` is `localhost`
- The dev site (`scripts/deploy-dev.sh`) reports when a key is set in the environment or in `packages/core/.env.local`. It is on another origin, so it asks its own question and has its own ID. Its landing page (`site/`) and demo (`demo/`) share both with the app
- The key goes into the build as `VITE_POSTHOG_KEY`. It is public by nature (it is in the page), and never in this repo
