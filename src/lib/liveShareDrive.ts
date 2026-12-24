/**
 * Live link: a Google Sheet in the user's own Drive (Tumbleweed_DO_NOT_DELETE/Live links/), viewable
 * by anyone with the link, rewritten by the app on each publish. Works with the drive.file scope
 * because the app creates the file itself.
 *
 * Every failure is thrown as a LiveShareError with a code the UI can explain.
 */
import { clearGoogleAccessToken, getAppFolderId } from "./googleDrive";
import type { LiveSheetModel } from "@/service/liveShare/liveSheetModel";
import { buildSheetRequests } from "@/service/liveShare/sheetRequests";
import { clearLiveLink, getLiveLink, type LiveLinkRecord } from "@/service/liveShare/liveLinkStore";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const USERINFO_API = "https://www.googleapis.com/oauth2/v3/userinfo";
const LIVE_LINKS_FOLDER = "Live links";
const SPREADSHEET_MIME = "application/vnd.google-apps.spreadsheet";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export type LiveShareErrorCode =
  /** 401 or no token: sign in again, then retry. */
  | "DRIVE_TOKEN_EXPIRED"
  /** The Sheets (or Drive) API is not enabled in the app's Google Cloud project. */
  | "SHEETS_API_DISABLED"
  /** The stored file is gone (deleted or in the trash). */
  | "NOT_FOUND"
  /** The link was created with another Google account than the signed-in one. */
  | "WRONG_ACCOUNT"
  /** Anything else, including network failure. */
  | "FAILED";

export class LiveShareError extends Error {
  constructor(public readonly code: LiveShareErrorCode) {
    super(code);
    this.name = "LiveShareError";
  }
}

export function liveLinkUrl(fileId: string): string {
  return `https://docs.google.com/spreadsheets/d/${fileId}/edit?usp=sharing`;
}

/** True when a Google 403 body says the API is not enabled for the project. */
export function isServiceDisabledError(body: unknown): boolean {
  const error = (body as { error?: Record<string, unknown> } | null)?.error;
  if (!error) return false;
  const message = String(error.message ?? "");
  const reasons: string[] = [];
  for (const e of (error.errors as { reason?: string }[] | undefined) ?? []) {
    if (e?.reason) reasons.push(e.reason);
  }
  for (const d of (error.details as { reason?: string }[] | undefined) ?? []) {
    if (d?.reason) reasons.push(d.reason);
  }
  return (
    reasons.includes("SERVICE_DISABLED") ||
    reasons.includes("accessNotConfigured") ||
    /has not been used in project|is disabled/i.test(message)
  );
}

/** Maps a failed Google response (status + parsed JSON body, if any) to an error code. */
export function classifyGoogleError(status: number, body: unknown): LiveShareErrorCode {
  if (status === 401) return "DRIVE_TOKEN_EXPIRED";
  if (status === 404) return "NOT_FOUND";
  if (status === 403 && isServiceDisabledError(body)) return "SHEETS_API_DISABLED";
  return "FAILED";
}

/** Any thrown value as a LiveShareError (errors from googleDrive.ts use message codes). */
export function toLiveShareError(err: unknown): LiveShareError {
  if (err instanceof LiveShareError) return err;
  if (err instanceof Error && err.message === "DRIVE_TOKEN_EXPIRED") return new LiveShareError("DRIVE_TOKEN_EXPIRED");
  if (err instanceof Error && err.message === "No Google access token") return new LiveShareError("DRIVE_TOKEN_EXPIRED");
  return new LiveShareError("FAILED");
}

async function googleRequest(url: string, options: RequestInit = {}): Promise<Response> {
  const token = localStorage.getItem("tumbleweed_google_access_token");
  if (!token) throw new LiveShareError("DRIVE_TOKEN_EXPIRED");

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers as Record<string, string>),
      },
    });
  } catch {
    throw new LiveShareError("FAILED");
  }

  if (res.ok) return res;

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const code = classifyGoogleError(res.status, body);
  if (code === "DRIVE_TOKEN_EXPIRED") {
    // Same as googleDrive.ts: drop the dead token; the UI asks to sign in again.
    clearGoogleAccessToken();
  } else if (code === "SHEETS_API_DISABLED") {
    // A one-time setup step for the app owner; the details are for the console only.
    console.error("[liveShare] Google API is not enabled for this project:", (body as any)?.error?.message);
  }
  throw new LiveShareError(code);
}

async function json<T>(res: Response): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new LiveShareError("FAILED");
  }
}

async function getLiveLinksFolderId(): Promise<string> {
  let rootId: string;
  try {
    rootId = await getAppFolderId();
  } catch (err) {
    throw toLiveShareError(err);
  }
  const q = `name='${LIVE_LINKS_FOLDER}' and mimeType='${FOLDER_MIME}' and '${rootId}' in parents and trashed=false`;
  const found = await json<{ files?: { id: string }[] }>(
    await googleRequest(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id)`)
  );
  if (found.files?.length) return found.files[0].id;
  const created = await json<{ id: string }>(
    await googleRequest(`${DRIVE_API}/files`, {
      method: "POST",
      body: JSON.stringify({ name: LIVE_LINKS_FOLDER, mimeType: FOLDER_MIME, parents: [rootId] }),
    })
  );
  return created.id;
}

async function shareWithAnyone(fileId: string): Promise<void> {
  await googleRequest(`${DRIVE_API}/files/${fileId}/permissions`, {
    method: "POST",
    body: JSON.stringify({ role: "reader", type: "anyone" }),
  });
}

/** Rewrites the whole first sheet with the model. */
async function writeSheet(fileId: string, model: LiveSheetModel): Promise<void> {
  const meta = await json<{ sheets?: { properties?: { sheetId?: number } }[] }>(
    await googleRequest(`${SHEETS_API}/${fileId}?fields=sheets.properties`)
  );
  const sheetId = meta.sheets?.[0]?.properties?.sheetId ?? 0;
  await googleRequest(`${SHEETS_API}/${fileId}:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ requests: buildSheetRequests(model, sheetId) }),
  });
}

/** Creates the sheet, makes it viewable by link and writes the roster. Returns the new file id. */
export async function createLiveSheet(model: LiveSheetModel): Promise<string> {
  const folderId = await getLiveLinksFolderId();
  const file = await json<{ id: string }>(
    await googleRequest(`${DRIVE_API}/files`, {
      method: "POST",
      body: JSON.stringify({ name: model.title, mimeType: SPREADSHEET_MIME, parents: [folderId] }),
    })
  );
  try {
    await shareWithAnyone(file.id);
    await writeSheet(file.id, model);
  } catch (err) {
    // Nothing half-made stays behind: remove the new, unsaved file (best effort).
    await googleRequest(`${DRIVE_API}/files/${file.id}`, { method: "DELETE" }).catch(() => {});
    throw err;
  }
  return file.id;
}

export interface PublishResult {
  fileId: string;
  /** True when the old sheet was gone and a new one (with a new link) was created. */
  recreated: boolean;
}

/** Rewrites an existing live sheet; if it was deleted, creates a new one instead. */
export async function publishLiveSheet(fileId: string, model: LiveSheetModel): Promise<PublishResult> {
  try {
    const meta = await json<{ name?: string; trashed?: boolean }>(
      await googleRequest(`${DRIVE_API}/files/${fileId}?fields=id,name,trashed`)
    );
    if (meta.trashed) throw new LiveShareError("NOT_FOUND");
    if (meta.name !== model.title) {
      await googleRequest(`${DRIVE_API}/files/${fileId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: model.title }),
      });
    }
    await writeSheet(fileId, model);
    return { fileId, recreated: false };
  } catch (err) {
    if (err instanceof LiveShareError && err.code === "NOT_FOUND") {
      return { fileId: await createLiveSheet(model), recreated: true };
    }
    throw toLiveShareError(err);
  }
}

type DrivePermission = { id: string; type: string };

/** Permissions that let people the owner did not name open the file: anyone with the link, or a whole domain. */
const isPublicPermission = (p: DrivePermission) => p.type === "anyone" || p.type === "domain";

async function listPermissions(fileId: string): Promise<DrivePermission[]> {
  const list = await json<{ permissions?: DrivePermission[] }>(
    await googleRequest(`${DRIVE_API}/files/${fileId}/permissions?fields=permissions(id,type)`)
  );
  return list.permissions ?? [];
}

/**
 * Ends a live link:
 * 1. removes every public permission (what actually closes the sheet to people who have the link),
 * 2. reads the permissions again and fails if a public one is still there, so the app never says
 *    "stopped" while the sheet is still open,
 * 3. moves the sheet to the Drive trash, since a later link always gets a new sheet. Trashing is tidying
 *    only: it does not by itself close access, and the owner can restore the file for 30 days.
 */
export async function stopSharing(fileId: string): Promise<void> {
  try {
    const before = (await listPermissions(fileId)).filter(isPublicPermission);
    for (const p of before) {
      await googleRequest(`${DRIVE_API}/files/${fileId}/permissions/${p.id}`, { method: "DELETE" });
    }
    const after = (await listPermissions(fileId)).filter(isPublicPermission);
    // Counts only (no ids, names or addresses): enough to tell "removed" from "was never public" from "stuck".
    console.info(`[liveShare] stop: public permissions before=${before.length} after=${after.length}`);
    if (after.length > 0) throw new LiveShareError("FAILED");
  } catch (err) {
    // The file is already gone: nobody can open the link anyway.
    if (err instanceof LiveShareError && err.code === "NOT_FOUND") return;
    throw toLiveShareError(err);
  }
  try {
    await googleRequest(`${DRIVE_API}/files/${fileId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    });
  } catch {
    // Access is already closed; a sheet left in the Drive is harmless.
  }
}

/**
 * The email of the account the stored token belongs to. Asked from Google, because useAuth().user is
 * updated only some time after a new token is already in use.
 */
export async function getTokenEmail(): Promise<string> {
  const { email } = await json<{ email?: string }>(await googleRequest(USERINFO_API));
  if (!email) throw new LiveShareError("FAILED");
  return email;
}

/**
 * Throws WRONG_ACCOUNT when the record belongs to another account. Under the drive.file scope another
 * account's file answers 404, which would otherwise read as "already deleted".
 */
export function assertLiveLinkOwner(record: LiveLinkRecord, email: string): void {
  if (record.ownerEmail && record.ownerEmail.toLowerCase() !== email.toLowerCase()) {
    throw new LiveShareError("WRONG_ACCOUNT");
  }
}

/** Ends the roster's live link, if it has one, and forgets it. The record stays when stopping fails. */
export async function stopLiveLink(rosterId: string): Promise<void> {
  const record = getLiveLink(rosterId);
  if (!record) return;
  if (record.ownerEmail) assertLiveLinkOwner(record, await getTokenEmail());
  await stopSharing(record.fileId);
  clearLiveLink(rosterId);
}
