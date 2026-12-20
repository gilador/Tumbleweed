import { forwardRef } from "react";
import { useTranslation } from "react-i18next";
import { User } from "../../models";
import { StaffAvatar } from "../StaffAvatar";
import type { SlotConflict } from "../../service/assignmentConflicts";
import { ConflictIcon } from "./ConflictIcon";

interface WhoCellProps {
  pi: number;
  si: number;
  assignedUser: User | null;
  customDisplayName?: string;
  isHighlighted: boolean;
  isLocked: boolean;
  onClick?: (anchor: HTMLSpanElement) => void;
  /** Assign-on-click mode: the cell is a keyboard-reachable button that works even when the row is locked. */
  assignOnClick?: boolean;
  /** Current layouts: a highlighted cell tints the name chip (avatar + name) instead of ringing the whole cell. */
  tintHighlight?: boolean;
  /**
   * This slot's double booking / unavailability. The card reads the active roster's conflicts once
   * (activeRosterConflictsSelector) and hands each cell its own, so a cell does not subscribe to the
   * whole roster's conflicts.
   */
  conflict?: SlotConflict | null;
}

export const WhoCell = forwardRef<HTMLSpanElement, WhoCellProps>(function WhoCell(
  { pi, si, assignedUser, customDisplayName, isHighlighted, isLocked, onClick, assignOnClick = false, tintHighlight = false, conflict = null },
  ref
) {
  const { t } = useTranslation();
  const displayName =
    customDisplayName !== undefined
      ? customDisplayName
      : assignedUser
        ? assignedUser.name
        : "";
  const isEmpty = displayName === "" || displayName === "-";
  // Double booking / unavailable: an amber mark after the name (null for empty or free-text cells).
  const conflictMark = conflict && !isEmpty ? <ConflictIcon conflict={conflict} /> : null;

  const interactive = assignOnClick || !isLocked;

  const handleClick = (e: React.MouseEvent<HTMLSpanElement>) => {
    if (!interactive) return;
    e.stopPropagation();
    if (onClick) onClick(e.currentTarget);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (!assignOnClick) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      if (onClick) onClick(e.currentTarget);
    }
  };

  const a11yProps = assignOnClick
    ? ({
        role: "button",
        tabIndex: 0,
        "aria-haspopup": "dialog",
        onKeyDown: handleKeyDown,
      } as const)
    : {};
  const focusRing = assignOnClick
    ? " focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    : "";

  if (isEmpty) {
    return (
      <span
        ref={ref}
        className={`who empty inline-flex items-center gap-2 text-xs italic text-muted-foreground rounded-md px-1.5 py-1 transition-colors whitespace-nowrap min-w-0 ${
          !interactive ? "cursor-default" : "cursor-pointer hover:bg-muted"
        }${focusRing}`}
        data-pi={pi}
        data-si={si}
        onClick={handleClick}
        {...a11yProps}
      >
        <span className="truncate" title={t("clickToAssign")}>— {t("clickToAssign")}</span>
      </span>
    );
  }

  if (tintHighlight) {
    return (
      <span
        ref={ref}
        className={`who inline-flex items-center text-xs rounded-md px-1.5 py-1 min-w-0 transition-colors ${
          !interactive ? "cursor-default" : "cursor-pointer hover:bg-muted"
        } ${isHighlighted ? "highlighted" : ""}${focusRing}`}
        data-pi={pi}
        data-si={si}
        onClick={handleClick}
        {...a11yProps}
      >
        {/* Same box whether highlighted or not, so nothing moves when the highlight toggles. */}
        <span
          data-testid="who-chip"
          className={`inline-flex items-center gap-2 min-w-0 rounded-full py-0.5 ps-0.5 pe-2.5${
            isHighlighted ? " staff-select-chip font-medium" : ""
          }`}
        >
          <StaffAvatar
            size="sm"
            id={assignedUser?.id ?? ""}
            name={displayName}
          />
          {/* dir="auto": the name's own direction, so a cut name always keeps its start */}
          <span className="truncate" dir="auto" title={displayName}>{displayName}</span>
          {conflictMark}
        </span>
      </span>
    );
  }

  return (
    <span
      ref={ref}
      className={`who inline-flex items-center gap-2 text-xs rounded-md px-1.5 py-1 min-w-0 transition-colors ${
        !interactive ? "cursor-default" : "cursor-pointer hover:bg-muted"
      } ${isHighlighted ? "highlighted ring-2 ring-primary" : ""}${focusRing}`}
      data-pi={pi}
      data-si={si}
      onClick={handleClick}
      {...a11yProps}
    >
      <StaffAvatar
        size="sm"
        id={assignedUser?.id ?? ""}
        name={displayName}
      />
      <span className="truncate" dir="auto" title={displayName}>{displayName}</span>
      {conflictMark}
    </span>
  );
});
