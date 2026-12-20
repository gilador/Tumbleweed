/**
 * The text keys of the notice shown after the saved roster could not be opened (LocalLoadNotice.tsx),
 * or null when there is nothing to say yet (not failed, or the copy of the record is still being made).
 */
export function localLoadNoticeKeys(loadState: string, backup: string): { titleKey: string; descKey: string } | null {
  if (loadState !== "failed" || backup === "none") return null;
  return {
    titleKey: "localLoadFailedTitle",
    descKey: backup === "failed" ? "localLoadFailedNotKeptDesc" : "localLoadFailedKeptDesc",
  };
}
