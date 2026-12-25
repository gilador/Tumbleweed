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
