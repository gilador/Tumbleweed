/**
 * Per-roster live link state, in its own localStorage map keyed by roster id.
 *
 * Deliberately NOT a field of the roster: the persisted roster is hashed for Drive sync conflict
 * detection and "changed" indicators, and is synced to roster-data.json. Keeping this apart means a
 * publish never looks like a roster edit and never triggers a sync conflict. The cost: the state is
 * per device/browser (another device does not know the link).
 */

export const LIVE_LINKS_STORAGE_KEY = "tumbleweed-live-links";

export interface LiveLinkRecord {
  fileId: string;
  /** ISO time of the latest publish. */
  lastPublishedAt: string;
  /** ISO time of the publish before it, or null after the first one. */
  previousPublishedAt: string | null;
  /** computeLiveSignature() of what was published. */
  publishedSignature: string;
  /** Google account the sheet belongs to; missing on records stored before it was kept. */
  ownerEmail?: string;
}

type LiveLinkMap = Record<string, LiveLinkRecord>;

function isRecord(value: unknown): value is LiveLinkRecord {
  const r = value as LiveLinkRecord | null;
  return !!r && typeof r.fileId === "string" && typeof r.lastPublishedAt === "string" && typeof r.publishedSignature === "string";
}

function readMap(): LiveLinkMap {
  try {
    const raw = localStorage.getItem(LIVE_LINKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const map: LiveLinkMap = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (isRecord(value)) map[id] = value;
    }
    return map;
  } catch {
    return {};
  }
}

export function getLiveLink(rosterId: string): LiveLinkRecord | null {
  return readMap()[rosterId] ?? null;
}

export function setLiveLink(rosterId: string, record: LiveLinkRecord): void {
  const map = readMap();
  map[rosterId] = record;
  localStorage.setItem(LIVE_LINKS_STORAGE_KEY, JSON.stringify(map));
}

export function clearLiveLink(rosterId: string): void {
  const map = readMap();
  if (!(rosterId in map)) return;
  delete map[rosterId];
  localStorage.setItem(LIVE_LINKS_STORAGE_KEY, JSON.stringify(map));
}

/** The record after a successful publish at `now` (the old "last" becomes "previous"). */
export function nextRecord(
  previous: LiveLinkRecord | null,
  fileId: string,
  now: Date,
  signature: string,
  ownerEmail: string
): LiveLinkRecord {
  return {
    fileId,
    lastPublishedAt: now.toISOString(),
    previousPublishedAt: previous?.lastPublishedAt ?? null,
    publishedSignature: signature,
    ownerEmail,
  };
}

export function hasUnpublishedChanges(record: LiveLinkRecord | null, currentSignature: string): boolean {
  return !!record && record.publishedSignature !== currentSignature;
}
