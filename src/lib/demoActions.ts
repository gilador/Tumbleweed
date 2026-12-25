import { trackEvent, type CoreEventMap } from "./analytics";
import { DEMO_LIMITS, isDemo } from "./demoMode";

export type DemoBlocked = CoreEventMap["demo-blocked"]["what"];
type DemoAction = CoreEventMap["demo-action"]["kind"];

/** The full-app message (components/DemoFullAppDialog). `what` stays after closing, for the fade-out. */
interface DemoMessage {
  open: boolean;
  what: DemoBlocked | null;
}

let message: DemoMessage = { open: false, what: null };
const listeners = new Set<() => void>();

function setMessage(next: DemoMessage) {
  message = next;
  listeners.forEach((l) => l());
}

export function subscribeDemoMessage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getDemoMessage = (): DemoMessage => message;

/** Says that the demo does not have `what`, and invites to the full app. */
export function openDemoMessage(what: DemoBlocked): void {
  if (message.open && message.what === what) return;
  setMessage({ open: true, what });
  trackEvent("demo-blocked", { what });
}

export function closeDemoMessage(): void {
  setMessage({ ...message, open: false });
}

/** Whether the demo already holds all it can of `kind`; if so, the message opens. Always false in the real app. */
export function demoLimitReached(kind: "people" | "posts" | "qualifications" | "rosters", count: number): boolean {
  if (!isDemo || count < DEMO_LIMITS[kind]) return false;
  openDemoMessage(kind);
  return true;
}

/** The name as the demo keeps it: a longer one is clipped, and the message opens. Unchanged in the real app. */
export function limitDemoName(name: string): string {
  const characters = [...name];
  if (!isDemo || characters.length <= DEMO_LIMITS.nameLength) return name;
  openDemoMessage("name-length");
  return characters.slice(0, DEMO_LIMITS.nameLength).join("");
}

const doneActions = new Set<DemoAction>();

export function trackDemoAction(kind: DemoAction): void {
  if (!isDemo || doneActions.has(kind)) return;
  doneActions.add(kind);
  trackEvent("demo-action", { kind });
}
