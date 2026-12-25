import { atom, useRecoilState, useRecoilValue } from "recoil";

export type MultiSelectKind = "staff" | "posts";

export interface MultiSelectState {
  ids: Set<string>;
  kind: MultiSelectKind;
}

// Ephemeral atoms — never persisted to localStorage. Set is not JSON-serialisable;
// resetting selection on reload matches the prior local-useState behavior.
export const multiSelectState = atom<MultiSelectState | null>({
  key: "multiSelectState",
  default: null,
});

export const selectedStaffIdState = atom<string | null>({
  key: "selectedStaffIdState",
  default: null,
});

// Current layouts (short + desktop): the staff "check mode" — checkboxes on every row and the footer
// selection line. Entered only from the staff row menu's Select; every write that leaves no staff
// set (exit, last uncheck, switching to posts) turns it off. Outside it, the staff set in
// `multiSelectState` is the plain view selection. The legacy layout and the phone ignore it.
export const staffCheckModeState = atom<boolean>({
  key: "staffCheckModeState",
  default: false,
});

// Current layouts (desktop staff box): the staff search query. Page-session only, never persisted;
// the header's search row writes it and ShiftManager filters the displayed staff by it.
export const staffSearchState = atom<string>({
  key: "staffSearchState",
  default: "",
});

// A person who was just added, by hand or by the assistant: the staff list scrolls to them, marks
// their row and clears this (hooks/useStaffReveal). On the phone it waits until the Staff tab opens.
export const revealStaffIdState = atom<string | null>({
  key: "revealStaffIdState",
  default: null,
});

// --- Pure helpers (testable without Recoil) ---

export function inMultiPure(
  state: MultiSelectState | null,
  kind?: MultiSelectKind
): boolean {
  if (state === null) return false;
  return kind === undefined || state.kind === kind;
}

export function isMultiCheckedPure(
  state: MultiSelectState | null,
  id: string,
  kind?: MultiSelectKind
): boolean {
  if (state === null) return false;
  if (kind !== undefined && state.kind !== kind) return false;
  return state.ids.has(id);
}

export function toggleInMultiPure(
  state: MultiSelectState | null,
  id: string
): MultiSelectState | null {
  if (state === null) return null;
  const next = new Set(state.ids);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  if (next.size === 0) return null;
  return { ...state, ids: next };
}

export function enterMultiPure(
  ids: string[],
  kind: MultiSelectKind
): MultiSelectState {
  return { ids: new Set(ids), kind };
}

// Decides what should happen when a staff row (or its inline checkbox) is
// clicked. Returns the action the caller must perform, leaving side-effects
// to the component layer. `intent` distinguishes the whole-row click (which
// also moves the viewing-selection) from the small checkbox click (which is
// multi-select-only on the check side).
//
// The "uncheck + clear viewing-selection if same id" path prevents a zombie
// state where a row is unchecked but still ringed because it was the
// selectedUserId at the moment of the uncheck.
export type StaffRowToggleIntent = "row" | "checkbox";

export interface StaffRowToggleAction {
  toggle: "check" | "uncheck";
  selection:
    | { update: true; to: string | null }
    | { update: false };
}

export function staffRowToggleAction(
  userId: string,
  isChecked: boolean,
  selectedUserId: string | null,
  intent: StaffRowToggleIntent
): StaffRowToggleAction {
  if (isChecked) {
    return {
      toggle: "uncheck",
      selection:
        selectedUserId === userId
          ? { update: true, to: null }
          : { update: false },
    };
  }
  return {
    toggle: "check",
    selection:
      intent === "row"
        ? { update: true, to: userId }
        : { update: false },
  };
}

// Cancelling a multi-select bar must always exit multi-select. When the bar's
// kind is "staff", it must ALSO clear the viewing-selection so the availability
// panel returns to its default empty state — see CEO directive (round 5):
// no zombie staff/availability rendering after Cancel. Pure helper so the
// behavior is unit-testable without a DOM.
export interface CancelMultiSelectAction {
  exit: true;
  clearStaffSelection: boolean;
}

export function cancelMultiSelectAction(
  kind: MultiSelectKind
): CancelMultiSelectAction {
  return { exit: true, clearStaffSelection: kind === "staff" };
}

// --- Staff view selection (current layouts, no checkboxes) ---

/** Ctrl/Cmd held (`toggle`), Shift held (`range`). */
export interface StaffClickModifiers {
  toggle: boolean;
  range: boolean;
}

export interface StaffViewSelection {
  ids: string[];
  /** The last plain / Ctrl-clicked person: where the next Shift-click range starts. */
  anchor: string | null;
}

/**
 * A click on a staff row in the view selection. Plain: select only that person; on the only
 * selected person, deselect. Ctrl/Cmd: add or remove. Shift: the range from the anchor to the
 * clicked person (in `orderedIds` order), replacing the selection, or added to it with Ctrl/Cmd.
 * Without a usable anchor, Shift ranges from the clicked person itself.
 */
export function staffViewClickPure(
  selected: string[],
  clickedId: string,
  orderedIds: string[],
  anchor: string | null,
  mods: StaffClickModifiers
): StaffViewSelection {
  if (mods.range) {
    const start = anchor !== null && orderedIds.includes(anchor) ? anchor : clickedId;
    const from = orderedIds.indexOf(start);
    const to = orderedIds.indexOf(clickedId);
    const range =
      from === -1 || to === -1
        ? [clickedId]
        : orderedIds.slice(Math.min(from, to), Math.max(from, to) + 1);
    const ids = mods.toggle
      ? [...selected, ...range.filter((id) => !selected.includes(id))]
      : range;
    return { ids, anchor: start };
  }
  if (mods.toggle) {
    const ids = selected.includes(clickedId)
      ? selected.filter((id) => id !== clickedId)
      : [...selected, clickedId];
    return { ids, anchor: clickedId };
  }
  if (selected.length === 1 && selected[0] === clickedId) {
    return { ids: [], anchor: clickedId };
  }
  return { ids: [clickedId], anchor: clickedId };
}

// --- Hook wrapper (call from components) ---

export function useMultiSelect() {
  const [multi, setMulti] = useRecoilState(multiSelectState);
  const [selectedStaffId, setSelectedStaffId] = useRecoilState(selectedStaffIdState);
  const [staffCheckMode, setStaffCheckMode] = useRecoilState(staffCheckModeState);

  const inMulti = (kind?: MultiSelectKind) => inMultiPure(multi, kind);

  const isMultiChecked = (id: string, kind?: MultiSelectKind) =>
    isMultiCheckedPure(multi, id, kind);

  const enterMulti = (ids: string[], kind: MultiSelectKind) => {
    setMulti(enterMultiPure(ids, kind));
    if (kind === "staff") setSelectedStaffId(null);
    else setStaffCheckMode(false);
  };

  const exitMulti = () => {
    setMulti(null);
    setStaffCheckMode(false);
  };

  const toggleInMulti = (id: string) => {
    setMulti((prev) => toggleInMultiPure(prev, id));
    if (toggleInMultiPure(multi, id) === null) setStaffCheckMode(false);
  };

  // Current layouts: the staff row menu's Select — check mode, starting with that person checked.
  const enterStaffCheckMode = (userId: string) => {
    setMulti(enterMultiPure([userId], "staff"));
    setSelectedStaffId(null);
    setStaffCheckMode(true);
  };

  // Row-click handlers encode the upgrade-to-multi rule from the spec.
  // Plain click and cmd-click both route through here.
  const handleStaffRowClick = (userId: string) => {
    if (multi !== null && multi.kind === "posts") {
      // Switching kind mid-flight: exit posts cleanly, start staff single.
      setMulti(null);
      setSelectedStaffId(userId);
      return;
    }
    if (multi !== null && multi.kind === "staff") {
      const next = toggleInMultiPure(multi, userId);
      setMulti(next);
      if (next === null) setStaffCheckMode(false);
      setSelectedStaffId(userId);
      return;
    }
    if (selectedStaffId === null) {
      setSelectedStaffId(userId);
      return;
    }
    if (selectedStaffId === userId) {
      setSelectedStaffId(null);
      return;
    }
    // Different single → upgrade to multi.
    setMulti(enterMultiPure([selectedStaffId, userId], "staff"));
    setSelectedStaffId(null);
  };

  const handlePostRowClick = (postId: string) => {
    if (multi !== null && multi.kind === "staff") {
      setMulti(enterMultiPure([postId], "posts"));
      setSelectedStaffId(null);
      setStaffCheckMode(false);
      return;
    }
    if (multi !== null && multi.kind === "posts") {
      setMulti(toggleInMultiPure(multi, postId));
      return;
    }
    setMulti(enterMultiPure([postId], "posts"));
  };

  return {
    multiSelected: multi?.ids ?? null,
    multiSelectKind: multi?.kind ?? null,
    selectedStaffId,
    setSelectedStaffId,
    staffCheckMode,
    enterStaffCheckMode,
    inMulti,
    isMultiChecked,
    enterMulti,
    exitMulti,
    toggleInMulti,
    handleStaffRowClick,
    handlePostRowClick,
  };
}

// Read-only variant for components that only need to inspect state (no setters).
export function useMultiSelectValue() {
  const multi = useRecoilValue(multiSelectState);
  return {
    multiSelected: multi?.ids ?? null,
    multiSelectKind: multi?.kind ?? null,
    inMulti: (kind?: MultiSelectKind) => inMultiPure(multi, kind),
    isMultiChecked: (id: string, kind?: MultiSelectKind) =>
      isMultiCheckedPure(multi, id, kind),
  };
}
