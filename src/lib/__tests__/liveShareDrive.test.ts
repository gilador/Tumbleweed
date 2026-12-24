/**
 * The live link API layer against a mocked fetch: call order, 404 → recreate, stop sharing and
 * error mapping (401, 403 service disabled, network failure).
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

type Handler = (url: string, init: RequestInit) => { status: number; body?: unknown } | undefined;
let handlers: Handler[] = [];
const calls: { method: string; url: string; body?: any }[] = [];

const mockFetch = jest.fn(async (url: string, init: RequestInit = {}) => {
  const method = (init.method || "GET").toUpperCase();
  calls.push({ method, url, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
  for (const h of handlers) {
    const r = h(url, { ...init, method });
    if (r) {
      return {
        ok: r.status >= 200 && r.status < 300,
        status: r.status,
        json: async () => r.body ?? {},
      } as Response;
    }
  }
  throw new Error(`unexpected ${method} ${url}`);
});
global.fetch = mockFetch as unknown as typeof fetch;

import {
  createLiveSheet,
  publishLiveSheet,
  stopSharing,
  stopLiveLink,
  classifyGoogleError,
  liveLinkUrl,
  LiveShareError,
} from "../liveShareDrive";
import type { LiveSheetModel } from "@/service/liveShare/liveSheetModel";
import { clearLiveLink, getLiveLink, setLiveLink } from "@/service/liveShare/liveLinkStore";

const MODEL: LiveSheetModel = {
  title: "Kitchen",
  rows: [[{ text: "Kitchen" }, { text: "" }]],
  merges: [],
  table: { startRow: 1, endRow: 1, startCol: 0, endCol: 2 },
  frozenRows: 1,
  frozenColumns: 0,
  rtl: false,
  columnWidths: [150, 100],
};

const on =
  (method: string, test: RegExp, status: number, body?: unknown): Handler =>
  (url, init) =>
    init.method === method && test.test(url) ? { status, body } : undefined;

// The app root folder (googleDrive.ts) and the "Live links" subfolder both exist.
const FOLDERS: Handler[] = [
  on("GET", /drive\/v3\/files\?q=.*Tumbleweed_DO_NOT_DELETE/, 200, { files: [{ id: "root" }] }),
  on("GET", /drive\/v3\/files\?q=.*Live%20links/, 200, { files: [{ id: "live" }] }),
];
const SHEET_OK: Handler[] = [
  on("GET", /sheets\.googleapis\.com\/v4\/spreadsheets\/[^/:?]+\?fields=sheets\.properties/, 200, {
    sheets: [{ properties: { sheetId: 7 } }],
  }),
  on("POST", /:batchUpdate$/, 200, {}),
];

const describeCall = (c: { method: string; url: string }) => {
  const u = c.url;
  if (/:batchUpdate$/.test(u)) return "sheets.batchUpdate";
  if (/sheets\.googleapis/.test(u)) return "sheets.get";
  if (/\/permissions\/[^/?]+$/.test(u)) return `${c.method} permission`;
  if (/\/permissions/.test(u)) return `${c.method} permissions`;
  if (/files\?q=/.test(u)) return "find folder";
  if (/files\/[^/?]+\?fields=id,name,trashed/.test(u)) return "file meta";
  if (/files$/.test(u)) return `${c.method} file`;
  if (/files\/[^/?]+$/.test(u)) return `${c.method} file`;
  return `${c.method} ${u}`;
};

beforeEach(() => {
  handlers = [];
  calls.length = 0;
  mockFetch.mockClear();
  store["tumbleweed_google_access_token"] = "tok";
});

describe("createLiveSheet", () => {
  it("creates the sheet in the Live links folder, shares it, then writes it", async () => {
    handlers = [
      ...FOLDERS,
      on("POST", /drive\/v3\/files$/, 200, { id: "sheet1" }),
      on("POST", /files\/sheet1\/permissions$/, 200, {}),
      ...SHEET_OK,
    ];
    const id = await createLiveSheet(MODEL);
    expect(id).toBe("sheet1");
    expect(calls.map(describeCall)).toEqual([
      "find folder",
      "find folder",
      "POST file",
      "POST permissions",
      "sheets.get",
      "sheets.batchUpdate",
    ]);
    const create = calls.find((c) => c.method === "POST" && /files$/.test(c.url))!;
    expect(create.body).toEqual({
      name: "Kitchen",
      mimeType: "application/vnd.google-apps.spreadsheet",
      parents: ["live"],
    });
    expect(calls.find((c) => /permissions$/.test(c.url))!.body).toEqual({ role: "reader", type: "anyone" });
    const batch = calls.find((c) => /:batchUpdate$/.test(c.url))!;
    expect(batch.body.requests[0]).toEqual({ unmergeCells: { range: { sheetId: 7 } } });
    expect(liveLinkUrl(id)).toBe("https://docs.google.com/spreadsheets/d/sheet1/edit?usp=sharing");
  });

  it("maps a disabled Sheets API to SHEETS_API_DISABLED and deletes the half-made file", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    handlers = [
      ...FOLDERS,
      on("POST", /drive\/v3\/files$/, 200, { id: "sheet1" }),
      on("POST", /files\/sheet1\/permissions$/, 200, {}),
      on("GET", /sheets\.googleapis/, 403, {
        error: {
          code: 403,
          status: "PERMISSION_DENIED",
          message: "Google Sheets API has not been used in project 123 before or it is disabled.",
          details: [{ reason: "SERVICE_DISABLED" }],
        },
      }),
      on("DELETE", /files\/sheet1$/, 204),
    ];
    await expect(createLiveSheet(MODEL)).rejects.toMatchObject({ code: "SHEETS_API_DISABLED" });
    expect(calls.map(describeCall).pop()).toBe("DELETE file");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("maps 401 to DRIVE_TOKEN_EXPIRED and drops the token", async () => {
    handlers = [...FOLDERS, on("POST", /drive\/v3\/files$/, 401, {})];
    await expect(createLiveSheet(MODEL)).rejects.toMatchObject({ code: "DRIVE_TOKEN_EXPIRED" });
    expect(store["tumbleweed_google_access_token"]).toBeUndefined();
  });

  it("maps a network failure to FAILED", async () => {
    handlers = [
      ...FOLDERS,
      () => {
        throw new TypeError("Failed to fetch");
      },
    ];
    await expect(createLiveSheet(MODEL)).rejects.toMatchObject({ code: "FAILED" });
  });

  it("without a token asks to sign in", async () => {
    delete store["tumbleweed_google_access_token"];
    await expect(createLiveSheet(MODEL)).rejects.toBeInstanceOf(LiveShareError);
    await expect(createLiveSheet(MODEL)).rejects.toMatchObject({ code: "DRIVE_TOKEN_EXPIRED" });
  });
});

describe("publishLiveSheet", () => {
  it("rewrites the existing sheet without creating anything", async () => {
    handlers = [on("GET", /files\/sheet1\?fields=id,name,trashed/, 200, { id: "sheet1", name: "Kitchen" }), ...SHEET_OK];
    await expect(publishLiveSheet("sheet1", MODEL)).resolves.toEqual({ fileId: "sheet1", recreated: false });
    expect(calls.map(describeCall)).toEqual(["file meta", "sheets.get", "sheets.batchUpdate"]);
  });

  it("renames the file when the roster name changed", async () => {
    handlers = [
      on("GET", /files\/sheet1\?fields=id,name,trashed/, 200, { id: "sheet1", name: "Old" }),
      on("PATCH", /files\/sheet1$/, 200, {}),
      ...SHEET_OK,
    ];
    await publishLiveSheet("sheet1", MODEL);
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.body).toEqual({ name: "Kitchen" });
  });

  it("creates a new sheet when the stored one is gone (404)", async () => {
    handlers = [
      on("GET", /files\/gone\?fields=id,name,trashed/, 404, { error: { code: 404 } }),
      ...FOLDERS,
      on("POST", /drive\/v3\/files$/, 200, { id: "sheet2" }),
      on("POST", /files\/sheet2\/permissions$/, 200, {}),
      ...SHEET_OK,
    ];
    await expect(publishLiveSheet("gone", MODEL)).resolves.toEqual({ fileId: "sheet2", recreated: true });
  });

  it("creates a new sheet when the stored one is in the trash", async () => {
    handlers = [
      on("GET", /files\/old\?fields=id,name,trashed/, 200, { id: "old", name: "Kitchen", trashed: true }),
      ...FOLDERS,
      on("POST", /drive\/v3\/files$/, 200, { id: "sheet3" }),
      on("POST", /files\/sheet3\/permissions$/, 200, {}),
      ...SHEET_OK,
    ];
    await expect(publishLiveSheet("old", MODEL)).resolves.toEqual({ fileId: "sheet3", recreated: true });
  });
});

describe("stopSharing", () => {
  // A Drive whose permission list changes as permissions are deleted (unless `stuck`).
  function drive(initial: { id: string; type: string }[], opts: { stuck?: boolean; trashStatus?: number } = {}) {
    let permissions = [...initial];
    handlers = [
      (url, init) =>
        init.method === "GET" && /files\/sheet1\/permissions\?fields/.test(url)
          ? { status: 200, body: { permissions } }
          : undefined,
      (url, init) => {
        const m = init.method === "DELETE" && url.match(/permissions\/([^/?]+)$/);
        if (!m) return undefined;
        if (!opts.stuck) permissions = permissions.filter((p) => p.id !== m[1]);
        return { status: 204 };
      },
      (url, init) =>
        init.method === "PATCH" && /files\/sheet1$/.test(url) ? { status: opts.trashStatus ?? 200 } : undefined,
    ];
  }

  it("removes the public permissions, checks none is left, then trashes the sheet", async () => {
    drive([
      { id: "owner1", type: "user" },
      { id: "anyoneWithLink", type: "anyone" },
      { id: "wholeCompany", type: "domain" },
    ]);
    await stopSharing("sheet1");
    expect(calls.map((c) => `${c.method} ${c.url.replace(/^.*\/files\//, "").replace(/\?.*$/, "")}`)).toEqual([
      "GET sheet1/permissions",
      "DELETE sheet1/permissions/anyoneWithLink",
      "DELETE sheet1/permissions/wholeCompany",
      "GET sheet1/permissions",
      "PATCH sheet1",
    ]);
    expect(calls[4].body).toEqual({ trashed: true });
  });

  it("fails, and does not claim success, when a public permission survives", async () => {
    drive([{ id: "anyoneWithLink", type: "anyone" }], { stuck: true });
    await expect(stopSharing("sheet1")).rejects.toMatchObject({ code: "FAILED" });
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("still succeeds when only the trashing fails: access is already closed", async () => {
    drive([{ id: "anyoneWithLink", type: "anyone" }], { trashStatus: 500 });
    await expect(stopSharing("sheet1")).resolves.toBeUndefined();
  });

  it("is done when the file no longer exists", async () => {
    handlers = [on("GET", /permissions/, 404)];
    await expect(stopSharing("gone")).resolves.toBeUndefined();
  });
});

describe("stopLiveLink", () => {
  const FILE = { fileId: "sheet1", lastPublishedAt: "", previousPublishedAt: null, publishedSignature: "sig" };
  const DANAS = { ...FILE, ownerEmail: "Dana@example.test" };
  const signedInAs = (email?: string) => on("GET", /oauth2\/v3\/userinfo$/, 200, { email });
  const requests = () => calls.map((c) => `${c.method} ${c.url.replace(/^.*\/(files|v3)\//, "").replace(/\?.*$/, "")}`);

  beforeEach(() => clearLiveLink("r1"));

  it("refuses for another account: Drive is not asked, and the link is kept", async () => {
    setLiveLink("r1", DANAS);
    handlers = [signedInAs("omer@example.test")];
    await expect(stopLiveLink("r1")).rejects.toMatchObject({ code: "WRONG_ACCOUNT" });
    expect(requests()).toEqual(["GET userinfo"]);
    expect(getLiveLink("r1")).toEqual(DANAS);
  });

  it("closes and forgets the link for its owner, whatever the letter case", async () => {
    setLiveLink("r1", DANAS);
    let permissions = [{ id: "anyoneWithLink", type: "anyone" }];
    handlers = [
      signedInAs("dana@Example.test"),
      (url, init) => (init.method === "GET" && /permissions\?fields/.test(url) ? { status: 200, body: { permissions } } : undefined),
      (url, init) => {
        if (init.method !== "DELETE" || !/permissions\/anyoneWithLink$/.test(url)) return undefined;
        permissions = [];
        return { status: 204 };
      },
      on("PATCH", /files\/sheet1$/, 200),
    ];
    await stopLiveLink("r1");
    expect(requests()).toEqual([
      "GET userinfo",
      "GET sheet1/permissions",
      "DELETE sheet1/permissions/anyoneWithLink",
      "GET sheet1/permissions",
      "PATCH sheet1",
    ]);
    expect(getLiveLink("r1")).toBeNull();
  });

  it("treats a record without an owner as before, also when the file is gone", async () => {
    setLiveLink("r1", FILE);
    handlers = [on("GET", /permissions/, 404)];
    await stopLiveLink("r1");
    expect(requests()).toEqual(["GET sheet1/permissions"]);
    expect(getLiveLink("r1")).toBeNull();
  });

  it("keeps the link when the sign-in expired or the account has no email", async () => {
    setLiveLink("r1", DANAS);
    handlers = [signedInAs(undefined)];
    await expect(stopLiveLink("r1")).rejects.toMatchObject({ code: "FAILED" });
    handlers = [on("GET", /userinfo$/, 401)];
    await expect(stopLiveLink("r1")).rejects.toMatchObject({ code: "DRIVE_TOKEN_EXPIRED" });
    expect(requests()).toEqual(["GET userinfo", "GET userinfo"]);
    expect(getLiveLink("r1")).toEqual(DANAS);
  });

  it("keeps the link when Google refuses", async () => {
    setLiveLink("r1", DANAS);
    handlers = [signedInAs("dana@example.test"), on("GET", /permissions/, 503)];
    await expect(stopLiveLink("r1")).rejects.toMatchObject({ code: "FAILED" });
    expect(getLiveLink("r1")).toEqual(DANAS);
  });

  it("does nothing without a link", async () => {
    await expect(stopLiveLink("r1")).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });
});

describe("classifyGoogleError", () => {
  it("maps statuses and the service-disabled shapes", () => {
    expect(classifyGoogleError(401, null)).toBe("DRIVE_TOKEN_EXPIRED");
    expect(classifyGoogleError(404, null)).toBe("NOT_FOUND");
    expect(classifyGoogleError(403, { error: { errors: [{ reason: "accessNotConfigured" }] } })).toBe("SHEETS_API_DISABLED");
    expect(classifyGoogleError(403, { error: { message: "Sheets API is disabled" } })).toBe("SHEETS_API_DISABLED");
    expect(classifyGoogleError(403, { error: { errors: [{ reason: "insufficientPermissions" }] } })).toBe("FAILED");
    expect(classifyGoogleError(500, null)).toBe("FAILED");
  });
});
