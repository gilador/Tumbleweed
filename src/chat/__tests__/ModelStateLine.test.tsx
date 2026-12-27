import { renderToStaticMarkup } from "react-dom/server";
import type { EngineStatus } from "../model/engineTypes";
import { en, engineStatusDisplay, he } from "../model/strings";

jest.mock("../../lib/analytics", () => ({ trackEvent: jest.fn() }));
jest.mock("../model/useFreeTextMode", () => ({}));
jest.mock("../useChatSession", () => ({}));

import { ModelStateLine } from "../ChatPanel";

const line = (status: EngineStatus, T: typeof en) => renderToStaticMarkup(<ModelStateLine status={status} loadingText={null} T={T} />);

it.each([
  ["ready", { phase: "ready" }, "Ready", "מוכן"],
  ["unloaded", { phase: "asleep" }, "Idle", "במצב שינה"],
  ["loading again", { phase: "starting", waking: true }, "Waking up…", "מתעורר…"],
] satisfies [string, EngineStatus, string, string][])("says the model is %s, in both languages", (_name, status, english, hebrew) => {
  expect(line(status, en)).toContain(`${english}</button>`);
  expect(line(status, he)).toContain(`${hebrew}</button>`);
});

it.each([
  { phase: "idle" },
  { phase: "starting" },
  { phase: "needsConsent", slow: null },
  { phase: "needsDownload" },
  { phase: "crashed" },
  { phase: "unsupported" },
  { phase: "error", message: "x" },
] satisfies EngineStatus[])("says nothing in $phase", (status) => {
  expect(line(status, en)).toBe("");
});

it("the icon's tooltip explains an unloaded model", () => {
  expect(engineStatusDisplay({ phase: "asleep" }, undefined, he)).toEqual({ icon: "ready", tooltip: he.stateAsleepNote, short: null });
});
