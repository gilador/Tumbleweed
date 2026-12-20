/**
 * The per-file Drive sync calls against a mocked fetch: one listing (fields, paging, duplicates),
 * download, create (multipart) and overwrite (media) uploads, move to trash, and error mapping.
 */
const store: Record<string, string> = {};
Object.defineProperty(global, "localStorage", {
  value: {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
  },
});
Object.defineProperty(global, "window", {
  value: { addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn() },
});

jest.mock("../googleDrive", () => ({
  getAppFolderId: jest.fn(async () => "FOLDER"),
  clearGoogleAccessToken: jest.fn(() => {
    delete store.tumbleweed_google_access_token;
  }),
}));

type Reply = { status: number; body?: unknown; text?: string };
type Handler = (url: string, init: RequestInit) => Reply | undefined;
let handlers: Handler[] = [];
const calls: { method: string; url: string; init: RequestInit }[] = [];

const mockFetch = jest.fn(async (url: string, init: RequestInit = {}) => {
  const method = (init.method || "GET").toUpperCase();
  calls.push({ method, url, init });
  for (const h of handlers) {
    const r = h(url, { ...init, method });
    if (r) {
      return {
        ok: r.status >= 200 && r.status < 300,
        status: r.status,
        json: async () => r.body ?? {},
        text: async () => r.text ?? JSON.stringify(r.body ?? {}),
      } as Response;
    }
  }
  throw new Error(`unexpected ${method} ${url}`);
});
global.fetch = mockFetch as unknown as typeof fetch;

import {
  listSyncFolder,
  downloadSyncFile,
  uploadSyncFile,
  trashSyncFile,
  getSyncFile,
  classifyDriveSyncError,
  driveVersion,
  DriveSyncError,
} from "../driveSyncFiles";
import { getAppFolderId } from "../googleDrive";

beforeEach(() => {
  handlers = [];
  calls.length = 0;
  store.tumbleweed_google_access_token = "tok";
});

const expectCode = async (p: Promise<unknown>, code: string) => {
  await expect(p).rejects.toBeInstanceOf(DriveSyncError);
  await p.catch((e) => {
    expect(e.code).toBe(code);
    expect(e.message).toBe(code); // so message-based callers keep working
  });
};

describe("listSyncFolder", () => {
  it("lists the app folder once with the ids, names, checksums and times", async () => {
    handlers.push((url) =>
      url.includes("/drive/v3/files?") ? { status: 200, body: { files: [{ id: "1", name: "team.json", md5Checksum: "abc", modifiedTime: "t1" }] } } : undefined
    );
    const res = await listSyncFolder();
    expect(res).toEqual({ folderId: "FOLDER", files: [{ id: "1", name: "team.json", version: "md5:abc", modifiedTime: "t1" }] });
    expect(calls).toHaveLength(1);
    const url = decodeURIComponent(calls[0].url);
    expect(url).toContain("'FOLDER' in parents and trashed=false");
    expect(url).toContain("fields=nextPageToken,files(id,name,md5Checksum,modifiedTime,createdTime)");
    expect(calls[0].init.headers).toMatchObject({ Authorization: "Bearer tok" });
  });

  it("follows pages; of two files with one name keeps the OLDEST created (stable: a write to the other never flips it)", async () => {
    handlers.push((url) => {
      if (!url.includes("pageToken")) {
        return {
          status: 200,
          body: { files: [{ id: "9", name: "team.json", md5Checksum: "second", modifiedTime: "2026-03-01", createdTime: "2026-01-02" }], nextPageToken: "P2" },
        };
      }
      return { status: 200, body: { files: [{ id: "2", name: "team.json", md5Checksum: "first", modifiedTime: "2026-01-01", createdTime: "2026-01-01" }] } };
    });
    const res = await listSyncFolder();
    expect(res.files).toEqual([{ id: "2", name: "team.json", version: "md5:first", modifiedTime: "2026-01-01", createdTime: "2026-01-01" }]);
    expect(calls).toHaveLength(2);
  });

  it("the folder lookup's errors keep their meaning", async () => {
    (getAppFolderId as jest.Mock).mockRejectedValueOnce(new Error("DRIVE_TOKEN_EXPIRED"));
    await expectCode(listSyncFolder(), "DRIVE_TOKEN_EXPIRED");
    (getAppFolderId as jest.Mock).mockRejectedValueOnce(new Error("DRIVE_PERMISSION_ERROR"));
    await expectCode(listSyncFolder(), "DRIVE_PERMISSION_ERROR");
  });
});

describe("driveVersion", () => {
  it("is Drive's md5 of the bytes, else the modified time", () => {
    expect(driveVersion({ md5Checksum: "m" })).toBe("md5:m");
    expect(driveVersion({ modifiedTime: "t" })).toBe("t:t");
  });
});

describe("downloadSyncFile", () => {
  it("reads the content and parses it", async () => {
    handlers.push((url) => (url.endsWith("/files/F1?alt=media") ? { status: 200, text: '{"a":1}' } : undefined));
    expect(await downloadSyncFile("F1")).toEqual({ a: 1 });
  });
  it("unreadable content and a missing file are typed errors", async () => {
    handlers.push((url) => (url.includes("/files/BAD") ? { status: 200, text: "{not json" } : undefined));
    handlers.push((url) => (url.includes("/files/GONE") ? { status: 404 } : undefined));
    // (the sync skips an unreadable file and reports it; a connection failure fails the pass)
    await expectCode(downloadSyncFile("BAD"), "UNREADABLE");
    await expectCode(downloadSyncFile("GONE"), "NOT_FOUND");
  });
});

describe("uploadSyncFile", () => {
  it("creates a file in the folder with one multipart request; the text is sent as is", async () => {
    handlers.push((url, init) =>
      init.method === "POST" && url.includes("/upload/drive/v3/files?uploadType=multipart")
        ? { status: 200, body: { id: "N1", name: "roster-a.json", md5Checksum: "h1", modifiedTime: "t" } }
        : undefined
    );
    const text = '{"format":"roster-1"}';
    const res = await uploadSyncFile("FOLDER", "roster-a.json", null, text);
    expect(res).toEqual({ id: "N1", name: "roster-a.json", version: "md5:h1", modifiedTime: "t" });
    const body = calls[0].init.body as string;
    const contentType = (calls[0].init.headers as Record<string, string>)["Content-Type"];
    const boundary = contentType.split("boundary=")[1];
    expect(body).toContain(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`);
    expect(body).toContain(JSON.stringify({ name: "roster-a.json", parents: ["FOLDER"], mimeType: "application/json" }));
    expect(body).toContain(`\r\n\r\n${text}\r\n--${boundary}--`);
    expect(decodeURIComponent(calls[0].url)).toContain("fields=id,name,md5Checksum,modifiedTime");
  });

  it("a boundary that occurs in the content is not used", async () => {
    handlers.push(() => ({ status: 200, body: { id: "N1", name: "x.json", md5Checksum: "h" } }));
    await uploadSyncFile("FOLDER", "x.json", null, '{"n":"--tumbleweed-sync-boundary"}');
    const contentType = (calls[0].init.headers as Record<string, string>)["Content-Type"];
    expect(contentType).not.toMatch(/boundary=tumbleweed-sync-boundary$/);
  });

  it("overwrites an existing file's content (media upload, PATCH)", async () => {
    handlers.push((url, init) =>
      init.method === "PATCH" && url.includes("/upload/drive/v3/files/E1?uploadType=media")
        ? { status: 200, body: { id: "E1", name: "team.json", md5Checksum: "h2" } }
        : undefined
    );
    const res = await uploadSyncFile("FOLDER", "team.json", "E1", "{}");
    expect(res.version).toBe("md5:h2");
    expect(calls[0].init.body).toBe("{}");
  });
});

describe("getSyncFile (read by id, not by the lagging listing)", () => {
  it("gives the file's state; 404 is null; other errors throw", async () => {
    handlers.push((url) => (url.includes("/files/A?") ? { status: 200, body: { id: "A", trashed: true, md5Checksum: "m" } } : undefined));
    handlers.push((url) => (url.includes("/files/GONE?") ? { status: 404 } : undefined));
    handlers.push((url) => (url.includes("/files/ERR?") ? { status: 500 } : undefined));
    expect(await getSyncFile("A")).toEqual({ id: "A", trashed: true, version: "md5:m" });
    expect(decodeURIComponent(calls[0].url)).toContain("fields=id,trashed,md5Checksum,modifiedTime");
    expect(await getSyncFile("GONE")).toBeNull();
    await expectCode(getSyncFile("ERR"), "FAILED");
  });
});

describe("trashSyncFile", () => {
  it("moves the file to the trash (never DELETE)", async () => {
    handlers.push((url, init) => (init.method === "PATCH" && url.endsWith("/drive/v3/files/T1") ? { status: 200, body: {} } : undefined));
    await trashSyncFile("T1");
    expect(calls[0].method).toBe("PATCH");
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ trashed: true });
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });
  it("a file already gone is fine", async () => {
    handlers.push(() => ({ status: 404 }));
    await expect(trashSyncFile("T1")).resolves.toBeUndefined();
  });
});

describe("errors", () => {
  it("401 drops the token and asks to sign in again", async () => {
    handlers.push(() => ({ status: 401 }));
    await expectCode(downloadSyncFile("F"), "DRIVE_TOKEN_EXPIRED");
    expect(store.tumbleweed_google_access_token).toBeUndefined();
  });
  it("no token", async () => {
    delete store.tumbleweed_google_access_token;
    await expectCode(downloadSyncFile("F"), "DRIVE_TOKEN_EXPIRED");
    expect(calls).toHaveLength(0);
  });
  it("403 is a permission error, unless it is a rate limit", async () => {
    expect(classifyDriveSyncError(403, {})).toBe("DRIVE_PERMISSION_ERROR");
    expect(classifyDriveSyncError(403, { error: { errors: [{ reason: "userRateLimitExceeded" }] } })).toBe("FAILED");
    expect(classifyDriveSyncError(500, {})).toBe("FAILED");
  });
  it("a network failure is FAILED", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("offline"));
    await expectCode(downloadSyncFile("F"), "FAILED");
  });
});
