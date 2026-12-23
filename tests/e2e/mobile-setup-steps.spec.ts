import { test, expect, Page } from "@playwright/test";

// The phone's setup card: posts, staff, qualifications (optional), assign.

const STEPS = ["posts", "staff", "qualifications", "assign"];
const step = (page: Page, id: string) => page.getByTestId(`setup-step-${id}`);
/** The phone's bar: assignments, posts, staff, qualifications, then the assistant. */
const barItem = (page: Page, index: number) => page.getByRole("navigation").getByRole("button").nth(index);

/** A fresh app (it starts with sample posts and staff), then one more of each, added on their tabs. */
async function openWithPostAndStaff(page: Page, language: string) {
  // Unlike helpers' installInitScript, storage is cleared on the first load only, so a reload is a real one.
  await page.addInitScript((lang) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.clear();
    localStorage.setItem("tumbleweed-lang", lang);
    localStorage.setItem("tumbleweed-drive-connect-dismissed", "true");
  }, language);
  await page.goto("/");
  await barItem(page, 1).click();
  await page.getByTestId("posts-add-fab").click();
  await barItem(page, 2).click();
  await page.locator("button.fixed.rounded-full:visible").click(); // the staff tab's add button has no test id
  await barItem(page, 0).click();
  await expect(step(page, "qualifications")).toHaveAttribute("data-state", "current");
}

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test("add qualifications: the card opens the tab; back on assignments the step is ticked", async ({ page }) => {
  await openWithPostAndStaff(page, "en");
  await expect(page.getByTestId("setup-progress")).toHaveText("2 of 4");
  await expect(page.getByTestId("setup-skip")).toBeVisible();
  for (const id of ["setup-next", "setup-skip"]) {
    expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByTestId("setup-next").click();
  await expect(page.getByRole("heading", { level: 1, name: "Qualifications" })).toBeVisible();
  await page.getByTestId("qualification-new-form").locator("input").fill("Barista");
  await page.getByTestId("qualification-new-form").locator("button").click();
  await barItem(page, 0).click();
  await expect(step(page, "qualifications")).toHaveAttribute("data-state", "done");
  await expect(step(page, "assign")).toHaveAttribute("data-state", "current");
  await expect(page.getByTestId("setup-progress")).toHaveText("3 of 4");
});

test("skip: assign becomes current, and it is still skipped after a reload", async ({ page }) => {
  await openWithPostAndStaff(page, "en");
  await page.getByTestId("setup-skip").click();
  const expectSkipped = async () => {
    await expect(step(page, "qualifications")).toHaveAttribute("data-state", "skipped");
    await expect(step(page, "assign")).toHaveAttribute("data-state", "current");
    await expect(page.getByTestId("setup-progress")).toHaveText("3 of 4");
  };
  await expectSkipped();
  const summary = page.getByTestId("assignments-summary");
  const counts = await summary.textContent();
  await page.reload();
  await expectSkipped();
  await expect(summary).toHaveText(counts!);
});

/** No label is cut, all are inside the card, neighbours are apart and the lines between the steps show. */
async function expectStepsFit(page: Page) {
  const card = (await page.getByTestId("setup-checklist").boundingBox())!;
  const measured = await page.getByTestId("setup-checklist").locator("ol").evaluate((ol) => {
    const items = Array.from(ol.querySelectorAll<HTMLElement>(":scope > li"));
    return {
      lines: items.filter((li) => li.getAttribute("aria-hidden")).map((li) => li.getBoundingClientRect().width),
      labels: items
        .filter((li) => !li.getAttribute("aria-hidden"))
        .map((li) =>
          Array.from(li.querySelectorAll<HTMLElement>(":scope > span:not([aria-hidden]):not(.sr-only)")).map((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const { left, right } = range.getBoundingClientRect();
            return { left, right, cut: el.scrollWidth > el.clientWidth };
          })
        ),
    };
  });
  const across = measured.labels
    .map((lines) => ({
      left: Math.min(...lines.map((l) => l.left)),
      right: Math.max(...lines.map((l) => l.right)),
      cut: lines.some((l) => l.cut),
    }))
    .sort((a, b) => a.left - b.left);
  const gaps = across.slice(1).map((l, i) => l.left - across[i].right);
  expect(across.map((l) => l.cut)).toEqual(STEPS.map(() => false));
  expect(across[0].left).toBeGreaterThanOrEqual(card.x);
  expect(across[3].right).toBeLessThanOrEqual(card.x + card.width);
  for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(4);
  for (const line of measured.lines) expect(line).toBeGreaterThanOrEqual(8);
  return { minGap: Math.min(...gaps), line: Math.min(...measured.lines) };
}

for (const language of ["he", "en"]) {
  test(`${language}: the four step labels are whole and apart from 320px to 390px`, async ({ page }) => {
    await openWithPostAndStaff(page, language);
    for (const width of [320, 360, 375, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const { minGap, line } = await expectStepsFit(page);
      console.log(`fit ${language} ${width}px: smallest label gap ${minGap.toFixed(1)}px, connector ${line.toFixed(1)}px`);
    }
  });
}
