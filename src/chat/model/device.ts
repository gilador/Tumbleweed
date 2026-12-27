export interface DeviceNavigator {
  userAgent?: string;
  maxTouchPoints?: number;
  userAgentData?: { mobile?: boolean };
  /** Gigabytes, rounded to 2, 4, 8…; only Chrome and its relatives say. */
  deviceMemory?: number;
}

const browserNavigator = (): DeviceNavigator => (typeof navigator === "undefined" ? {} : (navigator as DeviceNavigator));

const PHONE = /Android|iPhone|iPad|iPod/i;

/** Decides the GPU: the app keeps the model off a phone's. */
export function isPhone(nav: DeviceNavigator = browserNavigator()): boolean {
  return nav.userAgentData?.mobile ?? PHONE.test(nav.userAgent ?? "");
}

/**
 * Phones and tablets, whose system pauses or closes a hidden page. A tablet that asks for desktop sites says it is
 * a Mac (iPad) or Linux (Android), and its touch screen gives it away.
 */
export function isHandheld(nav: DeviceNavigator = browserNavigator()): boolean {
  const agent = nav.userAgent ?? "";
  return isPhone(nav) || PHONE.test(agent) || (/Macintosh|X11; Linux/.test(agent) && (nav.maxTouchPoints ?? 0) > 1);
}

/** A phone or tablet that does not hold the model, which takes about 2 GB: a 4 GB one crashed (ADR 0007). A 6 GB one can report 4 too. */
export function hasLittleMemory(nav: DeviceNavigator = browserNavigator()): boolean {
  return isHandheld(nav) && (nav.deviceMemory ?? Infinity) <= 4;
}

/** Safari, and every browser on an iPhone or iPad: they end a stopped worker only after the calculation it is in. */
export function stopsWorkersLate(nav: Pick<Navigator, "vendor"> = navigator): boolean {
  return nav.vendor === "Apple Computer, Inc.";
}
