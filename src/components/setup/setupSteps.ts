/**
 * The getting-started card's four steps. The phone's card in `mobile/AssignmentsTab.tsx` follows the same rule.
 */
export type SetupStepId = "posts" | "staff" | "qualifications" | "assign";

export interface SetupStep {
  id: SetupStepId;
  done: boolean;
  /** Passed without doing it (the optional step only). */
  skipped: boolean;
  optional: boolean;
}

export interface SetupProgress {
  steps: SetupStep[];
  currentIndex: number;
  currentId: SetupStepId;
  /** Steps that are done or skipped. */
  passedCount: number;
}

export type SetupStepState = "done" | "skipped" | "current" | "todo";

export const isPassed = (step: SetupStep): boolean => step.done || step.skipped;

export function computeSetupSteps({
  postCount,
  staffCount,
  staffCovers,
  hasQualifications,
  qualificationsSkipped,
}: {
  postCount: number;
  staffCount: number;
  /** Enough people, and enough qualified ones, for the lightest arrangement. Counts only once there are posts. */
  staffCovers: boolean;
  hasQualifications: boolean;
  qualificationsSkipped: boolean;
}): SetupProgress {
  const postsDone = postCount > 0;
  const steps: SetupStep[] = [
    { id: "posts", done: postsDone, skipped: false, optional: false },
    { id: "staff", done: staffCount > 0 && (!postsDone || staffCovers), skipped: false, optional: false },
    { id: "qualifications", done: hasQualifications, skipped: qualificationsSkipped && !hasQualifications, optional: true },
    // never done here: the first assignment removes the card
    { id: "assign", done: false, skipped: false, optional: false },
  ];
  const currentIndex = steps.findIndex((s) => !isPassed(s));
  return { steps, currentIndex, currentId: steps[currentIndex].id, passedCount: steps.filter(isPassed).length };
}

export function setupStepState({ steps, currentIndex }: SetupProgress, index: number): SetupStepState {
  const step = steps[index];
  return step.done ? "done" : step.skipped ? "skipped" : index === currentIndex ? "current" : "todo";
}
