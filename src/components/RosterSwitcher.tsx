import { useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { IconPlus, IconTrash, IconPencil, IconCheck, IconX, IconChevronDown } from "@tabler/icons-react";
import { MAX_ROSTERS } from "../models";
import { useRosterActions } from "../hooks/useRosterActions";
import { useIsMobile } from "../hooks/useIsMobile";
import { useBackToClose } from "../hooks/useBackToClose";
import { Button } from "@/components/elements/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";

const ROSTER_COLORS = [
  "#6366f1", // indigo
  "#f59e0b", // amber
  "#10b981", // emerald
  "#ef4444", // red
  "#8b5cf6", // violet
  "#06b6d4", // cyan
  "#f97316", // orange
  "#ec4899", // pink
];

export function getRosterColor(index: number): string {
  return ROSTER_COLORS[index % ROSTER_COLORS.length];
}

export function RosterDot({ index }: { index: number }) {
  return (
    <span
      className="inline-block w-2.5 h-2.5 rounded-full flex-shrink-0"
      style={{ backgroundColor: getRosterColor(index) }}
    />
  );
}

/** `showCount={false}` drops the "(n)" roster count where room is tight (the phone top bar). */
export function RosterSwitcher({ showCount = true }: { showCount?: boolean } = {}) {
  const { t } = useTranslation();
  const actions = useRosterActions();
  const { state, activeRoster, addRoster, removeRoster } = actions;
  const [isOpen, setIsOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);
  // A roster's trash button asks first: deleting it loses its posts, shifts, assignments and availability.
  const [pendingRemoveRosterId, setPendingRemoveRosterId] = useState<string | null>(null);
  const pendingRemoveRoster = state.rosters.find((r) => r.id === pendingRemoveRosterId) ?? null;
  // Phone shell: the back button closes the dropdown and the delete confirmation instead of leaving the app.
  const inPhoneShell = useIsMobile();
  useBackToClose(isOpen, () => setIsOpen(false), inPhoneShell);
  useBackToClose(pendingRemoveRosterId !== null, () => setPendingRemoveRosterId(null), inPhoneShell);

  // Close dropdown on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setEditingId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // A rename input in the menu handles its own Esc (cancels the rename only).
      if (e.target instanceof Element && e.target.closest("input")) return;
      e.preventDefault();
      setIsOpen(false);
      setEditingId(null);
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isOpen]);

  // The state updates live in useRosterActions (shared with the desktop roster tabs); this
  // component only adds its own UI state on top.
  const switchRoster = (rosterId: string) => {
    if (rosterId === state.activeRosterId) return;
    actions.switchRoster(rosterId);
    setIsOpen(false);
  };

  const renameRoster = (rosterId: string, newName: string) => {
    actions.renameRoster(rosterId, newName);
    setEditingId(null);
  };

  const activeRosterIndex = state.rosters.findIndex((r) => r.id === state.activeRosterId);
  const displayName = activeRoster.name || t("roster");

  return (
    <div className="relative min-w-0 max-w-full w-fit" ref={dropdownRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex max-w-full items-center gap-1.5 text-sm bg-muted hover:bg-accent px-3 py-1 rounded-control transition-colors"
      >
        <RosterDot index={activeRosterIndex} />
        <span className="font-medium truncate min-w-0 max-w-[120px]">{displayName}</span>
        {showCount && state.rosters.length > 1 && (
          <span className="text-muted-foreground flex-none">({state.rosters.length})</span>
        )}
        <IconChevronDown size={16} className={`flex-none text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div role="menu" className="absolute start-0 top-full mt-1 z-50 bg-popover text-popover-foreground border border-border rounded-md shadow-lg py-1 min-w-[200px]">
          {state.rosters.map((roster, rosterIdx) => (
            <div
              key={roster.id}
              className={`flex items-center gap-1.5 px-2 py-1.5 text-sm hover:bg-accent ${
                roster.id === state.activeRosterId ? "bg-accent/50 font-medium" : ""
              }`}
            >
              <RosterDot index={rosterIdx} />
              {editingId === roster.id ? (
                <div className="flex items-center gap-1 flex-1">
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") renameRoster(roster.id, editingName);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    className="flex-1 px-1 py-0.5 border rounded text-xs"
                    autoFocus
                  />
                  <button
                    onClick={() => renameRoster(roster.id, editingName)}
                    className="inline-flex items-center justify-center p-0.5 hover:bg-accent rounded-control"
                  >
                    <IconCheck size={14} />
                  </button>
                  <button
                    onClick={() => setEditingId(null)}
                    className="inline-flex items-center justify-center p-0.5 hover:bg-accent rounded-control"
                  >
                    <IconX size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    onClick={() => switchRoster(roster.id)}
                    className="flex-1 text-start truncate"
                  >
                    {roster.name || t("roster")}
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingId(roster.id);
                      setEditingName(roster.name);
                    }}
                    className="inline-flex items-center justify-center p-0.5 hover:bg-accent rounded-control opacity-0 group-hover:opacity-100"
                    style={{ opacity: 1 }}
                  >
                    <IconPencil size={12} className="text-muted-foreground" />
                  </button>
                  {state.rosters.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsOpen(false);
                        setPendingRemoveRosterId(roster.id);
                      }}
                      className="inline-flex items-center justify-center p-0.5 hover:bg-red-100 rounded-control"
                    >
                      <IconTrash size={12} className="text-red-400" />
                    </button>
                  )}
                </>
              )}
            </div>
          ))}

          {state.rosters.length < MAX_ROSTERS && (
            <>
              <div className="border-t border-border my-1" />
              <button
                onClick={addRoster}
                className="flex items-center gap-2 px-2 py-1.5 text-sm text-primary hover:bg-accent w-full"
              >
                <IconPlus size={14} />
                {t("addRoster")}
              </button>
            </>
          )}
        </div>
      )}

      <Dialog
        open={pendingRemoveRoster !== null}
        onOpenChange={(open) => !open && setPendingRemoveRosterId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("deleteRosterTitle", { name: pendingRemoveRoster?.name || t("roster") })}
            </DialogTitle>
            <DialogDescription>{t("deleteRosterDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" onClick={() => setPendingRemoveRosterId(null)} size="sm">
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              data-testid="roster-delete-confirm"
              onClick={() => {
                if (pendingRemoveRoster) removeRoster(pendingRemoveRoster.id);
                setPendingRemoveRosterId(null);
              }}
              size="sm"
            >
              {t("deleteRosterConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
