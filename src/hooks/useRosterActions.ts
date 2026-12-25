import { useTranslation } from "react-i18next";
import { useRecoilState } from "recoil";
import { shiftState, getActiveRosterFromState } from "../stores/shiftStore";
import { MAX_ROSTERS } from "../models";
import { demoLimitReached, limitDemoName } from "../lib/demoActions";
import {
  addRosterState,
  removeRosterState,
  renameRosterState,
  seedRosterFrom,
  switchRosterState,
} from "../service/rosterTransitions";

/**
 * The roster operations shared by the roster dropdown (`RosterSwitcher`) and the desktop roster
 * tabs (`RosterTabs`), so the two can never drift. State updates only: each component keeps its
 * own UI state (open menus, inline rename).
 */
export function useRosterActions() {
  const { t } = useTranslation();
  const [state, setState] = useRecoilState(shiftState);
  const activeRoster = getActiveRosterFromState(state);

  const switchRoster = (rosterId: string) => {
    if (rosterId === state.activeRosterId) return;
    setState((prev) => switchRosterState(prev, rosterId));
  };

  /** Adds a roster copying the active roster's structure; returns its id (null at the cap). Does not switch to it. */
  const addRoster = (): string | null => {
    if (state.rosters.length >= MAX_ROSTERS || demoLimitReached("rosters", state.rosters.length)) return null;
    const seededRoster = seedRosterFrom(activeRoster, `${t("roster")} ${state.rosters.length + 1}`);
    setState((prev) => addRosterState(prev, seededRoster));
    return seededRoster.id;
  };

  const removeRoster = (rosterId: string) => {
    if (state.rosters.length <= 1) return; // Can't remove the last roster
    setState((prev) => removeRosterState(prev, rosterId));
  };

  const renameRoster = (rosterId: string, typedName: string) => {
    const newName = limitDemoName(typedName);
    setState((prev) => renameRosterState(prev, rosterId, newName));
  };

  return { state, activeRoster, switchRoster, addRoster, removeRoster, renameRoster };
}
