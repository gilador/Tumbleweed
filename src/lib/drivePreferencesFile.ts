/**
 * preferences.json in the app folder, as service/driveSync/preferences reads and writes it. Which file it is and
 * its version come from the folder listing a sync pass makes anyway, so a check of it costs no request of its own.
 */
import { downloadSyncFile, getSyncFile, listSyncFolder, uploadSyncFile, type DriveSyncListedFile } from "./driveSyncFiles";
import type { PreferencesFile, PreferencesIO } from "../service/driveSync/preferences";

const FILE_NAME = "preferences.json";

let folder: { id: string; file: PreferencesFile | null } | null = null;
/** The file this page saw or wrote last. */
let known: PreferencesFile | null = null;

/** Every listing of the app folder goes through here. */
export function notePreferencesListing(listing: { folderId: string; files: DriveSyncListedFile[] }): void {
  const file = listing.files.find((f) => f.name === FILE_NAME) ?? null;
  folder = { id: listing.folderId, file };
  if (file) known = file;
}

/** Another account may be next: nothing seen so far counts. */
export function forgetPreferencesFile(): void {
  folder = null;
  known = null;
}

async function currentFolder() {
  if (!folder) notePreferencesListing(await listSyncFolder());
  return folder!;
}

async function find(): Promise<PreferencesFile | null> {
  const { file } = await currentFolder();
  if (file || !known) return file;
  // The listing can lag behind a file made a moment ago: only a direct read says it is gone.
  const direct = await getSyncFile(known.id);
  known = direct && !direct.trashed ? { id: direct.id, version: direct.version } : null;
  return known;
}

export const preferencesIO: PreferencesIO = {
  find,
  download: async (id) => {
    try {
      return await downloadSyncFile(id);
    } catch (err) {
      if (err instanceof Error && err.message === "UNREADABLE") return null;
      throw err;
    }
  },
  save: async (preferences) => {
    const file = await find();
    const { id } = await currentFolder();
    const written = await uploadSyncFile(id, FILE_NAME, file?.id ?? null, JSON.stringify(preferences));
    folder = { id, file: written };
    known = written;
    return written;
  },
};

let queue: Promise<unknown> = Promise.resolve();

/** Reads and writes of the file run one after another, in call order. */
export function inPreferencesOrder<R>(op: () => Promise<R>): Promise<R> {
  const result = queue.then(op);
  queue = result.catch(() => undefined);
  return result;
}
