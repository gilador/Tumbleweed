/**
 * The "try it" demo: the whole app on seeded data that lives only in memory (service/demoSeed.ts).
 *
 * This module must stay the first import of main.tsx and import nothing from the app: loading it swaps
 * the browser's storage for in-memory stores before any other module (i18n, analytics, auth) reads it.
 * If the swap fails it throws, so the app never starts on the real storage by mistake.
 *
 * A framed app is always the demo, whatever its address: nothing that happens inside the landing
 * page's window (a link, a lost query) can turn it into the real app with the visitor's own data.
 */
export type DemoLanguage = "en" | "he";

export const DEMO_LIMITS = { people: 14, posts: 6, qualifications: 5, rosters: 1, nameLength: 30 } as const;

function readFramed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

const query = new URLSearchParams(typeof window === "undefined" ? "" : window.location?.search);

export const isFramed = readFramed();
export const isDemo = isFramed || query.get("demo") === "1";
export const demoLanguage: DemoLanguage = query.get("lang") === "he" ? "he" : "en";

function readLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const storageBeforeSwap = isDemo ? readLocalStorage() : null;

/**
 * The browser's own localStorage, in the demo too: only for the visitor's answer about analytics and the id that
 * goes with it (lib/analyticsConsent). Null where the browser blocks it in the demo.
 */
export const visitorStorage = (): Storage | null => (isDemo ? storageBeforeSwap : localStorage);

function createMemoryStorage(entries: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(entries));
  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(String(key)) ?? null,
    setItem: (key, value) => void values.set(String(key), String(value)),
    removeItem: (key) => void values.delete(String(key)),
    clear: () => values.clear(),
  };
}

if (isDemo) {
  // A real tab's change carries its own value in the event (a renewed Google token), past the swapped storage.
  window.addEventListener("storage", (e) => e.stopImmediatePropagation(), { capture: true });
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: createMemoryStorage({
      "tumbleweed-lang": demoLanguage,
      "tumbleweed-drive-connect-dismissed": "true",
    }),
  });
  Object.defineProperty(window, "sessionStorage", { configurable: true, value: createMemoryStorage() });
}
