/**
 * The Drive copy of the app's data, as files (pure: no fetch, no React):
 *
 *  - `team.json`: what all rosters share. The staff (each person without their availability), the
 *    global settings (selected shift count, hasInitialized, and any other top-level field), and the
 *    rosters' ids and names in tab order. Never the active roster (a tab switch is not a change),
 *    the sync status or the failure flag.
 *  - `roster-<id>.json`: one roster, with its own solved signature, and every person's availability
 *    for it.
 *
 * `splitState` and `mergeFiles` are exact inverses on a canonical state (see `canonicalizeState`):
 * mergeFiles(splitState(s), active) equals canonicalizeState(s) for every synced field.
 */
import type { Constraint, RosterState, UserShiftData } from "../../models";
import type { PersistedShiftData } from "../../stores/shiftStore";
import { getDefaultConstraints } from "../shiftManagerUtils";
import { ownShiftCount } from "../rosterTransitions";

export const TEAM_FILE_NAME = "team.json";
export const LEGACY_FILE_NAME = "roster-data.json";
export const TEAM_FORMAT = "team-1";
export const ROSTER_FORMAT = "roster-1";

const ROSTER_FILE_PREFIX = "roster-";
const ROSTER_FILE_SUFFIX = ".json";

/** The Drive file name of a roster. */
export function rosterFileName(rosterId: string): string {
  return `${ROSTER_FILE_PREFIX}${rosterId}${ROSTER_FILE_SUFFIX}`;
}

/** The roster id of a roster file name, or null (team.json, roster-data.json, preferences.json, others). */
export function rosterIdOfFileName(name: string): string | null {
  if (name === LEGACY_FILE_NAME) return null;
  if (!name.startsWith(ROSTER_FILE_PREFIX) || !name.endsWith(ROSTER_FILE_SUFFIX)) return null;
  const id = name.slice(ROSTER_FILE_PREFIX.length, -ROSTER_FILE_SUFFIX.length);
  return id.length > 0 ? id : null;
}

/** A logical sync file: "team" or "roster:<id>". */
export type SyncFileKey = string;
export const TEAM_KEY: SyncFileKey = "team";
export function rosterKey(rosterId: string): SyncFileKey {
  return `roster:${rosterId}`;
}
export function rosterIdOfKey(key: SyncFileKey): string | null {
  return key.startsWith("roster:") ? key.slice("roster:".length) : null;
}
export function fileNameOfKey(key: SyncFileKey): string {
  const id = rosterIdOfKey(key);
  return id === null ? TEAM_FILE_NAME : rosterFileName(id);
}

/** A person as the team file holds them: everything but their availability. */
export type TeamUser = Omit<UserShiftData, "constraints" | "constraintsByRoster"> & Record<string, unknown>;

export interface TeamFile {
  format: typeof TEAM_FORMAT;
  rosters: { id: string; name: string }[];
  userShiftData: TeamUser[];
  hasInitialized?: boolean;
  selectedShiftCount?: number | null;
  /** Any other top-level field of the state (legacy or newer), kept as it is. */
  [field: string]: unknown;
}

/** A roster as its file holds it: no name (the team file has it, so a rename touches only that file). */
export type RosterInFile = Omit<RosterState, "name"> & { name?: string };

export interface RosterFile {
  format: typeof ROSTER_FORMAT;
  /**
   * The roster with its own solved signature (`optimizationSignature`, only when solved) and its own
   * shift count (`selectedShiftCount`), both as last fields.
   */
  roster: RosterInFile;
  /**
   * Each person's availability for this roster, by user id. A person who is available everywhere is
   * left out (the same as no saved grid: all available), so adding a person changes no roster file.
   */
  availability: Record<string, Constraint[][]>;
}

export interface SplitFiles {
  team: TeamFile;
  rosters: Record<string, RosterFile>;
}

// Never in the team file: which roster is open is per device; the sync status and failure flag are
// transient; the shift count is each roster's own (in its file); localDataId names this device's
// local store (lib/localLoadState).
export const NOT_SYNCED = ["activeRosterId", "syncStatus", "optimizationFailed", "selectedShiftCount", "localDataId"] as const;

/** The active roster's values that live in the state's global fields. */
export interface ActiveRosterOwn {
  optimizationSignature?: string | null;
  selectedShiftCount?: number | null;
}

/**
 * The roster as its file holds it: no name; its own signature (the open roster's: the global one)
 * only when it has one (none and null mean the same: not solved); its own shift count (the open
 * roster's: the global one, null when none chosen; another roster's: the count it gets when opened,
 * rosterTransitions.ownShiftCount, so opening a tab changes no file).
 */
export function rosterForFile(roster: RosterState, isActive: boolean, global: ActiveRosterOwn): RosterInFile {
  const { optimizationSignature: parkedSig, selectedShiftCount: parkedCount, name: _name, ...rest } = roster;
  const sig = isActive ? global.optimizationSignature : parkedSig;
  const count = isActive ? global.selectedShiftCount ?? null : ownShiftCount(roster, parkedCount);
  const out: RosterInFile = { ...rest };
  if (sig != null) out.optimizationSignature = sig;
  out.selectedShiftCount = count;
  return out;
}

/**
 * A person's availability for a roster. The open roster's live grid is `constraints` (the app edits
 * it there: service/postRows, chat/applyCard); another roster's is its saved grid.
 */
function gridFor(user: UserShiftData, rosterId: string, isActive: boolean): Constraint[][] | undefined {
  const saved = user.constraintsByRoster?.[rosterId];
  if (isActive) return user.constraints ?? saved;
  return saved;
}

/** True when no cell of the grid is unavailable (the same as no saved grid). */
export function isAllAvailable(grid: Constraint[][] | undefined | null): boolean {
  if (!Array.isArray(grid)) return true;
  for (const row of grid) {
    if (!Array.isArray(row)) continue;
    for (const cell of row) if (cell?.availability === false) return false;
  }
  return true;
}

/** The state as files. `persisted` is what is saved (persistedPart of the state). */
export function splitState(persisted: PersistedShiftData): SplitFiles {
  const {
    rosters,
    userShiftData,
    optimizationSignature,
    ...rest
  } = persisted as PersistedShiftData & Record<string, unknown>;
  const others: Record<string, unknown> = { ...rest };
  for (const k of NOT_SYNCED) delete others[k];
  const activeId = (rosters.find((r) => r.id === persisted.activeRosterId) ?? rosters[0])?.id;

  const team: TeamFile = {
    ...others,
    format: TEAM_FORMAT,
    rosters: rosters.map((r) => ({ id: r.id, name: r.name })),
    userShiftData: (userShiftData ?? []).map((u) => {
      const { constraints: _c, constraintsByRoster: _cbr, ...person } = u;
      return person as TeamUser;
    }),
  };

  const files: Record<string, RosterFile> = {};
  const global = { optimizationSignature, selectedShiftCount: persisted.selectedShiftCount };
  for (const r of rosters) {
    const isActive = r.id === activeId;
    const availability: Record<string, Constraint[][]> = {};
    for (const u of userShiftData ?? []) {
      const grid = gridFor(u, r.id, isActive);
      if (grid && !isAllAvailable(grid)) availability[u.user.id] = grid;
    }
    files[r.id] = {
      format: ROSTER_FORMAT,
      roster: rosterForFile(r, isActive, global),
      availability,
    };
  }
  return { team, rosters: files };
}

/**
 * The state the files describe. Rosters: those the team file lists, in its order, that have a file
 * (a listed roster without a file is left out; a file the team does not list is ignored). Names come
 * from the team file. Staff: the team file's; a person missing from a roster file is available
 * everywhere in it (a default grid for its posts and shifts, saved for every roster), a person in a
 * roster file but not in the team is ignored. The active roster: `localActiveRosterId` if it is
 * still there, else the first. Its signature and shift count become the global ones.
 */
export function mergeFiles(
  team: TeamFile,
  rosterFiles: Record<string, RosterFile | undefined>,
  localActiveRosterId: string
): PersistedShiftData {
  const { format: _format, rosters: list, userShiftData: teamUsers, ...rest } = team;
  const listed = (list ?? []).filter((e) => rosterFiles[e.id]?.roster);
  const activeId = listed.some((e) => e.id === localActiveRosterId)
    ? localActiveRosterId
    : listed[0]?.id ?? localActiveRosterId;

  let globalSignature: string | null = null;
  let globalCount: number | null = null;
  const rosters: RosterState[] = listed.map((e) => {
    const { name: _fileName, id: _fileId, ...fromFile } = rosterFiles[e.id]!.roster;
    // The name goes back at its usual place (after the id).
    const roster = { id: e.id, name: e.name, ...fromFile } as RosterState;
    if (e.id !== activeId) return roster;
    globalSignature = roster.optimizationSignature ?? null;
    globalCount = roster.selectedShiftCount ?? null;
    const { optimizationSignature: _sig, selectedShiftCount: _count, ...active } = roster;
    return active;
  });

  const userShiftData: UserShiftData[] = (teamUsers ?? []).map((person) => {
    const constraintsByRoster: Record<string, Constraint[][]> = {};
    for (const r of rosters) {
      const grid = rosterFiles[r.id]?.availability?.[person.user.id];
      constraintsByRoster[r.id] = grid ?? getDefaultConstraints(r.posts || [], r.hours || []);
    }
    const constraints = constraintsByRoster[activeId] ?? [];
    return { ...(person as unknown as UserShiftData), constraints, constraintsByRoster };
  });

  // A team file never carries the per-device fields (another writer's stray ones are ignored, so a
  // pull never replaces this device's open roster or local store id).
  const others: Record<string, unknown> = { ...(rest as Record<string, unknown>) };
  for (const k of NOT_SYNCED) delete others[k];
  return {
    ...others,
    hasInitialized: (rest.hasInitialized as boolean | undefined) ?? true,
    selectedShiftCount: globalCount,
    rosters,
    activeRosterId: activeId,
    userShiftData,
    optimizationSignature: globalSignature,
  } as PersistedShiftData;
}

/**
 * The state as it comes back from its files: every person's `constraints` is the active roster's
 * resolved availability and `constraintsByRoster` holds each roster's (the active one included), the
 * active roster carries no parked signature, and the global signature is null rather than missing.
 * The transient fields are dropped. Idempotent.
 */
export function canonicalizeState(persisted: PersistedShiftData): PersistedShiftData {
  const active = persisted.rosters.find((r) => r.id === persisted.activeRosterId) ?? persisted.rosters[0];
  const files = splitState(persisted);
  return mergeFiles(files.team, files.rosters, active?.id ?? persisted.activeRosterId);
}

/**
 * The rosters a team file should list after taking the remote team file: the remote list (its
 * order), then the local rosters it does not list that were never synced (created here since) or that
 * were synced and are not yet resolved as deleted (the roster plan decides: removed here, or a
 * conflict). A roster the remote lists but that was deleted here (synced before, gone locally) is
 * left out: the roster plan trashes its file, or asks when it was edited there.
 */
export function teamRosterList(
  remote: { id: string; name: string }[],
  local: { id: string; name: string }[],
  syncedRosterIds: ReadonlySet<string>
): { id: string; name: string }[] {
  const localIds = new Set(local.map((r) => r.id));
  const remoteIds = new Set(remote.map((r) => r.id));
  const kept = remote.filter((r) => localIds.has(r.id) || !syncedRosterIds.has(r.id));
  const added = local.filter((r) => !remoteIds.has(r.id));
  return [...kept, ...added];
}
