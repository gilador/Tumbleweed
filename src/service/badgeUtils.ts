/**
 * Generates unique short badges for staff members from their names (the phone's weekly grid).
 * A badge must be unique AND traceable to its name: it is built from the name's own letters and
 * number, never from an unrelated counter (except for names that are identical).
 *
 * Algorithm:
 * 1. Name ending in a number ("עובד 12"): first letter + that number ("ע12").
 * 2. Two-part name: first letter of the first word + first letter of the last word ("נח").
 * 3. Single word: its first two letters ("דנ").
 * 4. Names whose badges collide take more letters of the word that tells them apart: the first
 *    word while the first words differ ("יוכ" / "יעכ", "DanC" / "DanaC"), otherwise the last word.
 * 5. Only names that cannot be told apart (identical) get a counter ("דכ1", "דכ2").
 */
export function generateBadges(
  users: { id: string; name: string }[]
): Map<string, string> {
  const result = new Map<string, string>();
  if (users.length === 0) return result;

  const entries = users.map((user) => ({ id: user.id, parsed: parseName(user.name) }));
  resolve(entries, 1, 1, result);

  // Safety net: a badge extended inside one group can, rarely, equal another group's badge.
  const seen = new Map<string, number>();
  for (const [id, badge] of result) {
    const n = (seen.get(badge) ?? 0) + 1;
    seen.set(badge, n);
    if (n > 1) result.set(id, `${badge}${n}`);
  }
  return result;
}

interface ParsedName {
  first: string;
  /** The last word (before the number, for a name ending in one), or "" for a single word. */
  last: string;
  /** Trailing number ("12" in "עובד 12"), or "". */
  number: string;
}

type Entry = { id: string; parsed: ParsedName };

function parseName(raw: string): ParsedName {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "", number: "" };
  const tail = parts[parts.length - 1];
  if (parts.length > 1 && /^\d+$/.test(tail)) {
    const words = parts.slice(0, -1);
    return { first: words[0], last: words.length > 1 ? words[words.length - 1] : "", number: tail };
  }
  return { first: parts[0], last: parts.length > 1 ? tail : "", number: "" };
}

function badgeOf(p: ParsedName, firstLen: number, lastLen: number): string {
  if (!p.first) return "??";
  // "עובד 12" → "ע12": the number is what tells default names apart, so it is always kept whole;
  // the last word joins only once the first word is not enough (lastLen > 1).
  if (p.number) return p.first.slice(0, firstLen) + p.last.slice(0, lastLen - 1) + p.number;
  if (!p.last) return p.first.slice(0, Math.max(2, firstLen));
  return p.first.slice(0, firstLen) + p.last.slice(0, lastLen);
}

/**
 * Gives every entry a badge with `firstLen` / `lastLen` letters; a group that still collides is
 * resolved again with one more letter of the word that differs inside that group.
 */
function resolve(entries: Entry[], firstLen: number, lastLen: number, result: Map<string, string>): void {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const badge = badgeOf(entry.parsed, firstLen, lastLen);
    const group = groups.get(badge) ?? [];
    group.push(entry);
    groups.set(badge, group);
  }

  for (const [badge, group] of groups) {
    if (group.length === 1) {
      result.set(group[0].id, badge);
      continue;
    }
    const firsts = group.map((e) => e.parsed.first);
    const lasts = group.map((e) => e.parsed.last);
    const maxFirst = Math.max(...firsts.map((w) => w.length));
    const maxLast = Math.max(...lasts.map((w) => w.length));
    if (new Set(firsts).size > 1 && firstLen < maxFirst) {
      // a single word already shows two letters, so its next step is three
      const singleWord = group.some((e) => !e.parsed.last && !e.parsed.number);
      resolve(group, Math.max(firstLen + 1, singleWord ? 3 : 0), lastLen, result);
    } else if (new Set(lasts).size > 1 && lastLen <= maxLast) {
      resolve(group, firstLen, lastLen + 1, result);
    } else {
      // identical names: nothing in the name tells them apart, so number them in roster order
      group.forEach((entry, i) => result.set(entry.id, `${badge}${i + 1}`));
    }
  }
}
