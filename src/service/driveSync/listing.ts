/**
 * One file per name from a Drive folder listing. Two files can share a name when two devices created
 * it at the same time (e.g. both migrating at once). The canonical one is the OLDEST (earliest
 * createdTime, then the smaller id): a stable choice that every device makes alike, and that a later
 * write to the other copy never flips. The other copy is left as it is (never deleted).
 */
export interface NamedFile {
  id: string;
  name: string;
  createdTime?: string;
}

export function canonicalByName<T extends NamedFile>(files: T[]): T[] {
  const byName = new Map<string, T>();
  for (const file of files) {
    const seen = byName.get(file.name);
    if (!seen || isOlder(file, seen)) byName.set(file.name, file);
  }
  return [...byName.values()];
}

function isOlder(a: NamedFile, b: NamedFile): boolean {
  const ta = a.createdTime ?? "";
  const tb = b.createdTime ?? "";
  if (ta !== tb) {
    // A missing time sorts last.
    if (!ta) return false;
    if (!tb) return true;
    return ta < tb;
  }
  return a.id < b.id;
}
