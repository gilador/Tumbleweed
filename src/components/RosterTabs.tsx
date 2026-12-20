import {
  ReactNode,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { IconDots, IconPlus } from "@tabler/icons-react";
import { MAX_ROSTERS } from "../models";
import { useRosterActions } from "../hooks/useRosterActions";
import { RosterDot } from "./RosterSwitcher";
import { Button } from "@/components/elements/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";

// No `rounded-control` here: index.css restyles bordered `rounded-control` buttons in the current layouts.
const TAB_BASE =
  "inline-flex items-center gap-1.5 px-3 text-xs whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
/** On the selected tab's wrapper (which holds the tab button and its "more" button). */
const TAB_SELECTED = "h-[30px] font-medium text-foreground bg-background border border-border border-b-0 rounded-t-md";
const TAB_IDLE =
  "h-[30px] text-muted-foreground border border-transparent border-b-0 rounded-t-md hover:text-foreground hover:bg-muted";

interface MenuState {
  rosterId: string;
  /** Distance from the row's start edge to the tab's start edge (direction-aware). */
  offset: number;
}

/**
 * Desktop roster tabs: the first row of the roster box. One tab per roster, a "+" to add one, a
 * `status` slot (the status notice) and an `end` slot (day/week, shift times while the weekly grid
 * shows, share). Rename and delete live in a small menu (right-click on any tab, or the "more"
 * button inside the selected tab).
 *
 * Space: the end buttons never shrink. The status slot gives way first (shrink 1000, down to 0; its
 * notice truncates), and only then does the tab list shrink (its tabs scroll sideways).
 */
export function RosterTabs({ status, end }: { status?: ReactNode; end?: ReactNode }) {
  const { t } = useTranslation();
  const { state, switchRoster, addRoster, removeRoster, renameRoster } = useRosterActions();
  const rosters = state.rosters;
  const activeId = state.activeRosterId;

  const rowRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef(new Map<string, HTMLElement>());
  const focusAfterSwitch = useRef<string | null>(null);

  const [menu, setMenu] = useState<MenuState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  // Guards the blur that follows Enter/Esc (the input unmounts) from saving a second time.
  const editingRef = useRef<string | null>(null);
  const [pendingRemoveRosterId, setPendingRemoveRosterId] = useState<string | null>(null);
  const pendingRemoveRoster = rosters.find((r) => r.id === pendingRemoveRosterId) ?? null;

  // Keyboard switching moves focus to the newly selected tab once it has rendered.
  useEffect(() => {
    const id = focusAfterSwitch.current;
    if (id && id === activeId) {
      focusAfterSwitch.current = null;
      tabRefs.current.get(id)?.focus();
    }
  }, [activeId]);

  // Menu: closes on outside mousedown, on Esc (taken from the page-level Esc handler) and when the tabs scroll.
  useEffect(() => {
    if (!menu) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      // the "more" button toggles the menu itself
      if (target instanceof Element && target.closest('[data-testid="roster-tab-menu"]')) return;
      setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      const id = menu.rosterId;
      setMenu(null);
      tabRefs.current.get(id)?.focus();
    };
    const list = listRef.current;
    const onScroll = () => setMenu(null);
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKey);
    list?.addEventListener("scroll", onScroll);
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKey);
      list?.removeEventListener("scroll", onScroll);
    };
  }, [menu]);

  const isRtl = () => !!listRef.current && getComputedStyle(listRef.current).direction === "rtl";

  /**
   * The menu is a child of the row root (relative, not a scroll container), so the horizontally
   * scrolling tab list cannot clip it; it is placed from the tab's measured position.
   */
  const openMenu = (rosterId: string) => {
    const row = rowRef.current;
    const tab = tabRefs.current.get(rosterId);
    let offset = 0;
    if (row && tab) {
      const r = row.getBoundingClientRect();
      const b = (tab.closest("[data-roster-tab]") ?? tab).getBoundingClientRect();
      offset = Math.max(0, isRtl() ? r.right - b.right : b.left - r.left);
    }
    setMenu({ rosterId, offset });
  };

  const toggleMenu = (rosterId: string) => {
    if (menu?.rosterId === rosterId) setMenu(null);
    else openMenu(rosterId);
  };

  const selectAndFocus = (rosterId: string) => {
    if (rosterId === activeId) {
      tabRefs.current.get(rosterId)?.focus();
      return;
    }
    focusAfterSwitch.current = rosterId;
    switchRoster(rosterId);
  };

  const onListKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // only on the tabs themselves: never while renaming (the input) or from the "more" button
    if (!(e.target instanceof HTMLElement) || e.target.getAttribute("role") !== "tab") return;
    if (e.target.tagName !== "BUTTON") return;
    const index = rosters.findIndex((r) => r.id === activeId);
    if (index < 0 || rosters.length === 0) return;
    let next: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      // ArrowRight moves forward in LTR and backward in RTL
      const forward = (e.key === "ArrowRight") !== isRtl();
      next = (index + (forward ? 1 : -1) + rosters.length) % rosters.length;
    } else if (e.key === "Home") {
      next = 0;
    } else if (e.key === "End") {
      next = rosters.length - 1;
    }
    if (next === null) return;
    e.preventDefault();
    selectAndFocus(rosters[next].id);
  };

  const handleAdd = () => {
    const newId = addRoster();
    // the dropdown stays on the current roster after adding; the tabs open the new one
    if (newId) switchRoster(newId);
  };

  const startRename = (rosterId: string) => {
    const roster = rosters.find((r) => r.id === rosterId);
    if (!roster) return;
    setMenu(null);
    editingRef.current = rosterId;
    setEditingId(rosterId);
    setEditingName(roster.name);
  };

  const finishRename = (save: boolean) => {
    const id = editingRef.current;
    if (!id) return;
    editingRef.current = null;
    const trimmed = editingName.trim();
    if (save && trimmed) renameRoster(id, trimmed);
    setEditingId(null);
  };

  const menuRoster = menu ? rosters.find((r) => r.id === menu.rosterId) ?? null : null;

  return (
    <div
      ref={rowRef}
      data-testid="roster-tabs-row"
      className="relative flex flex-none items-end min-w-0 border-b border-border"
    >
      {/* -mb-px: the tabs sit on the row's hairline, so the selected one opens onto the content below */}
      <div
        ref={listRef}
        role="tablist"
        aria-label={t("rosterTabsLabel")}
        onKeyDown={onListKeyDown}
        className="flex min-w-0 items-end gap-0.5 overflow-x-auto -mb-px [&::-webkit-scrollbar]:hidden"
        style={{ scrollbarWidth: "none" }}
      >
        {rosters.map((roster, index) => {
          const selected = roster.id === activeId;
          const editing = editingId === roster.id;
          const name = roster.name || t("roster");
          const setRef = (el: HTMLElement | null) => {
            if (el) tabRefs.current.set(roster.id, el);
            else tabRefs.current.delete(roster.id);
          };
          const onContextMenu = (e: ReactMouseEvent) => {
            e.preventDefault();
            if (!editing) openMenu(roster.id);
          };
          const label = editing ? (
            <input
              type="text"
              data-inline-rename=""
              aria-label={t("contextMenu.rename")}
              value={editingName}
              onChange={(e) => setEditingName(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={() => finishRename(true)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  finishRename(true);
                } else if (e.key === "Escape") {
                  // cancels the rename only; the page-level Esc handler must not also act
                  e.preventDefault();
                  e.stopPropagation();
                  finishRename(false);
                }
              }}
              className="text-xs"
              style={{ fieldSizing: "content", minWidth: "3rem", maxWidth: "160px" } as CSSProperties}
              autoFocus
            />
          ) : (
            <span className="truncate max-w-[160px]">{name}</span>
          );

          // While renaming, the tab is not a button (a text field cannot sit inside one).
          const tab = editing ? (
            <div
              ref={setRef}
              role="tab"
              aria-selected={selected}
              data-testid={`roster-tab-${roster.id}`}
              className={`${TAB_BASE} ${selected ? "h-full" : TAB_IDLE}`}
            >
              <RosterDot index={index} />
              {label}
            </div>
          ) : (
            <button
              ref={setRef}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-testid={`roster-tab-${roster.id}`}
              onClick={() => switchRoster(roster.id)}
              // the selected tab's wrapper takes the right-click (covering its "more" button too)
              onContextMenu={selected ? undefined : onContextMenu}
              className={`${TAB_BASE} ${selected ? "h-full" : TAB_IDLE}`}
            >
              <RosterDot index={index} />
              {label}
            </button>
          );

          if (!selected) {
            return (
              <div key={roster.id} role="presentation" data-roster-tab="" className="flex flex-none">
                {tab}
              </div>
            );
          }

          // The selected tab: a wrapper with the tab's border and background holding the tab button
          // and its "more" button side by side (a button cannot contain a button).
          return (
            <div
              key={roster.id}
              role="presentation"
              data-roster-tab=""
              onContextMenu={editing ? undefined : onContextMenu}
              className={`flex flex-none items-center ${TAB_SELECTED}`}
            >
              {tab}
              {!editing && (
                <button
                  type="button"
                  data-testid="roster-tab-menu"
                  aria-haspopup="menu"
                  aria-expanded={menu?.rosterId === roster.id}
                  aria-label={t("rosterActions")}
                  title={t("rosterActions")}
                  onClick={() => toggleMenu(roster.id)}
                  className="inline-flex items-center justify-center w-5 h-5 -ms-2 me-1.5 rounded-sm text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <IconDots size={14} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {rosters.length < MAX_ROSTERS && (
        <button
          type="button"
          data-testid="roster-tab-add"
          aria-label={t("addRoster")}
          title={t("addRoster")}
          onClick={handleAdd}
          className="inline-flex flex-none items-center justify-center h-[30px] px-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-t-md"
        >
          <IconPlus size={14} />
        </button>
      )}

      {/* h-[30px] pb-1: centred on the end buttons, never taller than a tab, so the row keeps its
          height whether or not a notice shows */}
      <div
        data-testid="roster-tabs-status"
        className="ms-auto flex min-w-0 shrink-[1000] items-center h-[30px] ps-2 pb-1"
      >
        {status}
      </div>
      <div className="flex flex-none items-center gap-1 ps-1 pb-1">{end}</div>

      {menu && menuRoster && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={menuRoster.name || t("roster")}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
            const at = items.indexOf(document.activeElement as HTMLElement);
            const step = e.key === "ArrowDown" ? 1 : -1;
            items[(at + step + items.length) % items.length]?.focus();
          }}
          className="absolute start-0 top-full mt-1 z-50 bg-popover text-popover-foreground border border-border rounded-md shadow-lg py-1 min-w-[140px]"
          style={{ insetInlineStart: menu.offset }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => startRename(menuRoster.id)}
            className="flex w-full items-center px-3 py-1.5 text-sm text-start hover:bg-accent focus-visible:outline-none focus-visible:bg-accent"
          >
            {t("contextMenu.rename")}
          </button>
          {rosters.length > 1 && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(null);
                setPendingRemoveRosterId(menuRoster.id);
              }}
              className="flex w-full items-center px-3 py-1.5 text-sm text-start text-destructive hover:bg-accent focus-visible:outline-none focus-visible:bg-accent"
            >
              {t("contextMenu.delete")}
            </button>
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
