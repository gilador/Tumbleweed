import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { siteDemo, storedData } from "../demo";
import { expect, test } from "../fixtures";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "../../../../dist");
const read = (file: string) => readFileSync(join(DIST, file), "utf8");

const headline = (page: Page) => page.getByRole("heading", { level: 1 });
const heroScreen = (page: Page) => page.locator('#heroDesk img[data-shot="d14"]');

test.beforeEach(async ({ context }) => {
  // the landing page's web fonts
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
});

test("the build has the landing page at the root, the app under /app/, its page again under /demo/ and the domain file", () => {
  const landing = read("index.html");
  expect(landing).toContain('data-i18n="hero_title"');
  expect(landing).toContain('href="/app/"');
  expect(landing).not.toContain("gor84.com/tumbleweed");

  const app = read("app/index.html");
  expect(app).toContain('<div id="root">');
  const assets = [...app.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  expect(assets.length).toBeGreaterThan(0);
  for (const asset of assets) {
    expect(asset).toMatch(/^\/app\//);
    expect(existsSync(join(DIST, asset)), asset).toBe(true);
  }

  expect(read("demo/index.html")).toBe(app);

  expect(read("CNAME").trim()).toBe("tumbleweed.gor84.com");
  expect(existsSync(join(DIST, "app/CNAME"))).toBe(false);
});

test("every picture of the landing page is in the build, in both languages", () => {
  const landing = read("index.html");
  const pictures = new Set([...landing.matchAll(/data-file="([^"]+)"/g)].map((m) => m[1]));
  expect(pictures.size).toBeGreaterThan(0);
  const files = [...pictures].flatMap((name) => [`shots/${name}`, `shots/he/${name}`]);
  const direct = [...landing.matchAll(/(?:src|href)="(shots\/[^"]+|\/(?:app|demo)\/[^"]+)"/g)].map((m) => m[1]);
  expect([...files, ...direct].filter((file) => !existsSync(join(DIST, file.split("?")[0])))).toEqual([]);
});

test("the app's service worker is limited to /app/ and does not store the landing page", () => {
  const manifest = JSON.parse(read("app/manifest.webmanifest"));
  expect(manifest).toMatchObject({ start_url: "/app/", scope: "/app/" });
  expect(readdirSync(DIST).filter((name) => name.endsWith(".js"))).toEqual([]);
  const worker = read("app/sw.js");
  expect(worker).toContain("index.html");
  expect(worker).not.toContain("shots/");
  expect(worker).not.toContain("../");
});

test("the assistant's runtime files, used once, load again without a connection", async ({ page, context }) => {
  const files = readdirSync(join(DIST, "app/assets"), { recursive: true, encoding: "utf8" })
    .filter((name) => /^pyodide-[\d.]+[\\/]./.test(name) || /^wllama-.+\.wasm$/.test(name))
    .map((name) => `/app/assets/${name.replaceAll("\\", "/")}`);
  expect(files.length).toBeGreaterThanOrEqual(6);
  const sizes = () =>
    page.evaluate(
      (urls) => Promise.all(urls.map((url) => fetch(url, { cache: "no-store" }).then(async (r) => (await r.blob()).size, () => 0))),
      files
    );

  await page.goto("/app/");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const online = await sizes();
  expect(Math.min(...online)).toBeGreaterThan(0);
  await expect
    .poll(() => page.evaluate(async () => (await (await caches.open("assistant-runtime")).keys()).length))
    .toBe(files.length);
  await context.setOffline(true);
  expect(await sizes()).toEqual(online);
});

test("Go to the app leads from the landing page to the working app", async ({ page }) => {
  await page.goto("/");
  await expect(headline(page)).toHaveText("Stop losing hours to the weekly roster Just say what you need");

  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Go to the app", exact: true }).first().click();
  const app = await opened;
  await expect(app).toHaveURL(/\/app\/\?lang=en$/);
  await expect(app.locator('[data-layout="c"]')).toBeVisible();
  await expect(app.getByTestId("staff-member").first()).toBeVisible();

  const scope = await app.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe("/app/");
  await page.reload();
  await expect(headline(page)).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
});

test("a visit to the demo only registers no service worker and stores nothing", async ({ page }) => {
  await page.goto(siteDemo("en"));
  await expect(page.getByRole("tab", { name: "Corner Bistro" })).toBeVisible();
  await page.getByTestId("find-schedule-button").click();
  await expect(page.getByTestId("find-schedule-button")).toHaveText("Schedule is optimal", { timeout: 30_000 });
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(await storedData(page)).toEqual({ databases: {}, local: {} });
});

test("Hebrew shows the Hebrew pictures", async ({ page }) => {
  await page.goto("/");
  await expect(heroScreen(page)).toHaveAttribute("src", /^shots\/ask-/);
  await page.getByRole("button", { name: "עברית", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(heroScreen(page)).toHaveAttribute("src", /^shots\/he\/ask-/);
  await expect.poll(() => heroScreen(page).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);

  const bubbles = page.locator("#ai .said");
  await expect(bubbles.first()).toHaveText("נועה לא יכולה מחר");
  await expect(bubbles.first()).toHaveAttribute("dir", "rtl");
  await expect(page.locator("#ai")).not.toContainText("Emma");
});

test("#he and #en in the link choose the language, and the switch keeps the link up to date", async ({ page }) => {
  await page.goto("/#he");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(headline(page)).toHaveText("מספיק לבזבז שעות על סידור העבודה פשוט כותבים מה צריך");
  await expect(heroScreen(page)).toHaveAttribute("src", /^shots\/he\/ask-/);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const entries = await page.evaluate(() => history.length);
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await expect(page).toHaveURL(/\/#en$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.getByRole("button", { name: "עברית", exact: true }).click();
  await expect(page).toHaveURL(/\/#he$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  expect(await page.evaluate(() => history.length)).toBe(entries);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.evaluate(() => { location.hash = "#en"; });
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("a language in the link wins over the stored choice", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "עברית", exact: true }).click();
  await page.goto("/#en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.goto("/#why");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

test("#terms in the link still opens the Terms dialog", async ({ page }) => {
  await page.goto("/#terms");
  const terms = page.locator("dialog#terms");
  await expect(terms).toBeVisible();
  await terms.locator(".legal-close").click();
  await expect(terms).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
});

test("the sections run hero, why, how (walkthrough, then demo), what is different, numbers", async ({ page }) => {
  await page.goto("/");
  const order = await page.locator("main > section").evaluateAll((sections) => sections.map((el) => el.id || el.className));
  expect(order).toEqual(["hero", "why", "how", "different", "numbers", "end"]);
  expect(await page.locator("#how > *").evaluateAll((blocks) => blocks.map((el) => el.id))).toEqual(["film", "try"]);
});

for (const { language, links, whyTitle, howTitle, demoTitle, testedTitle, example } of [
  { language: "en", links: ["Why", "How", "Demo", "Tested"], whyTitle: "Rostering is a weekly headache It doesn't have to be…", howTitle: "How it works", demoTitle: "Now take it for a spin", testedTitle: "Measured, not promised", example: "Emma" },
  { language: "he", links: ["למה", "איך", "דמו", "בדוק"], whyTitle: "סידור עבודה הוא כאב ראש שבועי הוא לא חייב להיות…", howTitle: "איך זה עובד", demoTitle: "ועכשיו נסו בעצמכם", testedTitle: "מדדנו, לא ניחשנו", example: "נועה" },
] as const) {
  test(`${language}: Why, How, Demo and Tested in the nav lead to their sections, clear of the sticky nav`, async ({ page }) => {
    await page.goto(`/#${language}`);
    await expect(page.locator("#nav nav a")).toHaveText([...links]);
    for (const [name, id, title, level] of [[links[0], "why", whyTitle, 2], [links[1], "how", howTitle, 2], [links[2], "try", demoTitle, 3], [links[3], "numbers", testedTitle, 2]] as const) {
      await page.locator("#nav").getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/#${id}$`));
      const heading = page.locator(`#${id}`).getByRole("heading", { level }).first();
      await expect(heading).toHaveText(title);
      await expect(heading).toBeInViewport({ ratio: 1 });
      const navHeight = (await page.locator("#nav").boundingBox())!.height;
      await expect
        .poll(() => page.locator(`#${id}`).evaluate((el) => el.getBoundingClientRect().top))
        .toBeLessThan(navHeight + 40);
      expect((await heading.boundingBox())!.y).toBeGreaterThan(navHeight);
    }
  });

  test(`${language}: every pain points at its relief, in reading order on a computer and downwards on a phone`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/#${language}`);
    const rtl = language === "he";
    await expect(page.locator("html")).toHaveAttribute("dir", rtl ? "rtl" : "ltr");
    await expect(page.locator("#why h2")).toHaveText(whyTitle);
    await expect(page.locator("#why")).toContainText(example);
    await expect(page.locator("#why .swap")).toHaveCount(3);

    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 800 });
      for (const swap of await page.locator("#why .swap").all()) {
        const pain = (await swap.locator(".pain").boundingBox())!;
        const relief = (await swap.locator(".relief").boundingBox())!;
        for (const box of [pain, relief]) {
          expect(box.width).toBeGreaterThan(0);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
        }
        if (width === 375) expect(relief.y).toBeGreaterThanOrEqual(pain.y + pain.height - 1);
        else if (rtl) expect(relief.x + relief.width).toBeLessThanOrEqual(pain.x + 1);
        else expect(relief.x).toBeGreaterThanOrEqual(pain.x + pain.width - 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
}

for (const { language, ask, click, typed } of [
  { language: "en", ask: "Text the AI assistant", click: "Or click your way to the roster", typed: '"Fill the roster"' },
  { language: "he", ask: "כותבים לעוזר ה-AI", click: "או מקליקים עד לסידור", typed: '"תמצא סידור"' },
] as const) {
  test(`${language}: How shows the same steps on two screens, the assistant's first, stacked on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/#${language}`);
    const film = page.locator("#film");
    await expect(film.getByRole("heading", { level: 3 })).toHaveText([ask, click]);
    await expect(film.getByRole("img")).toHaveCount(2);

    const askScreen = film.locator("#askStage");
    const clickScreen = film.locator("#stage");
    const left = (await (language === "he" ? clickScreen : askScreen).boundingBox())!;
    const right = (await (language === "he" ? askScreen : clickScreen).boundingBox())!;
    expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
    expect(right.y).toBeCloseTo(left.y, 0);
    expect(right.width).toBeCloseTo(left.width, 0);

    const shots = language === "he" ? "shots/he" : "shots";
    const steps = film.locator("#steps button");
    await steps.nth(2).click();
    await expect(steps.nth(2)).toHaveAttribute("aria-current", "step");
    await expect(askScreen.locator("img.on")).toHaveAttribute("src", new RegExp(`^${shots}/ask-d-0[789]-`));
    await expect(clickScreen.locator("img.on")).toHaveAttribute("src", new RegExp(`^${shots}/flow-d-(09|10|11|12)-`));
    await steps.nth(3).click();
    await expect(film.locator("#askText")).toHaveText(typed);

    await page.setViewportSize({ width: 375, height: 800 });
    const first = (await askScreen.boundingBox())!;
    const second = (await clickScreen.boundingBox())!;
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
    for (const box of [first, second]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

for (const { language, titles, largest, bestAnswer, commonest, median } of [
  { language: "en", titles: ["A week's roster, filled in", "Commands understood exactly", "How fast the assistant answers"], largest: "104 people · 20 posts", bestAnswer: "Hebrew", commonest: "74 sentences", median: "Median 1.2 s" },
  { language: "he", titles: ["כמה זמן לוקח למלא שבוע", "פקודות שהובנו במדויק", "כמה מהר העוזר עונה"], largest: "104 אנשים · 20 עמדות", bestAnswer: "עברית", commonest: "74 משפטים", median: "חציון 1.2 שניות" },
] as const) {
  test(`${language}: the numbers come with three charts, each with a table of its figures`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/#${language}`);
    await expect(page.locator("#numbers").getByRole("heading", { level: 3 })).toHaveText([...titles]);
    const [solver, understood, answers] = titles.map((name) => page.getByRole("article", { name, exact: true }));

    const bars = solver.getByRole("img");
    await expect(bars).toHaveCount(5);
    await expect(bars.last()).toContainText(largest);
    await expect(bars.last()).toContainText("2.16");
    const fills = await solver.locator(".fill").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map(({ left, right, width }) => ({ left, right, width })));
    expect(Math.max(...fills.map((fill) => fill.width))).toBe(fills[4].width);
    expect(fills[0].width / fills[4].width).toBeCloseTo(0.28 / 2.16, 2);
    const start = language === "he" ? "right" : "left";
    for (const fill of fills) expect(fill[start]).toBeCloseTo(fills[0][start], 0);

    await expect(solver.getByRole("row").last().getByRole("cell")).toHaveText(["20", "420", "2.16"]);
    await expect(understood.getByRole("img")).toHaveCount(4);
    await expect(understood.getByRole("row", { name: bestAnswer }).first().getByRole("cell")).toHaveText(["467", "510", "92%"]);
    await expect(answers.getByRole("img")).toHaveCount(11);
    await expect(answers.getByRole("row").nth(2).getByRole("cell")).toHaveText(["74"]);
    await expect(answers.getByText(median, { exact: true })).toBeVisible();

    const tip = answers.locator(".chart-tip");
    await answers.getByRole("img").nth(1).focus();
    await expect(tip).toContainText(commonest);
    await answers.getByRole("img").nth(1).blur();
    await expect(tip).toHaveCount(0);
    await understood.getByRole("img").first().hover();
    await expect(understood.locator(".chart-tip")).toContainText("467");
  });

  test(`${language}: the charts stand in a row on a computer and stack on a phone, and nothing sticks out`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/#${language}`);
    await expect(page.locator("html")).toHaveAttribute("dir", language === "he" ? "rtl" : "ltr");
    for (const width of [1280, 1100, 1041, 375]) {
      await page.setViewportSize({ width, height: 800 });
      const cards = await page.locator("#numbers .chart").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map(({ x, y, width, bottom }) => ({ x, y, width, bottom })));
      expect(cards).toHaveLength(3);
      for (const card of cards) {
        expect(card.width).toBeGreaterThan(0);
        expect(card.x).toBeGreaterThanOrEqual(0);
        expect(card.x + card.width).toBeLessThanOrEqual(width);
      }
      if (width === 375) expect(cards[1].y).toBeGreaterThanOrEqual(cards[0].bottom);
      else expect(cards.map((card) => card.y)).toEqual([cards[0].y, cards[0].y, cards[0].y]);
      expect(await page.locator("#numbers .chart, #numbers .figures strong").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).length)).toBe(0);
      const figure = page.locator('#numbers [data-i18n="n2_big"]');
      expect(await figure.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(1.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
}

test("a link under the charts leads to the page on how the numbers were measured", async ({ page }) => {
  for (const [language, text] of [["en", "See how these numbers were measured"], ["he", "איך מדדנו את המספרים האלה"]] as const) {
    await page.goto(`/#${language}`);
    const link = page.locator("#numbers .charts + .source a");
    await expect(link).toHaveText(text);
    await expect(link).toHaveAttribute("href", "https://github.com/gilador/Tumbleweed/blob/main/docs/measurements.md");
  }
});
