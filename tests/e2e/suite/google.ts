import { createHash } from "node:crypto";
import type { BrowserContext, Page, Request, Route } from "@playwright/test";
import type { RosterFile, TeamFile } from "../../../src/service/driveSync/files";
import { splitState } from "../../../src/service/driveSync/files";
import type { PersistedShiftData } from "../../../src/stores/shiftStore";
import { expect, test as base } from "./fixtures";

export { expect };

// Google as the app uses it: sign-in (Google Identity Services), Drive and Sheets, all in this process.
// Requests to a Google address it does not know fail the test.

const GOOGLE_HOST = /(^|\.)(google|googleapis|gstatic|googleusercontent)\.com$/;
const FOLDER = "application/vnd.google-apps.folder";
const APP_FOLDER = "Tumbleweed_DO_NOT_DELETE";

export const USER = { name: "Dana Cohen", email: "dana@example.test", picture: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" };
export const SECOND_USER = { ...USER, name: "Omer Levi", email: "omer@example.test" };

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  text: string;
  trashed: boolean;
  createdTime: string;
  modifiedTime: string;
  permissions: { id: string; type: string; role: string }[];
}

interface Token {
  email: string;
  drive: boolean;
  valid: boolean;
}

interface SheetRequest {
  updateCells?: { rows: { values: { userEnteredValue?: { stringValue: string } }[] }[] };
}

const SIGN_IN_SCRIPT = `
  window.google = { accounts: { oauth2: {
    initTokenClient: (config) => {
      window.suiteGoogleReady = true;
      return { requestAccessToken: async () => {
        const answer = await window.suiteGoogleSignIn();
        if (answer.popup) config.error_callback({ type: answer.popup });
        else config.callback(answer);
        window.dispatchEvent(new Event("focus")); // Google's window closed
      } };
    },
    revoke: (token, done) => window.suiteGoogleRevoke(token).then(done),
  } } };
`;

const md5 = (text: string) => createHash("md5").update(text).digest("hex");

/** The bodies of a multipart upload: its metadata and its content. */
function multipart(request: Request): string[] {
  const boundary = /boundary=(.+)$/.exec(request.headers()["content-type"] ?? "")?.[1];
  const body = request.postDataBuffer()?.toString("utf8") ?? "";
  if (!boundary) throw new Error("upload without a boundary");
  return body
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((part) => part.slice(part.indexOf("\r\n\r\n") + 4).replace(/\r\n$/, ""));
}

export class FakeGoogle {
  /** Who the next sign-in is. */
  user = USER;
  /** How the next sign-ins end; "popup_closed" is the user closing the window. */
  signInEnds: "ok" | "popup_closed" | "server_error" = "ok";
  /** Whether the user ticks the Drive permission at the next sign-ins. */
  grantsDrive = true;
  /** Drive answers every request with a server error. */
  down = false;
  revoked: string[] = [];
  /** The name of every file the app wrote content to, in order. */
  writes: string[] = [];
  /** Every request to googleapis.com, in order. */
  requests: string[] = [];
  unexpected: string[] = [];

  private tokens = new Map<string, Token>();
  private drives = new Map<string, Map<string, DriveFile>>();
  private seq = 0;
  private gate: Promise<void> | null = null;

  // ---- what a test sets up

  async install(context: BrowserContext) {
    await context.exposeFunction("suiteGoogleSignIn", () =>
      this.signInEnds === "ok"
        ? { access_token: this.issueToken() }
        : this.signInEnds === "popup_closed"
          ? { popup: "popup_closed" }
          : { error: "server_error" }
    );
    await context.exposeFunction("suiteGoogleRevoke", (token: string) => {
      this.revoked.push(token);
    });
    await context.route((url) => GOOGLE_HOST.test(url.hostname), (route) => this.answer(route));
  }

  /** Storage of a device that is signed in as `user`. */
  signedIn(): Record<string, string | null> {
    return {
      tumbleweed_google_access_token: this.issueToken(),
      tumbleweed_google_user: JSON.stringify(this.user),
    };
  }

  /** Every token handed out so far stops working. */
  expireSession() {
    for (const token of this.tokens.values()) token.valid = false;
  }

  /** Drive answers nothing until the returned function is called. */
  hold(): () => void {
    let release = () => {};
    this.gate = new Promise<void>((resolve) => (release = resolve));
    return () => {
      this.gate = null;
      release();
    };
  }

  /** Puts this data on Drive, as another device of the user would have. */
  store(state: PersistedShiftData) {
    const { team, rosters } = splitState(state);
    for (const [id, roster] of Object.entries(rosters)) this.write(`roster-${id}.json`, JSON.stringify(roster));
    this.write("team.json", JSON.stringify(team));
  }

  /** Another device changes the staff list file. */
  editTeam(change: (team: TeamFile) => void) {
    const team = this.team();
    change(team);
    this.write("team.json", JSON.stringify(team));
  }

  /** Another device changes the theme or the language. */
  editPreferences(change: Record<string, unknown>) {
    this.write("preferences.json", JSON.stringify({ ...this.preferences(), ...change }));
  }

  /** Another device changes a roster. */
  editRoster(id: string, change: (roster: RosterFile) => void) {
    const roster = this.roster(id);
    change(roster);
    this.write(`roster-${id}.json`, JSON.stringify(roster));
  }

  /** Another device deletes a roster. */
  deleteRoster(id: string) {
    this.file(`roster-${id}.json`).trashed = true;
    this.editTeam((team) => {
      team.rosters = team.rosters.filter((roster) => roster.id !== id);
    });
  }

  // ---- what is on Drive

  /** The names of the files in the app's folder, in order. */
  fileNames(): string[] {
    const folder = this.live().find((f) => f.name === APP_FOLDER);
    if (!folder) return [];
    return this.live().filter((f) => f.parents.includes(folder.id) && f.mimeType !== FOLDER).map((f) => f.name).sort();
  }

  team(): TeamFile {
    return JSON.parse(this.file("team.json").text);
  }

  roster(id: string): RosterFile {
    return JSON.parse(this.file(`roster-${id}.json`).text);
  }

  /** What preferences.json holds. */
  preferences(): Record<string, unknown> {
    return JSON.parse(this.file("preferences.json").text);
  }

  staff(): string[] {
    return this.team().userShiftData.map((person) => person.user.name);
  }

  /** The rosters the staff list file names, in order. */
  rosterNames(): string[] {
    return this.fileNames().includes("team.json") ? this.team().rosters.map((roster) => roster.name) : [];
  }

  /** The live link sheets that are not in the trash. */
  sheets() {
    return this.live()
      .filter((f) => f.mimeType === "application/vnd.google-apps.spreadsheet")
      .map((f) => ({ id: f.id, text: f.text, isPublic: f.permissions.some((p) => p.type === "anyone") }));
  }

  // ---- answering

  private get files(): Map<string, DriveFile> {
    let files = this.drives.get(this.user.email);
    if (!files) this.drives.set(this.user.email, (files = new Map()));
    return files;
  }

  private live() {
    return [...this.files.values()].filter((f) => !f.trashed);
  }

  private issueToken(): string {
    const token = `token-${++this.seq}`;
    this.tokens.set(token, { email: this.user.email, drive: this.grantsDrive, valid: true });
    return token;
  }

  private now(): string {
    return new Date(Date.UTC(2026, 0, 1) + ++this.seq * 1000).toISOString();
  }

  private create(fields: Pick<DriveFile, "name"> & Partial<DriveFile>): DriveFile {
    const time = this.now();
    const file: DriveFile = {
      id: `file-${this.seq}`,
      mimeType: "application/json",
      parents: [],
      text: "",
      trashed: false,
      createdTime: time,
      modifiedTime: time,
      permissions: [{ id: "owner", type: "user", role: "owner" }],
      ...fields,
    };
    this.files.set(file.id, file);
    return file;
  }

  private appFolder(): DriveFile {
    return this.live().find((f) => f.name === APP_FOLDER) ?? this.create({ name: APP_FOLDER, mimeType: FOLDER });
  }

  private file(name: string): DriveFile {
    const file = this.live().find((f) => f.name === name);
    if (!file) throw new Error(`${name} is not on Drive`);
    return file;
  }

  private write(name: string, text: string) {
    const file = this.live().find((f) => f.name === name);
    if (file) Object.assign(file, { text, modifiedTime: this.now() });
    else this.create({ name, text, parents: [this.appFolder().id] });
  }

  private search(q: string): DriveFile[] {
    const name = /name='([^']+)'/.exec(q)?.[1];
    const mimeType = /mimeType='([^']+)'/.exec(q)?.[1];
    const parent = /'([^']+)' in parents/.exec(q)?.[1];
    if (!q.includes("trashed=false")) throw new Error(`unknown Drive search: ${q}`);
    return this.live().filter(
      (f) => (!name || f.name === name) && (!mimeType || f.mimeType === mimeType) && (!parent || f.parents.includes(parent))
    );
  }

  private async answer(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body, headers: { "access-control-allow-origin": "*" } });

    if (url.href === "https://accounts.google.com/gsi/client") {
      return route.fulfill({ contentType: "text/javascript", body: SIGN_IN_SCRIPT });
    }
    if (url.hostname.endsWith("googleapis.com")) this.requests.push(`${request.method()} ${url.pathname}${url.search}`);
    const token = this.tokens.get(request.headers()["authorization"]?.replace("Bearer ", "") ?? "");
    const isDrive = /^\/(upload\/)?drive\/v3\//.test(url.pathname) && url.hostname === "www.googleapis.com";
    const isSheets = url.hostname === "sheets.googleapis.com";
    const isProfile = url.href === "https://www.googleapis.com/oauth2/v3/userinfo";
    if (isDrive || isSheets) await this.gate;
    try {
      if (isDrive || isSheets || isProfile) {
        if (!token?.valid) return await json({ error: { code: 401 } }, 401);
        if (isProfile) return await json([USER, SECOND_USER].find((user) => user.email === token.email));
        if (!token.drive) return await json({ error: { code: 403, errors: [{ reason: "insufficientPermissions" }] } }, 403);
        if (this.down) return await json({ error: { code: 503 } }, 503);
        const answer = isDrive ? this.drive(request, url) : this.sheet(request, url);
        if (answer.text !== undefined) {
          return await route.fulfill({ body: answer.text, headers: { "access-control-allow-origin": "*" } });
        }
        return await json(answer.json, answer.status);
      }
      throw new Error("no such address");
    } catch (e) {
      this.unexpected.push(`${request.method()} ${request.url()}: ${e instanceof Error ? e.message : String(e)}`);
      await route.abort().catch(() => {});
    }
  }

  private drive(request: Request, url: URL): { json?: unknown; text?: string; status?: number } {
    const method = request.method();
    const upload = url.pathname.startsWith("/upload/");
    const [, id, sub, permissionId] = url.pathname.replace(/^(\/upload)?\/drive\/v3\//, "").split("/");
    const shown = (f: DriveFile) => ({ ...f, text: undefined, md5Checksum: md5(f.text) });

    if (!id) {
      if (method === "GET") return { json: { files: this.search(url.searchParams.get("q") ?? "").map(shown) } };
      if (method === "POST" && upload) {
        const [metadata, text] = multipart(request);
        const file = this.create({ ...JSON.parse(metadata), text });
        this.writes.push(file.name);
        return { json: shown(file) };
      }
      if (method === "POST") return { json: shown(this.create(request.postDataJSON())) };
    }
    const file = this.files.get(id);
    if (!file) return { json: { error: { code: 404 } }, status: 404 };
    if (sub === "permissions") {
      if (method === "GET") return { json: { permissions: file.permissions } };
      if (method === "POST") {
        const permission = { id: `permission-${++this.seq}`, ...request.postDataJSON() };
        file.permissions.push(permission);
        return { json: permission };
      }
      if (method === "DELETE") {
        file.permissions = file.permissions.filter((p) => p.id !== permissionId);
        return { text: "" };
      }
    }
    if (sub === undefined && method === "GET") {
      return url.searchParams.get("alt") === "media" ? { text: file.text } : { json: shown(file) };
    }
    if (sub === undefined && method === "PATCH") {
      if (upload) this.writes.push(file.name);
      Object.assign(file, upload ? { text: request.postData() ?? "" } : request.postDataJSON(), { modifiedTime: this.now() });
      return { json: shown(file) };
    }
    throw new Error("the fake Drive has no such request");
  }

  private sheet(request: Request, url: URL): { json: unknown; text?: string; status?: number } {
    const [, id, batchUpdate] = /^\/v4\/spreadsheets\/([^/:]+)(:batchUpdate)?$/.exec(url.pathname) ?? [];
    const file = this.files.get(id);
    if (!file) return { json: { error: { code: 404 } }, status: 404 };
    if (!batchUpdate) return { json: { sheets: [{ properties: { sheetId: 0 } }] } };
    const { requests }: { requests: SheetRequest[] } = request.postDataJSON();
    file.text = requests
      .flatMap((r) => r.updateCells?.rows ?? [])
      .map((row) => row.values.map((cell) => cell.userEnteredValue?.stringValue ?? "").join("\t"))
      .join("\n");
    return { json: {} };
  }
}

export const test = base.extend<{ google: FakeGoogle }>({
  google: [
    async ({ context }, use) => {
      const google = new FakeGoogle();
      await google.install(context);
      await use(google);
      expect(google.unexpected, "requests to Google the fake does not know").toEqual([]);
    },
    { auto: true },
  ],
});

/** Sign-in works once Google's script has loaded; before that the app only says it is not ready. */
export async function waitForSignIn(page: Page) {
  await page.waitForFunction(() => (window as { suiteGoogleReady?: boolean }).suiteGoogleReady);
}

/** For what a sync brings: it starts 2 seconds after an edit. */
export const eventually = expect.configure({ timeout: 15_000 });

/** The user comes back to this tab: the app looks for changes on Drive (on the Google server every time, else at most every 30 seconds). */
export async function returnToTab(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}
