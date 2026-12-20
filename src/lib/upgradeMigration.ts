import { api } from "./apiClient";
import { readStoredShiftState } from "./localStorageUtils";

interface LocalState {
  userShiftData?: { user: { name: string } }[];
}

/**
 * Migrates free-tier localStorage data to the server after upgrade.
 * Sends all staff members as ghosts to the server's migration endpoint.
 * Returns the number of users migrated, or null if nothing to migrate.
 */
export async function migrateLocalDataToServer(): Promise<number | null> {
  let state: LocalState | null;
  try {
    state = await readStoredShiftState<LocalState>();
  } catch {
    return null;
  }
  if (!state) return null;

  const staffMembers = state.userShiftData?.map((u) => ({ name: u.user.name })) ?? [];
  if (staffMembers.length === 0) return null;

  const result = await api.post<{ migrated: number }>("/teams/me/migrate", {
    staffMembers,
  });

  return result.migrated;
}
