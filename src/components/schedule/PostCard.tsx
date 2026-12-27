import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { Post, User } from "../../models";
import { formatTimeRange } from "../../lib/formatTimeRange";
import { useMultiSelect } from "../../stores/selectionStore";
import { useOpenContextMenu } from "../../stores/contextMenuStore";
import { activeRosterConflictsSelector } from "../../stores/assignmentConflictsStore";
import { useTouchLongPress } from "../../hooks/useTouchLongPress";
import { useScrollMore } from "../../hooks/useScrollMore";
import { ScrollMorePill } from "../ScrollMorePill";
import { PositionCardHead } from "./PositionCardHead";
import { WhoCell } from "./WhoCell";

interface PostCardShift {
  si: number;
  from: string;
  to: string;
}

interface PostCardProps {
  postIndex: number;
  post: Post;
  shifts: PostCardShift[];
  assignments: (string | null)[][];
  users: User[];
  selectedUserId: string | null;
  checkedStaffIds: Set<string>;
  customCellDisplayNames: { [slotKey: string]: string };
  isLocked: boolean;
  onPostEdit: (postId: string, newName: string) => void;
  onPostDeleteSingle: (postId: string) => void;
  onCellClick?: (pi: number, si: number, anchor: HTMLSpanElement) => void;
  autoFocusEdit?: boolean;
  assignOnClick?: boolean;
  /** Short viewport: 72px bottom padding on the scroll container (clears the floating solve button). */
  floatingClearance?: boolean;
  /** Current layouts: the post name is renamed by double-click (see PositionCardHead). */
  renamePencil?: boolean;
  /** Current layouts: the selected person's name chip is tinted (see WhoCell). */
  tintHighlight?: boolean;
}

export function PostCard({
  postIndex,
  post,
  shifts,
  assignments,
  users,
  selectedUserId,
  checkedStaffIds,
  customCellDisplayNames,
  isLocked,
  onPostEdit,
  onPostDeleteSingle,
  onCellClick,
  autoFocusEdit,
  assignOnClick = false,
  floatingClearance = false,
  renamePencil = false,
  tintHighlight = false,
}: PostCardProps) {
  const { i18n } = useTranslation();
  const dir: "ltr" | "rtl" = i18n.language === "he" ? "rtl" : "ltr";
  const { isMultiChecked } = useMultiSelect();
  const openContextMenu = useOpenContextMenu();
  // Double bookings / unavailable people: read once here, each cell gets its own slot's mark.
  const conflicts = useRecoilValue(activeRosterConflictsSelector);
  const whoRefs = useRef<Map<number, HTMLSpanElement | null>>(new Map());
  const checked = isMultiChecked(post.id, "posts");

  // Touch screens: a long press on a shift row opens the same menu as the right click, at the finger.
  const touchMenu = useTouchLongPress((point, target) => {
    const row = target instanceof Element ? target.closest<HTMLElement>("[data-shift-index]") : null;
    const si = Number(row?.getAttribute("data-shift-index"));
    if (!row || !Number.isInteger(si)) return;
    openContextMenu({
      kind: "posts",
      targetId: post.id,
      anchorEl: whoRefs.current.get(si) ?? null,
      x: point.x,
      y: point.y,
      postIndex,
      shiftIndex: si,
    });
  });

  const handleRowContextMenu = (e: React.MouseEvent, si: number) => {
    e.preventDefault();
    // touch: the long press opens the menu; skip the browser's own long-press event
    if (touchMenu.isTouchContextMenu()) return;
    openContextMenu({
      kind: "posts",
      targetId: post.id,
      anchorEl: whoRefs.current.get(si) ?? null,
      x: e.clientX,
      y: e.clientY,
      postIndex,
      shiftIndex: si,
    });
  };

  const handleRowKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    si: number
  ) => {
    if (e.shiftKey && e.key === "F10") {
      e.preventDefault();
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openContextMenu({
        kind: "posts",
        targetId: post.id,
        anchorEl: whoRefs.current.get(si) ?? null,
        x: rect.left + 8,
        y: rect.bottom,
        postIndex,
        shiftIndex: si,
      });
    }
  };

  const cardRef = useRef<HTMLDivElement>(null);
  // "N more shifts": the rows list is the card's scroll body (each row is one shift).
  const more = useScrollMore({
    getScroller: () => cardRef.current?.querySelector<HTMLElement>(":scope > .overflow-y-auto") ?? null,
  });

  return (
    <div
      className={`m-shift-block border rounded-lg transition-shadow flex flex-col h-full bg-background relative ${
        checked ? "checked" : ""
      }`}
      ref={cardRef}
      data-post-id={post.id}
    >
      <div className="shrink-0 rounded-t-lg overflow-hidden">
        <PositionCardHead
          postId={post.id}
          name={post.value}
          requirements={post.requirements}
          onRename={onPostEdit}
          onDeleteSingle={onPostDeleteSingle}
          autoFocusEdit={autoFocusEdit}
          isLocked={isLocked}
          renamePencil={renamePencil}
        />
      </div>
      <div className={`flex-1 min-h-0 overflow-y-auto rounded-b-lg${floatingClearance ? " pb-[72px]" : ""}`}>
      {shifts.map(({ si, from, to }) => {
        const officialAssignedUserId = assignments[postIndex]?.[si] ?? null;
        const assignedUser = officialAssignedUserId
          ? users.find((u) => u.id === officialAssignedUserId) ?? null
          : null;
        const slotKey = `${postIndex}-${si}`;
        const customDisplayName = customCellDisplayNames[slotKey];
        const isHighlighted =
          officialAssignedUserId !== null &&
          (officialAssignedUserId === selectedUserId ||
            checkedStaffIds.has(officialAssignedUserId));
        return (
          <div
            key={`${post.id}-${si}`}
            data-post-id={post.id}
            className={`row grid grid-cols-2 items-center px-3.5 py-2.5 border-t border-border first:border-t-0 bg-background${assignOnClick ? " outline-none" : ""} no-touch-callout [@media(hover:none)]:select-none`}
            data-shift-index={si}
            {...touchMenu.handlers}
            onContextMenu={(e) => handleRowContextMenu(e, si)}
            onKeyDown={(e) => handleRowKeyDown(e, si)}
            tabIndex={-1}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="pos text-xs text-muted-foreground tabular-nums min-w-[90px]">
                {formatTimeRange(from, to, dir)}
              </span>
            </div>
            <WhoCell
              ref={(el) => {
                if (el) whoRefs.current.set(si, el);
                else whoRefs.current.delete(si);
              }}
              pi={postIndex}
              si={si}
              assignedUser={assignedUser}
              customDisplayName={customDisplayName}
              isHighlighted={isHighlighted}
              isLocked={isLocked}
              assignOnClick={assignOnClick}
              tintHighlight={tintHighlight}
              conflict={conflicts.slots[postIndex]?.[si] ?? null}
              onClick={(anchor) => onCellClick?.(postIndex, si, anchor)}
            />
          </div>
        );
      })}
      </div>
      <ScrollMorePill
        placement="border"
        show={more.canScrollDown}
        count={more.hiddenBelow}
        unit="shifts"
        onClick={more.pageDown}
      />
    </div>
  );
}
