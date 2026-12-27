import React from "react";
import ReactDOM from "react-dom/client";
import "../lib/i18n";
import App from "../App";
import "../index.css";
import { LOCAL_STORAGE_KEY, serializeShiftStateForStorage } from "../lib/localStorageUtils";
import { appReady, askAlone, askWhileSolving, loadModel, modelRunsOn, rest, solveAlone } from "./drive";
import type { SpeedReport } from "./report";
import { speedCheckWeek } from "./week";

const COMMANDS = [
  "put emma on kitchen on monday morning",
  "who is on the bar on sunday evening",
  "liam can't work on friday",
  "add yoni",
  "remove olivia from the team",
];
const TOGETHER = ["put noah on bar on tuesday morning", "ava can't work on sunday", "put ben on floor on thursday night"];
const SOLVES = 3;

/** The app checks a new model file and then removes older ones, in the background: waits until one is left, so that work is not measured. */
async function oldModelsRemoved(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    let files = 0;
    try {
      // wllama's own folder; the async iterator is missing from this TypeScript version's DOM types
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("cache");
      const handles = (folder as unknown as { values(): AsyncIterable<FileSystemHandle> }).values();
      for await (const handle of handles) {
        if (handle.kind === "file" && (await (handle as FileSystemFileHandle).getFile()).size > 100_000_000) files++;
      }
    } catch {
      return;
    }
    if (files <= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

export interface Progress {
  /** Shown to the user, and named in the report when the browser closes the page meanwhile. */
  step(name: string): void;
  save(): void;
  /** Loads the page again and goes on from there. Never resolves. */
  reload(): Promise<never>;
}

/** Fills `report`; what fails is noted there, and the rest still runs. */
export async function runSpeedCheck(report: SpeedReport, { step, save, reload }: Progress): Promise<void> {
  const attempt = async (name: string, work: () => Promise<void>): Promise<boolean> => {
    step(name);
    try {
      await work();
      return true;
    } catch (e) {
      report.problems.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      save();
    }
  };

  step("Opening the app");
  localStorage.setItem(LOCAL_STORAGE_KEY, serializeShiftStateForStorage(speedCheckWeek()));
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
  await appReady();

  let modelReady = false;
  if (!report.schedulerOnly) {
    const again = report.loads.length > 0;
    modelReady = await attempt(again ? "Loading the assistant from this device" : "Loading the assistant (about 1.1 GB the first time)", async () => {
      const load = await loadModel();
      if (load) report.loads.push(load);
      report.modelRunsOn = load ? modelRunsOn() : "not offered on this device";
    });
    modelReady &&= report.loads.length > 0;
    if (modelReady && !again && report.loads[0].from === "download") await reload();
    if (modelReady) {
      step("Tidying up older model files");
      await oldModelsRemoved();
    }
  }

  await attempt("Watching the idle page", async () => {
    await rest(2000); // the app is still finishing its start
    report.idle = await rest(3000);
  });
  for (let i = 1; i <= SOLVES; i++) {
    await attempt(`Filling the week, ${i} of ${SOLVES}`, async () => {
      const [solve, frames] = await solveAlone();
      report.solves.push(solve);
      report.solveFrames.push(frames);
    });
  }
  if (!modelReady) return;
  for (const [i, command] of COMMANDS.entries()) {
    const answered = await attempt(`Asking the assistant, ${i + 1} of ${COMMANDS.length}`, async () => {
      const [reply, frames] = await askAlone(command);
      report.replies.push(reply);
      report.replyFrames.push(frames);
    });
    // it is still reading, or gone: nothing after this would be measured on its own
    if (!answered) return;
  }
  for (const [i, command] of TOGETHER.entries()) {
    const done = await attempt(`Both at the same time, ${i + 1} of ${TOGETHER.length}`, async () => {
      report.together.push(await askWhileSolving(command));
    });
    if (!done) return;
  }
}
