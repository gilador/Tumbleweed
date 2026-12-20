import { IconSortDescending, IconCheck, IconPlus, IconSearch, IconTrash, IconX } from "@tabler/icons-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRecoilState } from "recoil";
import { useTranslation } from "react-i18next";
import { BulkSelectionBar } from "./BulkSelectionBar";
import { STAFF_SORT_MODES, type StaffSortMode } from "../service/staffSort";
import { staffSearchState } from "../stores/selectionStore";

const SORT_LABEL_KEYS: Record<StaffSortMode, string> = {
  "name-asc": "staffSort.nameAsc",
  "name-desc": "staffSort.nameDesc",
  "assignments-desc": "staffSort.assignmentsDesc",
  "assignments-asc": "staffSort.assignmentsAsc",
};

/**
 * Current layouts: the staff list's display order. A 26px icon button opening a small radio menu.
 * The menu closes itself on Escape (ShiftManager's page Esc handler treats an open menu as an
 * overlay and leaves it alone), on an outside click and on a choice (focus back to the button).
 * The phone's Staff tab reuses it with a 44px trigger, menu opening from the button's end edge and 44px items;
 * without those props the desktop rendering is unchanged.
 */
export function StaffSortMenu({
  value,
  onChange,
  triggerClassName,
  iconSize = 14,
  menuAlign = "start",
  itemClassName,
}: {
  value: StaffSortMode;
  onChange: (mode: StaffSortMode) => void;
  /** Replaces the trigger's classes (the phone's 44px icon button). */
  triggerClassName?: string;
  iconSize?: number;
  /** "end": the menu is anchored at the button's end edge (a button at a row's end, so it opens inward). */
  menuAlign?: "start" | "end";
  /** Extra classes for each menu item (the phone: 44px tall). */
  itemClassName?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close(true);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Opened at the button's start edge; nudged back inside the staff box (or the viewport) if it spills.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    menu.style.transform = "";
    const box = wrapRef.current?.closest("[data-testid=staff-section]")?.getBoundingClientRect();
    const minX = Math.max(box?.left ?? 0, 4);
    const maxX = Math.min(box?.right ?? window.innerWidth, window.innerWidth - 4);
    const r = menu.getBoundingClientRect();
    let dx = 0;
    if (r.right > maxX) dx = maxX - r.right;
    if (r.left + dx < minX) dx = minX - r.left;
    if (dx !== 0) menu.style.transform = `translateX(${dx}px)`;
    menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, [open]);

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitemradio]") ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = (at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
    items[next]?.focus();
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        data-testid="staff-sort"
        aria-label={t("sortStaff")}
        title={t("sortStaff")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={triggerClassName ?? `inline-flex items-center justify-center h-[26px] w-[26px] rounded-control border border-border text-foreground hover:bg-muted ${open ? "bg-muted" : "bg-background"}`}
      >
        <IconSortDescending size={iconSize} />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t("sortStaff")}
          data-testid="staff-sort-menu"
          onKeyDown={onMenuKeyDown}
          className={`absolute top-full ${menuAlign === "end" ? "end-0" : "start-0"} mt-1 w-max min-w-[10rem] bg-popover text-popover-foreground border rounded-lg shadow-lg z-50 p-1`}
        >
          {STAFF_SORT_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              role="menuitemradio"
              aria-checked={mode === value}
              tabIndex={-1}
              onClick={() => {
                onChange(mode);
                close(true);
              }}
              className={`flex w-full items-center gap-2 px-2 py-1.5 rounded-md text-sm text-start whitespace-nowrap hover:bg-accent focus:bg-accent focus:outline-none${itemClassName ? ` ${itemClassName}` : ""}`}
            >
              <span className="inline-flex w-4 justify-center flex-none">
                {mode === value && <IconCheck size={14} />}
              </span>
              {t(SORT_LABEL_KEYS[mode])}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface StaffSectionHeaderProps {
  staffCount: number;
  avgShifts: number;
  onAdd: () => void;
  allUserIds: string[];
  onBulkDelete: (ids: string[]) => void;
  /** Layout prototype (narrow staff column): the selection bar gets its own row under the add button. */
  stacked?: boolean;
  /** Short viewport / desktop arrangement C: the title joins the add-button row and the stats text is hidden. */
  compact?: boolean;
  /** compact only (arrangement C): the staff count shows right after the title as a quiet number. */
  showCount?: boolean;
  /** The selection bar is rendered elsewhere (a footer of the staff box), so the header renders neither it nor its wrapper. */
  hideSelectionBar?: boolean;
  /** Current layouts: the staff list's display order; with onSortChange, a sort menu follows the add button. */
  sortMode?: StaffSortMode;
  onSortChange?: (mode: StaffSortMode) => void;
  /** Current layouts: a Clear button after the add button (only with staff) that asks to remove everyone. */
  onClearAll?: () => void;
  /** Current layouts: how many staff match the search; while a query is set the count reads `{matches}/{total}`. */
  matchCount?: number;
}

export function StaffSectionHeader({
  staffCount,
  avgShifts,
  onAdd,
  allUserIds,
  onBulkDelete,
  stacked = false,
  compact = false,
  showCount = false,
  hideSelectionBar = false,
  sortMode,
  onSortChange,
  onClearAll,
  matchCount,
}: StaffSectionHeaderProps) {
  const { t } = useTranslation();
  // Current layouts (with the sort menu): a search toggle opens a search row under the controls row.
  // The query lives in `staffSearchState` (ShiftManager filters the list by it); closing always clears it.
  const searchEnabled = Boolean(sortMode && onSortChange);
  const [search, setSearch] = useRecoilState(staffSearchState);
  const [searchOpen, setSearchOpen] = useState(() => search !== "");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searching = searchEnabled && search.trim() !== "";
  const countText = searching && matchCount !== undefined ? `${matchCount}/${staffCount}` : staffCount;

  const closeSearch = () => {
    setSearch("");
    setSearchOpen(false);
  };

  // Escape: a query is cleared first (the row stays open), an empty field closes the row. Either way
  // the page's own Escape (unselect / exit edit, service/escapeAction) must not also run.
  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (search !== "") setSearch("");
    else closeSearch();
  };

  return (
    <>
      {!compact && (
      <div className={`flex gap-3 mb-2 flex-none ${stacked ? "items-center flex-wrap min-h-7" : "items-baseline"}`}>
        <h2 className="text-base font-bold m-0">{t("staff")}</h2>
        <span
          className="text-xs text-muted-foreground inline-flex items-center gap-1.5 tabular-nums"
          dir="ltr"
        >
          <span>
            <b className="text-foreground font-semibold me-1">{staffCount}</b>{" "}
            {t("staffLabel")}
          </span>
          <span className="text-border-strong">·</span>
          <span>
            <b className="text-foreground font-semibold me-1">{avgShifts}</b>{" "}
            {t("avgShiftsLabel")}
          </span>
        </span>
      </div>
      )}
      <div
        data-testid="staff-controls-row"
        className={`flex items-center ${compact ? "gap-x-1.5 gap-y-2" : "gap-2"} flex-none ${stacked ? `flex-wrap ${compact ? "pb-2" : "pb-3"}` : compact ? "flex-wrap px-1 pb-2" : "px-1 pb-2"}`}
      >
        {compact && <h2 className="text-base font-bold m-0 whitespace-nowrap">{t("staff")}</h2>}
        {compact && showCount && (
          <span className="text-sm text-muted-foreground tabular-nums">{countText}</span>
        )}
        <button
          type="button"
          onClick={onAdd}
          className={`inline-flex items-center gap-1 h-[26px] px-3 rounded-control border border-border bg-background text-foreground text-xs font-medium hover:bg-muted${compact ? " whitespace-nowrap" : ""}`}
        >
          <IconPlus size={13} />
          {t("addUserShort")}
        </button>
        {/* Clear and sort wrap as one unit (short layout: together on the second line) */}
        {((onClearAll && staffCount > 0) || (sortMode && onSortChange)) && (
          <div className="flex items-center gap-x-1.5">
            {onClearAll && staffCount > 0 && (
              <button
                type="button"
                data-testid="staff-clear"
                aria-label={t("clear")}
                title={t("clear")}
                onClick={onClearAll}
                className="inline-flex items-center justify-center h-[26px] w-[26px] rounded-control border border-border bg-background text-foreground hover:bg-muted"
              >
                <IconTrash size={14} />
              </button>
            )}
            {sortMode && onSortChange && <StaffSortMenu value={sortMode} onChange={onSortChange} />}
            {searchEnabled && (
              <button
                type="button"
                data-testid="staff-search-toggle"
                aria-label={t("searchStaff")}
                title={t("searchStaff")}
                aria-expanded={searchOpen}
                onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
                className={`inline-flex items-center justify-center h-[26px] w-[26px] rounded-control border border-border text-foreground hover:bg-muted ${searchOpen ? "bg-muted" : "bg-background"}`}
              >
                <IconSearch size={14} />
              </button>
            )}
          </div>
        )}
        {!hideSelectionBar && (
        <div className={compact ? "basis-full min-w-0 empty:hidden" : stacked ? "basis-full min-w-0 -mx-2 empty:hidden [&_button]:whitespace-nowrap [&_span]:whitespace-nowrap [&>div]:h-auto [&>div]:min-h-[26px] [&>div]:flex-wrap [&>div]:gap-y-1" : "flex-1 min-w-0"}>
          <BulkSelectionBar
            kind="staff"
            total={staffCount}
            allIds={allUserIds}
            onBulkDelete={onBulkDelete}
            inline
            compact={compact}
          />
        </div>
        )}
      </div>
      {searchEnabled && searchOpen && (
        <div data-testid="staff-search-row" className={`flex-none pb-2 ${stacked ? "" : "px-1"}`}>
          <div className="relative flex items-center">
            <IconSearch
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute start-2.5 text-muted-foreground"
            />
            <input
              ref={searchInputRef}
              type="text"
              role="searchbox"
              data-testid="staff-search-input"
              aria-label={t("searchStaff")}
              placeholder={t("searchStaffPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={onSearchKeyDown}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              className="h-8 w-full min-w-0 rounded-control border-0 bg-muted ps-8 pe-8 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {search !== "" && (
              <button
                type="button"
                data-testid="staff-search-clear"
                aria-label={t("clearSearch")}
                title={t("clearSearch")}
                onClick={() => {
                  setSearch("");
                  searchInputRef.current?.focus();
                }}
                className="absolute end-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-background"
              >
                <IconX size={14} />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
