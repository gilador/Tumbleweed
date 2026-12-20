import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// `rounded-control` is a custom radius token (tailwind.config.js); register it
// so a caller's `rounded-full` / `rounded-none` override it instead of both
// classes surviving and the CSS order deciding.
const twMerge = extendTailwindMerge({
  extend: { classGroups: { rounded: [{ rounded: ["control"] }] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
