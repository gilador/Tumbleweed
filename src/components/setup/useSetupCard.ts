import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { useManageQualificationsDialog } from "../../hooks/useManageQualificationsDialog";
import { useQualificationGap } from "../../hooks/useQualificationGap";
import { useQualificationNames } from "../../hooks/useQualifications";
import { canCoverRoster, computeOpHours, rosterDays, staffShortfall } from "../../service/shiftLevels";
import { getActiveRosterFromState, shiftState } from "../../stores/shiftStore";
import { useSetupDone } from "../mobile/useSetupDone";
import { useSetupQualificationsSkipped } from "../mobile/useSetupQualificationsSkipped";
import { focusQualificationName } from "./focusQualificationName";
import { computeSetupSteps, type SetupProgress } from "./setupSteps";

/** What the card shows. */
export interface SetupCardView {
  progress: SetupProgress;
  /** The current step's button; none on the last step ("find a schedule" is on the roster). */
  next: { label: string; onClick: () => void } | null;
  /** Only while the optional step is current. */
  onSkip: (() => void) | null;
  /** What to do or know at this step. */
  hint: string | null;
  /** Why the staff there is does not complete the staff step. */
  problem: string | null;
}

/**
 * The getting-started card on desktop. Shown by the phone's rule, and setup is marked as done by the
 * phone's rule too (MobileShell), so the card is gone for good after the first roster.
 * Null while there is nothing to show.
 */
export function useSetupCard({
  onAddPost,
  onAddStaff,
}: {
  onAddPost: () => void;
  onAddStaff: () => void;
}): SetupCardView | null {
  const { t } = useTranslation();
  const state = useRecoilValue(shiftState);
  const roster = getActiveRosterFromState(state);
  const { gapFor } = useQualificationGap();
  const hasQualifications = useQualificationNames().list.length > 0;
  const manageQualifications = useManageQualificationsDialog();
  const [setupDone, markSetupDone] = useSetupDone();
  const [qualificationsSkipped, skipQualifications] = useSetupQualificationsSkipped();

  const postCount = (roster.posts || []).length;
  const staffCount = (state.userShiftData || []).length;
  const hasAnyAssignments = (roster.assignments || []).some((post) => (post ?? []).some((userId) => userId != null));
  const days = rosterDays(roster.scheduleMode);
  const canCover = canCoverRoster(computeOpHours(roster.startTime, roster.endTime), postCount, staffCount, days);
  const setupComplete = postCount > 0 && staffCount > 0 && canCover && hasAnyAssignments;
  useEffect(() => {
    if (!setupDone && setupComplete) markSetupDone();
  }, [setupDone, setupComplete, markSetupDone]);

  // hasInitialized: before the saved data is read everything is empty, and the card would flash
  if (!state.hasInitialized || setupDone || hasAnyAssignments) return null;

  const gap = gapFor(days);
  const staffCovers = canCover && !gap;
  const progress = computeSetupSteps({ postCount, staffCount, staffCovers, hasQualifications, qualificationsSkipped });
  const { currentId } = progress;

  const missingStaff = staffShortfall(postCount, staffCount, days);
  const needsMoreStaff = postCount > 0 && staffCount > 0 && !staffCovers;
  const problem = !needsMoreStaff
    ? null
    : gap
      ? gap.text
      : missingStaff > 0
        ? t("needMoreStaff", { count: missingStaff })
        : t("noFeasibleSchedule");

  const next =
    currentId === "posts"
      ? { label: t("setupAddPosts"), onClick: onAddPost }
      : currentId === "staff"
        ? { label: t("setupAddStaff"), onClick: onAddStaff }
        : currentId === "qualifications"
          ? {
              label: t("setupAddQualifications"),
              onClick: () => {
                manageQualifications.open("setup");
                focusQualificationName();
              },
            }
          : null;

  const hint =
    currentId === "qualifications"
      ? t("setupQualificationsHint")
      : currentId === "assign"
        ? t("setupAssignHint")
        : null;

  return {
    progress,
    next,
    onSkip: currentId === "qualifications" ? skipQualifications : null,
    hint,
    problem,
  };
}
