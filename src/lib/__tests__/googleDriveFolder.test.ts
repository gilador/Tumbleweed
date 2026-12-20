/**
 * Root-folder resolution: a 401 must not forget an id this page already
 * resolved, and a lagging name search must not create a second root.
 * Explicit sign-out drops the id so the next account cannot use it.
 */
import { readFileSync } from "fs";
import { resolve } from "path";

const fetchMock = jest.fn();
global.fetch = fetchMock as unknown as typeof fetch;

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: jest.fn((key: string) => store[key] ?? null),
    setItem: jest.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: jest.fn((key: string) => {
      delete store[key];
    }),
    clear: jest.fn(() => {
      store = {};
    }),
  };
})();
Object.defineProperty(global, "localStorage", { value: localStorageMock });
Object.defineProperty(global, "window", {
  value: { addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn() },
});

const ROOT = "Tumbleweed_DO_NOT_DELETE";

function jsonResponse(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as Response;
}

function loadModules(): {
  drive: typeof import("../googleDrive");
  driveExport: typeof import("../driveExport");
} {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const drive = require("../googleDrive") as typeof import("../googleDrive");
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const driveExport = require("../driveExport") as typeof import("../driveExport");
  return { drive, driveExport };
}

type Phase = "create" | "expire" | "lag";

interface PostedBody {
  name?: string;
  trashed?: boolean;
}

function installScenario() {
  const state = {
    phase: "create" as Phase,
    lagRootLists: 0,
    posts: [] as PostedBody[],
    gets: [] as string[],
    methods: [] as string[],
  };

  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = (init.method || "GET").toUpperCase();
    const u = String(url);
    state.methods.push(method);
    if (state.phase === "expire") return jsonResponse(401, {});
    if (method === "POST" || method === "PATCH") {
      const body: PostedBody = typeof init.body === "string" ? JSON.parse(init.body) : {};
      state.posts.push(body);
      const rootCreates = state.posts.filter((p) => p.name === ROOT).length;
      const id = body.name === ROOT && rootCreates === 1 ? "A" : "child";
      return jsonResponse(200, { id });
    }
    if (method === "GET" && u.includes("/files/") && !u.includes("/files?")) {
      state.gets.push(u);
      if (u.includes("/files/A")) {
        return jsonResponse(200, {
          id: "A",
          mimeType: "application/vnd.google-apps.folder",
          trashed: false,
        });
      }
      return jsonResponse(404, {});
    }
    if (u.includes(ROOT)) {
      if (state.phase === "lag") state.lagRootLists += 1;
      return jsonResponse(200, { files: [] });
    }
    return jsonResponse(200, { files: [] });
  });

  return state;
}

async function connectAndExpire() {
  const mods = loadModules();
  const state = installScenario();
  mods.drive.setGoogleAccessToken("old-token");
  await expect(mods.drive.getAppFolderId()).resolves.toBe("A");
  state.phase = "expire";
  await expect(mods.drive.getFileMetadata(mods.drive.DRIVE_FILE_ROSTER)).rejects.toThrow(
    "DRIVE_TOKEN_EXPIRED"
  );
  expect(mods.drive.hasGoogleDriveAccess()).toBe(false);
  state.phase = "lag";
  mods.drive.setGoogleAccessToken("new-token");
  return { ...mods, state };
}

beforeEach(() => {
  fetchMock.mockReset();
  localStorageMock.clear();
});

describe("app root folder", () => {
  it("keeps a resolved folder when re-auth is followed by a lagging name search", async () => {
    const { drive, state } = await connectAndExpire();
    await expect(drive.getAppFolderId()).resolves.toBe("A");
    expect(state.posts.filter((p) => p.name === ROOT)).toHaveLength(1);
    expect(state.lagRootLists).toBeGreaterThan(0);
    expect(state.gets.some((u) => u.includes("/files/A"))).toBe(true);
    expect(state.methods).not.toContain("DELETE");
    expect(state.posts.some((p) => p.trashed === true)).toBe(false);
  });

  it("sign-out drops the folder id so the next account never uses it", async () => {
    const { drive } = loadModules();
    const urls: string[] = [];
    const posts: PostedBody[] = [];
    const methods: string[] = [];
    fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
      const method = (init.method || "GET").toUpperCase();
      const u = String(url);
      urls.push(u);
      methods.push(method);
      if (method === "POST" || method === "PATCH") {
        const body: PostedBody = typeof init.body === "string" ? JSON.parse(init.body) : {};
        posts.push(body);
        const n = posts.filter((p) => p.name === ROOT).length;
        return jsonResponse(200, { id: n === 1 ? "A" : "B" });
      }
      if (method === "GET" && u.includes("/files/") && !u.includes("/files?")) {
        if (u.includes("/files/A")) {
          return jsonResponse(200, {
            id: "A",
            mimeType: "application/vnd.google-apps.folder",
            trashed: false,
          });
        }
        return jsonResponse(404, {});
      }
      return jsonResponse(200, { files: [] });
    });

    drive.setGoogleAccessToken("user-a");
    await expect(drive.getAppFolderId()).resolves.toBe("A");
    const beforeSignOut = urls.length;
    drive.clearGoogleDriveOnSignOut();
    expect(drive.hasGoogleDriveAccess()).toBe(false);
    drive.setGoogleAccessToken("user-b");
    await expect(drive.getAppFolderId()).resolves.toBe("B");
    const after = urls.slice(beforeSignOut);
    expect(after.some((u) => u.includes("/files/A"))).toBe(false);
    expect(posts.filter((p) => p.name === ROOT).map((p) => p.name)).toEqual([ROOT, ROOT]);
    expect(methods).not.toContain("DELETE");
    expect(posts.some((p) => p.trashed === true)).toBe(false);
    const auth = readFileSync(resolve(__dirname, "../auth.tsx"), "utf8");
    const signOut = auth.slice(auth.indexOf("const signOut = useCallback"), auth.indexOf("const token = hasGoogleDriveAccess"));
    expect(signOut).toContain("clearGoogleDriveOnSignOut()");
    expect(signOut).not.toContain("clearGoogleAccessToken(");
  });

  it("export uses the same root resolution and does not create another", async () => {
    const { driveExport, state } = await connectAndExpire();
    await driveExport.exportScheduleToDrive({
      rosterPdfs: [],
      staffPdfs: [],
      scheduleMode: "24h",
      startDate: "2026-01-01",
    });
    expect(state.posts.filter((p) => p.name === ROOT)).toHaveLength(1);
    expect(state.gets.some((u) => u.includes("/files/A"))).toBe(true);
    expect(state.methods).not.toContain("DELETE");
  });

  it("picks the oldest folder on every call", async () => {
    const { drive } = loadModules();
    drive.setGoogleAccessToken("tok");
    const newer = { id: "newer", createdTime: "2026-06-01T00:00:00.000Z" };
    const older = { id: "older", createdTime: "2024-01-01T00:00:00.000Z" };
    const listUrls: string[] = [];
    fetchMock.mockImplementation(async (url: string) => {
      const u = String(url);
      if (u.includes(ROOT)) {
        listUrls.push(u);
        const newestFirst = listUrls.length % 2 === 1;
        return jsonResponse(200, { files: newestFirst ? [newer, older] : [older, newer] });
      }
      return jsonResponse(500, {});
    });

    await expect(drive.getAppFolderId()).resolves.toBe("older");
    await expect(drive.getAppFolderId()).resolves.toBe("older");
    expect(listUrls).toHaveLength(2);
    for (const u of listUrls) expect(u).toContain("createdTime");
  });

  it("concurrent first connects create one folder", async () => {
    const { drive } = loadModules();
    drive.setGoogleAccessToken("tok");
    let releaseList: (value: Response) => void = () => {};
    const gate = new Promise<Response>((resolve) => {
      releaseList = resolve;
    });
    let rootLists = 0;
    const posts: string[] = [];
    fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
      const method = (init.method || "GET").toUpperCase();
      const u = String(url);
      if (method === "GET" && u.includes(ROOT)) {
        rootLists += 1;
        return gate;
      }
      if (method === "GET") return jsonResponse(200, { files: [] });
      if (method === "POST") {
        const body: PostedBody = JSON.parse(String(init.body));
        posts.push(body.name ?? "");
        return jsonResponse(200, { id: "A" });
      }
      return jsonResponse(500, {});
    });

    const first = drive.getAppFolderId();
    const second = drive.getAppFolderId();
    releaseList(jsonResponse(200, { files: [] }));
    await expect(Promise.all([first, second])).resolves.toEqual(["A", "A"]);
    expect(rootLists).toBe(1);
    expect(posts).toEqual([ROOT]);
  });
});
