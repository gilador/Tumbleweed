import { IconCheck, IconPencil, IconTrash } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { useRecoilState } from "recoil";
import { useTranslation } from "react-i18next";
import type { PostRequirement } from "../../models";
import { useMultiSelect } from "../../stores/selectionStore";
import { useContextMenu, renameTargetState } from "../../stores/contextMenuStore";
import { useTouchLongPress } from "../../hooks/useTouchLongPress";
import { RequirementChips } from "../qualifications/RequirementChip";
import { RequirementsButton } from "../qualifications/RequirementsButton";

interface PositionCardHeadProps {
  postId: string;
  name: string;
  /** Shown as chips after the name; they wrap under it when the head is too narrow. */
  requirements?: PostRequirement[];
  onRename: (postId: string, newName: string) => void;
  onDeleteSingle: (postId: string) => void;
  autoFocusEdit?: boolean;
  isLocked: boolean;
  /** Current layouts: a hover pencil next to the name renames; a plain click no longer renames or enters multi-select. */
  renamePencil?: boolean;
}

export function PositionCardHead({
  postId,
  name,
  requirements,
  onRename,
  onDeleteSingle,
  autoFocusEdit = false,
  isLocked: _isLocked,
  renamePencil = false,
}: PositionCardHeadProps) {
  const { t } = useTranslation();
  const { inMulti, isMultiChecked, handlePostRowClick } = useMultiSelect();
  const { open: openContextMenu } = useContextMenu();
  const [renameTarget, setRenameTarget] = useRecoilState(renameTargetState);
  const [isEditingLocal, setIsEditingLocal] = useState(autoFocusEdit);
  const [tempValue, setTempValue] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);

  // External rename trigger (from context menu).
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
    openContextMenu({ kind: "posts", targetId: postId, anchorEl: null, x: point.x, y: point.y });
  });

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    // touch: the long press opens the menu; skip the browser's own long-press event
    if (touchMenu.isTouchContextMenu()) return;
    if (isEditingLocal) return;
    openContextMenu({
      kind: "posts",
      targetId: postId,
      anchorEl: null,
      x: e.clientX,
      y: e.clientY,
    });
  };

  const handleKeyDownTrigger = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Shift+F10 — keyboard a11y trigger for context menu.
    if (e.shiftKey && e.key === "F10") {
      e.preventDefault();
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openContextMenu({
        kind: "posts",
        targetId: postId,
        anchorEl: null,
        x: rect.left + 8,
        y: rect.bottom,
      });
    }
  };

  useEffect(() => {
    setTempValue(name);
  }, [name]);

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
  // the rename field takes the whole line
  const showChips = !isEditingLocal && !!requirements && requirements.length > 0;

  const commit = () => {
    const trimmed = tempValue.trim();
    if (trimmed && trimmed !== name) onRename(postId, trimmed);
    setIsEditingLocal(false);
  };

  const cancel = () => {
    setTempValue(name);
    setIsEditingLocal(false);
  };

  const handleHeadClick = (e: React.MouseEvent) => {
    if (isEditingLocal) return;
    // Skip clicks on the name span / trash button (they have their own handlers).
    const target = e.target as HTMLElement;
    if (target.closest(".pos-name") || target.closest(".post-trash")) return;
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
      className={`head post-head group flex items-center gap-2.5 px-3.5 py-3 select-none border-b border-border transition-colors ${
        checked ? "bg-muted" : "bg-background hover:bg-border-strong"
      }${isEditingLocal ? "" : " no-touch-callout"}`}
      data-post-id={postId}
      {...touchMenu.handlers}
      onClick={handleHeadClick}
      onContextMenu={handleContextMenu}
      onKeyDown={handleKeyDownTrigger}
      tabIndex={-1}
    >
      {inPostsMulti && (
        <span
          aria-hidden
          className={`check-mark inline-grid place-items-center w-[18px] h-[18px] rounded border-[1.5px] flex-shrink-0 ${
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
          className="pos-name editing flex-1 min-w-0 px-2 py-0.5 text-sm font-semibold bg-transparent outline-none"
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
        // Without chips both wrappers are `contents`: the head is laid out as if they were not there.
        <div className={showChips ? "flex flex-1 min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1" : "contents"}>
          <div className={showChips ? "flex min-w-0 max-w-full items-center gap-2.5" : "contents"}>
          <span
            className={`pos-name text-sm font-semibold px-2 py-0.5 rounded-md cursor-pointer transition-colors truncate${showChips ? "" : " max-w-[45%]"}`}
            data-pos-id={postId}
            style={{ direction: "ltr", unicodeBidi: "plaintext" }}
            onClick={handleNameClick}
          >
            {name}
          </span>
          </div>
          {renamePencil && !inPostsMulti ? (
            <RequirementsButton
              postId={postId}
              name={name}
              requirements={requirements}
              source="position-card"
              className={showChips ? undefined : "-ms-2.5"}
            />
          ) : (
            <RequirementChips requirements={requirements} className="flex-wrap" />
          )}
          {/* after the requirements, so they sit right next to the name; the pencil shows on hover */}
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
        </div>
      )}
      {!showChips && <span className="pos-name-spacer flex-1 min-w-[24px]" />}
      {!inPostsMulti && (
        <button
          type="button"
          // mouse: shown on hover; touch screens (no hover): always shown, 40px tap area, same row height
          className="post-trash opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:w-10 [@media(hover:none)]:h-10 [@media(hover:none)]:-my-1.5 grid place-items-center w-7 h-7 rounded-control text-muted-foreground transition-all hover:bg-destructive hover:text-white flex-shrink-0"
          data-pos-trash={postId}
          aria-label={t("deletePostConfirmSingle")}
          title={t("deletePostConfirmSingle")}
          onClick={(e) => {
            e.stopPropagation();
            onDeleteSingle(postId);
          }}
        >
          <IconTrash size={14} />
        </button>
      )}
    </div>
  );
}
