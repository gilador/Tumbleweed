/**
 * What to do with each Drive sync file (pure). Each file is compared on both sides against the last
 * time it was synced:
 *
 *  - local:  the SHA-256 of the file's canonical text built from the state now (null: the roster is
 *            not in the local state);
 *  - remote: the Drive file's version from the folder listing (its md5Checksum, which Drive computes
 *            from the exact bytes stored, so comparing never needs a download; null: no such file, or
 *            a roster the remote team file no longer lists);
 *  - record: both values as they were when this file was last synced (null: never synced here).
 */
import type { SyncFileKey } from "./files";
import { TEAM_KEY } from "./files";

export interface SyncRecord {
  /** SHA-256 of the canonical text the local state gave for this file when it was last synced. */
  local: string;
  /** The Drive version of the file when it was last synced (uploaded, or downloaded). */
  remote: string;
  /**
   * The Drive file's id, to confirm directly (not by the folder listing, which can lag) that a file
   * missing from a listing is really gone before acting on it. Absent in records written before.
   */
  fileId?: string;
}

export interface FilePlanInput {
  key: SyncFileKey;
  local: string | null;
  record: SyncRecord | null;
  remote: string | null;
}

export type ConflictReason =
  /** Changed here and on Drive since the last sync. */
  | "both-changed"
  /** Removed on another device, changed here since. */
  | "deleted-remotely"
  /** Removed here, changed on another device since. */
  | "deleted-locally"
  /** Exists here and on Drive, never synced on this device, and the two differ. */
  | "first-sync"
  /** Several rosters disappeared at once on one side (more likely lost data than the user's intent). */
  | "removed-many"
  /** This device synced with another Google account before; this account's Drive has no copy yet. */
  | "other-account"
  /** First sync: rosters only this device has, while Drive has others (perhaps deleted elsewhere). */
  | "only-here";

export type FileAction =
  /** Nothing to do. */
  | "none"
  /** Upload: changed here, Drive unchanged. */
  | "push"
  /** Upload a new file: none on Drive (never synced here, or the team file went missing). */
  | "create"
  /** Download and apply: changed on Drive, unchanged here (or a roster new on Drive). */
  | "pull"
  /** Ask the user. */
  | "conflict"
  /** Remove the roster here: removed on another device, unchanged here. */
  | "delete-local"
  /** Move the roster's Drive file to the trash: removed here, unchanged on Drive. */
  | "trash-remote"
  /** Gone on both sides: drop the record. */
  | "forget"
  /** Both sides have it and it was never synced here: download and compare (equal: just record it). */
  | "compare";

export interface FilePlan {
  key: SyncFileKey;
  action: FileAction;
  reason?: ConflictReason;
}

export function planFile(input: FilePlanInput): FilePlan {
  const { key, local, record, remote } = input;
  const isTeam = key === TEAM_KEY;
  const plan = (action: FileAction, reason?: ConflictReason): FilePlan => (reason ? { key, action, reason } : { key, action });

  if (local !== null && remote !== null) {
    if (!record) return plan("compare");
    const localChanged = local !== record.local;
    const remoteChanged = remote !== record.remote;
    if (localChanged && remoteChanged) return plan("conflict", "both-changed");
    if (localChanged) return plan("push");
    if (remoteChanged) return plan("pull");
    return plan("none");
  }

  if (local !== null) {
    // No remote file.
    if (!record || isTeam) return plan("create"); // the team file is never "deleted": write it again
    return local !== record.local ? plan("conflict", "deleted-remotely") : plan("delete-local");
  }

  if (remote !== null) {
    // Not here.
    if (!record) return plan("pull"); // a roster added on another device
    if (isTeam) return plan("pull");
    return remote !== record.remote ? plan("conflict", "deleted-locally") : plan("trash-remote");
  }

  return record ? plan("forget") : plan("none");
}

/** Plans every file; the team file first, then the rosters in the given order. */
export function planSync(inputs: FilePlanInput[]): FilePlan[] {
  const team = inputs.filter((i) => i.key === TEAM_KEY);
  const rest = inputs.filter((i) => i.key !== TEAM_KEY);
  return [...team, ...rest].map(planFile);
}

export type FirstSyncDecision =
  /** No Drive copy: write every file from here. */
  | "create"
  /** Drive already holds exactly this: only record it. */
  | "adopt"
  /** Write every file from here (Drive unchanged since this device last synced the legacy file). */
  | "push-all"
  /** Take Drive's (this device unchanged since it last synced the legacy file). */
  | "pull-all"
  /** Ask the user: this device's data or Drive's. */
  | "conflict";

/**
 * The first sync of this device with the per-file layout (no records yet). Drive may hold the
 * per-file copy (another device made it) or only the legacy single file. `legacy` is given only when
 * the remote copy is the legacy file and this device synced it before: whether each side changed
 * since (by the checksums the old sync kept).
 */
export function planFirstSync(input: {
  remoteExists: boolean;
  equal: boolean;
  legacy?: { remoteChanged: boolean; localChanged: boolean } | null;
}): FirstSyncDecision {
  if (!input.remoteExists) return "create";
  if (input.equal) return "adopt";
  const legacy = input.legacy;
  if (legacy) {
    if (!legacy.remoteChanged && legacy.localChanged) return "push-all";
    if (legacy.remoteChanged && !legacy.localChanged) return "pull-all";
  }
  return "conflict";
}
