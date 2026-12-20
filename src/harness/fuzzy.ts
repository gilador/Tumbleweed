/**
 * Length-aware fuzzy matching (spec: English LangPack -> Length-aware fuzzy).
 *
 *   typed length <= 3  -> exact only
 *   typed length 4..5  -> at most 1 edit (Levenshtein)
 *   typed length >= 6  -> similarity ratio >= 0.8 (difflib SequenceMatcher.ratio, the same
 *                         measure the Python demo's resolver used)
 *
 * A candidate of 3 characters or fewer also needs an exact match, so short names like "Eve" are
 * never reached by fuzzing a longer word ("evening", "even").
 * Inputs are expected to be already normalized (the LangPack's matchKey).
 */

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Ratcliff/Obershelp similarity, identical to Python's difflib.SequenceMatcher(None, a, b).ratio(). */
export function ratio(a: string, b: string): number {
  if (!a.length && !b.length) return 1;
  const matches = (aLo: number, aHi: number, bLo: number, bHi: number): number => {
    let bestI = aLo;
    let bestJ = bLo;
    let bestK = 0;
    // longest common substring in a[aLo:aHi], b[bLo:bHi] (first, leftmost on ties like difflib)
    let lens = new Map<number, number>();
    for (let i = aLo; i < aHi; i++) {
      const next = new Map<number, number>();
      for (let j = bLo; j < bHi; j++) {
        if (a[i] === b[j]) {
          const k = (lens.get(j - 1) ?? 0) + 1;
          next.set(j, k);
          if (k > bestK) {
            bestI = i - k + 1;
            bestJ = j - k + 1;
            bestK = k;
          }
        }
      }
      lens = next;
    }
    if (bestK === 0) return 0;
    return (
      bestK +
      matches(aLo, bestI, bLo, bestJ) +
      matches(bestI + bestK, aHi, bestJ + bestK, bHi)
    );
  };
  return (2 * matches(0, a.length, 0, b.length)) / (a.length + b.length);
}

export interface FuzzyVerdict {
  ok: boolean;
  /** 0..1, higher is closer. For the 1-edit band this is 1 - edits/maxLen. */
  score: number;
}

export const FUZZY_RATIO_MIN = 0.8;

export function fuzzyMatch(typed: string, candidate: string): FuzzyVerdict {
  if (typed === candidate) return { ok: true, score: 1 };
  const n = [...typed].length;
  const m = [...candidate].length;
  if (n <= 3 || m <= 3) return { ok: false, score: 0 };
  if (n <= 5) {
    const d = levenshtein(typed, candidate);
    return { ok: d <= 1, score: 1 - d / Math.max(n, m) };
  }
  const r = ratio(typed, candidate);
  return { ok: r >= FUZZY_RATIO_MIN, score: r };
}
