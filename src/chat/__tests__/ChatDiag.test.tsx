import { renderToStaticMarkup } from "react-dom/server";
import type { EngineStatus } from "../model/engineTypes";
import { en, he } from "../model/strings";
import { resetLastParse, trackedParse } from "../model/parseDebug";

let mockStatus: EngineStatus = { phase: "ready" };
const mockEngine = {
  info: () => ({ backend: "wasm", multiThread: true, threads: 6, nCtx: 4096, llamaCpp: "b1234" }),
  parse: jest.fn(),
};

jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "en" } }),
}));
jest.mock("../model/useFreeTextMode", () => ({
  useFreeTextMode: () => ({ mode: "model", available: true, engine: mockEngine, status: mockStatus, retry: () => {}, setMode: () => {} }),
}));
jest.mock("../useChatSession", () => ({
  useChatSession: () => ({ messages: [], send: () => {}, choose: () => {}, decide: () => {}, busy: false }),
}));

import ChatPanel from "../ChatPanel";

const setSearch = (search: string | null) => {
  (globalThis as { window?: unknown }).window = search === null ? undefined : { location: { search } };
};
const panel = () => renderToStaticMarkup(<ChatPanel variant="column" />);

afterEach(() => {
  setSearch(null);
  resetLastParse();
  mockStatus = { phase: "ready" };
});

describe("diagnostics panel", () => {
  it("is absent without diag=1", () => {
    setSearch("");
    expect(panel()).not.toContain("chat-diag");
    setSearch("?diag=0");
    expect(panel()).not.toContain("chat-diag");
  });
  it("shows engine info and the last request with diag=1", async () => {
    setSearch("?x=1&diag=1");
    mockEngine.parse.mockResolvedValue({ raw: "{}", forms: null, ms: 2000, promptTokens: 900, cachedTokens: 100, outputTokens: 40, finishReason: "stop" });
    await trackedParse(mockEngine as never, {} as never, "hi");
    const html = panel();
    expect(html).toContain('data-testid="chat-diag"');
    expect(html).toContain('dir="ltr"');
    expect(html).toContain("backend: wasm");
    expect(html).toContain("threads: 6");
    expect(html).toContain("coi build: off");
    expect(html).toContain("ms: 2000");
    expect(html).toContain("promptTokens: 900");
    expect(html).toContain("cachedTokens: 100");
    expect(html).toContain("outputTokens: 40 (20.0 tok/s)");
    expect(html).toContain("finishReason: stop");
    expect(html).toContain("Copy");
  });
  it("shows the phase while downloading, and a failed request", async () => {
    setSearch("?diag=1");
    mockStatus = { phase: "downloading", loadedBytes: 100 * 1048576, totalBytes: 1000 * 1048576 };
    mockEngine.parse.mockRejectedValue(new Error("boom"));
    await expect(trackedParse(mockEngine as never, {} as never, "hi")).rejects.toThrow("boom");
    const html = panel();
    expect(html).toContain("phase: downloading 100 / 1000 MB");
    expect(html).toContain("last request: failed: boom");
    expect(html).not.toContain("backend:");
  });
});

describe("strings", () => {
  it("en and he keep identical keys", () => {
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });
});
