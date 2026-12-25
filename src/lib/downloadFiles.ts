export interface DownloadableFile {
  filename: string;
  blob: Blob;
}

// Safari drops a download when the next one starts right after it. WebKit needed 5 ms; the rest is margin.
const DOWNLOAD_GAP_MS = 100;

/** Saves each file on its own. The first download starts before this returns. */
export async function downloadFiles(files: DownloadableFile[]): Promise<void> {
  for (const [index, { filename, blob }] of files.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_GAP_MS));
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 0);
  }
}

/** iPhone, iPod or iPad. Safari on an iPad says it is a Mac; only its touch screen tells them apart. */
function isIosDevice(): boolean {
  const { userAgent, maxTouchPoints } = navigator;
  return /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

/**
 * Whether a failed share ends there, without a download: on an iPhone or iPad, when the user closed the
 * share sheet or one is already open.
 */
export function isIosShareEnded(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return isIosDevice() && (name === "AbortError" || name === "InvalidStateError");
}

/**
 * Downloads the files, or on an iPhone or iPad hands them to the share sheet: Safari there opens a PDF
 * in place of the app instead of saving it. "cancelled": this call saved nothing (see isIosShareEnded).
 */
export async function shareOrDownloadFiles(files: DownloadableFile[]): Promise<"done" | "cancelled"> {
  if (isIosDevice()) {
    const data = {
      files: files.map(({ filename, blob }) => new File([blob], filename, { type: "application/pdf" })),
    };
    if (navigator.canShare?.(data)) {
      try {
        await navigator.share(data);
        return "done";
      } catch (error) {
        if (isIosShareEnded(error)) return "cancelled";
      }
    }
  }
  void downloadFiles(files);
  return "done";
}
