/**
 * Compact storage codec for the persisted roster state (localStorage only).
 *
 * Each staff member carries full availability matrices ([postIndex][hourIndex] of
 * {postID, hourID, availability}), and almost every cell is available. Storing them verbosely
 * makes the saved state grow as staff x posts x hours and quickly hits the browser quota.
 *
 * `compactPersistedState` replaces each matrix by a small object: references to its post-id and
 * hour-id lists (stored once, de-duplicated, in a top-level `__axes` table) plus the flat indices
 * of the minority cells (unavailable cells normally). `expandPersistedState` rebuilds the exact
 * verbose shape. The in-memory shape used by the app never changes; only the stored string does.
 *
 * Safety: a matrix is compacted only when rebuilding it gives exactly the same JSON (same order,
 * ids, booleans, keys). Anything else (odd shapes, extra cell fields, ragged rows) stays verbose.
 * Data without the format marker (older saves) passes through `expandPersistedState` unchanged.
 *
 * Compact matrix: { "__m": 1, "p": <axis index>, "h": <axis index>, "f": [flat indices] }
 *   "f" lists the cells with availability false; when false is the majority, "t" lists the true
 *   cells instead. Flat index = postIndex * hours.length + hourIndex. Optional "o" records cells
 *   whose keys are in a different order (some code paths build {availability, postID, hourID}),
 *   so the rebuilt JSON string is byte-identical.
 */

export const COMPACT_FORMAT = "compact-1";

const FORMAT_KEY = "__format";
const AXES_KEY = "__axes";
const MATRIX_TAG = "__m";

type Json = any;

interface CompactMatrix {
  [MATRIX_TAG]: 1;
  p: number;
  h: number;
  f?: number[];
  t?: number[];
  /** Cells whose keys are in a non-canonical order: [keyOrder, flat indices][]. */
  o?: [string, number[]][];
}

const isPlainObject = (v: unknown): v is Record<string, Json> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// ------------------------------------------------------------------ axes table

class AxisTable {
  readonly axes: string[][] = [];
  private index = new Map<string, number>();

  intern(ids: string[]): number {
    const key = JSON.stringify(ids);
    const found = this.index.get(key);
    if (found !== undefined) return found;
    const i = this.axes.length;
    this.axes.push(ids);
    this.index.set(key, i);
    return i;
  }
}

// ------------------------------------------------------------------ single matrix

const CANONICAL_ORDER = "postID,hourID,availability";
const CELL_KEY_SET = new Set(["postID", "hourID", "availability"]);

interface StrictCell {
  postID: string;
  hourID: string;
  availability: boolean;
}

/**
 * Returns the cell's key order ("postID,hourID,availability" normally) when it is exactly a
 * {postID: string, hourID: string, availability: boolean} cell, otherwise null.
 */
function strictCellOrder(cell: unknown): string | null {
  if (!isPlainObject(cell)) return null;
  const keys = Object.keys(cell);
  if (keys.length !== 3 || !keys.every((k) => CELL_KEY_SET.has(k))) return null;
  if (
    typeof cell.postID !== "string" ||
    typeof cell.hourID !== "string" ||
    typeof cell.availability !== "boolean"
  ) {
    return null;
  }
  return keys.join(",");
}

function makeCell(order: string, postID: string, hourID: string, availability: boolean): Json {
  if (order === CANONICAL_ORDER) return { postID, hourID, availability };
  const values: Record<string, Json> = { postID, hourID, availability };
  const cell: Record<string, Json> = {};
  for (const k of order.split(",")) cell[k] = values[k];
  return cell;
}

function rebuildMatrix(posts: string[], hours: string[], c: CompactMatrix): Json[][] {
  const listed = new Set(c.t ?? c.f ?? []);
  const listedValue = c.t !== undefined; // "t" lists true cells, "f" lists false cells
  const orderOf = new Map<number, string>();
  for (const [order, indices] of c.o ?? []) for (const i of indices) orderOf.set(i, order);
  const out: Json[][] = [];
  for (let pi = 0; pi < posts.length; pi++) {
    const row: Json[] = [];
    for (let hi = 0; hi < hours.length; hi++) {
      const flat = pi * hours.length + hi;
      const availability = listed.has(flat) ? listedValue : !listedValue;
      row.push(makeCell(orderOf.get(flat) ?? CANONICAL_ORDER, posts[pi], hours[hi], availability));
    }
    out.push(row);
  }
  return out;
}

/** Returns the compact form, or null when the matrix must stay verbose. */
function tryCompactMatrix(matrix: unknown, table: AxisTable): CompactMatrix | null {
  if (!Array.isArray(matrix) || matrix.length === 0) return null;
  const firstRow = matrix[0];
  if (!Array.isArray(firstRow) || firstRow.length === 0) return null;
  const width = firstRow.length;

  const hours: string[] = [];
  for (let hi = 0; hi < width; hi++) {
    if (!(hi in firstRow) || strictCellOrder(firstRow[hi]) === null) return null;
    hours.push((firstRow[hi] as StrictCell).hourID);
  }

  const posts: string[] = [];
  const falses: number[] = [];
  const trues: number[] = [];
  const otherOrders = new Map<string, number[]>();
  for (let pi = 0; pi < matrix.length; pi++) {
    if (!(pi in matrix)) return null;
    const row = matrix[pi];
    if (!Array.isArray(row) || row.length !== width) return null;
    for (let hi = 0; hi < width; hi++) {
      if (!(hi in row)) return null;
      const order = strictCellOrder(row[hi]);
      if (order === null) return null;
      const cell = row[hi] as StrictCell;
      if (hi === 0) posts.push(cell.postID);
      else if (cell.postID !== posts[pi]) return null;
      if (cell.hourID !== hours[hi]) return null;
      const flat = pi * width + hi;
      (cell.availability ? trues : falses).push(flat);
      if (order !== CANONICAL_ORDER) {
        const list = otherOrders.get(order);
        if (list) list.push(flat);
        else otherOrders.set(order, [flat]);
      }
    }
  }

  const compact: CompactMatrix = { [MATRIX_TAG]: 1, p: -1, h: -1 };
  if (trues.length < falses.length) compact.t = trues;
  else compact.f = falses;
  if (otherOrders.size > 0) compact.o = [...otherOrders.entries()];

  // Hard rule: exact round trip, verified before the axes are committed to the table.
  const rebuilt = rebuildMatrix(posts, hours, compact);
  if (JSON.stringify(rebuilt) !== JSON.stringify(matrix)) return null;

  compact.p = table.intern(posts);
  compact.h = table.intern(hours);
  return compact;
}

function encodeMatrixSlot(value: unknown, table: AxisTable): Json {
  const compact = tryCompactMatrix(value, table);
  if (compact) return compact;
  // A verbose value that is itself an object tagged like a compact matrix would be misread on
  // load; escape it (never happens with real data, but no data may be altered).
  if (isPlainObject(value) && MATRIX_TAG in value) return { [MATRIX_TAG]: 0, v: value };
  return value;
}

function decodeMatrixSlot(value: unknown, axes: string[][]): Json {
  if (!isPlainObject(value) || !(MATRIX_TAG in value)) return value;
  if (value[MATRIX_TAG] === 0) return value.v;
  const c = value as CompactMatrix;
  const posts = axes[c.p];
  const hours = axes[c.h];
  if (!Array.isArray(posts) || !Array.isArray(hours)) {
    throw new Error("persistedStateCodec: compact matrix references a missing axis");
  }
  return rebuildMatrix(posts, hours, c);
}

// ------------------------------------------------------------------ state walk

type SlotFn = (value: unknown) => Json;

/** Applies `fn` to every matrix slot of one staff entry, preserving key order and other fields. */
function mapStaff(entry: unknown, fn: SlotFn): Json {
  if (!isPlainObject(entry)) return entry;
  let out: Record<string, Json> = entry;
  if ("constraints" in entry) out = { ...out, constraints: fn(entry.constraints) };
  if (isPlainObject(entry.constraintsByRoster)) {
    const byRoster: Record<string, Json> = {};
    for (const k of Object.keys(entry.constraintsByRoster)) byRoster[k] = fn(entry.constraintsByRoster[k]);
    out = { ...out, constraintsByRoster: byRoster };
  }
  return out;
}

const mapStaffList = (list: unknown, fn: SlotFn): Json =>
  Array.isArray(list) ? list.map((e) => mapStaff(e, fn)) : list;

/** Maps the staff list inside a cachedWeeklyState-like holder. */
function mapCachedWeekly(holder: unknown, fn: SlotFn): Json {
  if (!isPlainObject(holder) || !("userShiftData" in holder)) return holder;
  return { ...holder, userShiftData: mapStaffList(holder.userShiftData, fn) };
}

function mapState(state: Record<string, Json>, fn: SlotFn): Record<string, Json> {
  let out: Record<string, Json> = state;
  if ("userShiftData" in state) out = { ...out, userShiftData: mapStaffList(state.userShiftData, fn) };
  if (Array.isArray(state.rosters)) {
    out = {
      ...out,
      rosters: state.rosters.map((r: unknown) =>
        isPlainObject(r) && "cachedWeeklyState" in r
          ? { ...r, cachedWeeklyState: mapCachedWeekly(r.cachedWeeklyState, fn) }
          : r
      ),
    };
  }
  // Legacy single-roster format keeps cachedWeeklyState at the top level.
  if ("cachedWeeklyState" in state) out = { ...out, cachedWeeklyState: mapCachedWeekly(state.cachedWeeklyState, fn) };
  return out;
}

// ------------------------------------------------------------------ public API

/** Verbose persisted state -> compact storage form. Never mutates the input. */
export function compactPersistedState<T>(state: T): Json {
  if (!isPlainObject(state)) return state;
  // Reserved keys already present: cannot tag safely, store as is.
  if (FORMAT_KEY in state || AXES_KEY in state) return state;
  const table = new AxisTable();
  const body = mapState(state, (v) => encodeMatrixSlot(v, table));
  return { [FORMAT_KEY]: COMPACT_FORMAT, [AXES_KEY]: table.axes, ...body };
}

/** Stored form (compact or legacy verbose) -> verbose persisted state. */
export function expandPersistedState<T = Json>(raw: unknown): T {
  if (!isPlainObject(raw) || raw[FORMAT_KEY] !== COMPACT_FORMAT) return raw as T;
  const { [FORMAT_KEY]: _format, [AXES_KEY]: axes, ...body } = raw;
  if (!Array.isArray(axes)) throw new Error("persistedStateCodec: compact state without axes");
  return mapState(body, (v) => decodeMatrixSlot(v, axes)) as T;
}

/** True when the value is in the compact storage form. */
export function isCompactPersistedState(raw: unknown): boolean {
  return isPlainObject(raw) && raw[FORMAT_KEY] === COMPACT_FORMAT;
}
