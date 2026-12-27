import type { Smoothness } from "./frames";

export interface ModelLoad {
  /** "download": the file came over the network. "storage": it was already on the device. */
  from: "download" | "storage";
  /** From the assistant's first sign of life to ready. */
  readyMs: number;
  /** Of that, after the file was on the device. */
  startMs: number;
  frames: Smoothness | null;
}

export interface Reply {
  command: string;
  /** From pressing Send until the reply is drawn. */
  sendToReplyMs: number;
  /** The model's call alone, as the app times it. */
  modelMs: number | null;
  promptTokens: number | null;
  /** Prompt tokens the model still had in memory from the sentence before. */
  cachedTokens: number | null;
  outputTokens: number | null;
  answer: string;
}

export interface Solve {
  /** From pressing "Find a schedule" until the full roster is drawn. */
  clickToFilledMs: number;
  /** The time the app itself shows in its message. */
  appFigure: string | null;
}

export interface Together {
  reply: Reply;
  solve: Solve;
  /** How long the two were really running at the same time. */
  overlapMs: number;
  /** During that time only. */
  frames: Smoothness | null;
}

export interface SpeedReport {
  device: string;
  date: string;
  app: string;
  build: string;
  userAgent: string;
  screen: string;
  cores: number | null;
  memoryGb: number | null;
  webgpuInBrowser: boolean;
  schedulerOnly: boolean;
  /** How the model runs, in the app's own words, such as "wasm" or "webgpu (apple metal-3)", or that the app does not offer it here. */
  modelRunsOn: string | null;
  loads: ModelLoad[];
  idle: Smoothness | null;
  solves: Solve[];
  solveFrames: (Smoothness | null)[];
  replies: Reply[];
  replyFrames: (Smoothness | null)[];
  together: Together[];
  problems: string[];
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
const list = (values: number[]) => values.map(seconds).join(", ");
const frameText = (f: Smoothness | null) =>
  !f
    ? "not recorded"
    : f.hidden
      ? "not valid, the page was in the background"
      : `longest pause ${f.longestGapMs} ms, ${f.gapsOver50Ms} pauses over 50 ms, ${f.stalledPercent}% of the time stalled`;

/** The result as text to read, then the same report as one line of JSON to file. */
export function reportText(r: SpeedReport): string {
  const missing = "not measured";
  const lines = [
    `Tumbleweed speed check: ${r.device || "device not named"}`,
    `${r.date}, app ${r.app}, build ${r.build}`,
    r.userAgent,
    `Screen ${r.screen}, ${r.cores ?? "?"} cores, WebGPU in the browser: ${r.webgpuInBrowser ? "yes" : "no"}`,
    `Model runs on: ${r.modelRunsOn ?? missing}`,
    "",
    ...(r.loads.length
      ? r.loads.map((l) => `Model load from ${l.from}: ${seconds(l.readyMs)} (${seconds(l.startMs)} of it to start), ${frameText(l.frames)}`)
      : [`Model load: ${missing}`]),
    `Idle: ${r.idle ? `${frameText(r.idle)}, a frame every ${r.idle.typicalGapMs} ms` : missing}`,
    `Full week, click to filled: ${r.solves.length ? list(r.solves.map((s) => s.clickToFilledMs)) : missing}`,
    ...r.solveFrames.map((f, i) => `  solve ${i + 1}: ${frameText(f)}`),
    `Reply, send to answer: ${r.replies.length ? list(r.replies.map((x) => x.sendToReplyMs)) : missing}`,
    ...r.replyFrames.map((f, i) => `  reply ${i + 1}: ${frameText(f)}`),
    ...(r.together.length ? [] : [`Both together: ${missing}`]),
    ...r.together.map(
      (t, i) =>
        `Both together ${i + 1}: week ${seconds(t.solve.clickToFilledMs)}, reply ${seconds(t.reply.sendToReplyMs)}, both running for ${seconds(t.overlapMs)}, in that time ${frameText(t.frames)}`
    ),
    ...r.problems.map((p) => `Problem: ${p}`),
  ];
  return `${lines.join("\n")}\n\n${JSON.stringify(r)}`;
}
