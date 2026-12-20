/**
 * The assistant's sparkles icon (Tabler "sparkles" outline), drawn as three stacked svgs, one star each,
 * so every star can dim on its own. Only opacity is animated and each star is its own top-level element,
 * which lets the browser run the twinkle off the main thread. The timing lives in index.css (.twinkle-star-*).
 */
import type { HTMLAttributes } from "react";

const STARS = [
  "M9 18a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6", // the large star
  "M16 6a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2", // the small upper star
  "M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2", // the small lower star
];

export function TwinkleSparkles({
  size = 18,
  stroke = 2,
  className = "",
  style,
  ...rest
}: { size?: number; stroke?: number; className?: string } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      aria-hidden="true"
      {...rest}
      className={`relative inline-block flex-none ${className}`.trim()}
      style={{ ...style, width: size, height: size }}
    >
      {STARS.map((d, i) => (
        <svg
          key={i}
          className={`twinkle-star twinkle-star-${i + 1} absolute inset-0`}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={d} />
        </svg>
      ))}
    </span>
  );
}

const EXTRA_STARS = [
  "M17.1 5a2.4 2.4 0 0 0 2.4 -2.4a2.4 2.4 0 0 0 2.4 2.4a2.4 2.4 0 0 0 -2.4 2.4a2.4 2.4 0 0 0 -2.4 -2.4z", // upper right, the larger one
  "M2.9 18.5a1.6 1.6 0 0 0 1.6 -1.6a1.6 1.6 0 0 0 1.6 1.6a1.6 1.6 0 0 0 -1.6 1.6a1.6 1.6 0 0 0 -1.6 -1.6z", // lower left, the smaller one
];

/**
 * The phone tab's two stars, drawn over its "AI" letters (Tabler's ai icon leaves these corners free). Opacity-only animation from index.css
 * (.twinkle-extra-*). The parent must be position: relative and the same size as the icon.
 */
export function TwinkleExtraStars({ size = 18 }: { size?: number }) {
  return (
    <>
      {EXTRA_STARS.map((d, i) => (
        <svg
          key={i}
          aria-hidden="true"
          className={`twinkle-extra twinkle-extra-${i + 1} pointer-events-none absolute inset-0`}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="currentColor"
          stroke="none"
        >
          <path d={d} />
        </svg>
      ))}
    </>
  );
}
