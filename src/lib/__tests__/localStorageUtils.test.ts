/**
 * Unit tests for localStorage utilities.
 */

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: jest.fn((key: string) => store[key] ?? null),
    setItem: jest.fn((key: string, value: string) => { store[key] = value; }),
    removeItem: jest.fn((key: string) => { delete store[key]; }),
    clear: jest.fn(() => { store = {}; }),
  };
})();
Object.defineProperty(global, "localStorage", { value: localStorageMock });

const mockDispatchEvent = jest.fn();
Object.defineProperty(global, "window", {
  value: { dispatchEvent: mockDispatchEvent },
});

// Mock crypto.subtle for checksum tests
Object.defineProperty(global, "crypto", {
  value: {
    subtle: {
      digest: jest.fn(async (_algo: string, data: ArrayBuffer) => {
        // Simple mock: return a fixed-length buffer based on input length
        const arr = new Uint8Array(32);
        const view = new Uint8Array(data as ArrayBuffer);
        for (let i = 0; i < view.length; i++) {
          arr[i % 32] ^= view[i];
        }
        return arr.buffer;
      }),
    },
  },
});

import {
  notifyPreferencesChanged,
  loadStateFromLocalStorage,
  saveStateToLocalStorage,
  computeChecksum,
  serializeShiftStateForStorage,
  parseStoredShiftState,
  LOCAL_STORAGE_KEY,
  DRIVE_ROSTER_CHECKSUM_KEY,
  DRIVE_PREFS_CHECKSUM_KEY,
} from "../localStorageUtils";

beforeEach(() => {
  jest.clearAllMocks();
  localStorageMock.clear();
});

describe("localStorageUtils", () => {
  describe("notifyPreferencesChanged", () => {
    it("dispatches preferences-changed event", () => {
      notifyPreferencesChanged();
      expect(mockDispatchEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: "preferences-changed" })
      );
    });
  });

  describe("loadStateFromLocalStorage", () => {
    it("returns null for missing key", async () => {
      const result = await loadStateFromLocalStorage("nonexistent");
      expect(result).toBeNull();
    });

    it("returns parsed data for existing key", async () => {
      localStorageMock.setItem("test-key", JSON.stringify({ foo: "bar" }));
      const result = await loadStateFromLocalStorage("test-key");
      expect(result).toEqual({ foo: "bar" });
    });
  });

  describe("saveStateToLocalStorage", () => {
    it("serializes and saves data", async () => {
      await saveStateToLocalStorage("test-key", { hello: "world" });
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        "test-key",
        '{"hello":"world"}'
      );
    });
  });

  describe("roster state (LOCAL_STORAGE_KEY) is stored compactly", () => {
    const cell = (p: number, h: number, availability = true) => ({ postID: `post-${p}`, hourID: `hour-${h}`, availability });
    const grid = (offP = -1, offH = -1) =>
      [1, 2, 3].map((p) => [1, 2, 3, 4].map((h) => cell(p, h, !(p === offP && h === offH))));
    const state = {
      rosters: [
        {
          id: "default-roster",
          posts: [1, 2, 3].map((p) => ({ id: `post-${p}`, value: `P${p}` })),
          hours: [1, 2, 3, 4].map((h) => ({ id: `hour-${h}`, value: `H${h}` })),
          cachedWeeklyState: null,
        },
      ],
      activeRosterId: "default-roster",
      userShiftData: [
        { user: { id: "worker-1", name: "A" }, constraints: grid(), constraintsByRoster: { "default-roster": grid() }, totalAssignments: 0 },
        { user: { id: "worker-2", name: "B" }, constraints: grid(2, 3), constraintsByRoster: { "default-roster": grid(2, 3) }, totalAssignments: 1 },
      ],
      hasInitialized: true,
      selectedShiftCount: null,
    };

    it("save -> load returns data deep-equal (and byte-identical) to the input", async () => {
      await saveStateToLocalStorage(LOCAL_STORAGE_KEY, state);
      const stored = localStorageMock.setItem.mock.calls[0][1] as string;
      expect(stored.length).toBeLessThan(JSON.stringify(state).length);
      expect(JSON.parse(stored).__format).toBe("compact-1");
      const loaded = await loadStateFromLocalStorage(LOCAL_STORAGE_KEY);
      expect(loaded).toEqual(state);
      expect(JSON.stringify(loaded)).toBe(JSON.stringify(state));
    });

    it("loads data saved verbosely by older versions", async () => {
      localStorageMock.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
      expect(await loadStateFromLocalStorage(LOCAL_STORAGE_KEY)).toEqual(state);
    });

    it("keeps other keys verbose", async () => {
      await saveStateToLocalStorage("other-key", state);
      expect(localStorageMock.setItem).toHaveBeenCalledWith("other-key", JSON.stringify(state));
    });

    it("serialize/parse helpers round-trip", () => {
      expect(parseStoredShiftState(serializeShiftStateForStorage(state))).toEqual(state);
    });
  });

  describe("computeChecksum", () => {
    it("returns a hex string", async () => {
      const hash = await computeChecksum({ foo: "bar" });
      expect(hash).toMatch(/^[0-9a-f]+$/);
    });

    it("returns same hash for same input", async () => {
      const h1 = await computeChecksum({ a: 1, b: 2 });
      const h2 = await computeChecksum({ a: 1, b: 2 });
      expect(h1).toBe(h2);
    });

    it("returns different hash for different input", async () => {
      const h1 = await computeChecksum({ a: 1 });
      const h2 = await computeChecksum({ a: 2 });
      expect(h1).not.toBe(h2);
    });
  });

  describe("exported constants", () => {
    it("exports correct keys", () => {
      expect(LOCAL_STORAGE_KEY).toBe("pakal-shmira-shiftState");
      expect(DRIVE_ROSTER_CHECKSUM_KEY).toBe("tumbleweed-drive-roster-checksum");
      expect(DRIVE_PREFS_CHECKSUM_KEY).toBe("tumbleweed-drive-prefs-checksum");
    });
  });
});
