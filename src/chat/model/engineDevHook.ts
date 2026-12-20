/**
 * Dev-only console hook: `window.__freeText = { engine, render, messages, info, log }`, so a batch
 * of items can be run from the browser console:
 *
 *   await __freeText.engine.load();
 *   const r = await __freeText.engine.parse(fixture, "put noa on the gate monday");
 *   await __freeText.engine.plan(fixture, r.forms);
 *
 * Importing this module installs the hook once (dev server only; a production build leaves
 * `window` alone). The app can hand over its own engine instead with `installFreeTextDevHook(engine)`.
 * Load it lazily, e.g. `if (isDevBuild()) void import("./model/engineDevHook")`.
 */
import { createFreeTextEngine, chatMessages } from "./engine";
import { freeTextModelUrl, isDevBuild } from "./config";
import { renderInput } from "./renderInput";
import type { FreeTextEngine } from "./engineTypes";

export interface FreeTextDevHook {
  /** null when no model address is configured */
  engine: FreeTextEngine | null;
  render: typeof renderInput;
  messages: typeof chatMessages;
  info: () => ReturnType<NonNullable<FreeTextEngine["info"]>> | null;
  /** last native llama.cpp log lines */
  log: () => string[];
}

declare global {
  interface Window {
    __freeText?: FreeTextDevHook;
  }
}

export function installFreeTextDevHook(engine?: FreeTextEngine): FreeTextDevHook | null {
  if (!isDevBuild() || typeof window === "undefined") return null;
  const url = freeTextModelUrl();
  const e = engine ?? window.__freeText?.engine ?? (url ? createFreeTextEngine({ modelUrl: url }) : null);
  const hook: FreeTextDevHook = {
    engine: e,
    render: renderInput,
    messages: chatMessages,
    info: () => e?.info?.() ?? null,
    log: () => (e as unknown as { nativeLog?: () => string[] })?.nativeLog?.() ?? [],
  };
  window.__freeText = hook;
  return hook;
}

installFreeTextDevHook();
