// preferences.json on the user's Drive: the theme, the language and the random analytics id. No Drive or browser
// code here except the id's own storage (lib/analyticsConsent); the hook passes the rest in.
import { adoptAnalyticsId, analyticsId, isAnalyticsId, mayCount, readAnswer } from "../../lib/analyticsConsent";
import {
  DRIVE_PREFS_CHECKSUM_KEY,
  DRIVE_PREFS_VERSION_KEY,
  computeChecksum,
  type DrivePreferences,
} from "../../lib/localStorageUtils";

/** `version` changes whenever the content does. */
export interface PreferencesFile {
  id: string;
  version: string;
}

export interface PreferencesIO {
  /** The file as Drive last listed it, or null when there is none yet. */
  find: () => Promise<PreferencesFile | null>;
  /** Its content, or null when it is not JSON. */
  download: (fileId: string) => Promise<unknown>;
  save: (preferences: DrivePreferences) => Promise<PreferencesFile>;
}

const idIn = (data: unknown): string | undefined => {
  const id = (data as Partial<DrivePreferences> | null | undefined)?.analyticsId;
  return isAnalyticsId(id) ? id : undefined;
};

/** This browser was not asked yet: the id on Drive is neither its own nor its to remove. */
const undecided = () => !mayCount("visits") && !readAnswer()?.current;

/**
 * The preferences as they are written to Drive. The id is ours only while visits are counted. A browser that was
 * not asked yet puts back the id that is there (`onDrive`), so that a new device does not erase it.
 */
export function withAnalyticsId(preferences: DrivePreferences, onDrive: string | undefined): DrivePreferences {
  const id = mayCount("visits") ? analyticsId() : undecided() ? onDrive : undefined;
  return id ? { ...preferences, analyticsId: id } : preferences;
}

/**
 * What is stored for a version whose content was dealt with. A browser that counts visits mixes its id in: when it
 * starts to count, or its id changes, the file is read again. The id itself cannot be read from it.
 */
async function markOf(version: string): Promise<string> {
  return mayCount("visits") ? computeChecksum([version, analyticsId()]) : version;
}

async function markSeen(version: string) {
  localStorage.setItem(DRIVE_PREFS_VERSION_KEY, await markOf(version));
}

async function save(io: PreferencesIO, preferences: DrivePreferences) {
  const { version } = await io.save(preferences);
  localStorage.setItem(DRIVE_PREFS_CHECKSUM_KEY, await computeChecksum(preferences));
  await markSeen(version);
}

/**
 * Takes what is on Drive when it changed, and writes only when there is no file yet or the file lacks the id of a
 * browser that counts visits. An id on Drive wins over the local one. Returns whether it wrote.
 */
export async function syncPreferences(
  io: PreferencesIO,
  local: () => DrivePreferences,
  apply: (preferences: DrivePreferences) => void
): Promise<boolean> {
  const file = await io.find();
  if (file && (await markOf(file.version)) === localStorage.getItem(DRIVE_PREFS_VERSION_KEY)) return false;
  const onDrive = file && ((await io.download(file.id)) as DrivePreferences | null);
  if (!file || !onDrive) {
    await save(io, withAnalyticsId(local(), undefined));
    return true;
  }
  const checksum = await computeChecksum(onDrive);
  if (checksum !== localStorage.getItem(DRIVE_PREFS_CHECKSUM_KEY)) {
    localStorage.setItem(DRIVE_PREFS_CHECKSUM_KEY, checksum);
    apply(onDrive);
  }
  const idOnDrive = idIn(onDrive);
  if (mayCount("visits")) {
    if (!idOnDrive) {
      await save(io, { ...onDrive, analyticsId: analyticsId() });
      return true;
    }
    adoptAnalyticsId(idOnDrive);
  }
  await markSeen(file.version);
  return false;
}

/** The user changed a preference here. */
export async function writePreferences(io: PreferencesIO, preferences: DrivePreferences): Promise<void> {
  const file = undecided() ? await io.find() : null;
  const idOnDrive = file ? idIn(await io.download(file.id)) : undefined;
  await save(io, withAnalyticsId(preferences, idOnDrive));
}

/** Visits were turned off here: the id leaves Drive too, and the rest of the file stays as it is. */
export async function removeAnalyticsId(io: PreferencesIO): Promise<void> {
  const file = await io.find();
  const onDrive = file && ((await io.download(file.id)) as DrivePreferences | null);
  if (!onDrive || !("analyticsId" in onDrive)) return;
  const rest = { ...onDrive };
  delete rest.analyticsId;
  await save(io, rest);
}
