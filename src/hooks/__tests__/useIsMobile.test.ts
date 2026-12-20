// Which window sizes get the phone shell. The rule lives in useIsMobile (MOBILE_MEDIA_QUERY) and is
// mirrored by the pure usesPhoneShell(width, height) so it can be checked here without a DOM.

import { readFileSync } from "fs";
import { resolve } from "path";
import {
  MOBILE_MEDIA_QUERY,
  PHONE_MAX_WIDTH,
  TABLET_MAX_WIDTH,
  usesPhoneShell,
} from "../useIsMobile";
import { SHORT_BREAKPOINT } from "../useIsShort";

describe("phone shell rule", () => {
  it.each([
    // phones held upright
    [360, 740, true],
    [390, 844, true],
    [430, 932, true],
    // phones held sideways narrower than 768px keep the phone shell
    [740, 360, true],
    [667, 375, true],
    // tablets held upright now get the phone shell
    [768, 1024, true],
    [800, 1280, true],
    [820, 1180, true],
    [1023, 768, true],
    // short windows from 768px wide keep the compact short layout (not the phone shell)
    [768, 375, false],
    [844, 390, false],
    [932, 430, false],
    [1023, 500, false],
    // 1024px and wider keep the desktop layout
    [1024, 768, false],
    [1180, 820, false],
    [1280, 800, false],
    [1440, 900, false],
  ])("%ix%i -> phone shell %s", (w, h, expected) => {
    expect(usesPhoneShell(w, h)).toBe(expected);
  });

  it("uses the 767 / 1023 / 500 breakpoints", () => {
    expect(PHONE_MAX_WIDTH).toBe(767);
    expect(TABLET_MAX_WIDTH).toBe(1023);
    expect(SHORT_BREAKPOINT).toBe(500);
  });

  it("the media query says the same thing as usesPhoneShell", () => {
    expect(MOBILE_MEDIA_QUERY).toBe(
      "(max-width: 767px), (max-width: 1023px) and (min-height: 501px)"
    );
  });

  it("the hook reads that query and listens for changes; it is false without a window", () => {
    const src = readFileSync(resolve(__dirname, "../useIsMobile.ts"), "utf8");
    expect(src).toMatch(/window\.matchMedia\(MOBILE_MEDIA_QUERY\)/);
    expect(src).toMatch(/addEventListener\("change"/);
    expect(src).toMatch(/typeof window === "undefined"\) return false/);
  });

  it("App renders the phone shell from this hook alone", () => {
    const app = readFileSync(resolve(__dirname, "../../App.tsx"), "utf8");
    expect(app).toMatch(/const isMobile = useIsMobile\(\)/);
    expect(app).toMatch(/if \(isMobile\) \{[\s\S]{0,400}<MobileShell \/>/);
  });
});
