import { createContext } from "react";
import type { SyncProblem } from "../service/driveSync/engine";

/** One Drive sync file's state, as the sync icon shows it. */
export type FileSyncState = "idle" | "syncing" | "synced" | "pending" | "conflict" | "error";

export interface DriveFileSync {
  /** The open roster's own file. */
  activeRoster: FileSyncState;
  /** The staff list and roster list (team.json). */
  team: FileSyncState;
  /** Drive files the last sync could not use (skipped; the rest synced). */
  problems?: SyncProblem[];
}

/** Per-file Drive sync state (hooks/useDrivePersistence), next to CloudSyncContext. */
export const DriveFileSyncContext = createContext<DriveFileSync>({ activeRoster: "idle", team: "idle" });
