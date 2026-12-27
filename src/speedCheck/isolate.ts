/**
 * The speed check runs the real app on a made-up roster, on an address where the visitor may have a roster of
 * their own. This gives the app empty in-memory storage and hides IndexedDB, where rosters are saved. It must run
 * before any module of the app is loaded. The browser's file storage stays: the model file is kept there.
 */
export function isolateStorage(entries: Record<string, string>): void {
  const values = new Map(Object.entries(entries));
  const storage: Storage = {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(String(key)) ?? null,
    setItem: (key, value) => void values.set(String(key), String(value)),
    removeItem: (key) => void values.delete(String(key)),
    clear: () => values.clear(),
  };
  window.addEventListener("storage", (e) => e.stopImmediatePropagation(), { capture: true });
  Object.defineProperty(window, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined });
}

/** Scheduler-only runs: the assistant finds no file storage, so it stops before it downloads or starts anything. */
export function blockModel(): void {
  const refuse = () => Promise.reject(new Error("left out of this speed check"));
  Object.defineProperty(navigator.storage, "getDirectory", { configurable: true, value: refuse });
}
