/**
 * Which desktop layout to render. Every user gets arrangement C.
 *
 * LEGACY: the old desktop layout (returned as `current`) is selected only when localStorage `ui.layoutVariant`
 * holds exactly "legacy-e2e". Nothing in the app writes it; only the desktop browser tests set it
 * (tests/e2e/helpers.ts and a few specs), because they have not been migrated to layout C yet.
 * Delete this file, the `current` value and the old layout together when those tests are migrated.
 */
import { useState } from "react";

export type LayoutVariant = "c" | "current";

export const LAYOUT_VARIANT_KEY = "ui.layoutVariant";
export const LEGACY_LAYOUT_VALUE = "legacy-e2e";

/**
 * The legacy layout is selected only when the key holds exactly "legacy-e2e". Values the retired
 * layout prototype may have left in a real browser ("current", "a", "b", "c") all mean C, as does nothing.
 */
export function readLayoutVariant(): LayoutVariant {
  try {
    return globalThis.localStorage?.getItem(LAYOUT_VARIANT_KEY) === LEGACY_LAYOUT_VALUE ? "current" : "c";
  } catch {
    return "c";
  }
}

/** The layout variant, read once per mounted caller (nothing changes it at runtime). */
export function useLayoutVariant(): LayoutVariant {
  const [variant] = useState(readLayoutVariant);
  return variant;
}
