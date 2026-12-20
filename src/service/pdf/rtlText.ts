/**
 * Visual ordering of mixed Hebrew / Latin / number text for jsPDF.
 *
 * jsPDF draws a string's glyphs strictly left to right, so a Hebrew string has to be handed over in
 * *visual* order. `toVisualOrder` is a compact implementation of the Unicode Bidirectional Algorithm
 * (UAX #9) for the cases a roster has: Hebrew, Latin, digits, common separators and brackets, no
 * explicit embeddings. It reverses the Hebrew runs and the run order, but keeps every number and
 * Latin run in its own reading order and keeps spaces where they belong ("עובד 12", not "עובד21").
 *
 * jsPDF (2.x and later) also runs its own BiDi pass on every string it draws (a `postProcessText`
 * hook that treats input as visual and reorders it again). Text produced here must therefore be
 * drawn with `VISUAL_TEXT_OPTIONS`, which makes that pass a no-op; otherwise the digits come out
 * reversed a second time.
 */

import type { jsPDF } from "jspdf";

/** Pass to `doc.text(...)` so jsPDF's built-in BiDi pass leaves already-visual text alone. */
export const VISUAL_TEXT_OPTIONS = { isInputVisual: true, isOutputVisual: true } as const;

const VISUAL_TEXT_WRAPPED = Symbol("visualTextWrapped");

/**
 * Make every `doc.text(...)` call on this document skip jsPDF's BiDi pass, including the calls
 * jspdf-autotable makes internally (which take no options). Use when all text is already visual.
 */
export function keepTextVisual(doc: jsPDF): void {
  const target = doc as unknown as { text: (...args: unknown[]) => unknown; [VISUAL_TEXT_WRAPPED]?: true };
  if (target[VISUAL_TEXT_WRAPPED]) return;
  const original = target.text.bind(doc);
  target.text = (text, x, y, options, transform) =>
    original(text, x, y, { ...((options as object | undefined) ?? {}), ...VISUAL_TEXT_OPTIONS }, transform);
  target[VISUAL_TEXT_WRAPPED] = true;
}

type BidiClass = "L" | "R" | "EN" | "AN" | "ES" | "ET" | "CS" | "WS" | "ON" | "NSM";

const STRONG_RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const BIDI_CONTROLS = /[‎‏‪-‮⁦-⁩]/g;
const LETTER = /\p{L}/u;
const MARK = /\p{M}/u;

const MIRRORED: Record<string, string> = {
  "(": ")",
  ")": "(",
  "[": "]",
  "]": "[",
  "{": "}",
  "}": "{",
  "<": ">",
  ">": "<",
  "«": "»",
  "»": "«",
};

function classify(ch: string): BidiClass {
  const c = ch.codePointAt(0) ?? 0;
  if (c >= 0x30 && c <= 0x39) return "EN";
  if (MARK.test(ch)) return "NSM";
  if (STRONG_RTL.test(ch)) return "R";
  if (ch === "+" || ch === "-" || c === 0x2212) return "ES";
  if ("#$%°¢£¤¥".includes(ch) || (c >= 0x20a0 && c <= 0x20cf)) return "ET";
  if (",.:/".includes(ch) || c === 0xa0) return "CS";
  if (ch === " " || ch === "\t") return "WS";
  if (LETTER.test(ch)) return "L";
  return "ON";
}

const isNeutral = (t: BidiClass) => t === "WS" || t === "ON";
/** For neutral resolution (N1) numbers count as right-to-left. */
const strongDir = (t: BidiClass): "L" | "R" | null =>
  t === "L" ? "L" : t === "R" || t === "EN" || t === "AN" ? "R" : null;

/**
 * Reorder `text` (logical order) into the visual left-to-right order jsPDF draws in.
 * `rtl` is the paragraph direction: true for a Hebrew document, false for an English one.
 * Strings without any right-to-left letter are returned unchanged.
 */
export function toVisualOrder(text: string, rtl: boolean): string {
  const clean = text.replace(BIDI_CONTROLS, "");
  if (!STRONG_RTL.test(clean)) return clean;

  const chars = [...clean];
  const n = chars.length;
  const sos: BidiClass = rtl ? "R" : "L";
  const types = chars.map(classify);

  // W1: a combining mark takes the type of the character before it
  for (let i = 0; i < n; i++) {
    if (types[i] === "NSM") types[i] = i === 0 ? sos : types[i - 1];
  }
  // W2: a number after right-to-left text is an Arabic-style number (kept LTR inside an RTL run)
  let lastStrong: BidiClass = sos;
  for (let i = 0; i < n; i++) {
    if (types[i] === "L" || types[i] === "R") lastStrong = types[i];
    else if (types[i] === "EN" && lastStrong === "R") types[i] = "AN";
  }
  // W4: one separator between two numbers joins them ("19.12", "08:00", "1-2")
  for (let i = 1; i < n - 1; i++) {
    const prev = types[i - 1];
    const next = types[i + 1];
    if (types[i] === "ES" && prev === "EN" && next === "EN") types[i] = "EN";
    else if (types[i] === "CS" && prev === next && (prev === "EN" || prev === "AN")) types[i] = prev;
  }
  // W5: currency/percent signs next to a number belong to it
  for (let i = 0; i < n; i++) {
    if (types[i] !== "ET") continue;
    let j = i;
    while (j < n && types[j] === "ET") j++;
    const touchesNumber = (i > 0 && types[i - 1] === "EN") || (j < n && types[j] === "EN");
    for (let k = i; k < j; k++) types[k] = touchesNumber ? "EN" : "ON";
    i = j - 1;
  }
  // W6: leftover separators are plain neutrals
  for (let i = 0; i < n; i++) {
    if (types[i] === "ES" || types[i] === "ET" || types[i] === "CS") types[i] = "ON";
  }
  // W7: a number after Latin text is simply Latin
  lastStrong = sos;
  for (let i = 0; i < n; i++) {
    if (types[i] === "L" || types[i] === "R") lastStrong = types[i];
    else if (types[i] === "EN" && lastStrong === "L") types[i] = "L";
  }
  // N1/N2: neutrals take the direction of their surroundings when both sides agree,
  // otherwise the paragraph direction
  for (let i = 0; i < n; i++) {
    if (!isNeutral(types[i])) continue;
    let j = i;
    while (j < n && isNeutral(types[j])) j++;
    const before = i === 0 ? strongDir(sos) : strongDir(types[i - 1]);
    const after = j === n ? strongDir(sos) : strongDir(types[j]);
    const resolved: BidiClass = before === after && before ? before : sos;
    for (let k = i; k < j; k++) types[k] = resolved;
    i = j - 1;
  }

  // I1/I2: embedding levels
  const base = rtl ? 1 : 0;
  const levels = types.map((t) => {
    if (base === 0) return t === "R" ? 1 : t === "AN" || t === "EN" ? 2 : 0;
    return t === "L" || t === "EN" || t === "AN" ? 2 : 1;
  });
  // L1: trailing whitespace goes back to the paragraph level
  for (let i = n - 1; i >= 0 && (chars[i] === " " || chars[i] === "\t"); i--) levels[i] = base;

  // L2: from the highest level down to the lowest odd level, reverse every run at or above it
  const order = chars.map((_, i) => i);
  const maxLevel = Math.max(...levels);
  const minOdd = levels.reduce((m, l) => (l % 2 === 1 && l < m ? l : m), Infinity);
  for (let level = maxLevel; level >= minOdd; level--) {
    for (let i = 0; i < n; i++) {
      if (levels[order[i]] < level) continue;
      let j = i;
      while (j < n && levels[order[j]] >= level) j++;
      const run = order.slice(i, j).reverse();
      for (let k = 0; k < run.length; k++) order[i + k] = run[k];
      i = j;
    }
  }
  // L4: brackets inside right-to-left runs are mirrored
  return order
    .map((idx) => (levels[idx] % 2 === 1 && MIRRORED[chars[idx]] ? MIRRORED[chars[idx]] : chars[idx]))
    .join("");
}

/**
 * The embedded font has no Hebrew geresh/gershayim (Intl's "יום א׳" would lose its mark), so draw
 * them as the ASCII apostrophe and quote that Hebrew typing uses anyway.
 */
export function withFontSafeMarks(text: string): string {
  return text.replace(/׳/g, "'").replace(/״/g, '"');
}

/** Visual order for a right-to-left (Hebrew) document. */
export function processRtl(text: string): string {
  return toVisualOrder(text, true);
}

/** Visual order for a left-to-right (English) document that may contain Hebrew names. */
export function shapeHebrew(text: string): string {
  return toVisualOrder(text, false);
}
