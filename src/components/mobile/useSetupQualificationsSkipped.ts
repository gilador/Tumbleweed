import { useCallback, useState } from "react";

export const SETUP_QUALIFICATIONS_SKIPPED_KEY = "tw-setup-qualifications-skipped";

export function readSetupQualificationsSkipped(): boolean {
  try {
    return localStorage.getItem(SETUP_QUALIFICATIONS_SKIPPED_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeSetupQualificationsSkipped(): void {
  try {
    localStorage.setItem(SETUP_QUALIFICATIONS_SKIPPED_KEY, "1");
  } catch {
    // storage unavailable: the flag lives in React state only
  }
}

/** Whether "Skip" was pressed on the optional qualifications step of the setup card, on this device. */
export function useSetupQualificationsSkipped(): [boolean, () => void] {
  const [skipped, setSkipped] = useState<boolean>(readSetupQualificationsSkipped);
  const markSkipped = useCallback(() => {
    writeSetupQualificationsSkipped();
    setSkipped(true);
  }, []);
  return [skipped, markSkipped];
}
