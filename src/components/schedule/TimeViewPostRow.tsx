import { IconCheck, IconPencil } from "@tabler/icons-react";
import { memo, useEffect, useRef, useState } from "react";
import { useRecoilState } from "recoil";
import { useTranslation } from "react-i18next";
import type { PostRequirement, User } from "../../models";
import { useMultiSelect } from "../../stores/selectionStore";
import { useOpenContextMenu, renameTargetState } from "../../stores/contextMenuStore";
import { useTouchLongPress } from "../../hooks/useTouchLongPress";
import { sameSlotConflict, type SlotConflict } from "../../service/assignmentConflicts";
import { RequirementMarker } from "../qualifications/RequirementChip";
import { RequirementsButton } from "../qualifications/RequirementsButton";
import { WhoCell } from "./WhoCell";

interface TimeViewPostRowProps {
  postId: string;
  postName: string;
  /** The post's own array, never a rebuilt copy (compared by identity). */
  requirements?: PostRequirement[];
  postIndex: number;
  shiftIndex: number;
  assignedUser: User | null;
  customDisplayName?: string;
  isHighlighted: boolean;
  isLocked: boolean;
  onPostRename: (postId: string, newName: string) => void;
  onCellClick?: (pi: number, si: number, anchor: HTMLSpanElement) => void;
  autoFocusEdit?: boolean;
  assignOnClick?: boolean;
  /** Current layouts: a hover pencil next to the name renames; a plain click no longer renames or enters multi-select. */
  renamePencil?: boolean;
  /** Current layouts: the selected person's name chip is tinted (see WhoCell). */
  tintHighlight?: boolean;
  /** This slot's conflict (see WhoCell). */
  conflict?: SlotConflict | null;
}

/**
 * Same props: every prop by identity, except the conflict, compared by what it says (each recount
 * of the roster's conflicts builds new objects). The handlers must be stable (the roster table
 * passes stable ones), so a row only re-renders when what it shows changed.
 */
export function sameTimeViewPostRowProps(a: TimeViewPostRowProps, b: TimeViewPostRowProps): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof TimeViewPostRowProps)[]);
  for (const key of keys) {
    if (key === "conflict") {
      if (!sameSlotConflict(a.conflict, b.conflict)) return false;
    } else if (a[key] !== b[key]) {
      return false;
    }
  }
  return true;
}

/**
 * One position's row in a shift card. Memoized (sameTimeViewPostRowProps): a write to the roster
 * re-renders only the rows whose cell changed, not every row of every card.
 */
export const TimeViewPostRow = memo(TimeViewPostRowView, sameTimeViewPostRowProps);

function TimeViewPostRowView({
  postId,
  postName,
  requirements,
  postIndex,
  shiftIndex,
  assignedUser,
  customDisplayName,
  isHighlighted,
  isLocked,
  onPostRename,
  onCellClick,
  autoFocusEdit = false,
  assignOnClick = false,
  renamePencil = false,
  tintHighlight = false,
  conflict = null,
}: TimeViewPostRowProps) {
  const { t } = useTranslation();
  const { inMulti, isMultiChecked, handlePostRowClick } = useMultiSelect();
  const openContextMenu = useOpenContextMenu();
  const [renameTarget, setRenameTarget] = useRecoilState(renameTargetState);
  const [isEditingLocal, setIsEditingLocal] = useState(autoFocusEdit);
  const [tempValue, setTempValue] = useState(postName);
  const inputRef = useRef<HTMLInputElement>(null);
  const whoRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (
      renameTarget &&
      renameTarget.kind === "posts" &&
      renameTarget.id === postId
    ) {
      setIsEditingLocal(true);
      setRenameTarget(null);
    }
  }, [renameTarget, postId, setRenameTarget]);

  // Touch screens: a long press opens the same menu as the right click, at the finger.
  const touchMenu = useTouchLongPress((point) => {
    if (isEditingLocal) return;
    openContextMenu({
      kind: "posts",
      targetId: postId,
      anchorEl: whoRef.current,
      x: point.x,
      y: point.y,
      postIndex,
      shiftIndex,
    });
  });

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    // touch: the long press opens the menu; skip the browser's own long-press event
    if (touchMenu.isTouchContextMenu()) return;
    if (isEditingLocal) return;
    openContextMenu({
      kind: "posts",
      targetId: postId,
      anchorEl: whoRef.current,
      x: e.clientX,
      y: e.clientY,
      postIndex,
      shiftIndex,
    });
  };

  const handleKeyDownTrigger = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.shiftKey && e.key === "F10") {
      e.preventDefault();
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openContextMenu({
        kind: "posts",
        targetId: postId,
        anchorEl: whoRef.current,
        x: rect.left + 8,
        y: rect.bottom,
        postIndex,
        shiftIndex,
      });
    }
  };

  useEffect(() => setTempValue(postName), [postName]);

  useEffect(() => {
    if (autoFocusEdit) setIsEditingLocal(true);
  }, [autoFocusEdit]);

  useEffect(() => {
    if (isEditingLocal && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditingLocal]);

  const inPostsMulti = inMulti("posts");
  const checked = isMultiChecked(postId, "posts");

  const commit = () => {
    const trimmed = tempValue.trim();
    if (trimmed && trimmed !== postName) onPostRename(postId, trimmed);
    setIsEditingLocal(false);
  };

  const cancel = () => {
    setTempValue(postName);
    setIsEditingLocal(false);
  };

  const handleRowClick = (e: React.MouseEvent) => {
    if (isEditingLocal) return;
    const target = e.target as HTMLElement;
    if (target.closest(".pos-name") || target.closest(".who")) return;
    // Current layouts: multi-select starts from the menu's "Select"; a click only toggles once in it.
    if (renamePencil && !inPostsMulti) return;
    handlePostRowClick(postId);
  };

  const handleNameClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (inPostsMulti) {
      handlePostRowClick(postId);
      return;
    }
    if (renamePencil) return;
    if (!isEditingLocal) setIsEditingLocal(true);
  };

  return (
    <div
      className={`row group grid grid-cols-2 items-center px-3.5 py-2.5 border-t border-border first:border-t-0 transition-colors ${
        checked ? "post-checked bg-primary-soft" : "bg-background"
      }${assignOnClick ? " outline-none" : ""}${
        // touch: no text selection or iOS callout under the long press that opens the menu
        isEditingLocal ? "" : " no-touch-callout [@media(hover:none)]:select-none"
      }`}
      data-post-id={postId}
      {...touchMenu.handlers}
      onClick={handleRowClick}
      onContextMenu={handleContextMenu}
      onKeyDown={handleKeyDownTrigger}
      tabIndex={-1}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {inPostsMulti && (
          <span
            aria-hidden
            className={`check-mark inline-grid place-items-center w-4 h-4 rounded border-[1.5px] flex-shrink-0 ${
              checked
                ? "bg-primary border-primary text-primary-foreground"
                : "border-border-strong bg-background text-transparent"
            }`}
            data-pos-id={postId}
          >
            <IconCheck size={10} stroke={3} />
          </span>
        )}
        {isEditingLocal ? (
          <input
            ref={inputRef}
            data-inline-rename={renamePencil ? "" : undefined}
            className="pos-name editing px-2 py-1 text-xs bg-border-strong rounded-md outline-none border-b border-primary min-w-0 flex-1"
            data-pos-id={postId}
            value={tempValue}
            onChange={(e) => setTempValue(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancel();
              }
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <>
            <span
              className={`pos-name inline-block px-2 py-1 text-xs rounded-md cursor-pointer transition-colors truncate ${
                checked
                  ? "checked bg-primary-soft text-primary ring-1 ring-inset ring-primary"
                  : "hover:bg-border-strong"
              }`}
              data-pos-id={postId}
              // the name's own direction, so a cut name keeps its start (Hebrew or Latin)
              dir="auto"
              title={postName}
              onClick={handleNameClick}
            >
              {postName}
            </span>
            {renamePencil && !inPostsMulti ? (
              <RequirementsButton
                postId={postId}
                name={postName}
                requirements={requirements}
                source="time-row"
                className="-ms-2.5"
              />
            ) : (
              <RequirementMarker requirements={requirements} className="-ms-2" />
            )}
            {renamePencil && !inPostsMulti && (
              <button
                type="button"
                data-testid={`rename-post-${postId}`}
                data-rename-post
                aria-label={t("editPostName")}
                title={t("editPostName")}
                className="flex-none -ms-1 h-6 w-6 inline-flex items-center justify-center rounded-control text-muted-foreground hover:text-foreground hover:bg-accent transition-opacity opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:h-10 [@media(hover:none)]:w-10 [@media(hover:none)]:-my-2"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsEditingLocal(true);
                }}
              >
                <IconPencil size={14} />
              </button>
            )}
          </>
        )}
      </div>
      <WhoCell
        ref={whoRef}
        pi={postIndex}
        si={shiftIndex}
        assignedUser={assignedUser}
        customDisplayName={customDisplayName}
        isHighlighted={isHighlighted}
        isLocked={isLocked}
        assignOnClick={assignOnClick}
        tintHighlight={tintHighlight}
        conflict={conflict}
        onClick={(anchor) => onCellClick?.(postIndex, shiftIndex, anchor)}
      />
    </div>
  );
}
