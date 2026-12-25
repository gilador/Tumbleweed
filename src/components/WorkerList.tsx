import { IconPlus, IconChevronUp, IconChevronDown, IconCheck, IconPencil } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRecoilState } from "recoil";
import { useTranslation } from "react-i18next";
import { User } from "../models";
import { RoundAddButton } from "./RoundAddButton";
import { StaffAvatar } from "./StaffAvatar";
import { QualificationTags } from "./qualifications/QualificationTag";
import { useContextMenu, renameTargetState } from "../stores/contextMenuStore";
import {
  staffRowToggleAction,
  type StaffClickModifiers,
} from "../stores/selectionStore";
import { trackEvent } from "../lib/analytics";
import { countAssignments } from "../service/staffSort";
import { scrollRowToCentre } from "../hooks/useScrollMore";
import { useStaffReveal } from "../hooks/useStaffReveal";
import { useTouchLongPress } from "../hooks/useTouchLongPress";

export interface WorkerListProps {
  users: User[];
  selectedUserId: string | null;
  onSelectUser: (userId: string | null) => void;
  onUpdateUserName: (userId: string, newName: string) => void;
  checkedUserIds: string[];
  onCheckUser: (userId: string, event?: React.MouseEvent) => void;
  onUncheckUser: (userId: string) => void;
  assignments?: (string | null)[][];
  inStaffMulti: boolean;
  /** Short viewport: no floating scroll chevrons (they would sit over the header row); the list still scrolls. */
  hideScrollChevrons?: boolean;
  /** Short viewport (narrow column): 40px rows, 24px avatar, tighter padding so names get the room. */
  compactRows?: boolean;
  /** Adds a staff member; when set, the empty list shows a ghost row that triggers it. */
  onAdd?: () => void;
  /**
   * Current layouts: a round "+" (calls `onAdd`) centred above the list, outside its scrolling part.
   * Not with an empty list, whose ghost row is then the only add control.
   */
  addOnTop?: boolean;
  /** Current layouts: a pencil button at the end of each row renames (no hover pencil over the avatar). */
  renamePencil?: boolean;
  /**
   * Current layouts: outside check mode (`inStaffMulti` false) a row click changes the view
   * selection (`checkedUserIds` = the selected people) instead of checking: plain, Ctrl/Cmd
   * (toggle), Shift (range). Selected rows get the selected look and aria-selected; no checkboxes.
   */
  onViewSelect?: (userId: string, mods: StaffClickModifiers) => void;
  /** Staff search: when set and `users` is empty, this quiet line replaces the empty state (and its add row). */
  noMatchText?: string;
}

/**
 * Short viewport: 40px rows (px-2, gap-2), a 24px avatar (StaffAvatar "sm" size) and a tighter name
 * padding, applied from the list root so the row markup itself stays as it is.
 */
const COMPACT_ROWS = [
  "[&_[data-testid=staff-member]]:min-h-[40px]",
  "[&_[data-testid=staff-member]]:px-2",
  "[&_[data-testid=staff-member]]:gap-2",
  "[&_[data-staff-avatar]]:w-6",
  "[&_[data-staff-avatar]]:h-6",
  "[&_[data-staff-avatar]>div]:w-6",
  "[&_[data-staff-avatar]>div]:h-6",
  "[&_[data-staff-avatar]>div]:text-[10px]",
  "[&_[data-staff-name]]:px-1",
  "[&_[data-rename-staff]]:h-6",
  "[&_[data-rename-staff]]:w-6",
  // touch screens: keep the pencil's 40px tap area (the doubled attribute outranks the 24px rule above)
  "[@media(hover:none)]:[&_[data-rename-staff][data-rename-staff]]:h-10",
  "[@media(hover:none)]:[&_[data-rename-staff][data-rename-staff]]:w-10",
].join(" ");

export function WorkerList({
  users,
  selectedUserId,
  onSelectUser,
  onUpdateUserName,
  checkedUserIds,
  onCheckUser,
  onUncheckUser,
  assignments,
  inStaffMulti,
  hideScrollChevrons = false,
  compactRows = false,
  onAdd,
  addOnTop = false,
  renamePencil = false,
  onViewSelect,
  noMatchText,
}: WorkerListProps) {
  const { t } = useTranslation();
  const { open: openContextMenu } = useContextMenu();
  const [renameTarget, setRenameTarget] = useRecoilState(renameTargetState);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editingTempValue, setEditingTempValue] = useState("");
  const editInputRef = useRef<HTMLInputElement>(null);
  // Current layouts: view selection unless check mode (checkboxes) is on.
  const viewSelect = onViewSelect !== undefined && !inStaffMulti;
  // Touch screens: a long press on a row opens the same menu as the right click, at the finger.
  const touchMenu = useTouchLongPress((point, target) => {
    const row = target instanceof Element ? target.closest<HTMLElement>("[data-staff-id]") : null;
    const userId = row?.getAttribute("data-staff-id");
    if (!userId || editingUserId === userId) return;
    openContextMenu({ kind: "staff", targetId: userId, anchorEl: null, x: point.x, y: point.y });
  });

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollUp(el.scrollTop > 0);
    setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  }, []);

  useEffect(() => {
    updateScrollState();
  }, [users.length, updateScrollState]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", updateScrollState);
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", updateScrollState);
      observer.disconnect();
    };
  }, [updateScrollState]);

  useEffect(() => {
    if (editingUserId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingUserId]);

  // External rename trigger (from context menu).
  useEffect(() => {
    if (!renameTarget || renameTarget.kind !== "staff") return;
    const u = users.find((x) => x.id === renameTarget.id);
    if (u) {
      setEditingTempValue(u.name);
      setEditingUserId(u.id);
    }
    setRenameTarget(null);
  }, [renameTarget, users, setRenameTarget]);

  const justAddedId = useStaffReveal((userId) =>
    scrollRowToCentre(scrollRef.current, `[data-staff-id="${CSS.escape(userId)}"]`)
  );

  const hasAnyAssignments = () => {
    if (!assignments) return false;
    for (const postAssignments of assignments) {
      for (const assignedUserId of postAssignments) {
        if (assignedUserId !== null) return true;
      }
    }
    return false;
  };

  // Shared with the staff sort (service/staffSort), so the pill and the order never disagree.
  const getAssignmentCount = (userId: string) => countAssignments(assignments, userId);

  const startEdit = (user: User) => {
    setEditingTempValue(user.name);
    setEditingUserId(user.id);
  };

  const commitEdit = () => {
    if (!editingUserId) return;
    const trimmed = editingTempValue.trim();
    const original = users.find((u) => u.id === editingUserId)?.name;
    if (trimmed && trimmed !== original) onUpdateUserName(editingUserId, trimmed);
    setEditingUserId(null);
  };

  const cancelEdit = () => {
    setEditingUserId(null);
  };

  const applyToggle = (
    userId: string,
    intent: "row" | "checkbox",
    event?: React.MouseEvent
  ) => {
    const action = staffRowToggleAction(
      userId,
      checkedUserIds.includes(userId),
      selectedUserId,
      intent
    );
    if (action.toggle === "uncheck") onUncheckUser(userId);
    else onCheckUser(userId, event);
    if (action.selection.update) onSelectUser(action.selection.to);
  };

  const handleCheckClick = (e: React.MouseEvent, userId: string) => {
    e.stopPropagation();
    applyToggle(userId, "checkbox", e);
  };

  // View selection: every click applies immediately.
  const handleViewClick = (e: React.MouseEvent, userId: string) => {
    if (!onViewSelect) return;
    const mods: StaffClickModifiers = { toggle: e.metaKey || e.ctrlKey, range: e.shiftKey };
    onViewSelect(userId, mods);
  };

  return (
    <div className={`flex flex-col h-full rounded-lg bg-background relative${compactRows ? ` ${COMPACT_ROWS}` : ""}`}>
      {canScrollUp && !hideScrollChevrons && (
        <button
          type="button"
          data-testid="staff-scroll-up"
          aria-label={t("scrollStaffListToTop")}
          onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
          className="absolute -top-8 left-1/2 -translate-x-1/2 z-10 p-1 bg-secondary text-secondary-foreground hover:bg-secondary/80 rounded-control shadow-sm transition-colors border border-input inline-flex items-center justify-center"
        >
          <IconChevronUp size={20} strokeWidth={2.5} />
        </button>
      )}
      {canScrollDown && !hideScrollChevrons && (
        <button
          type="button"
          data-testid="staff-scroll-down"
          aria-label={t("scrollStaffListToBottom")}
          onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })}
          className="absolute -bottom-8 left-1/2 -translate-x-1/2 z-10 p-1 bg-secondary text-secondary-foreground hover:bg-secondary/80 rounded-control shadow-sm transition-colors border border-input inline-flex items-center justify-center"
        >
          <IconChevronDown size={20} strokeWidth={2.5} />
        </button>
      )}
      {addOnTop && onAdd && (users.length > 0 || noMatchText) && (
        <div className="flex flex-none justify-center pb-2">
          <RoundAddButton data-testid="staff-add" label={t("addStaffMember")} onClick={onAdd} />
        </div>
      )}
      <div
        ref={scrollRef}
        data-testid="staff-section-content"
        className="flex-1 overflow-y-auto overflow-x-hidden bg-background"
      >
        <div
          className="flex flex-col gap-1.5"
          role={onViewSelect && users.length > 0 ? "listbox" : undefined}
          aria-multiselectable={onViewSelect && users.length > 0 ? true : undefined}
          aria-label={onViewSelect && users.length > 0 ? t("staff") : undefined}
        >
          {users.length === 0 && noMatchText ? (
            <p data-testid="staff-no-match" className="px-1 py-2 text-xs text-muted-foreground">
              {noMatchText}
            </p>
          ) : users.length === 0 ? (
            <div data-testid="staff-empty" className="flex flex-col gap-2">
              {onAdd && (
                <button
                  type="button"
                  onClick={onAdd}
                  data-testid="staff-empty-add"
                  className={`flex w-full items-center rounded-lg border border-dashed border-border text-sm font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    compactRows ? "min-h-[40px] gap-2 px-2" : "min-h-[52px] gap-3 px-3.5"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`grid flex-none place-items-center rounded-full border border-dashed border-current ${
                      compactRows ? "h-6 w-6" : "h-8 w-8"
                    }`}
                  >
                    <IconPlus size={compactRows ? 14 : 16} />
                  </span>
                  <span className="min-w-0 truncate text-start">{t("addStaffMember")}</span>
                </button>
              )}
              <p className="px-1 text-xs text-muted-foreground">{t("staffEmptyHint")}</p>
            </div>
          ) : (
            users.map((user) => {
              const assignmentCount = getAssignmentCount(user.id);
              const isChecked = checkedUserIds.includes(user.id);
              // `isHighlighted` only gates the per-row trash chip (line ~239) — no longer
              // drives any row/name/pill styling per CEO directive. Kept as an alias for
              // readability at the gate site.
              const isHighlighted = isChecked;
              const isEditingThis = editingUserId === user.id;
              // View selection (no checkboxes): the selected look, as the phone's checked rows.
              const isViewSelected = viewSelect && isChecked;
              const isJustAdded = justAddedId === user.id;
              const hasTags = (user.qualificationIds?.length ?? 0) > 0;
              return (
                <div
                  key={user.id}
                  data-testid="staff-member"
                  role={onViewSelect ? "option" : undefined}
                  aria-selected={onViewSelect ? isChecked : undefined}
                  className={`group relative flex items-center gap-3 min-h-[52px] px-3.5 py-2 rounded-md border cursor-pointer ${
                    isViewSelected || isJustAdded ? "staff-select-row" : "bg-background border-border"
                  }${onViewSelect ? " select-none outline-none" : ""}${
                    // touch: no text selection or iOS callout under the long press that opens the menu
                    isEditingThis ? "" : " no-touch-callout [@media(hover:none)]:select-none"
                  }`}
                  data-staff-id={user.id}
                  data-just-added={isJustAdded ? "true" : undefined}
                  {...touchMenu.handlers}
                  onClick={(e) => {
                    if (editingUserId !== null) return;
                    if (viewSelect) handleViewClick(e, user.id);
                    else applyToggle(user.id, "checkbox", e);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    // touch: the long press above opens the menu; skip the browser's own long-press event
                    if (touchMenu.isTouchContextMenu()) return;
                    if (editingUserId === user.id) return;
                    openContextMenu({
                      kind: "staff",
                      targetId: user.id,
                      anchorEl: null,
                      x: e.clientX,
                      y: e.clientY,
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.shiftKey && e.key === "F10") {
                      e.preventDefault();
                      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      openContextMenu({
                        kind: "staff",
                        targetId: user.id,
                        anchorEl: null,
                        x: rect.left + 8,
                        y: rect.bottom,
                      });
                    }
                  }}
                  tabIndex={-1}
                >
                  <div className="relative w-8 h-8 flex-shrink-0" data-staff-avatar>
                    <StaffAvatar size="md" id={user.id} name={user.name} />
                    {!renamePencil && !isHighlighted && !isEditingThis && !inStaffMulti && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          startEdit(user);
                          trackEvent("user-rename-start", { surface: "desktop" });
                        }}
                        aria-label={t("editUserName")}
                        title={t("editUserName")}
                        data-testid={`edit-staff-${user.id}`}
                        className="edit-affordance absolute inset-0 hidden group-hover:grid place-items-center rounded-full bg-muted-foreground text-white hover:bg-primary hover:text-primary-foreground focus-visible:bg-primary focus-visible:text-primary-foreground transition-colors"
                      >
                        <IconPencil size={14} />
                      </button>
                    )}
                  </div>
                  {/* With tags: `dir="auto"` puts them on the side the name is on (a Hebrew name in English,
                      and the other way round); the negative margin keeps the row at its 52px. */}
                  <div
                    className={`flex-1 min-w-0${
                      !hasTags ? "" : compactRows ? " flex items-center gap-1" : " -my-1.5"
                    }`}
                    dir={hasTags ? "auto" : undefined}
                  >
                    {isEditingThis ? (
                      <input
                        ref={editInputRef}
                        value={editingTempValue}
                        onChange={(e) => setEditingTempValue(e.target.value)}
                        onBlur={commitEdit}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitEdit();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            cancelEdit();
                          }
                        }}
                        onClick={(e) => e.stopPropagation()}
                        // current layouts: no white box or underline (see `input[data-inline-rename]`)
                        data-inline-rename={renamePencil ? "" : undefined}
                        className="w-full px-2 py-0.5 text-sm font-medium bg-background outline-none border-b border-primary"
                      />
                    ) : (
                      <span
                        className="block truncate px-2 py-0.5 rounded-md text-sm font-medium"
                        data-staff-name
                        style={{ direction: "ltr", unicodeBidi: "plaintext" }}
                      >
                        {user.name}
                      </span>
                    )}
                    <QualificationTags
                      ids={user.qualificationIds}
                      compact={compactRows}
                      className={compactRows ? "flex-none" : "px-2"}
                    />
                  </div>
                  {/* Row end (current layouts): one fixed slot. It holds the shift counter, and on hover the
                      rename pencil takes that same spot, so the pencil is always in one place and every
                      row leaves the name the same room. Touch screens (no hover): the counter and a 40px
                      pencil sit side by side, both always visible. */}
                  {renamePencil && !inStaffMulti && (
                    <span
                      data-staff-end-slot
                      className="relative flex-none inline-flex items-center justify-center min-w-7 h-7 [@media(hover:none)]:gap-1"
                    >
                      {assignments && hasAnyAssignments() && assignmentCount > 0 && (
                        <span
                          className={`pill text-[11px] font-medium tabular-nums px-2 py-0.5 rounded-full flex-shrink-0 bg-primary-soft text-primary${
                            isEditingThis
                              ? ""
                              : " group-hover:invisible [@media(hover:none)]:!visible"
                          }`}
                          dir="ltr"
                        >
                          {assignmentCount}
                        </span>
                      )}
                      {!isEditingThis && (
                    <button
                      type="button"
                      data-testid={`rename-staff-${user.id}`}
                      data-rename-staff
                      aria-label={t("editUserName")}
                      title={t("editUserName")}
                      onClick={(e) => {
                        e.stopPropagation();
                        startEdit(user);
                        trackEvent("user-rename-start", { surface: "desktop" });
                      }}
                      // mouse: shown on hover; touch screens (no hover): always shown, beside the counter, 40px
                      className="absolute inset-0 m-auto h-7 w-7 inline-flex items-center justify-center rounded-control text-muted-foreground hover:text-foreground hover:bg-accent transition-opacity opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:m-0 [@media(hover:none)]:h-10 [@media(hover:none)]:w-10"
                    >
                      <IconPencil size={14} />
                    </button>
                      )}
                    </span>
                  )}
                  {(!renamePencil || inStaffMulti) && assignments && hasAnyAssignments() && assignmentCount > 0 && (
                    <span
                      className="pill text-[11px] font-medium tabular-nums px-2 py-0.5 rounded-full flex-shrink-0 bg-primary-soft text-primary"
                      dir="ltr"
                    >
                      {assignmentCount}
                    </span>
                  )}
                  {inStaffMulti && (
                    <button
                      type="button"
                      onClick={(e) => handleCheckClick(e, user.id)}
                      aria-label={isChecked ? t("deselectAllUsers") : t("selectAllUsers")}
                      className={`check-mark flex-shrink-0 grid place-items-center w-[18px] h-[18px] rounded border-[1.5px] transition-colors ${
                        isChecked
                          ? "bg-primary border-primary text-primary-foreground"
                          : "bg-background border-border-strong text-transparent"
                      }`}
                    >
                      <IconCheck size={10} stroke={3} />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
