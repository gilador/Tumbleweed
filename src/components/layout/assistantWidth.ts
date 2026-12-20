/** The assistant column's user-chosen width (desktop arrangement C): bounds, math and storage. */

export const ASSISTANT_MIN_WIDTH = 300;
export const ASSISTANT_MAX_FRACTION = 0.44;
export const ASSISTANT_MAX_FLOOR = 420;
export const ASSISTANT_WIDTH_KEY = "ui.assistantWidth";

/** The widest the column may be: 44% of the row, at least 420px. */
export function maxAssistantWidth(rowWidth: number): number {
  return Math.max(rowWidth * ASSISTANT_MAX_FRACTION, ASSISTANT_MAX_FLOOR);
}

/** The width when the user has chosen none: halfway between the narrowest and the widest. */
export function defaultAssistantWidth(rowWidth: number): number {
  return (ASSISTANT_MIN_WIDTH + maxAssistantWidth(rowWidth)) / 2;
}

export function clampAssistantWidth(px: number, rowWidth: number): number {
  return Math.min(Math.max(px, ASSISTANT_MIN_WIDTH), maxAssistantWidth(rowWidth));
}

/** The stored width in px, or null when missing or invalid. */
export function readAssistantWidth(): number | null {
  try {
    const raw = localStorage.getItem(ASSISTANT_WIDTH_KEY);
    if (raw === null || raw.trim() === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** Stores the width (rounded to whole px); null removes it. Storage errors are ignored. */
export function writeAssistantWidth(px: number | null): void {
  try {
    if (px === null) localStorage.removeItem(ASSISTANT_WIDTH_KEY);
    else localStorage.setItem(ASSISTANT_WIDTH_KEY, String(Math.round(px)));
  } catch {
    /* private mode: the width just is not remembered */
  }
}
