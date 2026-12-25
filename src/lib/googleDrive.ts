/**
 * The Google access token and the app's root Drive folder, /Tumbleweed_DO_NOT_DELETE/ (Drive API v3).
 * The files in it are read and written by driveSyncFiles.ts.
 * Requires the Drive file scope (drive.file — app-created files only).
 */

const FOLDER_NAME = "Tumbleweed_DO_NOT_DELETE";
const LEGACY_FOLDER_NAME = "Tumbleweed";
const DRIVE_API = "https://www.googleapis.com/drive/v3";

let cachedFolderId: string | null = null;

// --- Core helpers ---

function getAccessToken(): string | null {
  return localStorage.getItem("tumbleweed_google_access_token");
}

export function setGoogleAccessToken(token: string): void {
  localStorage.setItem("tumbleweed_google_access_token", token);
  // Notify pending renewal waiters
  window.dispatchEvent(new Event("storage-token-renewed"));
}

export function clearGoogleAccessToken(): void {
  localStorage.removeItem("tumbleweed_google_access_token");
  // A 401 must not forget a folder this page already resolved. The name search
  // can lag after create, and dropping the id made the retry create a second
  // root. The in-flight resolve stays shared.
  // Sign-out uses clearGoogleDriveOnSignOut, which also drops the folder id.
}

/** Explicit sign-out. Drops the folder id so the next account cannot reuse it. A 401 must not call this. */
export function clearGoogleDriveOnSignOut(): void {
  cachedFolderId = null;
  clearGoogleAccessToken();
}

export function hasGoogleDriveAccess(): boolean {
  return !!getAccessToken();
}

async function driveRequest(url: string, options: RequestInit = {}): Promise<Response> {
  const token = getAccessToken();
  if (!token) throw new Error("No Google access token");

  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers as Record<string, string>),
    },
  });

  if (res.status === 401) {
    // Don't attempt silent renewal — it opens a Google popup/redirect.
    // Instead, clear the token and let the UI show a re-login dialog.
    clearGoogleAccessToken();
    throw new Error("DRIVE_TOKEN_EXPIRED");
  }

  if (res.status === 403) {
    throw new Error("DRIVE_PERMISSION_ERROR");
  }

  return res;
}

// --- Folder management ---

let folderInitPromise: Promise<string> | null = null;

const FOLDER_MIME = "application/vnd.google-apps.folder";

interface DriveFolder {
  id: string;
  createdTime?: string;
}

/** Oldest createdTime, then smaller id. A missing time sorts last. */
function isOlderFolder(a: DriveFolder, b: DriveFolder): boolean {
  const ta = a.createdTime ?? "";
  const tb = b.createdTime ?? "";
  if (ta !== tb) {
    if (!ta) return false;
    if (!tb) return true;
    return ta < tb;
  }
  return a.id < b.id;
}

function pickOldest(files: DriveFolder[]): DriveFolder | null {
  let best: DriveFolder | null = null;
  for (const file of files) {
    if (!file?.id) continue;
    if (!best || isOlderFolder(file, best)) best = file;
  }
  return best;
}

async function listFolders(name: string): Promise<DriveFolder[]> {
  const searchRes = await driveRequest(
    `${DRIVE_API}/files?q=${encodeURIComponent(
      `name='${name}' and mimeType='${FOLDER_MIME}' and trashed=false`
    )}&fields=files(id,name,createdTime)`
  );
  if (!searchRes.ok) throw new Error(`Drive API error: ${searchRes.status}`);
  const searchData = await searchRes.json();
  return Array.isArray(searchData.files) ? searchData.files : [];
}

async function knownFolderStillThere(id: string): Promise<boolean> {
  const res = await driveRequest(
    `${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,mimeType,trashed`
  );
  // Only a real miss counts as gone. A 5xx must not lead to creating another folder.
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Drive API error: ${res.status}`);
  const data = await res.json();
  if (data?.trashed === true) return false;
  return data?.mimeType === FOLDER_MIME;
}

async function findOrCreateFolder(): Promise<string> {
  // Concurrent callers share one lookup. Every call re-lists so each device
  // picks the oldest root, not whichever copy it cached first.
  if (folderInitPromise) return folderInitPromise;

  folderInitPromise = (async () => {
    const knownId = cachedFolderId;

    const oldest = pickOldest(await listFolders(FOLDER_NAME));
    if (oldest) {
      cachedFolderId = oldest.id;
      return oldest.id;
    }

    // Name search can lag after create. Keep the id this page already resolved
    // when a direct get still sees it. Create only if the list and the get both say it is gone.
    if (knownId && (await knownFolderStillThere(knownId))) {
      cachedFolderId = knownId;
      return knownId;
    }

    const legacy = pickOldest(await listFolders(LEGACY_FOLDER_NAME));
    if (legacy) {
      await driveRequest(`${DRIVE_API}/files/${legacy.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: FOLDER_NAME }),
      });
      cachedFolderId = legacy.id;
      return legacy.id;
    }

    const createRes = await driveRequest(`${DRIVE_API}/files`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: FOLDER_NAME,
        mimeType: FOLDER_MIME,
      }),
    });
    const folder = await createRes.json();
    cachedFolderId = folder.id;
    return cachedFolderId!;
  })();

  try {
    return await folderInitPromise;
  } finally {
    folderInitPromise = null;
  }
}

/** The app's root Drive folder id (found, renamed from the legacy name, or created). */
export function getAppFolderId(): Promise<string> {
  return findOrCreateFolder();
}
