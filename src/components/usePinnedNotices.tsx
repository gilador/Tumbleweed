import { useContext, type ReactNode } from "react";
import { useAppUpdateNotice } from "./AppUpdateNotice";
import { DriveNoticeContext } from "./DriveConnect";

/** What stays at the bottom until it is answered, for the toast stack's `pinned`. Null when there is nothing. */
export function usePinnedNotices(): ReactNode {
  const updateNotice = useAppUpdateNotice();
  const { notice: driveNotice } = useContext(DriveNoticeContext);
  if (!updateNotice && !driveNotice) return null;
  return (
    <>
      {driveNotice}
      {updateNotice}
    </>
  );
}
