import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { Post, User } from "../../models";
import { activeRosterConflictsSelector } from "../../stores/assignmentConflictsStore";
import { formatTimeRange } from "../../lib/formatTimeRange";
import { useScrollMore } from "../../hooks/useScrollMore";
import { ScrollMorePill } from "../ScrollMorePill";
import { TimeViewPostRow } from "./TimeViewPostRow";

interface ShiftCardProps {
  shiftIndex: number;
  startTime: string;
  endTime: string;
  duration?: string;
  posts: Post[];
  assignments: (string | null)[][];
  users: User[];
  selectedUserId: string | null;
  checkedStaffIds: Set<string>;
  customCellDisplayNames: { [slotKey: string]: string };
  isLocked: boolean;
  onPostEdit: (postId: string, newName: string) => void;
  onCellClick?: (pi: number, si: number, anchor: HTMLSpanElement) => void;
  autoFocusPostId?: string | null;
  assignOnClick?: boolean;
  /** Short viewport: 72px bottom padding on the scroll container (clears the floating solve button). */
  floatingClearance?: boolean;
  /** Current layouts: post names are renamed by double-click (see TimeViewPostRow). */
  renamePencil?: boolean;
  /** Current layouts: the selected person's name chip is tinted (see WhoCell). */
  tintHighlight?: boolean;
}

function ClockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 3" />
    </svg>
  );
}

export function ShiftCard({
  shiftIndex,
  startTime,
  endTime,
  duration,
  posts,
  assignments,
  users,
  selectedUserId,
  checkedStaffIds,
  customCellDisplayNames,
  isLocked,
  onPostEdit,
  onCellClick,
  autoFocusPostId,
  assignOnClick = false,
  floatingClearance = false,
  renamePencil = false,
  tintHighlight = false,
}: ShiftCardProps) {
  const { i18n } = useTranslation();
  const dir: "ltr" | "rtl" = i18n.language === "he" ? "rtl" : "ltr";
  // Double bookings / unavailable people: read once here, each row gets its own slot's mark.
  const conflicts = useRecoilValue(activeRosterConflictsSelector);
  const cardRef = useRef<HTMLDivElement>(null);
  // "N more positions": the rows list is the card's scroll body (each row is one position).
  const more = useScrollMore({
    getScroller: () => cardRef.current?.querySelector<HTMLElement>(":scope > .overflow-y-auto") ?? null,
  });
  return (
    <div className={`m-shift-block border rounded-lg flex flex-col h-full bg-background relative`} ref={cardRef}>
    <div className="head shrink-0 flex items-center gap-2.5 px-3.5 py-3 bg-background border-b border-border rounded-t-lg text-xs font-semibold min-w-0">
        <span className="ic text-muted-foreground inline-flex flex-none">
          <ClockIcon />
        </span>
        <span className="range whitespace-nowrap flex-none">
          {formatTimeRange(startTime, endTime, dir)}
        </span>
        {duration && (
          <span className="ms-auto flex-none whitespace-nowrap text-[11px] font-medium text-muted-foreground" title={duration}>
            {duration}
          </span>
        )}
      </div>
      <div className={`flex-1 min-h-0 overflow-y-auto rounded-b-lg${floatingClearance ? " pb-[72px]" : ""}`}>
        {posts.map((post, postIndex) => {
          const officialAssignedUserId =
            assignments[postIndex]?.[shiftIndex] ?? null;
          const assignedUser = officialAssignedUserId
            ? users.find((u) => u.id === officialAssignedUserId) ?? null
            : null;
          const slotKey = `${postIndex}-${shiftIndex}`;
          const customDisplayName = customCellDisplayNames[slotKey];
          const isHighlighted =
            officialAssignedUserId !== null &&
            (officialAssignedUserId === selectedUserId ||
              checkedStaffIds.has(officialAssignedUserId));
          return (
            <TimeViewPostRow
              key={post.id}
              postId={post.id}
              postName={post.value}
              requirements={post.requirements}
              postIndex={postIndex}
              shiftIndex={shiftIndex}
              assignedUser={assignedUser}
              customDisplayName={customDisplayName}
              isHighlighted={isHighlighted}
              isLocked={isLocked}
              onPostRename={onPostEdit}
              onCellClick={onCellClick}
              autoFocusEdit={autoFocusPostId === post.id}
              assignOnClick={assignOnClick}
              renamePencil={renamePencil}
              tintHighlight={tintHighlight}
              conflict={conflicts.slots[postIndex]?.[shiftIndex] ?? null}
            />
          );
        })}
      </div>
      <ScrollMorePill
        placement="border"
        show={more.canScrollDown}
        count={more.hiddenBelow}
        unit="positions"
        onClick={more.pageDown}
      />
    </div>
  );
}
