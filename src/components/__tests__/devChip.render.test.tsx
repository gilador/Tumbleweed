jest.mock("react-i18next", () => {
  const en = jest.requireActual("../../locales/en.json");
  return { useTranslation: () => ({ t: (key: string) => String(en[key] ?? en.demo[key.replace("demo.", "")]) }) };
});

jest.mock("../../lib/demoMode", () => ({
  get isDemo() {
    return mockDemo;
  },
}));
let mockDemo = false;

import { renderToStaticMarkup } from "react-dom/server";
import { DevChip } from "../DevChip";

// stands in for vite.config.ts's define
const build = globalThis as { __DEV_SITE_BUILD__?: boolean };
afterEach(() => {
  delete build.__DEV_SITE_BUILD__;
  mockDemo = false;
});

const icon = <img alt="icon" />;
const iconMarkup = renderToStaticMarkup(icon);

it("adds the sticker to the icon in a dev-site build", () => {
  build.__DEV_SITE_BUILD__ = true;
  const html = renderToStaticMarkup(<DevChip>{icon}</DevChip>);
  expect(html).toContain(iconMarkup);
  expect(html).toMatch(/data-testid="dev-chip"[^>]*>Dev</);
});

it.each([false, undefined])("is the icon alone otherwise (flag: %p)", (flag) => {
  build.__DEV_SITE_BUILD__ = flag;
  expect(renderToStaticMarkup(<DevChip>{icon}</DevChip>)).toBe(iconMarkup);
});

it.each([false, true])("says Demo in the demo, on the dev site too (flag: %p)", (flag) => {
  mockDemo = true;
  build.__DEV_SITE_BUILD__ = flag;
  const html = renderToStaticMarkup(<DevChip>{icon}</DevChip>);
  expect(html).toMatch(/data-testid="demo-chip"[^>]*>Demo</);
  expect(html).not.toContain("dev-chip");
});
