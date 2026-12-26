/**
 * Saved-roster schema versions (docs/superpowers/specs/release-updates, B1–B4).
 *
 * Missing `schemaVersion` on a current (roster) shape means 1. A whole numeric string is that
 * integer ("2" is 2). Anything else present (non-integer, below 1, null, object, "nope") is
 * unusable: never read as 1 and never overwritten. The look-based repair (`isLegacyFormat` /
 * `migrateLegacyState`) is the only step that produces version 1; later changes add a pure
 * function to `migrations`, never another guess. Stamping `schemaVersion: 1` on the next save
 * is not a migration.
 *
 * `schemaVersionStatus` is the one reading of the field, for local load/save and Drive.
 */
import {
  isLegacyFormat,
  migrateLegacyState,
  type PersistedShiftData,
} from "../stores/shiftStore";
import { CURRENT_SCHEMA_VERSION } from "./schemaVersion";

export { CURRENT_SCHEMA_VERSION };

/** Ordered steps: `migrations[from]` takes version `from` to `from + 1`. Empty at v1. */
export const migrations: { [from: number]: (data: PersistedShiftData) => PersistedShiftData } = {};

export class NewerSavedDataError extends Error {
  readonly reason: "newer" | "malformed";
  constructor(reason: "newer" | "malformed" = "newer") {
    super(
      reason === "malformed"
        ? "saved data schema cannot be read by this build"
        : "saved data schema is newer than this build"
    );
    this.name = "NewerSavedDataError";
    this.reason = reason;
  }
}

/** A base-10 integer, or null when `value` is not one (no trailing junk, not a float). */
function integerSchemaVersion(value: unknown): number | null {
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

/**
 * One reading of a `schemaVersion` field. Missing, or present as `undefined`, is 1.
 * An integer >= 1 (or a string of one, "2" is 2) is that version: "ok" up to this build, else "newer".
 * Anything else is "malformed" and must not be treated as 1 or overwritten.
 */
export function schemaVersionStatus(value: unknown, present: boolean): "ok" | "newer" | "malformed" {
  if (!present || value === undefined) return "ok";
  const version = integerSchemaVersion(value);
  if (version === null || version < 1) return "malformed";
  return version > CURRENT_SCHEMA_VERSION ? "newer" : "ok";
}

function hasSchemaField(obj: object): boolean {
  return Object.prototype.hasOwnProperty.call(obj, "schemaVersion");
}

/**
 * How a saved roster (or team.json, which also has a `rosters` array) is allowed to be used.
 * "absent": not a roster. "legacy": the pre-roster shape (version 0).
 */
export function savedSchemaStatus(data: unknown): "absent" | "legacy" | "ok" | "newer" | "malformed" {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "absent";
  if (isLegacyFormat(data)) return "legacy";
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.rosters)) return "absent";
  return schemaVersionStatus(obj.schemaVersion, hasSchemaField(obj));
}

/** Newer than this build, or a schemaVersion this build must not treat as 1. Never overwrite it. */
export function savedSchemaBlocksOverwrite(data: unknown): boolean {
  const status = savedSchemaStatus(data);
  return status === "newer" || status === "malformed";
}

/**
 * Numeric schema of a stored value. Legacy (pre-roster) is 0. A current shape with no
 * `schemaVersion` is 1. Null when it is not a saved roster, or the field is malformed.
 */
export function schemaVersionOf(data: unknown): number | null {
  const status = savedSchemaStatus(data);
  if (status === "legacy") return 0;
  if (status !== "ok" && status !== "newer") return null;
  const obj = data as Record<string, unknown>;
  const version = integerSchemaVersion(obj.schemaVersion);
  if (version !== null && version >= 1) return version;
  return 1;
}

export function isNewerSavedData(data: unknown): boolean {
  return savedSchemaStatus(data) === "newer";
}

/** True when this load will run a real step (legacy → v1 counts; stamping version 1 does not). */
export function needsRealMigration(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  if (isLegacyFormat(data)) return true;
  const version = schemaVersionOf(data);
  if (version === null || !Number.isInteger(version) || version >= CURRENT_SCHEMA_VERSION) return false;
  let from = version;
  while (from < CURRENT_SCHEMA_VERSION) {
    if (!migrations[from]) return false;
    from += 1;
  }
  return true;
}

/** `<key>-before-v<N>`, one generation, in the same kv store as `key`. */
export function schemaBackupKey(storageKey: string): string {
  return `${storageKey}-before-v${CURRENT_SCHEMA_VERSION}`;
}

/**
 * The saved roster at the current schema, or null when `data` is not one.
 * Throws `NewerSavedDataError` when the stored schema is newer than this build (do not hydrate).
 * Does not add `schemaVersion`; the next save stamps it.
 */
export function migrateSavedState(data: unknown): PersistedShiftData | null {
  if (data == null || typeof data !== "object" || Array.isArray(data)) return null;
  if (isLegacyFormat(data)) return migrateLegacyState(data);
  const status = savedSchemaStatus(data);
  if (status === "absent") return null;
  // Newer, or not a real version (0, -1, null, "nope", …): do not hydrate and do not save over it.
  if (status === "newer" || status === "malformed") throw new NewerSavedDataError(status);
  if (status !== "ok") throw new NewerSavedDataError();
  let version = schemaVersionOf(data) ?? 1;
  let current = data as unknown as PersistedShiftData;
  while (version < CURRENT_SCHEMA_VERSION) {
    const step = migrations[version];
    if (!step) throw new NewerSavedDataError();
    current = step(current);
    version += 1;
  }
  return current;
}
