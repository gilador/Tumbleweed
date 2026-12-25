// Saving several files on Safari: a download that has only just started is dropped when the next one starts.
import { downloadFiles } from "../downloadFiles";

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

describe("downloadFiles", () => {
  const realDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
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
});
