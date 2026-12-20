/**
 * Threads for the model on the processor (WASM) path. wllama's own default is half the logical
 * cores, unbounded; on big.LITTLE phones the small cores slow a step down once they join (every
 * thread waits for the slowest), so: one core left for the page, at most 4, at least 1. Only used
 * when the page is cross-origin isolated; otherwise wllama runs one thread whatever is asked.
 */
export const MAX_CPU_THREADS = 4;

export function cpuThreads(hardwareConcurrency: number | undefined): number {
  const n = Number.isFinite(hardwareConcurrency) ? Math.floor(hardwareConcurrency as number) : 1;
  return Math.max(1, Math.min(MAX_CPU_THREADS, n - 1));
}
