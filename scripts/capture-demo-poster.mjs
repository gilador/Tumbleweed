// Takes the landing page's "Try it" pictures (landing/shots/try-demo.webp and shots/he/) from the demo itself.
// Run again when the demo looks different: pnpm capture:demo-poster
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const core = new URL("../", import.meta.url);
const server = await createServer({ root: fileURLToPath(core), server: { port: 5990 } });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await page.clock.setFixedTime(new Date(2026, 11, 24, 10));
  for (const [lang, folder] of [["en", ""], ["he", "he/"]]) {
    // in a frame, as the landing page shows it: the demo's bar has no "Back to the site" there
    const host = new URL("demo-poster-host", server.resolvedUrls.local[0]).href;
    await page.route(host, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<body style="margin:0"><iframe src="/?demo=1&lang=${lang}" style="display:block;border:0;width:1280px;height:800px"></iframe></body>`,
      })
    );
    await page.goto(host);
    await page.frameLocator("iframe").getByTestId("staff-member").first().waitFor();
    await page.waitForLoadState("networkidle");
    await page.unroute(host);
    const png = await page.screenshot({ animations: "disabled", caret: "hide" });
    // Chromium is the WebP encoder, so nothing has to be installed
    const webp = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", 0.9).split(",")[1];
    }, png.toString("base64"));
    const file = new URL(`landing/shots/${folder}try-demo.webp`, core);
    writeFileSync(file, Buffer.from(webp, "base64"));
    console.log(fileURLToPath(file));
  }
} finally {
  await browser.close();
  await server.close();
}
