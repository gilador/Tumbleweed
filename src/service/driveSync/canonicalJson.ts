/**
 * The one text a Drive sync file is written as, and checksummed from: JSON with every object's keys
 * sorted, so the same data always gives the same bytes whatever order its keys were built in (a
 * pulled file goes through parsing and hydration, which may reorder keys). Values are treated as
 * JSON.stringify treats them: undefined, functions and symbols are left out of objects and become
 * null in arrays; a value's toJSON is used.
 */
export function canonicalJson(value: unknown): string {
  const text = JSON.stringify(sortKeys(value));
  return text === undefined ? "null" : text;
}

function sortKeys(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  const withJson = value as { toJSON?: () => unknown };
  if (typeof withJson.toJSON === "function") return sortKeys(withJson.toJSON());
  if (Array.isArray(value)) return value.map((v) => (v === undefined || typeof v === "function" ? null : sortKeys(v)));
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v === undefined || typeof v === "function" || typeof v === "symbol") continue;
    out[key] = sortKeys(v);
  }
  return out;
}
