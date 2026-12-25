// Which file preferences.json is: known from the pass's listing, without requests of its own.
const drive = {
  listSyncFolder: jest.fn(),
  getSyncFile: jest.fn(),
  downloadSyncFile: jest.fn(),
  uploadSyncFile: jest.fn(),
};
jest.mock("../driveSyncFiles", () => drive);

import { forgetPreferencesFile, inPreferencesOrder, notePreferencesListing, preferencesIO } from "../drivePreferencesFile";

const FILE = { id: "p", name: "preferences.json", version: "md5:1" };
const OTHER = { id: "t", name: "team.json", version: "md5:9" };
const PREFERENCES = { theme: "dark", lang: "he" };

beforeEach(() => {
  jest.resetAllMocks();
  forgetPreferencesFile();
});

describe("preferencesIO", () => {
  it("finds the file in the listing the pass made, without a request", async () => {
    notePreferencesListing({ folderId: "F", files: [OTHER, FILE] });
    expect(await preferencesIO.find()).toMatchObject({ id: "p", version: "md5:1" });
    notePreferencesListing({ folderId: "F", files: [OTHER, { ...FILE, version: "md5:2" }] });
    expect(await preferencesIO.find()).toMatchObject({ version: "md5:2" });
    expect(drive.listSyncFolder).not.toHaveBeenCalled();
    expect(drive.getSyncFile).not.toHaveBeenCalled();
  });

  it("lists the folder itself when no pass did", async () => {
    drive.listSyncFolder.mockResolvedValue({ folderId: "F", files: [FILE] });
    expect(await preferencesIO.find()).toMatchObject({ id: "p" });
    await preferencesIO.find();
    expect(drive.listSyncFolder).toHaveBeenCalledTimes(1);
  });

  it("a write is one request, and its version is the current one", async () => {
    notePreferencesListing({ folderId: "F", files: [FILE] });
    drive.uploadSyncFile.mockResolvedValue({ ...FILE, version: "md5:2" });
    await preferencesIO.save(PREFERENCES);
    expect(drive.uploadSyncFile).toHaveBeenCalledWith("F", "preferences.json", "p", JSON.stringify(PREFERENCES));
    expect(await preferencesIO.find()).toMatchObject({ version: "md5:2" });
    expect(drive.listSyncFolder).not.toHaveBeenCalled();
  });

  it("a listing that lags behind a new file does not lead to a second one", async () => {
    notePreferencesListing({ folderId: "F", files: [] });
    drive.uploadSyncFile.mockResolvedValue(FILE);
    await preferencesIO.save(PREFERENCES);
    notePreferencesListing({ folderId: "F", files: [] });
    drive.getSyncFile.mockResolvedValue({ id: "p", trashed: false, version: "md5:1" });
    await preferencesIO.save(PREFERENCES);
    expect(drive.uploadSyncFile.mock.calls.map((call) => call[2])).toEqual([null, "p"]);
  });

  it("a file moved to the trash is made again", async () => {
    notePreferencesListing({ folderId: "F", files: [FILE] });
    notePreferencesListing({ folderId: "F", files: [] });
    drive.getSyncFile.mockResolvedValue({ id: "p", trashed: true, version: "md5:1" });
    expect(await preferencesIO.find()).toBeNull();
  });

  it("content that is not JSON reads as none; any other failure is thrown", async () => {
    drive.downloadSyncFile.mockRejectedValueOnce(new Error("UNREADABLE"));
    expect(await preferencesIO.download("p")).toBeNull();
    drive.downloadSyncFile.mockRejectedValueOnce(new Error("FAILED"));
    await expect(preferencesIO.download("p")).rejects.toThrow("FAILED");
  });
});

it("inPreferencesOrder runs one operation at a time, also after a failed one", async () => {
  const log: string[] = [];
  const op = (name: string, fails = false) => async () => {
    log.push(`${name} starts`);
    await Promise.resolve();
    log.push(`${name} ends`);
    if (fails) throw new Error(name);
  };
  const first = inPreferencesOrder(op("one", true));
  const second = inPreferencesOrder(op("two"));
  await expect(first).rejects.toThrow("one");
  await second;
  expect(log).toEqual(["one starts", "one ends", "two starts", "two ends"]);
});
