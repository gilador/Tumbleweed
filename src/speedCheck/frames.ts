/** What the screen did during one stretch of time, from the moments at which the page could draw. */
export interface Smoothness {
  seconds: number;
  frames: number;
  /** The usual time between two frames: about 16.7 on a 60 Hz screen, 8.3 on a 120 Hz one. */
  typicalGapMs: number;
  longestGapMs: number;
  gapsOver50Ms: number;
  gapsOver100Ms: number;
  /** Share of the time spent inside gaps of more than 50 ms, in percent. */
  stalledPercent: number;
  /** The page was in the background for a moment, where browsers draw nothing: the figures do not count. */
  hidden: boolean;
}

const round = (n: number, digits = 0) => Number(n.toFixed(digits));

export function smoothness(times: number[], hidden: boolean): Smoothness | null {
  if (times.length < 2) return null;
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const sorted = [...gaps].sort((a, b) => a - b);
  const total = times[times.length - 1] - times[0];
  const stalled = gaps.filter((g) => g > 50).reduce((sum, g) => sum + g, 0);
  return {
    seconds: round(total / 1000, 2),
    frames: gaps.length,
    typicalGapMs: round(sorted[Math.floor(sorted.length / 2)], 1),
    longestGapMs: round(sorted[sorted.length - 1]),
    gapsOver50Ms: gaps.filter((g) => g > 50).length,
    gapsOver100Ms: gaps.filter((g) => g > 100).length,
    stalledPercent: round((100 * stalled) / total, 1),
    hidden,
  };
}

/** Records frames until the returned function is called. */
export function recordFrames(): () => Smoothness | null {
  const times = [performance.now()];
  let hidden = document.hidden;
  const onVisibility = () => (hidden ||= document.hidden);
  document.addEventListener("visibilitychange", onVisibility);
  // the clock is read in the callback: a late frame's own timestamp can lie before the wait that delayed it
  let id = requestAnimationFrame(function tick() {
    times.push(performance.now());
    id = requestAnimationFrame(tick);
  });
  return () => {
    cancelAnimationFrame(id);
    document.removeEventListener("visibilitychange", onVisibility);
    times.push(performance.now());
    return smoothness(times, hidden);
  };
}
