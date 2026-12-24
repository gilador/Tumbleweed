/**
 * One Drive sync pass over the per-file layout (service/driveSync/files.ts), with the Drive calls
 * and the record store passed in (lib/driveSyncFiles.ts and localStorage in the app, fakes in tests).
 * No React: the hook (hooks/useDrivePersistence.ts) runs passes through `runSyncRounds` and applies
 * their results.
 *
 * A pass: list the folder once, plan every file (planner.ts) and download what is needed to decide,
 * then write roster files, then trash, then the team file last (so it never lists a roster Drive
 * lacks). Downloads are not applied here: the pass returns the state to put in place (`next`), and
 * their records are written only once it was applied (`commitPulled`). An upload is recorded once
 * Drive confirmed it.
 *
 * Safety rules (each guarded by a test in __tests__/engine.test.ts):
 *  - A file that cannot be read (corrupt or foreign) is skipped and reported (`problems`); the other
 *    files still sync. A newer file format is never overwritten. A newer team.json schema (schemaVersion
 *    lives only there) skips every roster pull and push in that pass: a newer build may still write roster-1.
 *  - Same bytes on both sides (Drive's md5 equals the local text's) is never a conflict or an upload.
 *  - No team.json on Drive while this device has records: the Drive copy was removed or reset (a
 *    deletion never removes team.json), so the local data is written again; nothing is deleted here.
 *  - Several rosters gone at once on one side (two or more, or every synced one) is a question, never
 *    applied silently; rosters are never all removed here because Drive has none.
 *  - First sync of a device (no records): rosters that exist on one side only are kept (uploaded or
 *    added here); a pristine default device takes Drive's data without asking; a difference in the
 *    staff list or a roster on both sides is one question ("all"), whose answer applies only to those.
 *  - The legacy `roster-data.json` is read only on a first sync with no team.json, split with its own
 *    open roster, and never written or deleted.
 *  - Before creating a file, the folder is listed again: a file that appeared meanwhile (another
 *    device migrating at the same time) is not created twice; the pass runs again instead.
 */
import type { PersistedShiftData } from "../../stores/shiftStore";
import { isLegacyFormat, migrateLegacyState } from "../../stores/shiftStore";
import { schemaVersionStatus } from "../stateMigrations";
import { md5Hex } from "../../lib/md5";
import { canonicalJson } from "./canonicalJson";
import {
  LEGACY_FILE_NAME,
  TEAM_FILE_NAME,
  TEAM_KEY,
  fileNameOfKey,
  mergeFiles,
  rosterFileName,
  rosterIdOfKey,
  rosterKey,
  splitState,
  teamRosterList,
  type RosterFile,
  type SyncFileKey,
  type TeamFile,
} from "./files";
import { planFile, type ConflictReason, type FileAction, type SyncRecord } from "./planner";
import { fileChecksum, fileMd5, syncFileChecksums, syncFileTexts } from "./fileTexts";
import { DEFAULT_ROSTER_ID, isPristineDefault } from "./pristine";

export interface ListedFile {
  id: string;
  name: string;
  /** Changes whenever the content does: "md5:<Drive's md5Checksum>" (else another stamp). */
  version: string;
  createdTime?: string;
  modifiedTime?: string;
}

export interface DriveSyncIO {
  list(): Promise<{ folderId: string; files: ListedFile[] }>;
  /** The file's content parsed as JSON; an Error whose message is "UNREADABLE" when it is not JSON. */
  download(fileId: string): Promise<unknown>;
  /** Writes `text` as the whole content (overwrites `fileId`, or creates `name` when null). */
  upload(folderId: string, name: string, fileId: string | null, text: string): Promise<ListedFile>;
  trash(fileId: string): Promise<void>;
  /**
   * One file by id, read directly (strongly consistent, unlike the folder listing): null when it does
   * not exist. Any failure throws.
   */
  getFile(fileId: string): Promise<{ id: string; trashed: boolean; version: string } | null>;
}

export type SyncRecords = Record<SyncFileKey, SyncRecord>;

/** The records of one Drive folder and local store; each write is kept at once (a pass that fails halfway keeps what it did). */
export interface SyncRecordStore {
  get(): SyncRecords;
  set(key: SyncFileKey, record: SyncRecord | null): void;
  /** This local store synced with another Drive folder (another Google account) before. */
  elsewhere?: boolean;
}

/** The key of the whole-data question of a first sync. */
export const ALL_KEY = "all";
/** The key of the question when several synced rosters are gone here. */
export const REMOVED_HERE_KEY = "removed-here";
/** The key of the question when several synced rosters are gone from Drive. */
export const REMOVED_ON_DRIVE_KEY = "removed-on-drive";
/** The key of the first-sync question about rosters only this device has (Drive has others). */
export const ONLY_HERE_KEY = "only-here";

/** What a first-sync question is about: what each choice keeps and replaces. */
export interface FirstSyncDetails {
  /** Rosters only on this device (kept on either choice, and uploaded). */
  onlyHere: string[];
  /** Rosters only on Drive (kept on either choice, and added here). */
  onlyOnDrive: string[];
  /** Rosters on both sides that differ (the choice decides which version stays). */
  differing: string[];
  /** The staff lists differ (the choice decides which one stays). */
  staffDiffers: boolean;
  staffHere: number;
  staffOnDrive: number;
}

export interface DriveConflict {
  /** "team", "roster:<id>", "all" (first sync), "removed-here" or "removed-on-drive". */
  key: string;
  kind: "team" | "roster" | "all" | "removed-here" | "removed-on-drive" | "only-here";
  /** The roster's name (kind "roster"). */
  name?: string;
  /** The rosters' names (kinds "removed-here", "removed-on-drive" and "only-here"). */
  names?: string[];
  reason: ConflictReason;
  /** Kind "all", reason "first-sync": what differs. */
  details?: FirstSyncDetails;
}

/** "drive": take Drive's side; "local": keep this device's. */
export type ConflictChoice = "drive" | "local";

/** A Drive file the pass could not use (skipped; the rest synced). */
export interface SyncProblem {
  key: SyncFileKey | "legacy";
  fileName: string;
  /** The roster's name, when known. */
  name?: string;
  /**
   * "newer-version": written by a newer version of the app (update the app); never overwritten.
   * "old-app-writing": an older app version still saves the legacy file after the migration; its
   * changes are not shown here (the legacy file is never read again).
   */
  kind: "unreadable" | "newer-version" | "malformed" | "old-app-writing";
}

/** A team file this build must not read or write over: a newer app, or a version field that is not a version. */
function teamFileBlocksSync(kind: SyncProblem["kind"]): boolean {
  return kind === "newer-version" || kind === "malformed";
}

export interface SyncPassInput {
  io: DriveSyncIO;
  sha256: (text: string) => Promise<string>;
  /** MD5 hex of a text (default: lib/md5). */
  md5?: (text: string) => string;
  /** The records of a folder (by its id), for this local store. */
  openRecords: (folderId: string) => SyncRecordStore;
  /** The data saved now (persistedPart of the state). */
  local: PersistedShiftData;
  /** The user's answers to earlier conflicts, by conflict key. */
  resolutions?: Record<string, ConflictChoice>;
  /** The old single-file sync's checksums (DRIVE_ROSTER_CHECKSUM_KEY and the local checksum), if any. */
  legacy?: { driveChecksum: string | null; localChecksum: string | null };
  /** True while nothing may be written (a find-schedule run): the pass stops before its next write. */
  shouldPause?: () => boolean;
}

/** A download to record once `next` is applied. `version` null: the roster was removed (drop its record). */
export interface PulledFile {
  key: SyncFileKey;
  version: string | null;
  /** The Drive file's id (kept in the record). */
  fileId?: string;
  /** The team file when its roster list here differs from Drive's: record it as changed here (pushed next pass). */
  unsynced?: boolean;
}

export interface SyncPassResult {
  folderId: string;
  /** The state to put in place (downloads and removals applied over `local`), or null. */
  next: PersistedShiftData | null;
  pulled: PulledFile[];
  conflicts: DriveConflict[];
  /** Files written or trashed on Drive. */
  pushed: SyncFileKey[];
  problems: SyncProblem[];
  /** Run another pass once `next` is applied (or a file appeared meanwhile). */
  again: boolean;
  /** Stopped before writing because `shouldPause` said so. */
  paused: boolean;
}

/**
 * Each sync file's text for a state: what is uploaded and hashed (JSON.stringify of splitState's
 * objects, cached by object identity: fileTexts.ts).
 */
export function localFileTexts(persisted: PersistedShiftData): Record<SyncFileKey, string> {
  return syncFileTexts(persisted);
}

/** Each sync file's checksum for a state (cached: a file is hashed again only when its text changed). */
export function localFileChecksums(
  persisted: PersistedShiftData,
  sha256: (text: string) => Promise<string>
): Promise<Record<SyncFileKey, string>> {
  return syncFileChecksums(syncFileTexts(persisted), sha256);
}

// ---------------------------------------------------------------------------------------------
// Reading Drive files

type Checked<T> = { ok: true; file: T } | { ok: false; kind: SyncProblem["kind"] };

function formatNumber(format: unknown, prefix: string): number | null {
  if (typeof format !== "string") return null;
  const m = /^([a-z]+)-(\d+)$/.exec(format);
  return m && m[1] === prefix ? Number(m[2]) : null;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Whether a downloaded team.json can be used (this app writes "team-1"). */
export function checkTeamFile(raw: unknown): Checked<TeamFile> {
  if (!isObject(raw)) return { ok: false, kind: "unreadable" };
  const n = formatNumber(raw.format, "team");
  if (n === null) return { ok: false, kind: "unreadable" };
  if (n > 1) return { ok: false, kind: "newer-version" };
  // schemaVersion rides in team.json (splitState's rest). Higher than this build, or not a real
  // version: never read or overwritten. Same reading as local load/save (schemaVersionStatus).
  const schema = schemaVersionStatus(raw.schemaVersion, Object.prototype.hasOwnProperty.call(raw, "schemaVersion"));
  if (schema === "newer") return { ok: false, kind: "newer-version" };
  // Corrupt version data is not "a newer app". Same skip as newer-version, different sentence.
  if (schema === "malformed") return { ok: false, kind: "malformed" };
  const rosters = raw.rosters;
  if (!Array.isArray(rosters) || !rosters.every((e) => isObject(e) && typeof e.id === "string")) return { ok: false, kind: "unreadable" };
  const users = raw.userShiftData;
  if (users !== undefined && (!Array.isArray(users) || !users.every((u) => isObject(u) && isObject(u.user) && typeof u.user.id === "string"))) {
    return { ok: false, kind: "unreadable" };
  }
  return { ok: true, file: raw as unknown as TeamFile };
}

/** Whether a downloaded roster file can be used (this app writes "roster-1"). */
export function checkRosterFile(raw: unknown): Checked<RosterFile> {
  if (!isObject(raw)) return { ok: false, kind: "unreadable" };
  const n = formatNumber(raw.format, "roster");
  if (n === null) return { ok: false, kind: "unreadable" };
  if (n > 1) return { ok: false, kind: "newer-version" };
  const roster = raw.roster;
  if (!isObject(roster) || !Array.isArray(roster.posts) || !Array.isArray(roster.hours)) return { ok: false, kind: "unreadable" };
  if (raw.availability !== undefined && !isObject(raw.availability)) return { ok: false, kind: "unreadable" };
  return { ok: true, file: raw as unknown as RosterFile };
}

/** A download failure that belongs to the file (not the connection): skip the file, keep syncing. */
function isUnreadableError(err: unknown): boolean {
  return err instanceof SyntaxError || (err instanceof Error && err.message === "UNREADABLE");
}

/** The active roster to keep: the local one if the data has it, else its first. */
function activeFor(state: PersistedShiftData, localActive: string): string {
  return state.rosters.some((r) => r.id === localActive) ? localActive : state.rosters[0]?.id ?? localActive;
}

type RosterEntry = { id: string; name: string };

function sameList(a: RosterEntry[], b: RosterEntry[]): boolean {
  return JSON.stringify(a.map((e) => [e.id, e.name])) === JSON.stringify(b.map((e) => [e.id, e.name]));
}

/** The team file without its roster list, plus the names of the rosters both lists have (to tell a real staff/settings difference from rosters added on one side). */
function teamSansList(team: TeamFile, common: Set<string>): string {
  const { rosters, ...rest } = team;
  const names = (rosters ?? []).filter((e) => common.has(e.id)).map((e) => [e.id, e.name]);
  names.sort((x, y) => (x[0] < y[0] ? -1 : 1));
  return canonicalJson({ ...rest, rosterNames: names });
}

// ---------------------------------------------------------------------------------------------
// The pass

class SyncPass {
  readonly md5: (text: string) => string;
  readonly resolutions: Record<string, ConflictChoice>;
  readonly result: SyncPassResult;
  byName = new Map<string, ListedFile>();
  store!: SyncRecordStore;
  records: SyncRecords = {};
  texts: Record<SyncFileKey, string> = {};
  localSha: Record<SyncFileKey, string> = {};
  private localCanonical: Record<SyncFileKey, string> | null = null;
  private remoteTeamForNames: TeamFile | null | undefined = undefined;

  constructor(readonly input: SyncPassInput) {
    this.md5 = input.md5 ?? md5Hex;
    this.resolutions = input.resolutions ?? {};
    this.result = { folderId: "", next: null, pulled: [], conflicts: [], pushed: [], problems: [], again: false, paused: false };
  }

  get local(): PersistedShiftData {
    return this.input.local;
  }

  async run(): Promise<SyncPassResult> {
    const { folderId, files } = await this.input.io.list();
    this.result.folderId = folderId;
    this.byName = new Map(files.map((f) => [f.name, f]));
    this.store = this.input.openRecords(folderId);
    this.records = this.store.get();
    this.texts = localFileTexts(this.local);
    this.localSha = await syncFileChecksums(this.texts, this.input.sha256);
    this.knownAtStart = new Set(this.byName.keys());

    // A first sync until the team file is recorded (an interrupted first sync is simply run again).
    if (!this.records[TEAM_KEY]) await this.firstSync();
    else await this.regularPass();
    this.noteOldAppWriting();
    return this.result;
  }

  /**
   * The legacy file changed after team.json was created (the migration): an older app version is
   * still saving there. Reported only (by the listing's times); its content is never read.
   */
  noteOldAppWriting(): void {
    const legacy = this.byName.get(LEGACY_FILE_NAME);
    const team = this.byName.get(TEAM_FILE_NAME);
    if (!legacy?.modifiedTime || !team?.createdTime) return;
    if (legacy.modifiedTime > team.createdTime) this.problem("legacy", LEGACY_FILE_NAME, "old-app-writing");
  }

  // ---------- helpers ----------

  /** The local file's key-order-independent text (to compare with a copy built elsewhere). */
  canonicalOf(key: SyncFileKey): string | undefined {
    if (!this.localCanonical) {
      const split = splitState(this.local);
      const texts: Record<SyncFileKey, string> = { [TEAM_KEY]: canonicalJson(split.team) };
      for (const id of Object.keys(split.rosters)) texts[rosterKey(id)] = canonicalJson(split.rosters[id]);
      this.localCanonical = texts;
    }
    return this.localCanonical[key];
  }

  /** Drive already holds exactly the local text of this file (same bytes). */
  sameBytes(key: SyncFileKey, listed: ListedFile | null | undefined): boolean {
    const text = this.texts[key];
    if (!listed || text === undefined || !listed.version.startsWith("md5:")) return false;
    return listed.version === `md5:${fileMd5(key, text, this.md5)}`;
  }

  /** Records the file as synced with Drive's copy as it is (same content on both sides). */
  adopt(key: SyncFileKey, listed: ListedFile): void {
    this.store.set(key, { local: this.localSha[key], remote: listed.version, fileId: listed.id });
  }

  /** A download to record once applied (with the file's id). */
  pulledOf(key: SyncFileKey, listed: ListedFile): PulledFile {
    return { key, version: listed.version, fileId: listed.id };
  }

  /**
   * Whether a file this device synced before, missing from the listing, is really gone. The folder
   * listing can lag behind (Drive's search is eventually consistent), so it is read directly by its
   * recorded id: only "does not exist" or "in the trash" is gone. No recorded id, or any error:
   * unknown (nothing is removed or written again for it this pass).
   */
  async confirmGone(key: SyncFileKey): Promise<"gone" | "present" | "unknown"> {
    const fileId = this.records[key]?.fileId;
    if (!fileId) return "unknown";
    try {
      const file = await this.input.io.getFile(fileId);
      return !file || file.trashed ? "gone" : "present";
    } catch {
      return "unknown";
    }
  }

  problem(key: SyncProblem["key"], fileName: string, kind: SyncProblem["kind"], name?: string): void {
    if (this.result.problems.some((p) => p.key === key)) return;
    this.result.problems.push(name === undefined ? { key, fileName, kind } : { key, fileName, kind, name });
  }

  /** Downloads and checks a file; null (and a problem) when it cannot be used. Connection errors throw. */
  async read<T>(listed: ListedFile, key: SyncProblem["key"], check: (raw: unknown) => Checked<T>, name?: string): Promise<T | null> {
    let raw: unknown;
    try {
      raw = await this.input.io.download(listed.id);
    } catch (err) {
      if (!isUnreadableError(err)) throw err;
      this.problem(key, listed.name, "unreadable", name);
      return null;
    }
    const checked = check(raw);
    if (checked.ok) return checked.file;
    this.problem(key, listed.name, checked.kind, name);
    return null;
  }

  /** The team file on Drive, read once per pass for roster names (null when none or unreadable). */
  async remoteNames(): Promise<TeamFile | null> {
    if (this.remoteTeamForNames !== undefined) return this.remoteTeamForNames;
    const listed = this.byName.get(TEAM_FILE_NAME);
    this.remoteTeamForNames = listed ? await this.read(listed, TEAM_KEY, checkTeamFile) : null;
    return this.remoteTeamForNames;
  }

  localName(id: string): string | null {
    return this.local.rosters.find((r) => r.id === id)?.name ?? null;
  }

  async nameOf(id: string, remoteTeam: TeamFile | null): Promise<string> {
    const here = this.localName(id);
    if (here !== null) return here;
    const team = remoteTeam ?? (await this.remoteNames());
    return team?.rosters.find((e) => e.id === id)?.name ?? "";
  }

  paused(): boolean {
    if (this.input.shouldPause?.()) {
      this.result.paused = true;
      return true;
    }
    return false;
  }

  /**
   * Before creating a file: the folder is listed again (once per pass, before the first creation).
   * A file that appeared since the first listing (another device created it meanwhile) is not
   * created a second time: false, and the pass runs again (it then plans with that file).
   */
  async mayCreate(name: string): Promise<boolean> {
    if (this.appeared === null) {
      const again = await this.input.io.list();
      this.appeared = new Set(again.files.map((f) => f.name).filter((n) => !this.knownAtStart.has(n)));
    }
    if (this.appeared.has(name)) {
      this.result.again = true;
      return false;
    }
    return true;
  }
  private appeared: Set<string> | null = null;
  private knownAtStart = new Set<string>();

  /** Uploads the local text of a file and records it. False when it was not written (paused, or it appeared meanwhile). */
  async upload(key: SyncFileKey): Promise<boolean> {
    if (this.paused()) return false;
    const name = fileNameOfKey(key);
    const existing = this.byName.get(name);
    if (!existing && !(await this.mayCreate(name))) return false;
    const written = await this.input.io.upload(this.result.folderId, name, existing?.id ?? null, this.texts[key]);
    this.byName.set(name, written);
    this.store.set(key, { local: this.localSha[key], remote: written.version, fileId: written.id });
    this.result.pushed.push(key);
    return true;
  }

  /** Writes a text built from `next` (recorded once applied, like a download). */
  async uploadPulled(key: SyncFileKey, text: string): Promise<boolean> {
    if (this.paused()) return false;
    const name = fileNameOfKey(key);
    const existing = this.byName.get(name);
    if (!existing && !(await this.mayCreate(name))) return false;
    const written = await this.input.io.upload(this.result.folderId, name, existing?.id ?? null, text);
    this.byName.set(name, written);
    this.result.pushed.push(key);
    this.result.pulled.push({ key, version: written.version, fileId: written.id });
    return true;
  }

  async trash(key: SyncFileKey): Promise<boolean> {
    if (this.paused()) return false;
    const listed = this.byName.get(fileNameOfKey(key));
    if (listed) await this.input.io.trash(listed.id);
    this.store.set(key, null);
    this.result.pushed.push(key);
    return true;
  }

  // ---------- first sync of this device (no records for this folder and local store) ----------

  async firstSync(): Promise<void> {
    const teamListed = this.byName.get(TEAM_FILE_NAME);
    if (teamListed) return this.firstSyncWithFiles(teamListed);
    const legacyListed = this.byName.get(LEGACY_FILE_NAME);
    if (legacyListed) return this.firstSyncFromLegacy(legacyListed);

    // Drive has no copy. A device that synced with another account first is asked before its data
    // goes to this one.
    // (An untouched default is not the user's data: not worth a question.)
    if (this.store.elsewhere && this.resolutions[ALL_KEY] !== "local" && !isPristineDefault(this.local)) {
      if (!this.resolutions[ALL_KEY]) this.result.conflicts.push({ key: ALL_KEY, kind: "all", reason: "other-account" });
      return;
    }
    await this.uploadAllLocal();
  }

  /** Writes every local file: rosters first, so the team file never lists a roster Drive lacks. */
  async uploadAllLocal(): Promise<void> {
    for (const key of Object.keys(this.texts)) {
      if (key === TEAM_KEY) continue;
      if (!(await this.upload(key))) return;
    }
    await this.upload(TEAM_KEY);
  }

  /** The legacy hint: this device synced the old single file before; which side changed since. */
  async legacyChoice(rawLegacy: unknown | null): Promise<ConflictChoice | null> {
    const old = this.input.legacy;
    if (!old?.driveChecksum) return null;
    const localChanged = old.localChecksum !== old.driveChecksum;
    // With the per-file copy already made (by another device) Drive counts as changed.
    const remoteChanged = rawLegacy === null ? true : (await this.input.sha256(JSON.stringify(rawLegacy))) !== old.driveChecksum;
    if (!remoteChanged && localChanged) return "local";
    if (remoteChanged && !localChanged) return "drive";
    return null;
  }

  async firstSyncWithFiles(teamListed: ListedFile): Promise<void> {
    const local = this.local;
    const remoteTeam = await this.read(teamListed, TEAM_KEY, checkTeamFile);
    // Without Drive's staff list nothing can be compared: nothing is written (reported).
    if (!remoteTeam) return;
    const teamSameBytes = this.sameBytes(TEAM_KEY, teamListed);

    const localSplit = splitState(local);
    const localIds = local.rosters.map((r) => r.id);
    const remoteEntries = remoteTeam.rosters.filter((e) => this.byName.has(rosterFileName(e.id)));
    const remoteIds = remoteEntries.map((e) => e.id);
    const remoteName = (id: string) => remoteTeam.rosters.find((e) => e.id === id)?.name ?? "";

    // Drive's roster files (a roster file equal by bytes to the local one is not downloaded).
    const remoteFiles: Record<string, RosterFile> = {};
    const equalIds = new Set<string>();
    const unreadable = new Set<string>();
    for (const id of remoteIds) {
      const key = rosterKey(id);
      const listed = this.byName.get(rosterFileName(id))!;
      if (localIds.includes(id) && this.sameBytes(key, listed)) {
        equalIds.add(id);
        remoteFiles[id] = localSplit.rosters[id];
        continue;
      }
      const file = await this.read(listed, key, checkRosterFile, remoteName(id));
      if (!file) {
        unreadable.add(id);
        continue;
      }
      remoteFiles[id] = file;
      if (localIds.includes(id) && canonicalJson(file) === this.canonicalOf(key)) equalIds.add(id);
    }
    const readableRemoteIds = remoteIds.filter((id) => !unreadable.has(id));

    const localPristine = isPristineDefault(local);
    const remoteState = mergeFiles(remoteTeam, remoteFiles, local.activeRosterId);
    const remotePristine = remoteState.rosters.length > 0 && isPristineDefault(remoteState);

    // A pristine default device takes Drive's data: no question, its default roster not uploaded.
    if (localPristine && remoteState.rosters.length > 0) {
      const next = mergeFiles(remoteTeam, remoteFiles, activeFor(remoteState, local.activeRosterId));
      this.result.pulled.push(this.pulledOf(TEAM_KEY, teamListed));
      for (const id of readableRemoteIds) this.result.pulled.push(this.pulledOf(rosterKey(id), this.byName.get(rosterFileName(id))!));
      this.result.next = next;
      this.result.again = true;
      return;
    }
    // Drive holds only an untouched default (another fresh device): this device's data is taken.
    if (remotePristine && !localPristine) {
      for (const id of localIds) {
        if (unreadable.has(id)) continue;
        if (!(await this.upload(rosterKey(id)))) return;
      }
      if (!localIds.includes(DEFAULT_ROSTER_ID) && this.byName.has(rosterFileName(DEFAULT_ROSTER_ID))) {
        if (!(await this.trash(rosterKey(DEFAULT_ROSTER_ID)))) return;
      }
      await this.upload(TEAM_KEY);
      return;
    }

    // Per roster: on both sides (equal or differing), here only, Drive only.
    const both = localIds.filter((id) => readableRemoteIds.includes(id));
    const differing = both.filter((id) => !equalIds.has(id));
    const onlyHere = localIds.filter((id) => !remoteIds.includes(id));
    const onlyOnDrive = readableRemoteIds.filter((id) => !localIds.includes(id));
    const common = new Set(both);
    const teamEqual = teamSameBytes || canonicalJson(remoteTeam) === this.canonicalOf(TEAM_KEY);
    const staffAndSettingsEqual = teamEqual || teamSansList(remoteTeam, common) === teamSansList(localSplit.team, common);

    // Rosters only here while Drive has others: perhaps deleted on another device since this device
    // last synced (a restored profile, cleared records). Asked before they are added back to Drive.
    const onlyHereChoice: ConflictChoice | null = this.resolutions[ONLY_HERE_KEY] ?? null;
    if (onlyHere.length > 0 && readableRemoteIds.length > 0 && !onlyHereChoice) {
      this.result.conflicts.push({ key: ONLY_HERE_KEY, kind: "only-here", reason: "only-here", names: onlyHere.map((id) => this.localName(id) ?? "") });
    }
    // "drive": they are removed here (Drive's set of rosters wins); "local": they are added to Drive.
    const dropHere = onlyHereChoice === "drive" ? new Set(onlyHere) : new Set<string>();

    let choice: ConflictChoice | null = this.resolutions[ALL_KEY] ?? null;
    const needsChoice = !staffAndSettingsEqual || differing.length > 0;
    if (needsChoice && !choice) choice = await this.legacyChoice(null);
    if (needsChoice && !choice) {
      this.result.conflicts.push({
        key: ALL_KEY,
        kind: "all",
        reason: "first-sync",
        details: {
          onlyHere: onlyHere.map((id) => this.localName(id) ?? ""),
          onlyOnDrive: onlyOnDrive.map(remoteName),
          differing: differing.map((id) => this.localName(id) ?? ""),
          staffDiffers: !staffAndSettingsEqual,
          staffHere: (local.userShiftData ?? []).length,
          staffOnDrive: (remoteTeam.userShiftData ?? []).length,
        },
      });
    }
    // Nothing is written while a question is open.
    if (this.result.conflicts.length > 0) return;

    // Equal on both sides: recorded as synced.
    for (const id of equalIds) {
      if (localIds.includes(id)) this.adopt(rosterKey(id), this.byName.get(rosterFileName(id))!);
    }
    // Downloads: Drive-only rosters, and the differing ones when Drive's are chosen.
    const pulledFiles: Record<string, RosterFile> = {};
    for (const id of [...onlyOnDrive, ...(choice === "drive" ? differing : [])]) {
      pulledFiles[id] = remoteFiles[id];
      this.result.pulled.push(this.pulledOf(rosterKey(id), this.byName.get(rosterFileName(id))!));
    }
    // Uploads: here-only rosters, and the differing ones when this device's are chosen.
    for (const id of [...onlyHere.filter((id) => !dropHere.has(id)), ...(choice === "local" ? differing : [])]) {
      if (!(await this.upload(rosterKey(id)))) return this.finishPaused();
    }

    // The team file is recorded last: until it is, the next pass is still a first sync. (A team file
    // written here may still list rosters removed here just now: they have no file, so they are not
    // rosters; the list is written again next round.)
    const takeRemoteTeam = !teamEqual && (staffAndSettingsEqual || choice === "drive");
    if (teamEqual) this.adopt(TEAM_KEY, teamListed);
    else if (!takeRemoteTeam) {
      if (!(await this.upload(TEAM_KEY))) return this.finishPaused();
    }

    if (takeRemoteTeam || Object.keys(pulledFiles).length > 0 || dropHere.size > 0) {
      const localList = localSplit.team.rosters.filter((e) => !dropHere.has(e.id));
      const team: TeamFile = takeRemoteTeam
        ? { ...remoteTeam, rosters: teamRosterList(remoteTeam.rosters, localList, new Set()) }
        : { ...localSplit.team, rosters: [...localList, ...onlyOnDrive.map((id) => ({ id, name: remoteName(id) }))] };
      const files: Record<string, RosterFile> = { ...localSplit.rosters, ...pulledFiles };
      for (const id of dropHere) delete files[id];
      const next = mergeFiles(team, files, local.activeRosterId);
      if (takeRemoteTeam) {
        const list = next.rosters.map((r) => ({ id: r.id, name: r.name }));
        this.result.pulled.push({ ...this.pulledOf(TEAM_KEY, teamListed), unsynced: !sameList(list, remoteTeam.rosters) });
      }
      this.result.next = next;
      this.result.again = true;
    }
  }

  async firstSyncFromLegacy(legacyListed: ListedFile): Promise<void> {
    const local = this.local;
    const raw = await this.read(legacyListed, "legacy", (v) =>
      isObject(v) ? ({ ok: true, file: v } as Checked<Record<string, unknown>>) : { ok: false, kind: "unreadable" }
    );
    if (!raw) return;
    const legacyState = (isLegacyFormat(raw as never) ? migrateLegacyState(raw as never) : raw) as unknown as PersistedShiftData;
    if (!Array.isArray(legacyState.rosters) || legacyState.rosters.length === 0) {
      this.problem("legacy", LEGACY_FILE_NAME, "unreadable");
      return;
    }
    // Split with the legacy file's own open roster: its global signature and shift count are that roster's.
    const remote = splitState(legacyState);
    const remoteTeam = remote.team;
    const remoteFiles = remote.rosters;
    const remoteIds = remoteTeam.rosters.map((e) => e.id);
    const remoteName = (id: string) => remoteTeam.rosters.find((e) => e.id === id)?.name ?? "";
    const localSplit = splitState(local);
    const localIds = local.rosters.map((r) => r.id);
    const remoteState = mergeFiles(remoteTeam, remoteFiles, activeFor(legacyState, local.activeRosterId));
    const localPristine = isPristineDefault(local);
    const remotePristine = isPristineDefault(remoteState);

    let team: TeamFile;
    let rosterFiles: Record<string, RosterFile>;
    let tookRemote: boolean;
    if (localPristine) {
      team = remoteTeam;
      rosterFiles = remoteFiles;
      tookRemote = true;
    } else if (remotePristine) {
      team = localSplit.team;
      rosterFiles = localSplit.rosters;
      tookRemote = false;
    } else {
      const both = localIds.filter((id) => remoteIds.includes(id));
      const differing = both.filter((id) => canonicalJson(remoteFiles[id]) !== this.canonicalOf(rosterKey(id)));
      const onlyHere = localIds.filter((id) => !remoteIds.includes(id));
      const onlyOnDrive = remoteIds.filter((id) => !localIds.includes(id));
      const common = new Set(both);
      const teamEqual = canonicalJson(remoteTeam) === this.canonicalOf(TEAM_KEY);
      const staffAndSettingsEqual = teamEqual || teamSansList(remoteTeam, common) === teamSansList(localSplit.team, common);
      const needsChoice = !staffAndSettingsEqual || differing.length > 0;
      let choice: ConflictChoice | null = this.resolutions[ALL_KEY] ?? null;
      if (needsChoice && !choice) choice = await this.legacyChoice(raw);
      if (needsChoice && !choice) {
        this.result.conflicts.push({
          key: ALL_KEY,
          kind: "all",
          reason: "first-sync",
          details: {
            onlyHere: onlyHere.map((id) => this.localName(id) ?? ""),
            onlyOnDrive: onlyOnDrive.map(remoteName),
            differing: differing.map((id) => this.localName(id) ?? ""),
            staffDiffers: !staffAndSettingsEqual,
            staffHere: (local.userShiftData ?? []).length,
            staffOnDrive: (remoteTeam.userShiftData ?? []).length,
          },
        });
        return;
      }
      const taken = [...onlyOnDrive, ...(choice === "drive" ? differing : [])];
      const takeRemoteTeam = !teamEqual && (staffAndSettingsEqual || choice === "drive");
      tookRemote = taken.length > 0 || takeRemoteTeam;
      rosterFiles = { ...localSplit.rosters };
      for (const id of taken) rosterFiles[id] = remoteFiles[id];
      team = takeRemoteTeam
        ? { ...remoteTeam, rosters: teamRosterList(remoteTeam.rosters, localSplit.team.rosters, new Set()) }
        : { ...localSplit.team, rosters: [...localSplit.team.rosters, ...onlyOnDrive.map((id) => ({ id, name: remoteName(id) }))] };
    }

    if (!tookRemote) {
      await this.uploadAllLocal();
      return;
    }
    // Some of the legacy data is taken: the per-file copy is written from the result (rosters
    // first, then the team file); like any download, recorded only once applied.
    const activeId = localPristine ? activeFor(legacyState, local.activeRosterId) : local.activeRosterId;
    const next = mergeFiles(team, rosterFiles, activeId);
    const nextTexts = localFileTexts(next);
    for (const key of Object.keys(nextTexts)) {
      if (key === TEAM_KEY) continue;
      if (!(await this.uploadPulled(key, nextTexts[key]))) return this.finishPaused();
    }
    if (!(await this.uploadPulled(TEAM_KEY, nextTexts[TEAM_KEY]))) return this.finishPaused();
    this.result.next = next;
    this.result.again = true;
  }

  // ---------- regular pass: per file ----------

  /**
   * schemaVersion lives only in team.json. A newer build may keep roster-1, so those files must
   * not be pulled or pushed once the team file is newer (or its schemaVersion is unusable).
   * Already-read this pass: no second download. Unchanged since the record: it is this build's file.
   */
  private async teamSchemaIsNewer(teamListed: ListedFile | null): Promise<boolean> {
    if (this.result.problems.some((p) => p.key === TEAM_KEY && teamFileBlocksSync(p.kind))) return true;
    if (!teamListed || this.remoteTeamForNames !== undefined) return false;
    const recorded = this.records[TEAM_KEY];
    if (recorded && recorded.remote === teamListed.version) return false;
    const downloaded = await this.read(teamListed, TEAM_KEY, checkTeamFile);
    this.remoteTeamForNames = downloaded;
    return this.result.problems.some((p) => p.key === TEAM_KEY && teamFileBlocksSync(p.kind));
  }

  /** The planned action for a file, with the user's answer to its conflict applied. */
  decide(key: SyncFileKey, remote: ListedFile | null): { action: FileAction | "restore"; reason?: ConflictReason } {
    const plan = planFile({ key, local: this.localSha[key] ?? null, record: this.records[key] ?? null, remote: remote?.version ?? null });
    let action: FileAction | "restore" = plan.action;
    // Same bytes on both sides (only checked when Drive's copy changed since the record): synced,
    // whatever the records say (e.g. an upload Drive applied but whose answer was lost).
    const remoteMoved = action === "pull" || action === "conflict" || action === "compare";
    if (remote && remoteMoved && this.localSha[key] !== undefined && this.sameBytes(key, remote)) {
      this.adopt(key, remote);
      return { action: "none" };
    }
    const choice = this.resolutions[key];
    if (plan.action === "conflict" && choice) {
      if (plan.reason === "deleted-remotely") action = choice === "drive" ? "delete-local" : "create";
      else if (plan.reason === "deleted-locally") action = choice === "drive" ? "restore" : "trash-remote";
      else action = choice === "drive" ? "pull" : "push";
    }
    return { action, reason: plan.reason };
  }

  async regularPass(): Promise<void> {
    const local = this.local;
    // Records written before file ids were kept get the id of the file listed under their name.
    for (const key of Object.keys(this.records)) {
      const listed = this.byName.get(fileNameOfKey(key));
      const record = this.records[key];
      if (listed && record.fileId !== listed.id && record.remote === listed.version) {
        this.records[key] = { ...record, fileId: listed.id };
        this.store.set(key, this.records[key]);
      }
    }
    const teamListed = this.byName.get(TEAM_FILE_NAME) ?? null;
    // No team.json while this device has records: the Drive copy was removed or reset (a deletion
    // never removes team.json). Everything is written again from here; nothing is removed here.
    // Unless the listing merely lags: then nothing is done this pass (no second team.json).
    if (!teamListed && (await this.confirmGone(TEAM_KEY)) !== "gone") return;
    const driveCopyLost = !teamListed;

    // ----- the team file -----
    const teamDecision = this.decide(TEAM_KEY, teamListed);
    let teamAction = teamDecision.action;
    let remoteTeam: TeamFile | null = null;
    if ((teamAction === "pull" || teamAction === "compare") && teamListed) {
      const downloaded = await this.read(teamListed, TEAM_KEY, checkTeamFile);
      this.remoteTeamForNames = downloaded;
      if (!downloaded) teamAction = "none"; // reported; roster files still sync unless the team schema is newer
      else if (teamAction === "compare") {
        if (canonicalJson(downloaded) === this.canonicalOf(TEAM_KEY)) {
          this.adopt(TEAM_KEY, teamListed);
          teamAction = "none";
        } else if (this.resolutions[TEAM_KEY]) {
          teamAction = this.resolutions[TEAM_KEY] === "drive" ? "pull" : "push";
        } else {
          this.result.conflicts.push({ key: TEAM_KEY, kind: "team", reason: "first-sync" });
          teamAction = "conflict";
        }
      }
      if (teamAction === "pull" && downloaded) {
        remoteTeam = downloaded;
        // Recorded once applied; `unsynced` is set below when the roster list here differs from Drive's.
        this.result.pulled.push(this.pulledOf(TEAM_KEY, teamListed));
      }
    } else if (teamAction === "conflict") {
      this.result.conflicts.push({ key: TEAM_KEY, kind: "team", reason: teamDecision.reason ?? "both-changed" });
    }

    if (await this.teamSchemaIsNewer(teamListed)) {
      // Do not ask the user to upload this build's files over a schema it cannot read.
      this.result.conflicts = this.result.conflicts.filter((c) => c.key !== TEAM_KEY);
      return;
    }

    // ----- the rosters: every roster here or synced before, and every roster a taken team file lists -----
    const ids: string[] = local.rosters.map((r) => r.id);
    const add = (id: string) => {
      if (!ids.includes(id)) ids.push(id);
    };
    for (const key of Object.keys(this.records)) {
      const id = rosterIdOfKey(key);
      if (id !== null) add(id);
    }
    if (remoteTeam) for (const entry of remoteTeam.rosters) add(entry.id);

    const decisions = new Map<string, { action: FileAction | "restore"; reason?: ConflictReason; listed: ListedFile | null }>();
    for (const id of ids) {
      const key = rosterKey(id);
      // A roster exists on Drive while its file does (a removal trashes it), not by the team list.
      const listed = this.byName.get(rosterFileName(id)) ?? null;
      let { action, reason } = this.decide(key, listed);
      const goneFromListing = action === "delete-local" || (action === "conflict" && reason === "deleted-remotely");
      if (!listed && this.records[key] && goneFromListing && (await this.confirmGone(key)) !== "gone") {
        // Missing from the listing but not confirmed gone (the listing lags, or it could not be
        // checked): left as it is on both sides this pass.
        action = "none";
        reason = undefined;
      } else if (driveCopyLost && !listed && goneFromListing) {
        action = "create";
        reason = undefined;
      }
      decisions.set(id, { action, reason, listed });
    }

    // ----- several rosters gone at once: asked, not applied -----
    const syncedIds = Object.keys(this.records).map(rosterIdOfKey).filter((id): id is string => id !== null);
    const localIds = new Set(local.rosters.map((r) => r.id));
    const goneHere = ids.filter((id) => {
      const d = decisions.get(id)!;
      return d.action === "trash-remote" || (d.action === "conflict" && d.reason === "deleted-locally");
    });
    const syncedHere = syncedIds.filter((id) => localIds.has(id) && this.byName.has(rosterFileName(id)));
    let holdTeam = false;
    if (goneHere.length >= 2 || (goneHere.length >= 1 && syncedHere.length === 0)) {
      const choice = this.resolutions[REMOVED_HERE_KEY];
      if (choice === "drive") {
        for (const id of goneHere) decisions.set(id, { ...decisions.get(id)!, action: "restore", reason: undefined });
      } else if (!choice) {
        const names: string[] = [];
        for (const id of goneHere) {
          names.push(await this.nameOf(id, remoteTeam));
          decisions.set(id, { ...decisions.get(id)!, action: "none", reason: undefined });
        }
        this.result.conflicts.push({ key: REMOVED_HERE_KEY, kind: "removed-here", reason: "removed-many", names });
        // The team file here no longer lists them: not written while the question is open.
        holdTeam = true;
      }
    }

    const goneOnDrive = ids.filter((id) => {
      const d = decisions.get(id)!;
      return d.action === "delete-local" || (d.action === "conflict" && d.reason === "deleted-remotely");
    });
    if (goneOnDrive.length > 0) {
      const wouldEmpty = local.rosters.every((r) => goneOnDrive.includes(r.id));
      const syncedLocal = syncedIds.filter((id) => localIds.has(id));
      const choice = this.resolutions[REMOVED_ON_DRIVE_KEY];
      if (wouldEmpty) {
        // Drive has none of this device's rosters: never remove them all here; written again.
        for (const id of goneOnDrive) decisions.set(id, { ...decisions.get(id)!, action: "create", reason: undefined });
      } else if (goneOnDrive.length >= 2 || goneOnDrive.length === syncedLocal.length) {
        if (choice === "local") {
          for (const id of goneOnDrive) decisions.set(id, { ...decisions.get(id)!, action: "create", reason: undefined });
        } else if (!choice) {
          for (const id of goneOnDrive) decisions.set(id, { ...decisions.get(id)!, action: "none", reason: undefined });
          this.result.conflicts.push({
            key: REMOVED_ON_DRIVE_KEY,
            kind: "removed-on-drive",
            reason: "removed-many",
            names: goneOnDrive.map((id) => this.localName(id) ?? ""),
          });
        }
      }
    }

    // A roster deleted here but wanted on Drive: the team file here does not list it, and its name is only
    // in Drive's. Not written while that is asked, nor before the roster is back here (the next round
    // writes it), except over a staff list the user just chose to replace (that answer is used once).
    for (const { action, reason } of decisions.values()) {
      if (action === "conflict" && reason === "deleted-locally") holdTeam = true;
      if (action === "restore" && this.resolutions[TEAM_KEY] !== "local") holdTeam = true;
    }

    // ----- per roster: downloads now, writes after -----
    const pulledFiles: Record<string, RosterFile> = {};
    const removed = new Set<string>();
    const restored: string[] = [];
    const pushes: SyncFileKey[] = [];
    const trashes: SyncFileKey[] = [];
    for (const id of ids) {
      const key = rosterKey(id);
      const { action, reason, listed } = decisions.get(id)!;
      switch (action) {
        case "none":
          break;
        case "push":
        case "create":
          if (listed && this.records[key] && listed.version !== this.records[key].remote) {
            // Writing over a Drive copy changed since (the user chose this device's): never over a
            // file of a newer app version.
            const check = await this.read(listed, key, checkRosterFile, await this.nameOf(id, remoteTeam));
            if (!check && this.result.problems.some((p) => p.key === key && p.kind === "newer-version")) break;
          }
          pushes.push(key);
          break;
        case "trash-remote":
          trashes.push(key);
          break;
        case "forget":
          this.store.set(key, null);
          break;
        case "delete-local":
          removed.add(id);
          this.result.pulled.push({ key, version: null });
          break;
        case "conflict":
          this.result.conflicts.push({ key, kind: "roster", name: await this.nameOf(id, remoteTeam), reason: reason ?? "both-changed" });
          break;
        case "pull":
        case "restore":
        case "compare": {
          if (!listed) break;
          const file = await this.read(listed, key, checkRosterFile, await this.nameOf(id, remoteTeam));
          if (!file) break; // reported; this roster is left as it is on both sides
          if (action === "compare") {
            if (canonicalJson(file) === this.canonicalOf(key)) this.adopt(key, listed);
            else if (this.resolutions[key] === "drive") {
              pulledFiles[id] = file;
              this.result.pulled.push(this.pulledOf(key, listed));
            } else if (this.resolutions[key] === "local") pushes.push(key);
            else this.result.conflicts.push({ key, kind: "roster", name: await this.nameOf(id, remoteTeam), reason: "first-sync" });
            break;
          }
          pulledFiles[id] = file;
          if (action === "restore" || !localIds.has(id)) restored.push(id);
          this.result.pulled.push(this.pulledOf(key, listed));
          break;
        }
      }
    }

    // ----- writes: rosters, then trash, then the team file (so it never lists a roster Drive lacks) -----
    for (const key of pushes) if (!(await this.upload(key))) return this.finishPaused();
    for (const key of trashes) if (!(await this.trash(key))) return this.finishPaused();
    if (teamAction === "push" && teamListed && this.records[TEAM_KEY] && teamListed.version !== this.records[TEAM_KEY].remote) {
      // Writing over a Drive copy changed since (the user chose this device's): never over a newer app version's.
      await this.read(teamListed, TEAM_KEY, checkTeamFile);
      if (this.result.problems.some((p) => p.key === TEAM_KEY && teamFileBlocksSync(p.kind))) holdTeam = true;
    }
    if (!holdTeam && (teamAction === "push" || teamAction === "create")) {
      if (!(await this.upload(TEAM_KEY))) return this.finishPaused();
    }

    // ----- downloads and removals: the state to put in place -----
    if (remoteTeam || Object.keys(pulledFiles).length > 0 || removed.size > 0) {
      const localSplit = splitState(local);
      const synced = new Set(syncedIds);
      let team: TeamFile = remoteTeam
        ? { ...remoteTeam, rosters: teamRosterList(remoteTeam.rosters, localSplit.team.rosters, synced) }
        : localSplit.team;
      const names = restored.length > 0 && !remoteTeam ? await this.remoteNames() : remoteTeam;
      team = {
        ...team,
        rosters: [
          ...team.rosters.filter((e) => !removed.has(e.id)),
          ...restored
            .filter((id) => !team.rosters.some((e) => e.id === id))
            .map((id) => ({ id, name: names?.rosters.find((e) => e.id === id)?.name ?? "" })),
        ],
      };
      const rosterFiles: Record<string, RosterFile> = { ...localSplit.rosters, ...pulledFiles };
      for (const id of removed) delete rosterFiles[id];
      const next = mergeFiles(team, rosterFiles, local.activeRosterId);
      if (next.rosters.length === 0) {
        // Never: the guards above keep at least one roster. Nothing is applied.
        this.result.pulled = [];
        return;
      }
      if (remoteTeam) {
        // The roster list differs from Drive's (rosters added here, removed, restored): the team file
        // is recorded as changed here, so the next pass uploads it.
        const kept = next.rosters.map((r) => ({ id: r.id, name: r.name }));
        // A roster whose file this version cannot read (newer app, corrupt) is not a difference: the
        // list is not written back without it (no ping-pong with a newer version's device).
        const skipped = new Set(this.result.problems.map((p) => rosterIdOfKey(p.key as SyncFileKey)).filter((id): id is string => id !== null));
        if (!sameList(kept, remoteTeam.rosters.filter((e) => !skipped.has(e.id)))) {
          const entry = this.result.pulled.find((p) => p.key === TEAM_KEY);
          if (entry) entry.unsynced = true;
        }
      }
      this.result.next = next;
      this.result.again = true;
    }
  }

  /** Stopped before a write: nothing downloaded is applied this time (the next pass plans again). */
  finishPaused(): void {
    if (!this.result.paused) {
      // A file appeared meanwhile: plan again.
      this.result.again = true;
    }
    this.result.pulled = [];
    this.result.next = null;
  }
}

export async function runSyncPass(input: SyncPassInput): Promise<SyncPassResult> {
  return new SyncPass(input).run();
}

/**
 * Records the downloads of a pass once its `next` was applied. `applied`: the data as saved after
 * applying (hydration may have re-laid it; its checksum is what "unchanged here" compares with next time).
 */
export async function commitPulled(
  store: SyncRecordStore,
  pulled: PulledFile[],
  applied: PersistedShiftData,
  sha256: (text: string) => Promise<string>
): Promise<void> {
  const texts = localFileTexts(applied);
  for (const p of pulled) {
    if (p.version === null) {
      store.set(p.key, null);
      continue;
    }
    if (texts[p.key] === undefined) continue;
    // "Unsynced": a local checksum no text has, so the file reads as changed here.
    const local = p.unsynced ? "" : await fileChecksum(p.key, texts[p.key], sha256);
    store.set(p.key, p.fileId ? { local, remote: p.version, fileId: p.fileId } : { local, remote: p.version });
  }
}

// ---------------------------------------------------------------------------------------------
// Rounds

export interface SyncRoundsInput extends Omit<SyncPassInput, "local" | "resolutions"> {
  /** The data saved when the sync starts. */
  local: PersistedShiftData;
  resolutions?: Record<string, ConflictChoice>;
  /**
   * Puts a pass's `next` in place. Returns the data as saved after applying (the base of the next
   * round), or null when it was not applied (the state changed meanwhile).
   */
  apply: (next: PersistedShiftData) => PersistedShiftData | null | Promise<PersistedShiftData | null>;
  /** Most passes in one sync (default 3). */
  maxRounds?: number;
}

export interface SyncRoundsResult {
  folderId: string | null;
  pushed: SyncFileKey[];
  conflicts: DriveConflict[];
  problems: SyncProblem[];
  /** Something was applied. */
  pulled: boolean;
  /** Stopped because writing was held (a find-schedule run): run again once released. */
  paused: boolean;
  /** A result was not applied because the state changed meanwhile: run again. */
  stale: boolean;
}

/**
 * One sync as the app runs it: passes chained while a pass asks for another, each planned from the
 * state the previous one APPLIED (never from a state captured before it: that would upload again what
 * the previous round just removed). Stops at a question, when writing is held, or when a result could
 * not be applied.
 */
export async function runSyncRounds(input: SyncRoundsInput): Promise<SyncRoundsResult> {
  const { apply, maxRounds = 3, ...passInput } = input;
  const out: SyncRoundsResult = { folderId: null, pushed: [], conflicts: [], problems: [], pulled: false, paused: false, stale: false };
  let local = input.local;
  for (let round = 0; round < maxRounds; round++) {
    if (input.shouldPause?.()) {
      out.paused = true;
      break;
    }
    const result = await runSyncPass({ ...passInput, local, resolutions: round === 0 ? input.resolutions : {} });
    out.folderId = result.folderId;
    out.pushed.push(...result.pushed);
    out.conflicts = result.conflicts;
    for (const p of result.problems) if (!out.problems.some((q) => q.key === p.key)) out.problems.push(p);
    if (result.paused) {
      out.paused = true;
      break;
    }
    if (result.next) {
      // A download is never put in place while writing is held.
      if (input.shouldPause?.()) {
        out.paused = true;
        break;
      }
      const applied = await apply(result.next);
      if (!applied) {
        out.stale = true;
        break;
      }
      await commitPulled(input.openRecords(result.folderId), result.pulled, applied, input.sha256);
      out.pulled = true;
      local = applied;
    }
    if (!result.again || result.conflicts.length > 0) break;
  }
  return out;
}
