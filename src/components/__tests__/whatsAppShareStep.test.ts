import { readFileSync } from "fs";
import { resolve } from "path";
import * as en from "@/locales/en.json";
import * as he from "@/locales/he.json";

// Source-level guards for the WhatsApp Link-or-Text step (Jest runs in node, no DOM).
const STEP = readFileSync(resolve(__dirname, "../WhatsAppShareStep.tsx"), "utf8");
const POPUP = readFileSync(resolve(__dirname, "../SharePopup.tsx"), "utf8");

const NEW_KEYS = [
  "whatsAppChooseTitle",
  "whatsAppOptionLink",
  "whatsAppOptionLinkDesc",
  "whatsAppOptionText",
  "whatsAppOptionTextDesc",
  "whatsAppLinkWillUpdate",
  "whatsAppSendLink",
  "whatsAppSendAsText",
  "whatsAppLinkMessage",
  "whatsAppOptionPdf",
  "whatsAppOptionPdfDesc",
  "whatsAppSendAsPdf",
];

describe("SharePopup: WhatsApp opens a second step", () => {
  it("the WhatsApp row opens the step (when Google sign-in exists) instead of sharing at once", () => {
    const handler = POPUP.slice(POPUP.indexOf("const handleWhatsApp = () =>"), POPUP.indexOf("const closeWhatsAppStep"));
    expect(handler).toMatch(/if \(isGoogleAuthAvailable\) setWhatsAppStep\(true\)/);
    expect(handler).toMatch(/else void handleWhatsAppText\(\)/);
    expect(handler).not.toContain("window.open");
  });

  it("shows the step in place of the share options, in the same popup", () => {
    expect(POPUP).toMatch(/\{whatsAppStep \? \(\s*<WhatsAppShareStep/);
    expect(POPUP).toMatch(/onText=\{\(\) => void handleWhatsAppText\(\)\}/);
    expect(POPUP).toMatch(/roster=\{selectedRosters\[0\]\}/);
  });

  it("resets the step when the popup opens and returns focus to the WhatsApp row on back", () => {
    expect(POPUP).toMatch(/setWhatsAppStep\(false\);\s*\}\s*setOpen\(nextOpen\)/);
    expect(POPUP).toContain("ref={whatsAppRowRef}");
    expect(POPUP).toMatch(/whatsAppRowRef\.current\?\.focus\(\)/);
  });
});

describe("WhatsAppShareStep", () => {
  it("offers Link first, then Text, each a button with both lines inside", () => {
    const linkIdx = STEP.indexOf('title={t("whatsAppOptionLink")}');
    const textIdx = STEP.indexOf('title={t("whatsAppOptionText")}');
    expect(linkIdx).toBeGreaterThan(-1);
    expect(textIdx).toBeGreaterThan(linkIdx);
    expect(STEP).toContain('description={t("whatsAppOptionLinkDesc")}');
    expect(STEP).toContain('description={t("whatsAppOptionTextDesc")}');
    expect(STEP).toContain("<IconLink");
    expect(STEP).toContain("<IconMessage");
    const option = STEP.slice(STEP.indexOf("function OptionButton"));
    expect(option).toMatch(/<button[^>]*>[\s\S]*\{title\}[\s\S]*\{description\}[\s\S]*<\/button>/);
    expect(STEP).toMatch(/min-h-\[56px\]/);
    expect(STEP).toMatch(/OPTION_BUTTON =\s*"[^"]*w-full/);
  });

  it("Text runs the original share", () => {
    expect(STEP).toMatch(/onClick=\{onText\}/);
  });

  it("labels the second option truthfully: PDF file where it shares files, text otherwise", () => {
    const opt = STEP.slice(STEP.indexOf("{textSharesFiles ? ("), STEP.indexOf("</section>"));
    expect(opt).toMatch(
      /textSharesFiles \? \([\s\S]*<IconFileTypePdf[\s\S]*t\("whatsAppOptionPdf"\)[\s\S]*t\("whatsAppOptionPdfDesc"\)[\s\S]*\) : \([\s\S]*<IconMessage[\s\S]*t\("whatsAppOptionText"\)[\s\S]*t\("whatsAppOptionTextDesc"\)/
    );
    expect(STEP).toContain('{textSharesFiles ? t("whatsAppSendAsPdf") : t("whatsAppSendAsText")}');
  });

  it("the label and the handler use the one condition function", () => {
    expect(POPUP).toMatch(/export function sharesFilesOnThisDevice\(\): boolean \{\s*return isMobile && typeof navigator\.share === "function";\s*\}/);
    const handler = POPUP.slice(POPUP.indexOf("const handleWhatsAppText"), POPUP.indexOf("// Mobile"));
    expect(handler).toContain("if (!sharesFilesOnThisDevice()) {");
    expect(POPUP).toContain("textSharesFiles={sharesFilesOnThisDevice()}");
    // no second copy of the condition anywhere else
    expect(POPUP.match(/typeof navigator\.share/g)).toHaveLength(1);
    expect(STEP).not.toMatch(/navigator\.userAgent|typeof navigator\.share/);
  });

  it("reuses useLiveShare and does not call Google itself", () => {
    expect(STEP).toContain('import { useLiveShare } from "@/hooks/useLiveShare"');
    expect(STEP).toMatch(/useLiveShare\(roster, userShiftData, locale/);
    expect(STEP).not.toMatch(/createLiveSheet|publishLiveSheet|signInWithGoogle|googleapis/);
  });

  it("announces the step with a focusable heading and a labelled back button", () => {
    expect(STEP).toMatch(/<section aria-labelledby="whatsapp-step-title"/);
    expect(STEP).toMatch(/<h3\s+id="whatsapp-step-title"\s+ref=\{headingRef\}\s+tabIndex=\{-1\}/);
    expect(STEP).toContain('aria-label={t("back")}');
    expect(STEP).toMatch(/headingRef\.current\?\.focus\(\)/);
    expect(STEP).toMatch(/linkOptionRef\.current\?\.focus\(\)/);
  });

  it("shows the public notice before creating", () => {
    const create = STEP.slice(STEP.indexOf('step === "confirmCreate"'), STEP.indexOf('step === "publishing" ||'));
    expect(create).toContain('t("liveLinkPublicWarning")');
    expect(create).toContain('live.run("create")');
    expect(create.indexOf("liveLinkPublicWarning")).toBeLessThan(create.indexOf('live.run("create")'));
  });

  it("says the link will be updated while publishing, with the section's labels", () => {
    const pub = STEP.slice(STEP.indexOf('(step === "publishing" ||'), STEP.indexOf('step === "ready" &&'));
    expect(pub).toContain('t("whatsAppLinkWillUpdate")');
    expect(pub).toContain('t("liveLinkPublishing")');
    expect(STEP).toMatch(/shouldAutoPublish\(flow, triedPublishRef\.current\)/);
  });

  it("shows live-link errors the same way, with a way back to Text", () => {
    expect(STEP).toContain('SHEETS_API_DISABLED: "liveLinkErrorDisabled"');
    const err = STEP.slice(STEP.indexOf("{errorText && ("));
    expect(err).toMatch(/role="alert"/);
    expect(err).toMatch(/onClick=\{onText\}[\s\S]*t\("whatsAppSendAsText"\)/);
  });

  it("ends on a real wa.me anchor in a new tab (not an async window.open)", () => {
    expect(STEP).toMatch(
      /<a\s+href=\{buildWhatsAppUrl\(message\)\}\s+target="_blank"\s+rel="noopener noreferrer"/
    );
    expect(STEP).toContain('t("whatsAppSendLink")');
    // closing waits a tick so the anchor is still in the page when it navigates
    expect(STEP).toMatch(/setTimeout\(onDone, 0\)/);
  });

  it("opens WhatsApp in the same click when the link is already ready", () => {
    const choose = STEP.slice(STEP.indexOf("const handleChooseLink"), STEP.indexOf("const handleBackFromLink"));
    expect(choose).toMatch(/whatsAppLinkEntry\(flow\) === "openNow"[\s\S]*sendLink\(true\)/);
    const send = STEP.slice(STEP.indexOf("const sendLink"), STEP.indexOf("const handleChooseLink"));
    expect(send).not.toMatch(/\bawait\b/);
    expect(send).toContain('window.open(buildWhatsAppUrl(message), "_blank")');
    expect(send).toContain("navigator.share({ text: message })");
  });

  it("reports the link share to analytics", () => {
    expect(STEP).toMatch(/trackEvent\("whatsapp-link-shared"/);
  });
});

describe("WhatsApp step locale keys", () => {
  it("exist in both languages", () => {
    for (const key of NEW_KEYS) {
      expect((en as Record<string, unknown>)[key]).toEqual(expect.any(String));
      expect((he as Record<string, unknown>)[key]).toEqual(expect.any(String));
    }
  });

  it("en and he keep identical key sets (nested keys included)", () => {
    const paths = (o: unknown, prefix = ""): string[] =>
      typeof o === "object" && o !== null
        ? Object.entries(o)
            .filter(([k]) => !(prefix === "" && k === "default"))
            .flatMap(([k, v]) => paths(v, `${prefix}${k}.`))
        : [prefix];
    expect(paths(he).sort()).toEqual(paths(en).sort());
  });

  it("the link message has the name then the link on its own line, no emoji or em dash", () => {
    expect(he.whatsAppLinkMessage).toBe("סידור: {{name}}\n{{url}}");
    expect(en.whatsAppLinkMessage).toBe("Roster: {{name}}\n{{url}}");
    for (const key of NEW_KEYS) {
      for (const text of [(en as Record<string, unknown>)[key], (he as Record<string, unknown>)[key]] as string[]) {
        expect(text).not.toContain("—");
        expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    }
  });
});
