/**
 * The text of each Drive sync file for a state, and its checksum, cached by object identity so a
 * state change re-serialises and re-hashes only the files whose content objects changed.
 *
 * The text of a file is exactly JSON.stringify of the object splitState (files.ts) builds for it; it
 * is what is uploaded and what is hashed. What is cached:
 *  - each availability grid's JSON, by the grid object (a person's grid for one roster);
 *  - each person's JSON without availability, by the person object;
 *  - each file's text, by what it is built from: a roster file by the roster object, whether it is
 *    the active roster (and then the global signature) and every person's id and grid object for it;
 *    the team file by every other top-level field's value, the roster ids and names and the person
 *    objects. The last two builds of each file are kept (the state now and the last saved one are
 *    usually both asked for).
 *  - each file's SHA-256, by its text (the last two texts of each file).
 * State objects are never changed in place (Recoil freezes them in development), so identity is
 * content.
 */
import type { Constraint, RosterState, UserShiftData } from "../../models";
import type { PersistedShiftData } from "../../stores/shiftStore";
import { NOT_SYNCED, ROSTER_FORMAT, TEAM_FORMAT, TEAM_KEY, isAllAvailable, rosterForFile, rosterKey, type SyncFileKey } from "./files";

const KEEP = 2;
const NOT_IN_TEAM = new Set<string>([...NOT_SYNCED, "rosters", "userShiftData", "optimizationSignature"]);

const gridJsonCache = new WeakMap<object, string>();
const allAvailableCache = new WeakMap<object, boolean>();

function allAvailable(grid: Constraint[][]): boolean {
  if (typeof grid !== "object" || grid === null) return isAllAvailable(grid);
  let known = allAvailableCache.get(grid);
  if (known === undefined) {
    known = isAllAvailable(grid);
    allAvailableCache.set(grid, known);
  }
  return known;
}
const personJsonCache = new WeakMap<object, string>();
const textCache = new Map<SyncFileKey, { deps: unknown[]; text: string }[]>();
const shaCache = new Map<SyncFileKey, { text: string; sha: Promise<string> }[]>();

function gridJson(grid: Constraint[][]): string {
  if (typeof grid !== "object" || grid === null) return JSON.stringify(grid);
  let text = gridJsonCache.get(grid);
  if (text === undefined) {
    text = JSON.stringify(grid);
    gridJsonCache.set(grid, text);
  }
  return text;
}

function personJson(user: UserShiftData): string {
  let text = personJsonCache.get(user);
  if (text === undefined) {
    const { constraints: _c, constraintsByRoster: _cbr, ...person } = user;
    text = JSON.stringify(person);
    personJsonCache.set(user, text);
  }
  return text;
}

function sameDeps(a: unknown[], b: unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function cachedText(key: SyncFileKey, deps: unknown[], build: () => string): string {
  const entries = textCache.get(key) ?? [];
  const hit = entries.find((e) => sameDeps(e.deps, deps));
  if (hit) return hit.text;
  const text = build();
  textCache.set(key, [{ deps, text }, ...entries].slice(0, KEEP));
  return text;
}

/** Each sync file's text for a state (exactly JSON.stringify of splitState's objects). */
export function syncFileTexts(persisted: PersistedShiftData): Record<SyncFileKey, string> {
  const state = persisted as PersistedShiftData & Record<string, unknown>;
  const rosters: RosterState[] = persisted.rosters ?? [];
  const users: UserShiftData[] = persisted.userShiftData ?? [];
  const activeId = (rosters.find((r) => r.id === persisted.activeRosterId) ?? rosters[0])?.id;
  const signature = persisted.optimizationSignature ?? null;
  const count = persisted.selectedShiftCount ?? null;
  const texts: Record<SyncFileKey, string> = {};

  // Team file: { ...other fields, format, rosters: [{id, name}], userShiftData: [people] }
  const otherKeys = Object.keys(state).filter((k) => !NOT_IN_TEAM.has(k));
  const teamDeps: unknown[] = [];
  for (const k of otherKeys) teamDeps.push(k, state[k]);
  for (const r of rosters) teamDeps.push(r.id, r.name);
  teamDeps.push("|");
  for (const u of users) teamDeps.push(u);
  texts[TEAM_KEY] = cachedText(TEAM_KEY, teamDeps, () => {
    const head: Record<string, unknown> = {};
    for (const k of otherKeys) head[k] = state[k];
    head.format = TEAM_FORMAT;
    head.rosters = rosters.map((r) => ({ id: r.id, name: r.name }));
    const headText = JSON.stringify(head);
    return `${headText.slice(0, -1)},"userShiftData":[${users.map(personJson).join(",")}]}`;
  });

  // Roster files: { format, roster, availability: { [userId]: grid } } (all-available grids left out)
  for (const r of rosters) {
    const isActive = r.id === activeId;
    const deps: unknown[] = [r, isActive, isActive ? signature : undefined, isActive ? count : undefined];
    const grids: [string, Constraint[][]][] = [];
    for (const u of users) {
      const saved = u.constraintsByRoster?.[r.id];
      const grid = isActive ? u.constraints ?? saved : saved;
      if (!grid || allAvailable(grid)) continue;
      grids.push([u.user.id, grid]);
      deps.push(u.user.id, grid);
    }
    const key = rosterKey(r.id);
    texts[key] = cachedText(key, deps, () => {
      const rosterText = JSON.stringify(rosterForFile(r, isActive, { optimizationSignature: signature, selectedShiftCount: count }));
      // An object keeps a repeated key at its first place with its last value.
      const byUser = new Map<string, Constraint[][]>();
      for (const [id, grid] of grids) byUser.set(id, grid);
      const parts: string[] = [];
      for (const [id, grid] of byUser) parts.push(`${JSON.stringify(id)}:${gridJson(grid)}`);
      return `{"format":${JSON.stringify(ROSTER_FORMAT)},"roster":${rosterText},"availability":{${parts.join(",")}}}`;
    });
  }
  return texts;
}

/** The SHA-256 of one file's text, reused while the text is the same. */
export function fileChecksum(key: SyncFileKey, text: string, sha256: (text: string) => Promise<string>): Promise<string> {
  const entries = shaCache.get(key) ?? [];
  const hit = entries.find((e) => e.text === text);
  if (hit) return hit.sha;
  const sha = sha256(text);
  shaCache.set(key, [{ text, sha }, ...entries].slice(0, KEEP));
  // A failed hash is not kept.
  sha.catch(() => shaCache.set(key, (shaCache.get(key) ?? []).filter((e) => e.sha !== sha)));
  return sha;
}

const md5Cache = new Map<SyncFileKey, { text: string; md5: string }[]>();

/**
 * The MD5 hex of one file's text (what Drive reports as md5Checksum for those bytes), reused while the
 * text is the same. Worked out only for a file whose Drive version differs from its record.
 */
export function fileMd5(key: SyncFileKey, text: string, md5: (text: string) => string): string {
  const entries = md5Cache.get(key) ?? [];
  const hit = entries.find((e) => e.text === text);
  if (hit) return hit.md5;
  const value = md5(text);
  md5Cache.set(key, [{ text, md5: value }, ...entries].slice(0, KEEP));
  return value;
}

/** Each sync file's checksum for these texts. */
export async function syncFileChecksums(
  texts: Record<SyncFileKey, string>,
  sha256: (text: string) => Promise<string>
): Promise<Record<SyncFileKey, string>> {
  const keys = Object.keys(texts);
  const sums = await Promise.all(keys.map((k) => fileChecksum(k, texts[k], sha256)));
  const out: Record<SyncFileKey, string> = {};
  keys.forEach((k, i) => (out[k] = sums[i]));
  return out;
}

/** Same keys in the same order, each value the same object: nothing saved changed. */
export function sameFields(a: object | null, b: object | null): boolean {
  if (!a || !b) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const ka = Object.keys(ra);
  const kb = Object.keys(rb);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && ra[k] === rb[k]);
}
