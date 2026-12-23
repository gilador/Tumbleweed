/** Why a person may not be put on a post: the "required" qualifications they lack. Pure; both engines use it. */
import type { RosterState } from "../models";
import { isEligible } from "../service/qualifications";
import type { ShiftState } from "../stores/shiftStore";

/**
 * Names of the required qualifications of the post that the person does not hold; empty when they may
 * be put there. An id the team's list does not know reads as `unknown` (once). A person the state does
 * not have (the card adds them) holds none; a post it does not have (the card adds it) requires none.
 */
export function missingQualifications(state: ShiftState, roster: RosterState | undefined, userId: string, postId: string, unknown: string): string[] {
  const requirements = roster?.posts.find((p) => p.id === postId)?.requirements ?? [];
  const user = state.userShiftData.find((u) => u.user.id === userId)?.user ?? {};
  const missing = requirements.filter((r) => !isEligible(user, { requirements: [r] }));
  return [...new Set(missing.map((r) => state.qualifications?.find((q) => q.id === r.qualificationId)?.name ?? unknown))];
}
