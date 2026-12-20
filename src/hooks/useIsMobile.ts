import { useState, useEffect } from "react";
import { SHORT_BREAKPOINT } from "./useIsShort";

/**
 * Which windows get the phone shell (bottom tab bar) instead of the desktop / short layouts.
 * This hook is the single source of truth for that choice (App.tsx renders the shell when it is true).
 *
 * - Phones: up to 767px wide, any height (a phone held sideways that is narrower than 768px included).
 * - Tablets held upright: up to 1023px wide when the window is not short (taller than 500px), so the
 *   roster is not squeezed beside the fixed assistant pane.
 * - A short window (500px tall or less) from 768px wide keeps the compact "short" layout (ShiftManager).
 * - 1024px wide and up keeps the desktop layout.
 */
export const PHONE_MAX_WIDTH = 767;
export const TABLET_MAX_WIDTH = 1023;
export const MOBILE_MEDIA_QUERY =
  `(max-width: ${PHONE_MAX_WIDTH}px), ` +
  `(max-width: ${TABLET_MAX_WIDTH}px) and (min-height: ${SHORT_BREAKPOINT + 1}px)`;

/** The same rule as MOBILE_MEDIA_QUERY, for a window of the given size in CSS pixels. */
export function usesPhoneShell(width: number, height: number): boolean {
  return width <= PHONE_MAX_WIDTH || (width <= TABLET_MAX_WIDTH && height > SHORT_BREAKPOINT);
}

export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
  });

  useEffect(() => {
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);

  return isMobile;
}
