/**
 * What the Drive conflict dialog (DriveConflictDialog.tsx) says for a conflict (pure, for tests).
 *
 * The choices: "drive" (use Drive's data) and "local" (keep this device's). On a first sync the
 * choice applies only to what differs on both sides (the staff list, rosters on both sides with
 * different content); rosters on one side only are kept on either choice. For several rosters gone
 * here: "drive" brings them back, "local" moves their Drive files to the trash. For several rosters
 * gone from Drive: "drive" removes them here, "local" uploads them again. For a new account with no
 * data: "local" uploads, "drive" ("not now") writes nothing (asked again next time). For rosters
 * only this device has on a first sync (Drive has others): "local" adds them to Drive, "drive"
 * removes them from this device.
 */
import type { DriveConflict } from "../service/driveSync/engine";

export function conflictTexts(conflict: DriveConflict): { titleKey: string; descKey: string; driveKey: string; localKey: string } {
  const buttons = { driveKey: "driveConflictUseDrive", localKey: "driveConflictKeepLocal" };
  if (conflict.reason === "other-account") {
    return { titleKey: "driveConflictOtherAccountTitle", descKey: "driveConflictOtherAccountDesc", driveKey: "driveConflictOtherAccountSkip", localKey: "driveConflictOtherAccountUpload" };
  }
  if (conflict.kind === "only-here") {
    return { titleKey: "driveConflictOnlyHereTitle", descKey: "driveConflictOnlyHereDesc", driveKey: "driveConflictOnlyHereRemove", localKey: "driveConflictOnlyHereAdd" };
  }
  if (conflict.kind === "removed-here") return { titleKey: "driveConflictRemovedHereTitle", descKey: "driveConflictRemovedHereDesc", ...buttons };
  if (conflict.kind === "removed-on-drive") return { titleKey: "driveConflictRemovedOnDriveTitle", descKey: "driveConflictRemovedOnDriveDesc", ...buttons };
  const titleKey =
    conflict.kind === "roster"
      ? "driveConflictRosterTitle"
      : conflict.kind === "team"
        ? "driveConflictStaffTitle"
        : "driveConflictAllTitle";
  const descKey =
    conflict.reason === "deleted-remotely"
      ? "driveConflictDeletedRemotelyDesc"
      : conflict.reason === "deleted-locally"
        ? "driveConflictDeletedLocallyDesc"
        : conflict.reason === "first-sync"
          ? conflict.details
            ? "driveConflictFirstSyncDetailDesc"
            : "driveConflictFirstSyncDesc"
          : "driveConflictBothDesc";
  return { titleKey, descKey, ...buttons };
}

export type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * The lines under a first-sync question: what each side alone has (kept on either choice) and what
 * each choice replaces (the differing rosters by name, the staff list with its sizes).
 */
export function conflictDetailLines(conflict: DriveConflict, t: Translate): string[] {
  const d = conflict.details;
  if (!d) return [];
  const name = (n: string) => n.trim() || t("driveConflictUnnamedRoster");
  const list = (names: string[]) => names.map(name).join(", ");
  const lines: string[] = [];
  if (d.onlyHere.length > 0) lines.push(t("driveConflictAllOnlyHere", { names: list(d.onlyHere) }));
  if (d.onlyOnDrive.length > 0) lines.push(t("driveConflictAllOnlyOnDrive", { names: list(d.onlyOnDrive) }));
  const replaced = d.differing.map(name);
  if (d.staffDiffers) replaced.push(t("driveConflictStaffListItem", { here: d.staffHere, drive: d.staffOnDrive }));
  if (replaced.length > 0) {
    const items = replaced.join(", ");
    lines.push(t("driveConflictAllDriveDiscards", { items }));
    lines.push(t("driveConflictAllLocalDiscards", { items }));
  }
  return lines;
}

/** The roster names of a "several rosters removed" question, joined. */
export function conflictNames(conflict: DriveConflict, t: Translate): string {
  return (conflict.names ?? []).map((n) => n.trim() || t("driveConflictUnnamedRoster")).join(", ");
}
