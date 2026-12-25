/** The column's slot for the host's own block, between the heading and the messages. */
import { renderToStaticMarkup } from "react-dom/server";

jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "en" } }),
}));
jest.mock("../model/useFreeTextMode", () => ({
  useFreeTextMode: () => ({ mode: "rules", available: false, engine: null, status: { phase: "idle" }, retry: () => {}, setMode: () => {} }),
}));
jest.mock("../useChatSession", () => ({
  useChatSession: () => ({ messages: [], send: () => {}, choose: () => {}, decide: () => {}, busy: false }),
}));

import ChatPanel from "../ChatPanel";

const BLOCK = '<i id="block"></i>';

it("sits after the heading and before the message field; without it nothing else changes", () => {
  const without = renderToStaticMarkup(<ChatPanel variant="column" />);
  const html = renderToStaticMarkup(<ChatPanel variant="column" belowTitle={<i id="block" />} />);
  expect(html.indexOf(BLOCK)).toBeGreaterThan(html.indexOf("</h2>"));
  expect(html.indexOf(BLOCK)).toBeLessThan(html.indexOf("<form"));
  expect(html.replace(BLOCK, "")).toBe(without);
});
