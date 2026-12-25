// Saving several files on Safari: a download that has only just started is dropped when the next one starts.
// On an iPhone or iPad Safari opens a PDF instead of saving it, so the files go to the share sheet there.
import { downloadFiles, shareOrDownloadFiles } from "../downloadFiles";

/** How long Safari's engine needs, measured on a loaded machine, before the next download may start. */
const SAFARI_START_MS = 5;

const file = (filename: string) => ({ filename, blob: new Blob([filename], { type: "application/pdf" }) });

/** A page in Safari: `saved` lists the files that reached the disk, `links` the anchors still in the page. */
function safariPage() {
  const saved: string[] = [];
  const links: unknown[] = [];
  let starting: ReturnType<typeof setTimeout> | undefined;
  const document = {
    createElement: () => ({
      href: "",
      download: "",
      click() {
        clearTimeout(starting);
        starting = setTimeout(() => saved.push(this.download), SAFARI_START_MS);
      },
    }),
    body: {
      appendChild: (link: unknown) => void links.push(link),
      removeChild: (link: unknown) => void links.splice(links.indexOf(link), 1),
    },
  };
  return { saved, links, document };
}

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1";
const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const DESKTOP_CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

describe("saving files", () => {
  const realDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let page: ReturnType<typeof safariPage>;
  let openUrls: Set<string>;

  beforeEach(() => {
    jest.useFakeTimers();
    page = safariPage();
    openUrls = new Set();
    Object.defineProperty(globalThis, "document", { configurable: true, value: page.document });
    let count = 0;
    jest.spyOn(URL, "createObjectURL").mockImplementation(() => {
      const url = `blob:${++count}`;
      openUrls.add(url);
      return url;
    });
    jest.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void openUrls.delete(url));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    if (realDocument) Object.defineProperty(globalThis, "document", realDocument);
    else Reflect.deleteProperty(globalThis, "document");
    if (realNavigator) Object.defineProperty(globalThis, "navigator", realNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  });

  it("several files: Safari saves every one of them, in order", async () => {
    void downloadFiles([file("בוקר.pdf"), file("ערב.pdf"), file("לילה.pdf")]);
    await jest.runAllTimersAsync();
    expect(page.saved).toEqual(["בוקר.pdf", "ערב.pdf", "לילה.pdf"]);
  });

  it("one file: its download starts at once", () => {
    void downloadFiles([file("בוקר.pdf")]);
    jest.advanceTimersByTime(SAFARI_START_MS);
    expect(page.saved).toEqual(["בוקר.pdf"]);
  });

  it("leaves no links or object URLs behind", async () => {
    void downloadFiles([file("בוקר.pdf"), file("ערב.pdf")]);
    expect(page.links).toHaveLength(1);
    expect(openUrls.size).toBe(1);
    await jest.runAllTimersAsync();
    expect(page.links).toEqual([]);
    expect(openUrls.size).toBe(0);
  });

  describe("shareOrDownloadFiles", () => {
    /** The device's browser; `sheets` lists the files each opened share sheet was given. */
    function device({ userAgent, maxTouchPoints = 5, canShare = () => true, failure }: {
      userAgent: string;
      maxTouchPoints?: number;
      canShare?: (() => boolean) | null;
      failure?: Error;
    }) {
      const sheets: { name: string; type: string }[][] = [];
      const share = async ({ files = [] }: ShareData) => {
        sheets.push(files.map(({ name, type }) => ({ name, type })));
        if (failure) throw failure;
      };
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: { userAgent, maxTouchPoints, share, ...(canShare && { canShare }) },
      });
      return sheets;
    }

    async function save() {
      const result = shareOrDownloadFiles([file("בוקר.pdf"), file("Evening.pdf")]);
      await jest.runAllTimersAsync();
      return result;
    }

    const bothInOneSheet = [
      [
        { name: "בוקר.pdf", type: "application/pdf" },
        { name: "Evening.pdf", type: "application/pdf" },
      ],
    ];

    it.each([
      ["iPhone", IPHONE],
      ["iPad, which says it is a Mac", MAC_SAFARI],
    ])("%s: one share sheet gets every file, and no link is clicked", async (_, userAgent) => {
      const sheets = device({ userAgent });
      expect(await save()).toBe("done");
      expect(sheets).toEqual(bothInOneSheet);
      expect(page.saved).toEqual([]);
    });

    it.each([
      ["a real Mac", MAC_SAFARI, 0],
      ["Android", ANDROID, 5],
      ["desktop Chrome", DESKTOP_CHROME, 0],
    ])("%s: downloads the files, without a share sheet", async (_, userAgent, maxTouchPoints) => {
      const sheets = device({ userAgent, maxTouchPoints });
      expect(await save()).toBe("done");
      expect(sheets).toEqual([]);
      expect(page.saved).toEqual(["בוקר.pdf", "Evening.pdf"]);
    });

    it("the user closes the sheet: reports it, and downloads nothing", async () => {
      const sheets = device({ userAgent: IPHONE, failure: new DOMException("closed", "AbortError") });
      expect(await save()).toBe("cancelled");
      expect(sheets).toHaveLength(1);
      expect(page.saved).toEqual([]);
    });

    it("a share sheet is already open: reports that nothing was saved, and downloads nothing", async () => {
      device({ userAgent: IPHONE, failure: new DOMException("share() is already in progress", "InvalidStateError") });
      expect(await save()).toBe("cancelled");
      expect(page.saved).toEqual([]);
    });

    it("the sheet fails: downloads the files", async () => {
      device({ userAgent: IPHONE, failure: new DOMException("no user gesture", "NotAllowedError") });
      expect(await save()).toBe("done");
      expect(page.saved).toEqual(["בוקר.pdf", "Evening.pdf"]);
    });

    it.each([
      ["has no canShare", null],
      ["cannot share files", () => false],
    ])("an iPhone that %s: downloads the files", async (_, canShare) => {
      const sheets = device({ userAgent: IPHONE, canShare });
      expect(await save()).toBe("done");
      expect(sheets).toEqual([]);
      expect(page.saved).toEqual(["בוקר.pdf", "Evening.pdf"]);
    });
  });
});
