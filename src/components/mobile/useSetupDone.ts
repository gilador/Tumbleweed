import { useCallback, useState } from "react";

export const SETUP_DONE_KEY = "tw-setup-done";

export function readSetupDone(): boolean {
  try {
    return localStorage.getItem(SETUP_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeSetupDone(): void {
  try {
    localStorage.setItem(SETUP_DONE_KEY, "1");
  } catch {
    // storage unavailable: the flag lives in React state for this session only
  }
}

/** Whether the first-time setup (posts, staff, first roster) was ever completed on this device. */
export function useSetupDone(): [boolean, () => void] {
  const [done, setDone] = useState<boolean>(readSetupDone);
  const markDone = useCallback(() => {
    writeSetupDone();
    setDone(true);
  }, []);
  return [done, markDone];
}
