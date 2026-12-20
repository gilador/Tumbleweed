/**
 * The manifest address, unless a developer override is set. A blank override does not count.
 * Null only when both are empty.
 */
export function resolveFreeTextModelUrl(override: string | undefined, manifestUrl: string): string | null {
  const chosen = override && override.trim() ? override.trim() : manifestUrl.trim();
  return chosen ? chosen : null;
}
