import { visitorStorage } from "./demoMode";

// The landing page (landing/index.html) reads and writes the same two entries: change them in both places.
export const ANALYTICS_CONSENT_KEY = "tumbleweed-analytics-consent";
export const ANALYTICS_ID_KEY = "tumbleweed-analytics-id";
/** Raise it when what is collected changes: everyone is asked again, and nothing is sent until they answer. */
export const ANALYTICS_CONSENT_VERSION = 1;

export type AnalyticsLayer = "visits" | "usage";
export type AnalyticsChoice = Record<AnalyticsLayer, boolean>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const listeners = new Set<() => void>();

/** Called when the answer changes, in this tab or in another one (the landing page included). */
export function subscribeAnalyticsConsent(listener: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === ANALYTICS_CONSENT_KEY) listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The stored answer as text: a stable snapshot for useSyncExternalStore. */
export function storedAnswer(): string | null {
  try {
    return visitorStorage()?.getItem(ANALYTICS_CONSENT_KEY) ?? null;
  } catch {
    return null;
  }
}

/** The last choices and whether they still count (they do not once the version was raised). */
export function readAnswer(text = storedAnswer()): { choice: AnalyticsChoice; current: boolean } | null {
  try {
    const { version, visits, usage } = JSON.parse(text ?? "null") ?? {};
    if (typeof visits !== "boolean" || typeof usage !== "boolean") return null;
    return { choice: { visits, usage: visits && usage }, current: version === ANALYTICS_CONSENT_VERSION };
  } catch {
    return null;
  }
}

export function doNotTrack(): boolean {
  if (typeof navigator === "undefined") return false;
  return [navigator.doNotTrack, (window as { doNotTrack?: string | null }).doNotTrack].some(
    (value) => value === "1" || value === "yes"
  );
}

/** The one gate for everything that is sent or stored. */
export function mayCount(layer: AnalyticsLayer): boolean {
  if (doNotTrack()) return false;
  const answer = readAnswer();
  // Before the visitor answers, nothing is counted.
  if (!answer?.current) return false;
  return answer.choice[layer];
}

export function saveAnalyticsChoice(choice: AnalyticsChoice): void {
  const answer = { version: ANALYTICS_CONSENT_VERSION, visits: choice.visits, usage: choice.visits && choice.usage };
  try {
    // The id comes first: other open tabs start counting as soon as they see the answer, and must find it.
    if (choice.visits) analyticsId();
    else visitorStorage()?.removeItem(ANALYTICS_ID_KEY);
    visitorStorage()?.setItem(ANALYTICS_CONSENT_KEY, JSON.stringify(answer));
  } catch {
    /* storage blocked: there is no answer, so nothing is counted */
  }
  listeners.forEach((listener) => listener());
}

function randomId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16)
  );
}

/** This browser's random id, made when the visitor agrees. Ask only when mayCount("visits"). */
export function analyticsId(): string {
  const stored = visitorStorage()?.getItem(ANALYTICS_ID_KEY);
  if (stored && UUID.test(stored)) return stored;
  const id = randomId();
  visitorStorage()?.setItem(ANALYTICS_ID_KEY, id);
  return id;
}

export function isAnalyticsId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** Continues under the id of the user's other devices. The old one is only replaced, never linked to it. */
export function adoptAnalyticsId(id: string): void {
  if (visitorStorage()?.getItem(ANALYTICS_ID_KEY) !== id) visitorStorage()?.setItem(ANALYTICS_ID_KEY, id);
}
