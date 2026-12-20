import type { EngineStatus } from "../model/engineTypes";
import { buildModelTooltip, tooltipText, versionFromUrl, type ModelRelease } from "../model/modelInfoLines";
import { en, he } from "../model/strings";

const release: ModelRelease = { version: "1.6", url: "https://h/x/tumbleweed-commands-v1.6-Q4_K_M.gguf", bytes: 1107408128 };
const ready: EngineStatus = { phase: "ready" };
const lines = (tip: ReturnType<typeof buildModelTooltip>) => tip.details.map((d) => (d.value ? `${d.label} ${d.value}` : d.label));

describe("buildModelTooltip", () => {
  it("ready on GPU", () => {
    const tip = buildModelTooltip(ready, release, null, { backend: "webgpu", threads: 1 }, en);
    expect(tip.status).toBe(en.readyGpu);
    expect(lines(tip)).toEqual(["Model version: 1.6", "Size: 1.1GB", "Runs on: GPU", "Stored on this device; nothing is sent out"]);
  });
  it("ready on processor (Hebrew)", () => {
    const tip = buildModelTooltip(ready, release, undefined, { backend: "wasm", threads: 4 }, he);
    expect(tip.status).toBe(he.readyCpu);
    expect(lines(tip)).toEqual(["גרסת מודל: 1.6", "גודל: 1.1GB", "רץ על: מעבד (4 ליבות)", "שמור במכשיר, לא נשלח החוצה"]);
  });
  it("loading omits where it runs", () => {
    const tip = buildModelTooltip({ phase: "starting" }, release, null, null, he);
    expect(lines(tip)).toEqual(["גרסת מודל: 1.6", "גודל: 1.1GB", "שמור במכשיר, לא נשלח החוצה"]);
  });
  it("error keeps the status line", () => {
    const tip = buildModelTooltip({ phase: "error", message: "boom" }, release, null, null, en);
    expect(tip.status).toBe(en.loadFailed("boom"));
    expect(lines(tip)).not.toContain(expect.stringContaining("Runs on"));
  });
  it("override equal to the release url is the release", () => {
    expect(lines(buildModelTooltip(ready, release, release.url, { backend: "wasm", threads: 2 }, en))[1]).toBe("Size: 1.1GB");
  });
  it("override with a version in the name shows it and no size", () => {
    const tip = buildModelTooltip(ready, release, "/tumbleweed/__model/tumbleweed-commands-v1.7-Q4_K_M.gguf", { backend: "webgpu", threads: 1 }, en);
    expect(lines(tip)).toEqual(["Model version: 1.7", "Runs on: GPU", "Stored on this device; nothing is sent out"]);
  });
  it("override without a version says custom", () => {
    const tip = buildModelTooltip({ phase: "starting" }, release, "/m/model.gguf", null, he);
    expect(lines(tip)).toEqual(["גרסת מודל: מותאם", "שמור במכשיר, לא נשלח החוצה"]);
  });
  it("parses versions", () => {
    expect(versionFromUrl("a-v2-b")).toBe("2");
    expect(versionFromUrl("model.gguf")).toBeNull();
  });
  it("plain text joins all lines", () => {
    expect(tooltipText(buildModelTooltip(ready, release, null, { backend: "webgpu", threads: 1 }, en))).toContain("Model version: 1.6. Size: 1.1GB");
  });
  it("new strings have the same keys in both languages", () => {
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });
});
