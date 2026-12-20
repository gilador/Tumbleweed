import {
  buildLinkShareText,
  buildWhatsAppUrl,
  shouldAutoPublish,
  whatsAppLinkEntry,
  whatsAppLinkStep,
  type LinkFlowState,
} from "../whatsAppShare";

const he = ({ name, url }: { name: string; url: string }) => `סידור: ${name}\n${url}`;
const URL_ = "https://docs.google.com/spreadsheets/d/abc123/edit?usp=sharing";

const READY: LinkFlowState = {
  signedIn: true,
  hasRecord: true,
  hasUnpublishedChanges: false,
  busy: null,
  error: null,
};

describe("buildWhatsAppUrl", () => {
  it("builds a wa.me address with the text encoded", () => {
    expect(buildWhatsAppUrl("hello")).toBe("https://wa.me/?text=hello");
  });

  it("encodes Hebrew, new lines, spaces and reserved characters", () => {
    const text = "סידור: בוקר & ערב\n?a=1#x+y";
    const url = buildWhatsAppUrl(text);
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    const encoded = url.slice("https://wa.me/?text=".length);
    expect(encoded).not.toMatch(/[ &#?\n+]/);
    expect(encoded).toContain("%0A");
    expect(decodeURIComponent(encoded)).toBe(text);
  });

  it("keeps a link inside the text intact after decoding", () => {
    const encoded = buildWhatsAppUrl(URL_).slice("https://wa.me/?text=".length);
    expect(encoded).toContain("%3F");
    expect(decodeURIComponent(encoded)).toBe(URL_);
  });
});

describe("buildLinkShareText", () => {
  it("puts the roster name on the first line and the link on its own line", () => {
    expect(buildLinkShareText(URL_, "משמרות שבוע 3", he)).toBe(`סידור: משמרות שבוע 3\n${URL_}`);
  });

  it("is just the link when the roster has no name", () => {
    expect(buildLinkShareText(URL_, "", he)).toBe(URL_);
    expect(buildLinkShareText(URL_, "   ", he)).toBe(URL_);
    expect(buildLinkShareText(URL_, undefined, he)).toBe(URL_);
    expect(buildLinkShareText(URL_, null, he)).toBe(URL_);
  });

  it("trims the name", () => {
    expect(buildLinkShareText(URL_, "  Kitchen  ", ({ name, url }) => `Roster: ${name}\n${url}`)).toBe(
      `Roster: Kitchen\n${URL_}`
    );
  });

  it("round-trips through the WhatsApp URL", () => {
    const text = buildLinkShareText(URL_, "צוות א", he);
    expect(decodeURIComponent(buildWhatsAppUrl(text).slice("https://wa.me/?text=".length))).toBe(text);
  });
});

describe("whatsAppLinkEntry", () => {
  it("opens WhatsApp directly when signed in with an up-to-date link", () => {
    expect(whatsAppLinkEntry(READY)).toBe("openNow");
  });

  it("runs the flow when not signed in", () => {
    expect(whatsAppLinkEntry({ ...READY, signedIn: false })).toBe("flow");
  });

  it("runs the flow when there is no link yet", () => {
    expect(whatsAppLinkEntry({ ...READY, hasRecord: false })).toBe("flow");
  });

  it("runs the flow when the link is behind the roster", () => {
    expect(whatsAppLinkEntry({ ...READY, hasUnpublishedChanges: true })).toBe("flow");
  });

  it("runs the flow while something is in progress", () => {
    expect(whatsAppLinkEntry({ ...READY, busy: "publish" })).toBe("flow");
  });
});

describe("whatsAppLinkStep", () => {
  it("asks to sign in when there is no token", () => {
    expect(whatsAppLinkStep({ ...READY, signedIn: false })).toBe("signIn");
    expect(whatsAppLinkStep({ ...READY, signedIn: false, hasRecord: false })).toBe("signIn");
  });

  it("asks to sign in again when the token expired mid-action", () => {
    expect(whatsAppLinkStep({ ...READY, signedIn: false, error: "DRIVE_TOKEN_EXPIRED", hasUnpublishedChanges: true })).toBe(
      "signIn"
    );
  });

  it("shows the create step (with its public notice) when there is no link", () => {
    expect(whatsAppLinkStep({ ...READY, hasRecord: false })).toBe("confirmCreate");
  });

  it("stays on the create step after a create error, so it can be retried", () => {
    expect(whatsAppLinkStep({ ...READY, hasRecord: false, error: "SHEETS_API_DISABLED" })).toBe("confirmCreate");
  });

  it("shows progress while creating", () => {
    expect(whatsAppLinkStep({ ...READY, hasRecord: false, busy: "create" })).toBe("creating");
  });

  it("publishes when the link is behind the roster", () => {
    expect(whatsAppLinkStep({ ...READY, hasUnpublishedChanges: true })).toBe("publishing");
    expect(whatsAppLinkStep({ ...READY, hasUnpublishedChanges: true, busy: "publish" })).toBe("publishing");
  });

  it("shows the error when publishing failed", () => {
    expect(whatsAppLinkStep({ ...READY, hasUnpublishedChanges: true, error: "FAILED" })).toBe("error");
  });

  it("is ready when the link is up to date", () => {
    expect(whatsAppLinkStep(READY)).toBe("ready");
  });

  it("is ready right after a successful create or publish", () => {
    // after create: record set, signature stored, busy cleared
    expect(whatsAppLinkStep({ ...READY, error: null })).toBe("ready");
  });
});

describe("shouldAutoPublish", () => {
  const BEHIND = { ...READY, hasUnpublishedChanges: true };

  it("publishes a link that is behind, once", () => {
    expect(shouldAutoPublish(BEHIND, false)).toBe(true);
    expect(shouldAutoPublish(BEHIND, true)).toBe(false);
  });

  it("does not publish without a token, a link, or while busy", () => {
    expect(shouldAutoPublish({ ...BEHIND, signedIn: false }, false)).toBe(false);
    expect(shouldAutoPublish({ ...BEHIND, hasRecord: false }, false)).toBe(false);
    expect(shouldAutoPublish({ ...BEHIND, busy: "publish" }, false)).toBe(false);
  });

  it("does nothing when the link is up to date", () => {
    expect(shouldAutoPublish(READY, false)).toBe(false);
  });

  it("does not retry in a loop after a failure in the same visit", () => {
    expect(shouldAutoPublish({ ...BEHIND, error: "FAILED" }, true)).toBe(false);
  });
});
