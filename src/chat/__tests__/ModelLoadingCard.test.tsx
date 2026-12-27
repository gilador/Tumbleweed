import { renderToStaticMarkup } from "react-dom/server";
import type { EngineStatus } from "../model/engineTypes";
import { en, he } from "../model/strings";

let mockStatus: EngineStatus = { phase: "idle" };
let mockEngine: object | null = null;

jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => ({ "chat.placeholder": "Write a request", "chat.send": "Send", "chat.title": "Assistant" })[k] ?? k, i18n: { language: "en" } }),
}));
jest.mock("../model/useFreeTextMode", () => ({
  useFreeTextMode: () => ({ mode: "model", available: true, engine: mockEngine, status: mockStatus, retry: () => {}, setMode: () => {} }),
}));
jest.mock("../useChatSession", () => ({
  useChatSession: () => ({ messages: [], send: () => {}, choose: () => {}, decide: () => {}, busy: false }),
}));

import ChatPanel, { EngineStatusView } from "../ChatPanel";

const card = (status: EngineStatus, T = en) =>
  renderToStaticMarkup(<EngineStatusView status={status} engine={null} onRetry={() => {}} onDownloadAnyway={() => {}} onAgree={() => {}} onDecline={() => {}} T={T} />);
const MB = 1024 * 1024;

describe("model loading card", () => {
  it("idle: spinner, title, indeterminate bar, no progressbar", () => {
    const html = card({ phase: "idle" });
    expect(html).toContain('data-testid="chat-model-status"');
    expect(html).toContain('data-phase="idle"');
    expect(html).toContain("Getting the model ready…");
    expect(html).toContain("animate-spin");
    expect(html).toContain("motion-reduce:animate-none");
    expect(html).toContain('data-testid="chat-model-indeterminate"');
    expect(html).not.toContain('role="progressbar"');
    expect(html).toContain('role="status" aria-live="polite"');
  });
  it("starting: title and the write-soon note", () => {
    const html = card({ phase: "starting" });
    expect(html).toContain('data-phase="starting"');
    expect(html).toContain("Getting the model ready…");
    expect(html).toContain("You can write in a moment");
    expect(html).toContain("chat-model-indeterminate");
  });
  it("downloading with total: percent, determinate bar, megabytes note", () => {
    const html = card({ phase: "downloading", loadedBytes: 430 * MB, totalBytes: 1000 * MB });
    expect(html).toContain('data-phase="downloading"');
    expect(html).toContain("Downloading the model… 43%");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain(`aria-valuenow="${430 * MB}"`);
    expect(html).toContain("width:43%");
    expect(html).not.toContain("chat-model-indeterminate");
    expect(html).toContain("430 of 1,000 MB · one-time download, kept on this device");
  });
  it("downloading without total: megabytes, indeterminate bar", () => {
    const html = card({ phase: "downloading", loadedBytes: 120 * MB, totalBytes: 0 });
    expect(html).toContain("Downloading the model… 120 MB");
    expect(html).not.toContain("%");
    expect(html).not.toContain('role="progressbar"');
    expect(html).toContain("chat-model-indeterminate");
  });
  it("an update does not use the first-download wording", () => {
    const html = card({ phase: "downloading", loadedBytes: 430 * MB, totalBytes: 1000 * MB, updating: true });
    expect(html).toContain("Updating the assistant (43%)");
    expect(html).not.toContain("Downloading the model");
    expect(html).not.toContain("one-time download");
    expect(html).toContain('role="progressbar"');
    const heHtml = card({ phase: "downloading", loadedBytes: 430 * MB, totalBytes: 1000 * MB, updating: true }, he);
    expect(heHtml).toContain("מעדכן את העוזר (43%)");
    expect(heHtml).not.toContain("מוריד את המודל");
  });
  it("data saver on an update tells the user the assistant needs a download", () => {
    const html = card({ phase: "needsDownload" });
    expect(html).toContain("Data saver is on. The assistant needs a 1.1 GB download.");
    expect(html).toContain('data-phase="needsDownload"');
    expect(html).toContain('data-testid="chat-model-retry"');
    expect(html).toContain('data-testid="chat-model-download"');
    expect(html).toContain("Download anyway");
    const heHtml = card({ phase: "needsDownload" }, he);
    expect(heHtml).toContain("חיסכון בנתונים פועל. העוזר צריך הורדה של 1.1 GB.");
    expect(heHtml).toContain("להוריד בכל זאת");
  });
  it("before the first download it asks, with the size; it says why replies will be slow", () => {
    const html = card({ phase: "needsConsent", slow: null });
    expect(html).toContain("Download the AI assistant?");
    expect(html).toContain("one-time 1.1 GB download, and what you write stays on this device");
    expect(html).toContain('data-testid="chat-model-consent"');
    expect(html).toContain('data-testid="chat-model-decline"');
    expect(html).not.toContain("15 seconds");
    const noGpu = card({ phase: "needsConsent", slow: "noGpu" });
    expect(noGpu).toContain("Download the AI assistant anyway?");
    expect(noGpu).toContain("This browser can&#x27;t use your graphics chip (GPU), so each reply can take 15 seconds or more.");
    expect(card({ phase: "needsConsent", slow: "phone" })).toContain("On phones the assistant runs without the graphics chip (GPU), so");
    expect(card({ phase: "needsConsent", slow: "phone" }, he)).toContain("בטלפון העוזר פועל בלי המעבד הגרפי (GPU)");
    const heHtml = card({ phase: "needsConsent", slow: "noGpu" }, he);
    expect(heHtml).toContain("להוריד את עוזר ה-AI בכל זאת?");
    expect(heHtml).toContain("הדפדפן הזה לא יכול להשתמש במעבד הגרפי (GPU), ולכן כל תשובה יכולה לקחת 15 שניות או יותר");
    expect(heHtml).toContain("לא, תודה");
  });
  it("a phone with little memory: it says that the assistant is not available there, with nothing to press", () => {
    const html = card({ phase: "unsupported" });
    expect(html).toContain('data-phase="unsupported"');
    expect(html).toContain("The assistant isn&#x27;t available on this device");
    expect(html).toContain("It needs more memory than this device has. You can still build the roster by hand");
    expect(html).not.toContain("<button");
    const heHtml = card({ phase: "unsupported" }, he);
    expect(heHtml).toContain("העוזר לא זמין במכשיר הזה");
    expect(heHtml).toContain("הוא צריך יותר זיכרון ממה שיש במכשיר. אפשר לבנות את הסידור ידנית");
  });
  it("after a crash while loading it says that the assistant is off and why, with a way to try again", () => {
    const html = card({ phase: "crashed" });
    expect(html).toContain('data-phase="crashed"');
    expect(html).toContain("The assistant is off");
    expect(html).toContain("The page closed while the assistant was loading, probably because this device is short of memory. You can still build the roster by hand");
    expect(html).toContain('data-testid="chat-model-retry"');
    expect(html).toContain("Retry");
    const heHtml = card({ phase: "crashed" }, he);
    expect(heHtml).toContain("העוזר כבוי");
    expect(heHtml).toContain("הדף נסגר בזמן שהעוזר נטען, כנראה כי אין מספיק זיכרון במכשיר. אפשר להמשיך לבנות את הסידור ידנית");
    expect(heHtml).toContain("לנסות שוב");
  });
  it("Hebrew texts", () => {
    expect(card({ phase: "downloading", loadedBytes: 430 * MB, totalBytes: 1000 * MB }, he)).toContain("מוריד את המודל… 43%");
    expect(card({ phase: "downloading", loadedBytes: 430 * MB, totalBytes: 1000 * MB }, he)).toContain("430 מתוך 1,000 מגה-בייט · הורדה חד-פעמית, נשמרת במכשיר");
    expect(card({ phase: "starting" }, he)).toContain("מכין את המודל…");
    expect(card({ phase: "starting" }, he)).toContain("עוד רגע אפשר לכתוב");
    expect(he.loadingPlaceholder).toBe("המודל נטען…");
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });
  it("ready and error keep their old markup", () => {
    const ready = card({ phase: "ready" });
    expect(ready).toContain("text-xs text-muted-foreground");
    expect(ready).not.toContain("data-phase");
    const err = card({ phase: "error", message: "boom" });
    expect(err).toContain("The model could not be loaded: boom");
    expect(err).toContain('data-testid="chat-model-retry"');
    expect(err).not.toContain("animate-spin");
  });
});

describe("composer while the model loads", () => {
  const panel = () => renderToStaticMarkup(<ChatPanel variant="column" framed={false} showTitle={false} />);
  const sendTag = (html: string) => html.match(/<button[^>]*data-testid="chat-send"[^>]*>/)?.[0] ?? "";
  const inputTag = (html: string) => html.match(/<input[^>]*data-testid="chat-input"[^>]*>/)?.[0] ?? "";

  for (const status of [{ phase: "idle" }, { phase: "starting" }, { phase: "downloading", loadedBytes: 1, totalBytes: 10 }] as EngineStatus[]) {
    it(`${status.phase}: send disabled, loading placeholder, card shown`, () => {
      mockStatus = status;
      mockEngine = null;
      const html = panel();
      expect(sendTag(html)).toContain('disabled=""');
      expect(inputTag(html)).toContain('placeholder="The model is loading…"');
      expect(inputTag(html)).not.toContain('disabled=""');
      expect(html).toContain(`data-phase="${status.phase}"`);
    });
  }
  it("canSend also requires the model not to be loading (source)", () => {
    const src = require("fs").readFileSync(require("path").join(__dirname, "..", "ChatPanel.tsx"), "utf8") as string;
    expect(src).toContain('const modelLoading = model && !state && free.status.phase !== "error" && !needsAnswer && !asksLater;');
    expect(src).toContain('!(model && !free.engine) && !modelLoading && !needsAnswer;');
  });
  it("ready: normal placeholder, no card", () => {
    mockStatus = { phase: "ready" };
    mockEngine = {};
    const html = panel();
    expect(inputTag(html)).toContain('placeholder="Write a request"');
    expect(html).not.toContain("chat-model-status");
  });
  it("needs a download: send stays off, and the sentence is not the loading placeholder", () => {
    mockStatus = { phase: "needsDownload" };
    mockEngine = {};
    const html = panel();
    expect(sendTag(html)).toContain('disabled=""');
    expect(inputTag(html)).not.toContain("The model is loading");
    expect(html).toContain("Data saver is on. The assistant needs a 1.1 GB download.");
    expect(html).toContain('data-testid="chat-model-retry"');
    expect(html).toContain('data-testid="chat-model-download"');
  });
  it("needs consent: send stays off, and the question shows", () => {
    mockStatus = { phase: "needsConsent", slow: null };
    mockEngine = {};
    const html = panel();
    expect(sendTag(html)).toContain('disabled=""');
    expect(inputTag(html)).not.toContain("The model is loading");
    expect(html).toContain('data-testid="chat-model-consent"');
  });
  it.each([
    ["after a crash", { phase: "crashed" }, "The assistant is off"],
    ["on a phone with little memory", { phase: "unsupported" }, "isn&#x27;t available on this device"],
  ] satisfies [string, EngineStatus, string][])("%s: send stays off, and the card shows", (_name, status, text) => {
    mockStatus = status;
    mockEngine = {};
    const html = panel();
    expect(sendTag(html)).toContain('disabled=""');
    expect(inputTag(html)).not.toContain("The model is loading");
    expect(html).toContain(text);
  });
  it("error: normal placeholder, retry row", () => {
    mockStatus = { phase: "error", message: "boom" };
    mockEngine = null;
    const html = panel();
    expect(inputTag(html)).toContain('placeholder="Write a request"');
    expect(html).toContain("chat-model-retry");
  });
});
