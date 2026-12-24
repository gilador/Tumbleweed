import { UserShiftData } from "../../models";
import { useTranslation } from "react-i18next";
import { IconCheck, IconX } from "@tabler/icons-react";
import { useRecoilValue } from "recoil";
import { shiftState, getActiveRosterFromState } from "../../stores/shiftStore";
import { activeRosterConflictsSelector, teamQualificationsSelector } from "../../stores/assignmentConflictsStore";
import { candidateNote, freeFirst } from "../../service/assignmentConflicts";
import { ConflictIcon, candidateNoteColor, candidateNoteText, conflictText } from "../schedule/ConflictIcon";
import { useBackToClose } from "../../hooks/useBackToClose";

interface ReassignSheetProps {
  postIndex: number;
  hourIndex: number;
  postName: string;
  timeRange: string;
  currentUserId: string | null;
  userShiftData: UserShiftData[];
  onAssign: (userId: string | null) => void;
  onClose: () => void;
}

export function ReassignSheet({
  postIndex,
  hourIndex,
  postName,
  timeRange,
  currentUserId,
  userShiftData,
  onAssign,
  onClose,
}: ReassignSheetProps) {
  const { t } = useTranslation();
  // Mounted only while open: the phone's back button closes the sheet instead of leaving the app.
  useBackToClose(true, onClose);
  const roster =getActiveRosterFromState(useRecoilValue(shiftState));
  // This slot's own problem, spelled out (the roster row only shows the amber mark).
  const slotConflict = useRecoilValue(activeRosterConflictsSelector).slots[postIndex]?.[hourIndex] ?? null;
  const qualifications = useRecoilValue(teamQualificationsSelector);
  // People already working this shift elsewhere, or unavailable for it, come after the free ones,
  // and people without a required qualification last (still selectable: the manager may override on
  // purpose).
  const noteOf = (userId: string) => candidateNote(roster, userShiftData, userId, postIndex, hourIndex);
  const ordered = freeFirst(userShiftData, (u) => noteOf(u.user.id));
  return (
    <div className="fixed inset-0 z-50 flex items-end" onClick={onClose}>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40" />

      {/* Sheet */}
      <div
        data-testid="reassign-sheet"
        className="relative mx-auto w-full max-w-2xl bg-background rounded-t-2xl max-h-[70vh] flex flex-col animate-in slide-in-from-bottom duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle */}
        <div className="flex justify-center py-3 flex-none">
          <div className="w-10 h-1 rounded-full bg-border" />
        </div>

        {/* Header */}
        <div className="px-4 pb-3 border-b border-border flex-none">
          <p className="text-xs font-semibold text-muted-foreground mb-1 text-center">{t("updatePostAssignment")}</p>
          <h3 className="text-sm font-semibold">{postName}</h3>
          <p className="text-xs text-muted-foreground">{timeRange}</p>
          {slotConflict && (
            <p data-testid="reassign-conflict" className="mt-1 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
              <ConflictIcon conflict={slotConflict} />
              <span>{conflictText(t, slotConflict, qualifications)}</span>
            </p>
          )}
        </div>

        {/* Soldier list */}
        <div className="overflow-y-auto flex-1 px-2">
          {ordered.map((userData) => {
            const isCurrent = userData.user.id === currentUserId;
            const candidate = noteOf(userData.user.id);
            const note = candidateNoteText(t, candidate, qualifications);

            return (
              <button
                key={userData.user.id}
                onClick={() => onAssign(userData.user.id)}
                className={`flex items-center justify-between w-full px-4 min-h-[52px] rounded-lg my-0.5 ${
                  isCurrent ? "bg-primary/10" : "hover:bg-accent"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`text-sm truncate ${isCurrent ? "font-semibold" : ""}`}>
                    {userData.user.name}
                  </span>
                  {note && (
                    <span data-testid="candidate-note" className={`${candidate?.kind === "unqualified" ? "min-w-0 truncate" : "flex-none"} text-xs ${candidateNoteColor(candidate)}`}>
                      {note}
                    </span>
                  )}
                </div>
                {isCurrent && <IconCheck size={16} className="text-primary" />}
              </button>
            );
          })}
        </div>

        {/* Unassign action */}
        <div className="px-4 py-3 border-t border-border flex-none">
          <button
            onClick={() => onAssign(null)}
            className="flex items-center justify-center gap-2 w-full min-h-[44px] rounded-control border border-border text-sm hover:bg-accent"
          >
            <IconX size={16} className="text-muted-foreground" />
            {t("unassign")}
          </button>
        </div>
      </div>
    </div>
  );
}
