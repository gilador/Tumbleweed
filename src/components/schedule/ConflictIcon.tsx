import { IconAlertTriangle } from "@tabler/icons-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { CandidateNote, SlotConflict } from "../../service/assignmentConflicts";

/** The explanation of a slot's conflict, one line per problem joined by " · ". */
export function conflictText(t: TFunction, conflict: SlotConflict): string {
  const parts: string[] = [];
  if (conflict.otherPosts.length > 0) {
    parts.push(t("conflictAlsoAt", { post: conflict.otherPosts.join(", ") }));
  }
  if (conflict.unavailable) parts.push(t("conflictUnavailable"));
  return parts.join(" · ");
}

/** The short note on a person in a picker: already at another position, or unavailable. */
export function candidateNoteText(t: TFunction, note: CandidateNote): string {
  if (!note) return "";
  return note.kind === "elsewhere"
    ? t("candidateAlreadyAt", { post: note.postName })
    : t("candidateUnavailable");
}

/**
 * The amber warning next to a conflicted name. Always visible (not hover-only); the label and the
 * tooltip say which problem it is. `flex-none`, and no taller than the name line, so it never
 * changes the row's height.
 */
export function ConflictIcon({
  conflict,
  size = 14,
  className = "",
}: {
  conflict: SlotConflict;
  size?: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const text = conflictText(t, conflict);
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      data-testid="conflict-icon"
      className={`inline-flex flex-none items-center text-amber-600 dark:text-amber-400 ${className}`}
    >
      <IconAlertTriangle size={size} aria-hidden="true" />
    </span>
  );
}
