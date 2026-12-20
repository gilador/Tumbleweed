/**
 * Drive REST calls behind the per-file sync (hooks/useDrivePersistence, service/driveSync): one
 * listing of the app folder, download, upload (create or overwrite) and move-to-trash of the sync
 * files. Works with the drive.file scope: the app only sees and writes files it created.
 *
 * Every failure is thrown as a DriveSyncError whose message is its code, so callers that classify
 * Drive errors by message ("DRIVE_TOKEN_EXPIRED", "DRIVE_PERMISSION_ERROR") keep working.
 */
import { clearGoogleAccessToken, getAppFolderId } from "./googleDrive";
import { canonicalByName } from "../service/driveSync/listing";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const FILE_FIELDS = "id,name,md5Checksum,modifiedTime,createdTime";

export type DriveSyncErrorCode =
  /** 401 or no token: sign in again. */
  | "DRIVE_TOKEN_EXPIRED"
  /** 403 (not a rate limit): the app lacks Drive permission. */
  | "DRIVE_PERMISSION_ERROR"
  /** The file is gone. */
  | "NOT_FOUND"
  /** The file's content is not JSON (the sync skips that file and reports it). */
  | "UNREADABLE"
  /** Anything else, including network failure and unreadable content. */
  | "FAILED";

export class DriveSyncError extends Error {
  constructor(public readonly code: DriveSyncErrorCode) {
    super(code);
    this.name = "DriveSyncError";
  }
}

/** A file of the app folder, as listed. `version` changes whenever its content does. */
export interface DriveSyncListedFile {
  id: string;
  name: string;
  version: string;
  modifiedTime?: string;
  createdTime?: string;
}

interface RawFile {
  id?: string;
  name?: string;
  md5Checksum?: string;
  modifiedTime?: string;
  createdTime?: string;
}

/**
 * A file's version: Drive's md5Checksum (of the exact bytes stored); the modified time only when
 * Drive gives no checksum.
 */
export function driveVersion(file: RawFile): string {
  if (file.md5Checksum) return `md5:${file.md5Checksum}`;
  return `t:${file.modifiedTime ?? ""}`;
}

function isRateLimit(body: unknown): boolean {
  const errors = (body as { error?: { errors?: { reason?: string }[] } } | null)?.error?.errors ?? [];
  return errors.some((e) => e?.reason === "rateLimitExceeded" || e?.reason === "userRateLimitExceeded");
}

/** Maps a failed Google response (status + parsed JSON body, if any) to an error code. */
export function classifyDriveSyncError(status: number, body: unknown): DriveSyncErrorCode {
  if (status === 401) return "DRIVE_TOKEN_EXPIRED";
  if (status === 403) return isRateLimit(body) ? "FAILED" : "DRIVE_PERMISSION_ERROR";
  if (status === 404) return "NOT_FOUND";
  return "FAILED";
}

/** Any thrown value as a DriveSyncError (errors from googleDrive.ts use message codes). */
export function toDriveSyncError(err: unknown): DriveSyncError {
  if (err instanceof DriveSyncError) return err;
  if (err instanceof Error) {
    if (err.message === "DRIVE_TOKEN_EXPIRED" || err.message === "No Google access token") {
      return new DriveSyncError("DRIVE_TOKEN_EXPIRED");
    }
    if (err.message === "DRIVE_PERMISSION_ERROR") return new DriveSyncError("DRIVE_PERMISSION_ERROR");
  }
  return new DriveSyncError("FAILED");
}

async function request(url: string, options: RequestInit = {}): Promise<Response> {
  const token = localStorage.getItem("tumbleweed_google_access_token");
  if (!token) throw new DriveSyncError("DRIVE_TOKEN_EXPIRED");

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...(options.headers as Record<string, string>) },
    });
  } catch {
    throw new DriveSyncError("FAILED");
  }
  if (res.ok) return res;

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const code = classifyDriveSyncError(res.status, body);
  // Same as googleDrive.ts: drop the dead token; the UI asks to sign in again.
  if (code === "DRIVE_TOKEN_EXPIRED") clearGoogleAccessToken();
  throw new DriveSyncError(code);
}

async function json<T>(res: Response): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new DriveSyncError("FAILED");
  }
}

function listed(file: RawFile): DriveSyncListedFile {
  if (!file?.id || !file.name) throw new DriveSyncError("FAILED");
  const out: DriveSyncListedFile = { id: file.id, name: file.name, version: driveVersion(file), modifiedTime: file.modifiedTime };
  if (file.createdTime) out.createdTime = file.createdTime;
  return out;
}

async function folderId(): Promise<string> {
  try {
    return await getAppFolderId();
  } catch (err) {
    throw toDriveSyncError(err);
  }
}

/**
 * Every file in the app folder (not trashed), one listing (paged only past 1000 files). When two
 * files share a name (two devices created it at once), the oldest one is used (service/driveSync/listing).
 */
export async function listSyncFolder(): Promise<{ folderId: string; files: DriveSyncListedFile[] }> {
  const id = await folderId();
  const q = `'${id}' in parents and trashed=false`;
  const all: DriveSyncListedFile[] = [];
  let pageToken: string | undefined;
  do {
    const url =
      `${DRIVE_API}/files?q=${encodeURIComponent(q)}&pageSize=1000` +
      `&fields=${encodeURIComponent(`nextPageToken,files(${FILE_FIELDS})`)}` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
    const page = await json<{ files?: RawFile[]; nextPageToken?: string }>(await request(url));
    for (const raw of page.files ?? []) all.push(listed(raw));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return { folderId: id, files: canonicalByName(all) };
}

/** A file's content, parsed as JSON. */
export async function downloadSyncFile(fileId: string): Promise<unknown> {
  const res = await request(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
  let text: string;
  try {
    text = await res.text();
  } catch {
    throw new DriveSyncError("FAILED");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new DriveSyncError("UNREADABLE");
  }
}

const BOUNDARY_BASE = "tumbleweed-sync-boundary";

/**
 * Writes `text` as the file's whole content: overwrites `fileId`, or creates `name` in the folder
 * when `fileId` is null. Returns the file as Drive now has it (its version is of these exact bytes).
 */
export async function uploadSyncFile(
  folder: string,
  name: string,
  fileId: string | null,
  text: string
): Promise<DriveSyncListedFile> {
  const fields = `fields=${encodeURIComponent(FILE_FIELDS)}`;
  if (fileId) {
    const res = await request(`${UPLOAD_API}/files/${encodeURIComponent(fileId)}?uploadType=media&${fields}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: text,
    });
    return listed(await json<RawFile>(res));
  }
  const metadata = JSON.stringify({ name, parents: [folder], mimeType: "application/json" });
  // A boundary the content does not contain.
  let BOUNDARY = BOUNDARY_BASE;
  for (let n = 0; text.includes(BOUNDARY) || metadata.includes(BOUNDARY); n++) BOUNDARY = `${BOUNDARY_BASE}-${n}`;
  const body =
    `--${BOUNDARY}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${BOUNDARY}\r\nContent-Type: application/json\r\n\r\n${text}\r\n` +
    `--${BOUNDARY}--`;
  const res = await request(`${UPLOAD_API}/files?uploadType=multipart&${fields}`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${BOUNDARY}` },
    body,
  });
  return listed(await json<RawFile>(res));
}

/**
 * One file by id, read directly (strongly consistent, unlike the folder listing): null when Drive
 * says it does not exist (404). Any other failure throws.
 */
export async function getSyncFile(fileId: string): Promise<{ id: string; trashed: boolean; version: string } | null> {
  try {
    const res = await request(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent("id,trashed,md5Checksum,modifiedTime")}`);
    const raw = await json<RawFile & { trashed?: boolean }>(res);
    return { id: raw.id ?? fileId, trashed: raw.trashed === true, version: driveVersion(raw) };
  } catch (err) {
    if (err instanceof DriveSyncError && err.code === "NOT_FOUND") return null;
    throw err;
  }
}

/** Moves the file to the Drive trash (restorable by the owner for 30 days); never deletes it. A file already gone is fine. */
export async function trashSyncFile(fileId: string): Promise<void> {
  try {
    await request(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    });
  } catch (err) {
    if (err instanceof DriveSyncError && err.code === "NOT_FOUND") return;
    throw err;
  }
}
