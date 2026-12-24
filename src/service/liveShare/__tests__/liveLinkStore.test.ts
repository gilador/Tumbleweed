const store: Record<string, string> = {};
Object.defineProperty(global, "localStorage", {
  value: {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
  },
});

import {
  LIVE_LINKS_STORAGE_KEY,
  clearLiveLink,
  getLiveLink,
  hasUnpublishedChanges,
  nextRecord,
  setLiveLink,
} from "../liveLinkStore";

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
});

describe("liveLinkStore", () => {
  it("keeps one record per roster in its own localStorage key", () => {
    const rec = nextRecord(null, "f1", new Date("2026-12-19T10:00:00Z"), "sig", "dana@example.test");
    setLiveLink("r1", rec);
    expect(getLiveLink("r1")).toEqual(rec);
    expect(getLiveLink("r2")).toBeNull();
    expect(Object.keys(JSON.parse(store[LIVE_LINKS_STORAGE_KEY]))).toEqual(["r1"]);
    clearLiveLink("r1");
    expect(getLiveLink("r1")).toBeNull();
  });

  it("survives a broken stored value", () => {
    store[LIVE_LINKS_STORAGE_KEY] = "{not json";
    expect(getLiveLink("r1")).toBeNull();
    store[LIVE_LINKS_STORAGE_KEY] = JSON.stringify({ r1: { fileId: 3 } });
    expect(getLiveLink("r1")).toBeNull();
  });

  it("moves the last publish time to previous on the next publish", () => {
    const first = nextRecord(null, "f1", new Date("2026-12-19T10:00:00Z"), "a", "dana@example.test");
    expect(first.previousPublishedAt).toBeNull();
    const second = nextRecord(first, "f1", new Date("2026-12-19T11:00:00Z"), "b", "dana@example.test");
    expect(second).toEqual({
      fileId: "f1",
      lastPublishedAt: "2026-12-19T11:00:00.000Z",
      previousPublishedAt: "2026-12-19T10:00:00.000Z",
      publishedSignature: "b",
      ownerEmail: "dana@example.test",
    });
  });

  it("reads a record stored without an owner, and the next publish adds it", () => {
    const old = { fileId: "f1", lastPublishedAt: "2026-12-19T10:00:00.000Z", previousPublishedAt: null, publishedSignature: "a" };
    store[LIVE_LINKS_STORAGE_KEY] = JSON.stringify({ r1: old });
    expect(getLiveLink("r1")).toEqual(old);
    expect(nextRecord(getLiveLink("r1"), "f1", new Date(), "b", "dana@example.test").ownerEmail).toBe("dana@example.test");
  });

  it("detects unpublished changes by signature", () => {
    const rec = nextRecord(null, "f1", new Date(), "a", "dana@example.test");
    expect(hasUnpublishedChanges(rec, "a")).toBe(false);
    expect(hasUnpublishedChanges(rec, "b")).toBe(true);
    expect(hasUnpublishedChanges(null, "b")).toBe(false);
  });
});
