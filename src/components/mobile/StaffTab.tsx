import { useState } from "react";
import { useTranslation } from "react-i18next";
import { UserShiftData } from "../../models";
import { IconPlus, IconChevronRight, IconCheck, IconX, IconTrash, IconDotsVertical, IconSearch, IconCertificate } from "@tabler/icons-react";
import { useMultiSelect } from "../../stores/selectionStore";
import { useLongPress } from "../../hooks/useLongPress";
import { trackEvent } from "../../lib/analytics";
import { filterStaffBySearch } from "../../service/staffSearch";
import { countAssignments, readStaffSort, sortStaff, writeStaffSort, type StaffSortMode } from "../../service/staffSort";
import { StaffSortMenu } from "../StaffSectionHeader";
import { QualificationTags } from "../qualifications/QualificationTag";
import { useBackToClose } from "../../hooks/useBackToClose";
import { useManageQualificationsDialog } from "../../hooks/useManageQualificationsDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../elements/dialog";
import { Button } from "../elements/button";

interface StaffTabProps {
  userShiftData: UserShiftData[];
  assignments: (string | null)[][];
  onSelectUser: (userId: string) => void;
  onAddUser: () => void;
  onUpdateUserName: (userId: string, newName: string) => void;
  /** Removes every staff member; the trash button (only with staff) asks first. */
  onClearAll?: () => void;
}

export function StaffTab({
  userShiftData,
  assignments,
  onSelectUser,
  onAddUser,
  onUpdateUserName,
  onClearAll,
}: StaffTabProps) {
  const { t } = useTranslation();
  const manageQualifications = useManageQualificationsDialog();
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  // Display order: the same remembered preference as the desktop staff box (the stored order never changes).
  const [staffSort, setStaffSort] = useState<StaffSortMode>(readStaffSort);
  const changeStaffSort = (mode: StaffSortMode) => {
    setStaffSort(mode);
    writeStaffSort(mode);
  };
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);
  // The phone's back button closes the clear-all confirmation instead of leaving the app.
  useBackToClose(isClearDialogOpen, () => setIsClearDialogOpen(false));
  // Search by name: the phone's own query (the desktop staff box keeps a separate one).
  const [search, setSearch] = useState("");
  // Sorted first (as on desktop), then filtered by the search; rows, long press and multi-select use this list.
  const sortedStaff = sortStaff(
    userShiftData.map((u) => ({ id: u.user.id, name: u.user.name, data: u })),
    (userId) => countAssignments(assignments, userId),
    staffSort
  ).map((r) => r.data);
  const visibleStaff = filterStaffBySearch(sortedStaff, search, (u) => u.user.name);
  const {
    inMulti,
    isMultiChecked,
    enterMulti,
    toggleInMulti,
  } = useMultiSelect();
  const inStaffMulti = inMulti("staff");

  // Row actions (rename, and delete from the edit row): opened by a long press or by the row's "more" button.
  const openRowActions = (userId: string) => {
    const userData = userShiftData.find((u) => u.user.id === userId);
    if (userData === undefined) return;
    setEditingUserId(userId);
    setEditingName(userData.user.name);
  };

  const longPress = useLongPress({
    onLongPress: (target) => {
      const el = target as HTMLElement;
      const row = el.closest("[data-staff-row-id]") as HTMLElement | null;
      if (row === null) return;
      const userId = row.getAttribute("data-staff-row-id");
      if (userId === null) return;
      if (inStaffMulti) return;
      if (editingUserId !== null) return;
      openRowActions(userId);
    },
  });

  const getAssignmentCount = (userId: string): number => {
    let count = 0;
    for (const postAssignments of assignments) {
      for (const assignedUserId of postAssignments) {
        if (assignedUserId === userId) count++;
      }
    }
    return count;
  };

  return (
    <div className="px-4 py-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between min-h-[44px]">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-bold">{t("staff")}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="staff-manage-qualifications"
            aria-label={t("manageQualifications")}
            title={t("manageQualifications")}
            onClick={() => manageQualifications.open("staff-header")}
            className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
          >
            <IconCertificate size={18} className="text-muted-foreground" />
          </button>
          {userShiftData.length > 0 && (
            <>
              <StaffSortMenu
                value={staffSort}
                onChange={changeStaffSort}
                triggerClassName="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center text-muted-foreground"
                iconSize={18}
                menuAlign="end"
                itemClassName="min-h-[44px]"
              />
              {onClearAll && (
                <button
                  type="button"
                  data-testid="staff-clear"
                  aria-label={t("clear")}
                  title={t("clear")}
                  onClick={() => setIsClearDialogOpen(true)}
                  className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                >
                  <IconTrash size={18} className="text-muted-foreground" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Search by name (only with staff): 44px tall, 16px text so iOS does not zoom on focus */}
      {userShiftData.length > 0 && (
        <div className="relative flex items-center">
          <IconSearch
            size={18}
            aria-hidden="true"
            className="pointer-events-none absolute start-3 text-muted-foreground"
          />
          <input
            type="text"
            role="searchbox"
            data-testid="staff-search-input"
            aria-label={t("searchStaff")}
            placeholder={t("searchStaffPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            className="h-11 w-full min-w-0 rounded-lg border-0 bg-muted ps-10 pe-11 text-base text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {search !== "" && (
            <button
              type="button"
              data-testid="staff-search-clear"
              aria-label={t("clearSearch")}
              title={t("clearSearch")}
              onClick={() => setSearch("")}
              className="absolute end-0 h-11 w-11 flex items-center justify-center rounded-lg text-muted-foreground"
            >
              <IconX size={18} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Staff List */}
      {userShiftData.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <p className="text-sm">{t("noStaffYet")}</p>
          <p className="text-xs mt-1">{t("tapToAddFirstStaff")}</p>
        </div>
      ) : visibleStaff.length === 0 ? (
        <p data-testid="staff-no-match" className="px-1 py-6 text-center text-sm text-muted-foreground">
          {t("searchStaffNone")}
        </p>
      ) : (
        <div className="space-y-1">
          {visibleStaff.map((userData) => {
            const assignmentCount = getAssignmentCount(userData.user.id);
            const isEditing = editingUserId === userData.user.id;
            const isChecked = isMultiChecked(userData.user.id, "staff");
            const containerCls = [
              "flex items-center min-h-[52px] rounded-lg border no-touch-callout select-none",
              isChecked ? "bg-primary/10 border-primary" : "border-border",
            ].join(" ");

            return (
              <div
                key={userData.user.id}
                data-staff-row-id={userData.user.id}
                className={containerCls}
                onPointerDown={isEditing ? undefined : longPress.onPointerDown}
                onPointerMove={isEditing ? undefined : longPress.onPointerMove}
                onPointerUp={isEditing ? undefined : longPress.onPointerUp}
                onPointerCancel={isEditing ? undefined : longPress.onPointerCancel}
                onContextMenu={isEditing ? undefined : longPress.onContextMenu}
              >
                {isEditing ? (
                  <div className="flex-1 min-w-0 flex items-center gap-1 px-2 py-2">
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="min-w-0 flex-1 px-3 py-2 border border-border rounded-md text-sm bg-background text-foreground"
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      data-testid="edit-staff-name-input"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const trimmed = editingName.trim();
                          if (trimmed && trimmed !== userData.user.name) {
                            onUpdateUserName(userData.user.id, trimmed);
                          }
                          setEditingUserId(null);
                        }
                        if (e.key === "Escape") {
                          setEditingUserId(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      aria-label={t("saveName")}
                      title={t("saveName")}
                      onClick={() => {
                        const trimmed = editingName.trim();
                        if (trimmed && trimmed !== userData.user.name) {
                          onUpdateUserName(userData.user.id, trimmed);
                        }
                        setEditingUserId(null);
                      }}
                      className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                    >
                      <IconCheck size={18} className="text-primary" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={t("cancel")}
                      title={t("cancel")}
                      onClick={() => setEditingUserId(null)}
                      className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                    >
                      <IconX size={18} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="edit-staff-delete"
                      aria-label={t("delete")}
                      title={t("delete")}
                      onClick={() => {
                        setEditingUserId(null);
                        enterMulti([userData.user.id], "staff");
                        trackEvent("staff-multi-select-entered", {
                          source: "mobile-edit-delete",
                        });
                      }}
                      className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                    >
                      <IconTrash size={18} className="text-destructive" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={(e) => {
                      if (longPress.justLongPressed()) {
                        e.preventDefault();
                        return;
                      }
                      if (inStaffMulti) {
                        toggleInMulti(userData.user.id);
                        return;
                      }
                      onSelectUser(userData.user.id);
                    }}
                    className="flex-1 flex items-center justify-between px-4 py-2 min-h-[52px] text-start"
                  >
                    {userData.user.qualificationIds?.length ? (
                      <span className="flex min-w-0 flex-col items-start gap-0.5 pe-2">
                        <span className="max-w-full break-words text-sm font-medium">{userData.user.name}</span>
                        <QualificationTags ids={userData.user.qualificationIds} />
                      </span>
                    ) : (
                      <span className="text-sm font-medium">
                        {userData.user.name}
                      </span>
                    )}
                    <div className="flex items-center gap-2">
                      {assignmentCount > 0 && (
                        <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">
                          {assignmentCount}
                        </span>
                      )}
                      {inStaffMulti ? (
                        isChecked ? (
                          <IconCheck size={16} className="text-primary" />
                        ) : (
                          <span className="size-4 rounded-full border border-border" />
                        )
                      ) : (
                        <IconChevronRight size={16} className="text-muted-foreground icon-flip" />
                      )}
                    </div>
                  </button>
                )}
                {/* Visible way to the long-press actions (rename / delete) at the row's end */}
                {!isEditing && !inStaffMulti && (
                  <button
                    type="button"
                    data-testid="staff-row-more"
                    aria-label={t("moreActions")}
                    title={t("moreActions")}
                    // keep the row's long press from starting under the button
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      openRowActions(userData.user.id);
                    }}
                    className="flex-none min-h-[44px] min-w-[44px] me-1 flex items-center justify-center rounded-control text-muted-foreground hover:bg-accent"
                  >
                    <IconDotsVertical size={18} aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {userShiftData.length > 0 && !inStaffMulti && (
        <p data-testid="staff-edit-hint" className="px-1 pt-2 text-xs text-muted-foreground">
          {t("staffLongPressHint")}
        </p>
      )}

      {/* Add soldier FAB */}
      <button
        onClick={onAddUser}
        className="fixed bottom-20 end-4 w-14 h-14 bg-primary text-primary-foreground rounded-full shadow-lg flex items-center justify-center active:scale-95 transition-transform z-10"
      >
        <IconPlus size={24} />
      </button>

      {/* Clear-all confirmation (same layout as the Assignments tab's) */}
      <Dialog open={isClearDialogOpen} onOpenChange={setIsClearDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("clearAllStaffTitle")}</DialogTitle>
            <DialogDescription>
              {t("clearAllStaffDescription", { count: userShiftData.length })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" onClick={() => setIsClearDialogOpen(false)} size="sm">
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              data-testid="staff-clear-confirm"
              onClick={() => {
                onClearAll?.();
                setSearch("");
                setEditingUserId(null);
                setIsClearDialogOpen(false);
              }}
              size="sm"
            >
              {t("clearAllStaffConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
