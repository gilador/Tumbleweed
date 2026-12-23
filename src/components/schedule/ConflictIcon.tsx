import { IconAlertTriangle } from "@tabler/icons-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import type { Qualification } from "../../models";
import { teamQualificationsSelector } from "../../stores/assignmentConflictsStore";
import type { CandidateNote, SlotConflict } from "../../service/assignmentConflicts";

/** The names of `ids`; ids the team's list does not know read as "unknown qualification", once. */
function qualificationNames(t: TFunction, ids: string[], qualifications: Qualification[]): string {
  const names = ids.map((id) => qualifications.find((q) => q.id === id)?.name ?? t("unknownQualification"));
  return Array.from(new Set(names)).join(", ");
}

/** The explanation of a slot's conflict, one line per problem joined by " · ". */
export function conflictText(t: TFunction, conflict: SlotConflict, qualifications: Qualification[]): string {
  const parts: string[] = [];
  if (conflict.otherPosts.length > 0) {
    parts.push(t("conflictAlsoAt", { post: conflict.otherPosts.join(", ") }));
  }
  if (conflict.unavailable) parts.push(t("conflictUnavailable"));
  if (conflict.unqualified.length > 0) {
    parts.push(t("conflictUnqualified", { name: qualificationNames(t, conflict.unqualified, qualifications) }));
  }
  return parts.join(" · ");
}

/** The short note on a person in a picker: not qualified, already at another position, or unavailable. */
export function candidateNoteText(t: TFunction, note: CandidateNote, qualifications: Qualification[]): string {
  if (!note) return "";
  if (note.kind === "unqualified") {
    return t("candidateUnqualified", { name: qualificationNames(t, note.unqualified, qualifications) });
  }
  return note.kind === "elsewhere"
    ? t("candidateAlreadyAt", { post: note.postName })
    : t("candidateUnavailable");
}

/** The note's color in a picker: a missing qualification is amber, like the mark its cell would get. */
export function candidateNoteColor(note: CandidateNote): string {
  return note?.kind === "unqualified" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground";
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
  const text = conflictText(t, conflict, useRecoilValue(teamQualificationsSelector));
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
