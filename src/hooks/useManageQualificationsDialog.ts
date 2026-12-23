import { useCallback, useMemo } from "react";
import { atom, useRecoilValue, useSetRecoilState } from "recoil";
import { readQualificationsPaneOpen, writeQualificationsPaneOpen } from "../components/layout/qualificationsPane";
import { trackEvent, type CoreEventMap } from "../lib/analytics";

type ManageQualificationsSource = CoreEventMap["qualifications-manage-open"]["source"];

export const manageQualificationsOpenState = atom<boolean>({
  key: "manageQualificationsOpen",
  default: false,
});

/** The user's choice for the pane on the main screen: open or collapsed. Also stored. */
export const qualificationsPaneOpenState = atom<boolean>({
  key: "qualificationsPaneOpen",
  default: readQualificationsPaneOpen(),
});

/** The pane is on screen with room to be open. Kept by QualificationsPane; false in every other layout. */
export const qualificationsPaneReadyState = atom<boolean>({
  key: "qualificationsPaneReady",
  default: false,
});

/** Goes up by one each time the pane is asked to show its list and take the focus. */
export const qualificationsPaneFocusState = atom<number>({
  key: "qualificationsPaneFocus",
  default: 0,
});

/**
 * Shows the team's qualifications from anywhere: in the pane on the main screen when it can be open
 * there (QualificationsPane), otherwise in the "manage qualifications" dialog, which
 * ManageQualificationsDialogHost (mounted in App.tsx for desktop and phone) shows. A popover sits above
 * dialogs (z-[1000] over z-50), so close it when opening: QualificationPicker and RequirementsEditor
 * call their `onClose` for that.
 */
export function useManageQualificationsDialog(): { open: (source: ManageQualificationsSource) => void } {
  const setDialogOpen = useSetRecoilState(manageQualificationsOpenState);
  const setPaneOpen = useSetRecoilState(qualificationsPaneOpenState);
  const askForFocus = useSetRecoilState(qualificationsPaneFocusState);
  const paneReady = useRecoilValue(qualificationsPaneReadyState);
  const open = useCallback(
    (source: ManageQualificationsSource) => {
      if (paneReady) {
        setPaneOpen(true);
        writeQualificationsPaneOpen(true);
        askForFocus((n) => n + 1);
      } else {
        setDialogOpen(true);
      }
      trackEvent("qualifications-manage-open", { source });
    },
    [paneReady, setPaneOpen, askForFocus, setDialogOpen]
  );
  return useMemo(() => ({ open }), [open]);
}
