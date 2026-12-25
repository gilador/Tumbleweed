import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilState, useRecoilValue } from "recoil";
import type { PostRequirement, Qualification, RequirementLevel } from "../models";
import { trackEvent } from "../lib/analytics";
import { demoLimitReached, trackDemoAction } from "../lib/demoActions";
import { shiftState, type PersistedShiftData } from "../stores/shiftStore";
import { teamQualificationsSelector } from "../stores/assignmentConflictsStore";
import {
  addQualification,
  qualificationNameError,
  removeQualification,
  renameQualification,
  setPeopleQualification,
  setPostRequirement,
  type QualificationNameError,
} from "../service/qualifications";

/** Where one qualification is used. Posts are counted in every roster, each roster's post on its own. */
export interface QualificationUsage {
  people: number;
  requiredBy: number;
  preferredBy: number;
}

/** No id and no error: the name is fine, but the demo holds no more. */
export type AddQualificationResult = { id: string; error: null } | { id: null; error: QualificationNameError | null };

export function qualificationUsage(
  state: Pick<PersistedShiftData, "userShiftData" | "rosters">,
  id: string
): QualificationUsage {
  const levels = state.rosters.flatMap((r) =>
    (r.posts ?? []).flatMap((p) => (p.requirements ?? []).filter((q) => q.qualificationId === id).map((q) => q.level))
  );
  return {
    people: (state.userShiftData ?? []).filter((u) => u.user.qualificationIds?.includes(id)).length,
    requiredBy: levels.filter((l) => l === "required").length,
    preferredBy: levels.filter((l) => l === "preferred").length,
  };
}

/** `ids` in the order of the team's list; ids the list does not know come last. */
function inListOrder(ids: string[], list: Qualification[]): string[] {
  const known = list.filter((q) => ids.includes(q.id)).map((q) => q.id);
  return [...known, ...ids.filter((id) => !known.includes(id))];
}

/**
 * Names only, for showing qualifications. Reads just the team's list, so a memoised row that uses it
 * does not re-render on every change of the roster (useQualifications does).
 *
 * - `list`: the team's qualifications, in their own order
 * - `nameOf(id)`: the name, or the "unknown qualification" text
 * - `isKnown(id)`: false for an id the list does not have (it can still be syncing)
 * - `inOrder(ids)`: ids in the list's order (stored ids are sorted by id, which means nothing to a reader)
 * - `orderRequirements(requirements)`: required first, then preferred, each in the list's order
 */
export function useQualificationNames() {
  const { t } = useTranslation();
  const list = useRecoilValue(teamQualificationsSelector);
  return useMemo(() => {
    const names = new Map(list.map((q) => [q.id, q.name]));
    return {
      list,
      nameOf: (id: string) => names.get(id) ?? t("unknownQualification"),
      isKnown: (id: string) => names.has(id),
      inOrder: (ids: string[]) => inListOrder(ids, list),
      orderRequirements: (requirements: PostRequirement[]): PostRequirement[] => {
        const ordered = inListOrder(requirements.map((r) => r.qualificationId), list).map(
          (id) => requirements.find((r) => r.qualificationId === id)!
        );
        return [...ordered.filter((r) => r.level === "required"), ...ordered.filter((r) => r.level === "preferred")];
      },
    };
  }, [list, t]);
}

/**
 * The one way screens read and change qualifications: everything of useQualificationNames, plus
 *
 * - `heldBy(userIds)`: what these people hold, in the list's order, with how many of them hold it
 * - `usageOf(id)`: how many people hold it, and how many posts of all rosters require / prefer it
 * - `add(name)`: `{ id }` of the new qualification, or `{ error }`
 * - `rename(id, name)`: the name error, or null when done
 * - `remove(id)`: from the list, from everyone and from every roster's posts
 * - `setPeople(userIds, id, on)` / `setRequirement(rosterId, postId, id, level | null)`
 *
 * No action marks the schedule as "not optimal": that is derived from the state
 * (service/optimizationSignature covers requirements and the qualifications they use).
 */
export function useQualifications() {
  const names = useQualificationNames();
  const [state, setState] = useRecoilState(shiftState);

  const add = useCallback(
    (name: string): AddQualificationResult => {
      let result: AddQualificationResult = { id: null, error: "empty" };
      let totalAfter = 0;
      // Recoil runs the updater at once, so the outcome is known when setState returns.
      setState((prev) => {
        const next = addQualification(prev, name);
        if (next.id !== null && demoLimitReached("qualifications", prev.qualifications?.length ?? 0)) {
          result = { id: null, error: null };
          return prev;
        }
        result =
          next.id !== null
            ? { id: next.id, error: null }
            : { id: null, error: qualificationNameError(prev, name) ?? "empty" };
        totalAfter = next.state.qualifications?.length ?? 0;
        return next.state;
      });
      if (result.id !== null) {
        trackEvent("qualification-add", { totalAfter });
        trackDemoAction("add-qualification");
      }
      return result;
    },
    [setState]
  );

  const rename = useCallback(
    (id: string, name: string): QualificationNameError | null => {
      let error: QualificationNameError | null = null;
      let changed = false;
      setState((prev) => {
        error = qualificationNameError(prev, name, id);
        const next = renameQualification(prev, id, name);
        changed = next !== prev;
        return next;
      });
      if (changed) trackEvent("qualification-rename", {});
      return error;
    },
    [setState]
  );

  const remove = useCallback(
    (id: string) => {
      let changed = false;
      let peopleCount = 0;
      let postCount = 0;
      setState((prev) => {
        const next = removeQualification(prev, id);
        const usage = qualificationUsage(prev, id);
        changed = next !== prev;
        peopleCount = usage.people;
        postCount = usage.requiredBy + usage.preferredBy;
        return next;
      });
      if (changed) trackEvent("qualification-delete", { peopleCount, postCount });
    },
    [setState]
  );

  const setPeople = useCallback(
    (userIds: string[], id: string, on: boolean) => {
      let count = 0;
      setState((prev) => {
        const next = setPeopleQualification(prev, userIds, id, on);
        count = Math.abs(qualificationUsage(next, id).people - qualificationUsage(prev, id).people);
        return next;
      });
      if (count > 0) trackEvent(on ? "qualification-grant" : "qualification-revoke", { count });
    },
    [setState]
  );

  const setRequirement = useCallback(
    (rosterId: string, postId: string, id: string, level: RequirementLevel | null) => {
      let changed = false;
      setState((prev) => {
        const next = setPostRequirement(prev, rosterId, postId, id, level);
        changed = next !== prev;
        return next;
      });
      if (changed) trackEvent("post-requirement-set", { level: level ?? "none" });
    },
    [setState]
  );

  const heldBy = (userIds: string[]): { id: string; count: number }[] => {
    const held = (state.userShiftData ?? [])
      .filter((u) => userIds.includes(u.user.id))
      .flatMap((u) => u.user.qualificationIds ?? []);
    return names
      .inOrder(Array.from(new Set(held)))
      .map((id) => ({ id, count: held.filter((h) => h === id).length }));
  };

  return {
    ...names,
    heldBy,
    usageOf: (id: string) => qualificationUsage(state, id),
    nameError: (name: string, exceptId?: string) => qualificationNameError(state, name, exceptId),
    add,
    rename,
    remove,
    setPeople,
    setRequirement,
  };
}
