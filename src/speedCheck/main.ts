/**
 * The speed check page (docs/speed-check.md): the real app on a made-up week, pressed and timed by itself.
 * Developer tool in English, only on the dev site. Nothing of the app is loaded before the storage is set aside,
 * so everything else is a dynamic import. The consent key is only a name: its file does nothing when it loads.
 */
import { MODEL_CONSENT_KEY } from "../chat/model/modelCache";
import { blockModel, isolateStorage } from "./isolate";
import { reportText, type SpeedReport } from "./report";

const SAVED_KEY = "tumbleweed-speed-check";

interface Saved {
  report: SpeedReport;
  /** The step under way, or null when the check itself asked for the reload. */
  step: string | null;
}

const panel = document.getElementById("speed-check")!;
// the browser's own, for this tab only: it outlives the reload, and a crash
const session = window.sessionStorage;

type Tag = "h1" | "p" | "div" | "input" | "button" | "textarea";

function el<K extends Tag>(tag: K, text: string, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  return Object.assign(element, props);
}

function newReport(device: string, schedulerOnly: boolean): SpeedReport {
  const nav = navigator as Navigator & { deviceMemory?: number; gpu?: unknown };
  return {
    device,
    date: new Date().toISOString(),
    app: __APP_VERSION__,
    build: `${__BUILD_ID__}${import.meta.env.DEV ? " (development build)" : ""}`,
    userAgent: nav.userAgent,
    screen: `${window.innerWidth}x${window.innerHeight} at ${window.devicePixelRatio}`,
    cores: nav.hardwareConcurrency ?? null,
    memoryGb: nav.deviceMemory ?? null,
    webgpuInBrowser: !!nav.gpu,
    schedulerOnly,
    modelRunsOn: null,
    loads: [],
    idle: null,
    solves: [],
    solveFrames: [],
    replies: [],
    replyFrames: [],
    together: [],
    problems: [],
  };
}

function showStart(): void {
  panel.dataset.view = "start";
  const device = el("input", "", { placeholder: "For example: Dell XPS 13, Windows 11, on battery" });
  device.setAttribute("aria-label", "Which device is this");
  const full = el("button", "Start (downloads about 1.1 GB the first time)", { className: "main" });
  const scheduler = el("button", "Scheduler only, no download");
  full.addEventListener("click", () => void start(newReport(device.value.trim(), false)));
  scheduler.addEventListener("click", () => void start(newReport(device.value.trim(), true)));
  panel.replaceChildren(
    el("h1", "Tumbleweed speed check"),
    el("p", "It fills a week for 30 people and asks the assistant eight things, first one at a time, then together. Keep this page in front and do not touch it. A roster you have here is left alone, and the result stays on this device until you copy it"),
    device,
    full,
    scheduler
  );
}

function showResult(report: SpeedReport): void {
  session.removeItem(SAVED_KEY);
  panel.dataset.view = "result";
  const text = el("textarea", reportText(report), { readOnly: true });
  text.dataset.testid = "speed-check-result";
  const copy = el("button", "Copy the result", { className: "main" });
  copy.addEventListener("click", async () => {
    text.select();
    try {
      await navigator.clipboard.writeText(text.value);
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Selected, copy it by hand";
    }
  });
  const again = el("button", "Run again");
  again.addEventListener("click", () => location.reload());
  panel.replaceChildren(el("h1", "Done"), copy, text, again);
}

async function start(report: SpeedReport): Promise<void> {
  panel.dataset.view = "running";
  const status = el("div", "");
  panel.replaceChildren(status);
  let step: string | null = "Opening the app";
  const save = () => session.setItem(SAVED_KEY, JSON.stringify({ report, step } satisfies Saved));
  save();

  // a phone that goes to sleep stops the page
  await (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<unknown> } }).wakeLock?.request("screen").catch(() => undefined);

  isolateStorage({
    "tumbleweed-lang": "en",
    // the Start button names the download
    [MODEL_CONSENT_KEY]: "yes",
    "tumbleweed-drive-connect-dismissed": "true",
    "tumbleweed-storage-persist": "true",
    "tumbleweed-analytics-consent": JSON.stringify({ version: 1, visits: false, usage: false }),
  });
  if (report.schedulerOnly) blockModel();
  // the app's diagnostics panel, which drive.ts reads
  const address = new URL(location.href);
  address.searchParams.set("diag", "1");
  history.replaceState(null, "", address);

  try {
    const { runSpeedCheck } = await import("./app");
    await runSpeedCheck(report, {
      step(name) {
        step = name;
        status.textContent = `Speed check: ${name}. Keep this page in front`;
        save();
      },
      save,
      reload() {
        step = null;
        save();
        location.reload();
        return new Promise<never>(() => undefined);
      },
    });
  } catch (e) {
    report.problems.push(`${step}: ${e instanceof Error ? e.message : String(e)}`);
  }
  showResult(report);
}

const saved = JSON.parse(session.getItem(SAVED_KEY) ?? "null") as Saved | null;
if (!saved) {
  showStart();
} else if (saved.step === null) {
  void start(saved.report);
} else {
  saved.report.problems.push(`${saved.step}: the page was closed or loaded again here. If nobody did that, the browser did, most often because memory ran out`);
  showResult(saved.report);
}
