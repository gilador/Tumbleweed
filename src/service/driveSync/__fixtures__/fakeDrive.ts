/**
 * An in-memory Drive folder and devices syncing with it, for the sync engine tests. A device runs a
 * sync the way hooks/useDrivePersistence does: `runSyncRounds`, applying each pass's result through
 * the app's load path (hydrateSavedShiftState), with its records in its own storage
 * (lib/driveSyncRecords, keyed by folder and local store id).
 */
import { createHash } from "crypto";
import { runSyncRounds, type ConflictChoice, type DriveConflict, type DriveSyncIO, type ListedFile, type SyncProblem, type SyncRecords } from "../engine";
import { splitState } from "../files";
import { canonicalByName } from "../listing";
import { hydrateSavedShiftState } from "../../hydrateShiftState";
import { migrateSavedState } from "../../stateMigrations";
import { openSyncRecords, readLastSyncRecords, type RecordStorage } from "../../../lib/driveSyncRecords";
import { persisted } from "./state";
import type { ShiftState } from "../../../stores/shiftStore";

export const sha256 = async (t: string) => createHash("sha256").update(t).digest("hex");
export const md5 = (t: string) => createHash("md5").update(t).digest("hex");

export interface StoredFile {
  id: string;
  name: string;
  text: string;
  trashed: boolean;
  createdTime: string;
  modifiedTime: string;
}

export class FakeDrive {
  folderId = "folder-1";
  files = new Map<string, StoredFile>();
  downloads: string[] = [];
  uploads: string[] = [];
  lists = 0;
  private seq = 0;
  /** Runs before an upload; may throw (a failed request) or change the folder (another device). */
  beforeUpload: ((name: string, id: string | null) => void) | null = null;
  /** Runs after an upload was applied; may throw (the answer was lost). */
  afterUpload: ((name: string) => void) | null = null;
  /** Runs after each listing (e.g. another device creating a file right after this one listed). */
  afterList: (() => void) | null = null;
  /** Names a listing leaves out while they exist (Drive's listing lags behind). */
  hiddenFromList = new Set<string>();
  /** Makes reading one file by id fail. */
  getFileFails = false;
  gets = 0;

  private clock(): string {
    return `2026-01-01T00:00:${String(++this.seq).padStart(4, "0")}Z`;
  }
  /** Writes a file as something else would (e.g. the old app version); `raw`: the exact text. */
  put(name: string, data: unknown, raw = false): StoredFile {
    const existing = this.byName(name);
    const text = raw ? (data as string) : JSON.stringify(data);
    if (existing) {
      existing.text = text;
      existing.modifiedTime = this.clock();
      return existing;
    }
    return this.create(name, text);
  }
  /** Always a new file (even when one with this name exists). */
  create(name: string, text: string): StoredFile {
    const time = this.clock();
    const f = { id: `f${this.seq}`, name, text, trashed: false, createdTime: time, modifiedTime: time };
    this.files.set(f.id, f);
    return f;
  }
  /** The file the app uses for a name (the oldest when duplicated). */
  byName(name: string): StoredFile | undefined {
    return canonicalByName([...this.files.values()].filter((f) => f.name === name && !f.trashed))[0];
  }
  json(name: string): any {
    const f = this.byName(name);
    return f ? JSON.parse(f.text) : undefined;
  }
  names(): string[] {
    return [...this.files.values()].filter((f) => !f.trashed).map((f) => f.name).sort();
  }
  trashAll(): void {
    for (const f of this.files.values()) f.trashed = true;
  }
  io(): DriveSyncIO {
    const listed = (f: StoredFile): ListedFile & { createdTime: string } => ({
      id: f.id,
      name: f.name,
      version: `md5:${md5(f.text)}`,
      createdTime: f.createdTime,
      modifiedTime: f.modifiedTime,
    });
    return {
      list: async () => {
        this.lists++;
        const visible = [...this.files.values()].filter((f) => !f.trashed && !this.hiddenFromList.has(f.name));
        const out = { folderId: this.folderId, files: canonicalByName(visible.map(listed)) };
        this.afterList?.();
        return out;
      },
      download: async (id) => {
        const f = this.files.get(id)!;
        this.downloads.push(f.name);
        try {
          return JSON.parse(f.text);
        } catch {
          throw new Error("UNREADABLE");
        }
      },
      upload: async (_folder, name, id, text) => {
        this.beforeUpload?.(name, id);
        let f: StoredFile;
        if (id) {
          f = this.files.get(id)!;
          f.text = text;
          f.modifiedTime = this.clock();
        } else {
          f = this.create(name, text);
        }
        this.uploads.push(name);
        this.afterUpload?.(name);
        return listed(f);
      },
      trash: async (id) => {
        this.files.get(id)!.trashed = true;
      },
      getFile: async (id) => {
        this.gets++;
        if (this.getFileFails) throw new Error("FAILED");
        const f = this.files.get(id);
        return f ? { id: f.id, trashed: f.trashed, version: `md5:${md5(f.text)}` } : null;
      },
    };
  }
}

export class MemoryStorage implements RecordStorage {
  data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
}

let deviceSeq = 0;

export class Device {
  storage = new MemoryStorage();
  conflicts: DriveConflict[] = [];
  problems: SyncProblem[] = [];
  pushed: string[] = [];
  paused = false;
  state: ShiftState;
  constructor(
    public drive: FakeDrive,
    state: ShiftState,
    public legacy?: { driveChecksum: string | null; localChecksum: string | null }
  ) {
    this.state = { ...state, localDataId: state.localDataId ?? `local-${++deviceSeq}` };
  }
  /** This device's records for the folder it syncs with. */
  get records(): SyncRecords {
    return readLastSyncRecords(this.state.localDataId, this.storage);
  }
  openRecords = (folderId: string) => openSyncRecords(folderId, this.state.localDataId!, this.storage);
  /** One sync as the hook runs it. */
  async sync(resolutions: Record<string, ConflictChoice> = {}, opts: { shouldPause?: () => boolean } = {}): Promise<this> {
    const result = await runSyncRounds({
      io: this.drive.io(),
      sha256,
      openRecords: this.openRecords,
      local: persisted(this.state),
      resolutions,
      legacy: this.legacy,
      shouldPause: opts.shouldPause,
      apply: (next) => {
        // As the hook: migrate, then the app's load path over the state (the per-device fields kept).
        const migrated = migrateSavedState(next);
        if (!migrated) return null;
        // An empty team list is absent from saved data, so the old one must be replaced, not merged.
        const kept: ShiftState = { ...this.state };
        delete kept.qualifications;
        delete kept.savedRanges;
        this.state = { ...kept, ...migrated, ...hydrateSavedShiftState(migrated, []), hasInitialized: true };
        return persisted(this.state);
      },
    });
    this.pushed = result.pushed;
    this.conflicts = result.conflicts;
    this.problems = result.problems;
    this.paused = result.paused;
    return this;
  }
  edit(f: (s: ShiftState) => ShiftState): this {
    this.state = f(this.state);
    return this;
  }
}

/** The synced content of a state (the open roster aside). */
export const content = (s: ShiftState) => {
  const files = splitState(persisted(s));
  return JSON.parse(JSON.stringify({ team: files.team, rosters: files.rosters }));
};

export const setCell = (rosterId: string, p: number, h: number, v: string | null) => (s: ShiftState): ShiftState => ({
  ...s,
  rosters: s.rosters.map((r) =>
    r.id === rosterId ? { ...r, assignments: r.assignments.map((row, pi) => row.map((c, hi) => (pi === p && hi === h ? v : c))) } : r
  ),
});

export const renamePerson = (id: string, name: string) => (s: ShiftState): ShiftState => ({
  ...s,
  userShiftData: s.userShiftData.map((u) => (u.user.id === id ? { ...u, user: { ...u.user, name } } : u)),
});
