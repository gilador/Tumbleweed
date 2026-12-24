import { readFileSync } from "fs";
import { resolve } from "path";
import * as en from "@/locales/en.json";
import * as he from "@/locales/he.json";

// Source-level guards for the live link UI (Jest runs in node, no DOM).
const POPUP = readFileSync(resolve(__dirname, "../SharePopup.tsx"), "utf8");
const SECTION = readFileSync(resolve(__dirname, "../LiveLinkSection.tsx"), "utf8");
const HOOK = readFileSync(resolve(__dirname, "../../hooks/useLiveShare.ts"), "utf8");

describe("SharePopup: live link option", () => {
  it("is shown whenever Google sign-in exists in the build, not only with a token", () => {
    expect(POPUP).toMatch(/\{isGoogleAuthAvailable && \(\s*<LiveLinkSection/);
    const block = POPUP.slice(POPUP.indexOf("{isGoogleAuthAvailable && ("), POPUP.indexOf("<LiveLinkSection"));
    expect(block).not.toMatch(/hasGoogleDriveAccess|showDriveOption/);
  });

  it("no longer offers export to Drive, and keeps the live link section", () => {
    expect(POPUP).not.toContain("exportScheduleToDrive");
    expect(POPUP).not.toMatch(/handleDriveExport|IconBrandGoogleDrive|onCopied/);
    expect(POPUP).toContain("<LiveLinkSection");
  });

  it("applies to the first selected roster and names it when there are several", () => {
    expect(POPUP).toMatch(/roster=\{selectedRosters\[0\]\}/);
    expect(POPUP).toMatch(/showRosterName=\{allRosters\.length > 1\}/);
  });
});

describe("LiveLinkSection", () => {
  it("asks to sign in when there is no token, explaining why", () => {
    expect(SECTION).toMatch(/!live\.signedIn \?/);
    expect(SECTION).toContain('t("liveLinkSignInWhy")');
    expect(SECTION).toMatch(/onClick=\{live\.signIn\}/);
  });

  it("continues on its own after sign-in (the token event flips signedIn and runs a pending retry)", () => {
    expect(HOOK).toContain('addEventListener("storage-token-renewed", onToken)');
    expect(HOOK).toMatch(/setSignedIn\(true\)/);
    expect(HOOK).toMatch(/if \(retry\) void runRef\.current\(retry\)/);
  });

  it("goes back to the share options on cancel or failure", () => {
    expect(HOOK).toContain("SIGN_IN_FAILED_EVENT");
    expect(SECTION).toMatch(/onSignInEnded: \(outcome\) => \{\s*setOpen\(false\);\s*setSignInFailed\(outcome === "failed"\);/);
  });

  it("warns that the link is public before creating it", () => {
    const createStep = SECTION.slice(SECTION.indexOf("Step 2"), SECTION.indexOf("Step 3"));
    expect(createStep).toContain('t("liveLinkPublicWarning")');
    expect(createStep).toContain('live.run("create")');
  });

  it("shows the unpublished note with a publish button, and a quiet up-to-date state", () => {
    expect(SECTION).toMatch(/live\.hasUnpublishedChanges[\s\S]*t\("liveLinkUnpublished"\)[\s\S]*live\.run\("publish"\)/);
    // up to date is a quiet status line, not a button
    expect(SECTION).toMatch(/<span role="status"[^>]*>\s*<IconCheck[^>]*\/>\s*\{t\("liveLinkUpToDate"\)\}/);
    expect(SECTION).not.toMatch(/<button disabled[^>]*>\s*<IconCheck/);
  });

  it("asks before stopping sharing", () => {
    expect(SECTION).toMatch(/setConfirmStop\(true\)/);
    const confirm = SECTION.slice(SECTION.indexOf("{confirmStop ? ("), SECTION.indexOf(") : (", SECTION.indexOf("{confirmStop ? (")));
    expect(confirm).toContain('t("liveLinkStopConfirm")');
    expect(confirm).toContain("onClick={handleStop}");
  });

  it("opens the link safely and shows errors as alerts", () => {
    expect(SECTION).toMatch(/target="_blank"\s+rel="noopener"/);
    // Copy and open are icon buttons, so each carries its name for screen readers.
    expect(SECTION).toContain('aria-label={t("liveLinkCopy")}');
    expect(SECTION).toContain('aria-label={t("liveLinkOpen")}');
    expect(SECTION).toMatch(/role="alert"/);
    expect(SECTION).toContain('SHEETS_API_DISABLED: "liveLinkErrorDisabled"');
  });

  it("names the owner's account when another one is signed in, checked before Drive is asked", () => {
    expect(SECTION).toContain('WRONG_ACCOUNT: "liveLinkErrorWrongAccount"');
    expect(SECTION).toContain("t(ERROR_KEYS[live.error], { email: live.record?.ownerEmail })");
    expect(HOOK).toMatch(
      /const email = await getTokenEmail\(\);\s*if \(current\) assertLiveLinkOwner\(current, email\);[\s\S]*publishLiveSheet\([\s\S]*nextRecord\([^)]*, email\)/
    );
    // useAuth's user lags behind a new token
    expect(HOOK).toContain("const { signInWithGoogle } = useAuth();");
    expect(HOOK).toContain("await stopLiveLink(roster.id);");
    for (const locale of [en, he]) expect(locale.liveLinkErrorWrongAccount).toContain("{{email}}");
  });

  it("never publishes on its own: run is only called from click handlers", () => {
    const runs = SECTION.match(/live\.run\(/g) ?? [];
    const inClicks = SECTION.match(/onClick=\{\(\) => live\.run\(/g) ?? [];
    // create, publish from buttons; stop from handleStop
    expect(inClicks.length).toBe(2);
    expect(runs.length).toBe(3);
    expect(HOOK).not.toMatch(/useEffect\([^)]*run\(/);
  });

  it("keeps touch targets at least 44px", () => {
    expect(SECTION).toMatch(/PRIMARY_BUTTON =\s*"[^"]*min-h-\[44px\]/);
    expect(SECTION).toMatch(/SECONDARY_BUTTON =\s*"[^"]*min-h-\[44px\]/);
    expect(SECTION).toMatch(/TEXT_BUTTON =\s*"[^"]*min-h-\[44px\]/);
  });
});

describe("live link locale keys", () => {
  const keys = (o: object) => Object.keys(o).filter((k) => k.startsWith("liveLink") || k.startsWith("liveSheet"));

  it("exist in both locales with identical key sets", () => {
    expect(keys(he).sort()).toEqual(keys(en).sort());
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
    expect(keys(en).length).toBeGreaterThanOrEqual(30);
  });

  it("every key used by the section exists", () => {
    const used = Array.from(SECTION.matchAll(/"(liveLink[A-Za-z]*)"/g)).map((m) => m[1]);
    for (const k of used) {
      expect((en as Record<string, unknown>)[k]).toBeDefined();
      expect((he as Record<string, unknown>)[k]).toBeDefined();
    }
  });

  it("has the agreed Hebrew texts and no em dashes", () => {
    expect((he as any).liveLinkPublicWarning).toBe("כל מי שמקבל את הקישור יוכל לראות את הסידור");
    expect((he as any).liveLinkStopConfirm).toBe("הקישור יפסיק לעבוד למי שקיבל אותו, והקובץ יעבור לאשפה ב-Drive שלכם");
    expect((he as any).liveLinkErrorDisabled).toBe("שיתוף בקישור חי עדיין לא הופעל באפליקציה. נסו שוב מאוחר יותר.");
    for (const k of keys(en)) {
      expect((en as any)[k]).not.toContain("—");
      expect((he as any)[k]).not.toContain("—");
    }
  });
});
