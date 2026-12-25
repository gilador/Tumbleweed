import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { ANSWER, expect, expectOnlyAllowed, ID, kept, names, settle, test, UUID } from "../analytics";

// The built site: the landing page at / and the app at /app/, on one origin.
test.use({ serviceWorkers: "block" });

const ask = (page: Page) => page.getByRole("region", { name: "Help make Tumbleweed better" });
const layer = (page: Page, name: "Visits" | "Usage") => ask(page).getByRole("switch", { name });
const save = (page: Page) => ask(page).getByRole("button", { name: "Save choice" }).click();
const heroButton = (page: Page) => page.locator('.hero a[href^="/app/"]');
const appPrompt = (page: Page) => page.getByTestId("analytics-prompt");
const show = (page: Page, selector: string) => page.locator(selector).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

test.beforeEach(async ({ context }) => {
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
});

test("before the answer nothing is sent or stored, and the hero's buttons are free", async ({ page, sent }) => {
  await page.goto("/");
  await expect(ask(page)).toBeVisible();
  await expect(layer(page, "Visits")).toBeChecked();
  await expect(layer(page, "Usage")).toBeChecked();
  await heroButton(page).click({ trial: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await heroButton(page).click({ trial: true });
  await show(page, "#why");
  await settle(page);
  expect(names(sent)).toEqual([]);
  expect(await kept(page)).toEqual({ local: [], session: [], cookie: "" });
});

test("the question is a short bar along the bottom, and saving from it works", async ({ page }) => {
  await page.goto("/");
  for (const [width, height, tallest] of [[1280, 800, 72], [390, 844, 130], [360, 740, 130]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => {
      const box = (await ask(page).boundingBox())!;
      return { left: box.x, width: box.width, bottom: Math.round(box.y + box.height), short: box.height <= tallest };
    }).toEqual({ left: 0, width, bottom: height, short: true });
    for (const control of await ask(page).locator("a, button").all()) await expect(control).toBeInViewport({ ratio: 1 });
  }
  await save(page);
  await expect(ask(page)).toBeHidden();
  expect((await kept(page)).local).toContain(ANSWER);
});

for (const { language, question } of [
  { language: "en", question: "Help make Tumbleweed better" },
  { language: "he", question: "עוזרים לנו לשפר את Tumbleweed" },
] as const) {
  test(`${language}: with the question showing, the menu's sections, the walkthrough's steps and the link under the charts stay free`, async ({ page }) => {
    await page.goto(`/#${language}`);
    const bar = page.getByRole("region", { name: question });
    await expect(bar).toBeVisible();
    for (const id of ["why", "how", "try", "numbers"]) {
      await page.locator(`#nav a[href="#${id}"]`).click();
      const heading = page.locator(`#${id}`).getByRole("heading").first();
      await expect(heading).toBeInViewport({ ratio: 1 });
      await expect
        .poll(async () => {
          const [title, question] = [(await heading.boundingBox())!, (await bar.boundingBox())!];
          return title.y + title.height <= question.y;
        })
        .toBe(true);
    }
    for (const size of [{ width: 1280, height: 800 }, { width: 375, height: 667 }]) {
      await page.setViewportSize(size);
      await expect(bar).toBeVisible();
      await page.locator("#steps button").nth(2).click({ trial: true });
      await page.locator("#numbers .source a").click({ trial: true });
      await page.locator("#try button, #try a").first().click({ trial: true });
    }
  });
}

test("both on: the visit, the sections, the buttons, the language and the legal texts are counted", async ({ page, context, sent }) => {
  await page.goto("/?utm_source=newsletter&fbclid=abc#top");
  await save(page);
  await expect(ask(page)).toBeHidden();
  await expect.poll(() => names(sent)).toEqual(["$pageview", "landing_section_viewed"]);
  expect(sent[0].properties).toMatchObject({ utm_source: "newsletter", locale: "en", $pathname: "/" });
  expect(sent[0].properties.$current_url).toMatch(/\/\?utm_source=newsletter$/);
  expect(sent[1].properties.section).toBe("hero");

  const sections = () => sent.filter((s) => s.event === "landing_section_viewed").map((s) => s.properties.section);
  for (const [name, selector] of [["why", "#why"], ["ai", "#ai"], ["privacy", "#privacy"], ["solver", "#solver"], ["numbers", "#numbers"], ["film", "#film"], ["end", ".end"]]) {
    await show(page, selector);
    await expect.poll(sections).toContain(name);
  }
  await show(page, "#ai");
  await settle(page);
  expect(sections().sort()).toEqual(["ai", "end", "film", "hero", "numbers", "privacy", "solver", "why"]);

  await page.locator("#steps button").nth(2).click();
  await expect.poll(() => sent.find((s) => s.event === "landing_walkthrough_step")?.properties.step).toBe(3);

  await page.getByRole("button", { name: "עברית", exact: true }).click();
  await expect.poll(() => sent.find((s) => s.event === "landing_language_switched")?.properties).toMatchObject({ to: "he", locale: "he" });
  await page.getByRole("button", { name: "EN", exact: true }).click();

  await page.getByRole("contentinfo").getByRole("link", { name: "Terms of Service" }).click();
  await expect.poll(() => sent.find((s) => s.event === "landing_legal_opened")?.properties.which).toBe("terms");
  await page.keyboard.press("Escape");

  await page.evaluate(() => window.scrollTo(0, 0));
  for (const [placement, selector] of [["hero", ".hero"], ["end", ".end"]]) {
    const popup = context.waitForEvent("page");
    await page.locator(`${selector} a[href^="/app/"]`).click();
    await (await popup).close();
    await expect.poll(() => sent.filter((s) => s.event === "landing_cta_clicked").at(-1)?.properties.placement).toBe(placement);
  }

  await page.goto("about:blank");
  await expect.poll(() => names(sent)).toContain("$pageleave");
  const leave = sent.find((s) => s.event === "$pageleave" && s.properties.surface === "landing")!.properties;
  expect(leave.$prev_pageview_max_scroll_percentage).toBeGreaterThan(0.8);
  expect(leave.$prev_pageview_max_scroll_percentage).toBeLessThanOrEqual(1);
  expectOnlyAllowed(sent.filter((s) => s.properties.surface !== "app"), "landing", "prod");
  expectOnlyAllowed(sent.filter((s) => s.properties.surface === "app"), "app", "prod");
});

test("the answer holds in the app: no second question, the same id, and the referrer names the landing page", async ({ page, sent }) => {
  await page.goto("/");
  await save(page);
  const opened = page.waitForEvent("popup");
  await heroButton(page).click();
  const app = await opened;
  await expect.poll(() => sent.some((s) => s.properties.surface === "app" && s.event === "$pageview")).toBe(true);
  await expect(appPrompt(app)).toHaveCount(0);
  const visit = sent.find((s) => s.properties.surface === "app")!;
  const origin = new URL(page.url()).origin;
  expect(visit.properties).toMatchObject({ $referrer: `${origin}/`, $referring_domain: new URL(origin).host });
  expect(new Set(sent.map((s) => s.distinctId)).size).toBe(1);
  expect(visit.distinctId).toMatch(UUID);
  expect(await kept(app)).toEqual({ local: [ANSWER, ID], session: [], cookie: "" });
});

test("the demo in the page's window waits for the answer on the page, then counts under the same id", async ({ page, sent }) => {
  const demo = page.frameLocator("#try iframe");
  const tryIt = () => page.locator("#try").getByRole("link", { name: "Try it live" }).click();
  await page.goto("/");
  await tryIt();
  await demo.getByTestId("staff-add").click();
  await settle(page);
  await expect(demo.getByRole("dialog")).toHaveCount(0);
  expect(names(sent)).toEqual([]);

  await save(page);
  await demo.getByTestId("find-schedule-button").click();
  const fromDemo = () => sent.filter((s) => s.properties.surface === "demo");
  await expect.poll(() => names(fromDemo())).toEqual(["demo-action"]);

  await page.reload();
  await tryIt();
  await expect.poll(() => fromDemo().at(-1)?.properties).toMatchObject({ placement: "inline", language: "en" });
  expect(names(fromDemo())).toEqual(["demo-action", "demo-opened"]);
  expectOnlyAllowed(fromDemo(), "demo", "prod");
  expect(new Set(sent.map((s) => s.distinctId)).size).toBe(1);
});

test("an answer given in the app closes the question on the landing page, in the same browser", async ({ page, context, sent }) => {
  await page.goto("/");
  await expect(ask(page)).toBeVisible();
  const app = await context.newPage();
  await app.goto("/app/");
  // the app itself starts in Hebrew
  await appPrompt(app).getByRole("button", { name: "שמירת הבחירה" }).click();
  await expect(ask(page)).toBeHidden();
  await expect.poll(() => sent.filter((s) => s.event === "$pageview").map((s) => s.properties.surface).sort()).toEqual(["app", "landing"]);
  expect(new Set(sent.map((s) => s.distinctId)).size).toBe(1);
});

test("usage off sends only the visit; the footer link changes the answer and visits off removes the id", async ({ page, sent }) => {
  await page.goto("/");
  await layer(page, "Usage").click();
  await save(page);
  await show(page, "#ai");
  await settle(page);
  expect(names(sent)).toEqual(["$pageview"]);
  expect((await kept(page)).local).toEqual([ANSWER, ID]);

  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy choices" }).click();
  await expect(layer(page, "Visits")).toBeFocused();
  await expect(layer(page, "Usage")).not.toBeChecked();
  await layer(page, "Visits").click();
  await expect(layer(page, "Usage")).toBeDisabled();
  await save(page);
  expect((await kept(page)).local).toEqual([ANSWER]);
  await page.reload();
  await settle(page);
  await expect(ask(page)).toBeHidden();
  expect(names(sent)).toEqual(["$pageview"]);
});

test("without a key there is no question and no request", async ({ page, sent }) => {
  const source = readFileSync(new URL("../../../../landing/index.html", import.meta.url), "utf8");
  await page.route("/", (route) => route.fulfill({ contentType: "text/html", body: source }));
  await page.goto("/");
  await show(page, "#ai");
  await settle(page);
  await expect(ask(page)).toBeHidden();
  await expect(page.getByText("Privacy choices", { exact: true })).toBeHidden();
  expect(names(sent)).toEqual([]);
  expect((await kept(page)).local).toEqual([]);
});

test.describe("Do Not Track", () => {
  test.use({ doNotTrack: true });

  test("no question, no request, nothing stored", async ({ page, sent }) => {
    await page.goto("/");
    await show(page, "#ai");
    await settle(page);
    await expect(ask(page)).toBeHidden();
    expect(names(sent)).toEqual([]);
    expect((await kept(page)).local).toEqual([]);
  });
});
