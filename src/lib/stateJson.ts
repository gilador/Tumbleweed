/**
 * JSON.stringify of a roster state object (its top-level fields), with each staff member's JSON
 * remembered by object identity. The staff's availability is most of a big roster's state (people x
 * positions x shifts cells), and it is the same objects from one roster write to the next, so the
 * sync icon's checksum (components/SyncStatusIcon.tsx) no longer re-serialises it on every write.
 *
 * The text is exactly JSON.stringify(state): the same keys in the same order, undefined / function /
 * symbol fields left out, values with toJSON go through JSON.stringify. Only the elements of the
 * `userShiftData` array are cached; state objects are never changed in place (Recoil freezes them in
 * development), and the staff objects in particular are only ever replaced.
 */
const staffJson = new WeakMap<object, string>();

function elementJson(element: unknown): string {
  if (element === undefined || typeof element === "function" || typeof element === "symbol") return "null";
  if (typeof element !== "object" || element === null) return JSON.stringify(element);
  const known = staffJson.get(element);
  if (known !== undefined) return known;
  const text = JSON.stringify(element);
  staffJson.set(element, text);
  return text;
}

function staffListJson(list: unknown[]): string {
  return `[${list.map(elementJson).join(",")}]`;
}

export function stateJson(state: Record<string, unknown>): string {
  if (typeof (state as { toJSON?: unknown }).toJSON === "function") return JSON.stringify(state);
  const parts: string[] = [];
  for (const key of Object.keys(state)) {
    const value = state[key];
    if (value === undefined || typeof value === "function" || typeof value === "symbol") continue;
    const text =
      key === "userShiftData" && Array.isArray(value) && typeof (value as { toJSON?: unknown }).toJSON !== "function"
        ? staffListJson(value)
        : JSON.stringify(value);
    parts.push(`${JSON.stringify(key)}:${text}`);
  }
  return `{${parts.join(",")}}`;
}
