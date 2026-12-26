/**
 * The detail lines under the status line of the AI icon's tooltip. Pure: the caller passes the
 * build's release info, the developer override URL (if any) and the engine's info.
 */
import * as releaseModule from "../../../model-release.json";
import type { EngineInfo, EngineStatus } from "./engineTypes";
import { engineStatusDisplay, formatModelGigabytes, type Strings } from "./strings";

export interface ModelRelease {
  version: string;
  url: string;
  bytes: number;
}

/** Jest's commonjs emit and Vite disagree on `export default` for JSON. */
const mod = releaseModule as unknown as Partial<ModelRelease> & { default?: ModelRelease };
export const modelRelease: ModelRelease = (mod.default ?? mod) as ModelRelease;

/** One tooltip line: a label and an optional value. `ltr` marks a value of digits/Latin text. */
export interface ModelInfoLine {
  label: string;
  value: string | null;
  ltr: boolean;
}

export interface ModelTooltip {
  /** The status line (ready / loading / error). */
  status: string;
  details: ModelInfoLine[];
}

/** "1.6" from a file name like `tumbleweed-commands-v1.6-Q4_K_M.gguf`, else null. */
export function versionFromUrl(url: string): string | null {
  return /-v(\d+(?:\.\d+)*)-/.exec(url)?.[1] ?? null;
}

export function buildModelTooltip(
  status: EngineStatus,
  release: ModelRelease,
  overrideUrl: string | null | undefined,
  info: Pick<EngineInfo, "backend" | "threads"> | null | undefined,
  T: Strings,
): ModelTooltip {
  const isOverride = !!overrideUrl && overrideUrl !== release.url;
  const details: ModelInfoLine[] = [];
  const version = isOverride ? (versionFromUrl(overrideUrl) ?? T.modelVersionCustom) : release.version;
  details.push({ label: T.modelVersionLabel, value: version, ltr: version !== T.modelVersionCustom });
  if (!isOverride && release.bytes > 0) details.push({ label: T.modelSizeLabel, value: formatModelGigabytes(release.bytes).replace(" ", ""), ltr: true });
  if (status.phase === "ready" && info) {
    const gpu = info.backend === "webgpu";
    details.push({ label: T.modelRunsOnLabel, value: gpu ? T.modelRunsOnGpu : T.modelRunsOnCpu(info.threads > 1 ? info.threads : null), ltr: false });
  }
  if (status.phase !== "needsConsent") details.push({ label: T.modelStoredLocally, value: null, ltr: false });
  return { status: engineStatusDisplay(status, info?.backend, T).tooltip, details };
}

/** The tooltip as plain text, one line each (for the accessible name). */
export function tooltipText(tip: ModelTooltip): string {
  return [tip.status, ...tip.details.map((d) => (d.value ? `${d.label} ${d.value}` : d.label))].join(". ");
}
