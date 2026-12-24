/**
 * Cross-origin isolation on static hosting (the "coi-serviceworker" technique), for builds with
 * VITE_COI=1 only (opt-in on the dev-preview site). GitHub Pages cannot send COOP / COEP headers, so the app's
 * own service worker adds them to the same-origin responses it hands the page and its workers; with
 * them the page is `crossOriginIsolated`, SharedArrayBuffer exists and wllama runs multi-threaded.
 *
 * This file is NOT bundled with the app: vite.config.ts compiles it on its own into `coi-sw.js`,
 * which the workbox-generated sw.js loads with importScripts before workbox registers its own fetch
 * listener. So it must stay self-contained (no imports).
 *
 * How: workbox answers navigations and assets from its precache. Rather than a second fetch handler
 * competing with it (only one handler can call respondWith), the listener registered here runs first
 * and wraps the event's respondWith, so whatever workbox answers with gets the headers on the way out.
 */

export const COI_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  // credentialless, not require-corp: cross-origin no-cors subresources (e.g. the Google sign-in
  // script) still load, just without cookies, instead of being blocked for lacking a CORP header
  "Cross-Origin-Embedder-Policy": "credentialless",
} as const;

/** Only added when the response has none (same-origin resources do not need it under COEP). */
const CORP = "Cross-Origin-Resource-Policy";

interface ResponseLike {
  type: string;
  status: number;
  statusText: string;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
  bodyUsed: boolean;
}

/**
 * The response with the isolation headers added, or the same response unchanged when it must not or
 * need not be rebuilt: requests to other origins, opaque / opaque-redirect / error responses (status
 * 0; they cannot be rebuilt), cross-origin (cors) responses, used bodies, and responses that already
 * carry the headers. Status, status text and every other header (Content-Range of a 206 included)
 * are kept; the body is passed through as a stream, not read.
 */
export function withIsolationHeaders<R extends ResponseLike>(
  response: R,
  requestUrl: string,
  origin: string,
  make: (body: ReadableStream<Uint8Array> | null, init: ResponseInit) => R = (body, init) =>
    new Response(body, init) as unknown as R,
): R {
  let sameOrigin: boolean;
  try {
    sameOrigin = new URL(requestUrl).origin === origin;
  } catch {
    return response;
  }
  if (!sameOrigin) return response;
  if (response.status === 0 || (response.type !== "basic" && response.type !== "default")) return response;
  if (response.bodyUsed) return response;
  const h = response.headers;
  const missing =
    Object.entries(COI_HEADERS).some(([k, v]) => h.get(k) !== v) || !h.has(CORP);
  if (!missing) return response;
  const headers = new Headers(h);
  for (const [k, v] of Object.entries(COI_HEADERS)) headers.set(k, v);
  if (!headers.has(CORP)) headers.set(CORP, "cross-origin");
  try {
    return make(response.body, { status: response.status, statusText: response.statusText, headers });
  } catch {
    // e.g. a status the Response constructor refuses: better unisolated than broken
    return response;
  }
}

interface FetchEventLike {
  request: { url: string };
  respondWith(r: Response | PromiseLike<Response>): void;
}

interface ScopeLike {
  location: { origin: string };
  addEventListener(type: "fetch", listener: (event: FetchEventLike) => void): void;
}

/** Registers the respondWith-wrapping fetch listener; call before workbox registers its own. */
export function installCoi(scope: ScopeLike): void {
  scope.addEventListener("fetch", (event) => {
    const original = event.respondWith.bind(event);
    const url = event.request.url;
    const origin = scope.location.origin;
    event.respondWith = (r) =>
      original(Promise.resolve(r).then((res) => withIsolationHeaders(res, url, origin)));
  });
}
