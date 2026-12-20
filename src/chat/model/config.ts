/**
 * Build-time settings of the free-text engine. Every use of `import.meta` in the chat module lives
 * here, so Jest suites that do not import this file are unaffected.
 */
import release from "../../../model-release.json";
import { resolveFreeTextModelUrl } from "./freeTextModelUrl";

/**
 * Where the model file (GGUF) is served from, or null when nothing is configured.
 * The build reads `model-release.json`. `VITE_FREE_TEXT_MODEL_URL` is a developer override only:
 * a non-empty value wins. A local file, dev only:
 * `VITE_FREE_TEXT_MODEL_URL=/tumbleweed/__model/tumbleweed-commands-v1.6-Q4_K_M.gguf`
 */
export function freeTextModelUrl(): string | null {
  const url = import.meta.env.VITE_FREE_TEXT_MODEL_URL as string | undefined;
  return resolveFreeTextModelUrl(url, release.url);
}

/** True in the Vite dev server (enables the `window.__freeText` console hook). */
export function isDevBuild(): boolean {
  return import.meta.env.DEV === true;
}
