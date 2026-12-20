// Soft tints, not solid fills: a quiet coloured disc with initials in the same
// hue. The order is unchanged, so each person keeps the hue they had.
export const AVATAR_PALETTE = [
  "bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-300",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-300",
  "bg-indigo-100 text-indigo-800 dark:bg-indigo-400/20 dark:text-indigo-300",
  "bg-pink-100 text-pink-800 dark:bg-pink-400/20 dark:text-pink-300",
  "bg-sky-100 text-sky-800 dark:bg-sky-400/20 dark:text-sky-300",
  "bg-violet-100 text-violet-800 dark:bg-violet-400/20 dark:text-violet-300",
  "bg-teal-100 text-teal-800 dark:bg-teal-400/20 dark:text-teal-300",
  "bg-red-100 text-red-800 dark:bg-red-400/20 dark:text-red-300",
  "bg-lime-100 text-lime-800 dark:bg-lime-400/20 dark:text-lime-300",
  "bg-purple-100 text-purple-800 dark:bg-purple-400/20 dark:text-purple-300",
];

export function hashCode(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) - h + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function paletteForId(id: string): string {
  if (!id) return AVATAR_PALETTE[0];
  return AVATAR_PALETTE[hashCode(id) % AVATAR_PALETTE.length];
}
