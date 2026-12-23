import { IconCertificate, IconSortDescending, IconCheck, IconDots, IconPlus, IconSearch, IconTrash, IconX } from "@tabler/icons-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useRecoilState } from "recoil";
import { useTranslation } from "react-i18next";
import { BulkSelectionBar } from "./BulkSelectionBar";
import { STAFF_SORT_MODES, type StaffSortMode } from "../service/staffSort";
import { staffSearchState } from "../stores/selectionStore";
import { useManageQualificationsDialog } from "../hooks/useManageQualificationsDialog";

const SORT_LABEL_KEYS: Record<StaffSortMode, string> = {
  "name-asc": "staffSort.nameAsc",
  "name-desc": "staffSort.nameDesc",
  "assignments-desc": "staffSort.assignmentsDesc",
  "assignments-asc": "staffSort.assignmentsAsc",
};

/**
 * A small menu under its button. It closes itself on Escape (ShiftManager's page Esc handler treats an
 * open menu as an overlay and leaves it alone) and on an outside click; a choice calls `close(true)`,
 * which puts the focus back on the button. Up / Down move between the items.
 */
function useButtonMenu() {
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
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"]') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = (at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
    items[next]?.focus();
  };

  return { open, setOpen, close, wrapRef, buttonRef, menuRef, onMenuKeyDown };
}

/** The sort choices, a check mark on the active one: the phone's sort menu and the desktop "more" menu. */
function SortChoices({
  value,
  onChoose,
  itemClassName,
}: {
  value: StaffSortMode;
  onChoose: (mode: StaffSortMode) => void;
  itemClassName?: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      {STAFF_SORT_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          role="menuitemradio"
          aria-checked={mode === value}
          tabIndex={-1}
          onClick={() => onChoose(mode)}
          className={`flex w-full items-center gap-2 px-2 py-1.5 rounded-md text-sm text-start whitespace-nowrap hover:bg-accent focus:bg-accent focus:outline-none${itemClassName ? ` ${itemClassName}` : ""}`}
        >
          <span className="inline-flex w-4 justify-center flex-none">
            {mode === value && <IconCheck size={14} />}
          </span>
          {t(SORT_LABEL_KEYS[mode])}
        </button>
      ))}
    </>
  );
}

/**
 * The staff list's display order: an icon button opening a small radio menu. The phone's Staff tab uses
 * it, with a 44px trigger, the menu opening from the button's end edge and 44px items; the desktop box
 * has the same choices in its "more" menu (StaffMoreMenu).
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
  const { open, setOpen, close, wrapRef, buttonRef, menuRef, onMenuKeyDown } = useButtonMenu();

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
          <SortChoices
            value={value}
            onChoose={(mode) => {
              onChange(mode);
              close(true);
            }}
            itemClassName={itemClassName}
          />
        </div>
      )}
    </div>
  );
}

/** Current layouts, the header's tools: quiet (no `border` class, so index.css gives them no fill or shadow). */
const QUIET_TOOL =
  "inline-flex items-center justify-center h-7 rounded-control hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const quietTool = (open = false) =>
  `${QUIET_TOOL} ${open ? "bg-muted text-foreground" : "text-muted-foreground"}`;

/** Current layouts: the header's "more" button; its menu has the sort choices and, with staff, "Remove all staff". */
function StaffMoreMenu({
  sortMode,
  onSortChange,
  onClearAll,
}: {
  sortMode: StaffSortMode;
  onSortChange: (mode: StaffSortMode) => void;
  /** Asks to remove everyone; undefined = no such item. */
  onClearAll?: () => void;
}) {
  const { t } = useTranslation();
  const sortHeadingId = useId();
  const { open, setOpen, close, wrapRef, buttonRef, menuRef, onMenuKeyDown } = useButtonMenu();

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        data-testid="staff-more"
        aria-label={t("moreActions")}
        title={t("moreActions")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`${quietTool(open)} w-7`}
      >
        <IconDots size={16} />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t("moreActions")}
          data-testid="staff-more-menu"
          onKeyDown={onMenuKeyDown}
          className="absolute top-full end-0 mt-1 w-max min-w-[10rem] bg-popover text-popover-foreground border rounded-lg shadow-lg z-50 p-1"
        >
          <div role="group" aria-labelledby={sortHeadingId}>
            <div id={sortHeadingId} className="px-2 pt-1 pb-0.5 text-xs text-muted-foreground">
              {t("sortStaff")}
            </div>
            <SortChoices
              value={sortMode}
              onChoose={(mode) => {
                onSortChange(mode);
                close(true);
              }}
            />
          </div>
          {onClearAll && (
            <>
              <div role="separator" className="my-1 border-t border-border" />
              <button
                type="button"
                role="menuitem"
                data-testid="staff-clear"
                tabIndex={-1}
                onClick={() => {
                  close(true);
                  onClearAll();
                }}
                className="flex w-full items-center gap-2 px-2 py-1.5 rounded-md text-sm text-start whitespace-nowrap text-destructive hover:bg-destructive/10 focus:bg-destructive/10 focus:outline-none"
              >
                <span className="inline-flex w-4 justify-center flex-none">
                  <IconTrash size={14} />
                </span>
                {t("staffRemoveAll")}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface StaffSectionHeaderProps {
  staffCount: number;
  avgShifts: number;
  /** Legacy layout: the "+ Add" pill. The current layouts add from the round "+" above the list (WorkerList). */
  onAdd?: () => void;
  allUserIds: string[];
  onBulkDelete: (ids: string[]) => void;
  /** Layout prototype (narrow staff column): the selection bar gets its own row under the buttons. */
  stacked?: boolean;
  /** Short viewport / desktop arrangement C: the title joins the buttons' row and the stats text is hidden. */
  compact?: boolean;
  /** Short viewport: the staff box is only 200px wide, so the tools sit closer together. */
  narrow?: boolean;
  /** The selection bar is rendered elsewhere (a footer of the staff box), so the header renders neither it nor its wrapper. */
  hideSelectionBar?: boolean;
  /** Current layouts: the staff list's display order; with onSortChange, the header shows its tools (qualifications, search, more). */
  sortMode?: StaffSortMode;
  onSortChange?: (mode: StaffSortMode) => void;
  /** With the tools: the "Qualifications" button. Off where the qualifications pane is on screen (arrangement C). */
  qualificationsButton?: boolean;
  /** Current layouts: "Remove all staff" in the "more" menu (only with staff), which asks to remove everyone. */
  onClearAll?: () => void;
}

export function StaffSectionHeader({
  staffCount,
  avgShifts,
  onAdd,
  allUserIds,
  onBulkDelete,
  stacked = false,
  compact = false,
  narrow = false,
  hideSelectionBar = false,
  sortMode,
  onSortChange,
  qualificationsButton = true,
  onClearAll,
}: StaffSectionHeaderProps) {
  const { t } = useTranslation();
  const manageQualifications = useManageQualificationsDialog();
  // Current layouts (with the sort choices): a search toggle opens a search row under the controls row.
  // The query lives in `staffSearchState` (ShiftManager filters the list by it); closing always clears it.
  const searchEnabled = Boolean(sortMode && onSortChange);
  const [search, setSearch] = useRecoilState(staffSearchState);
  const [searchOpen, setSearchOpen] = useState(() => search !== "");
  const searchInputRef = useRef<HTMLInputElement>(null);

  // The tools stay on the title's line. Where the word "Qualifications" does not fit (English on a short
  // viewport) its button shows the icon alone; the button's name and tooltip say it either way.
  const rowRef = useRef<HTMLDivElement>(null);
  const qualificationsWordRef = useRef<HTMLSpanElement>(null);
  const qualificationsWord = t("qualifications");
  useLayoutEffect(() => {
    const row = rowRef.current;
    const word = qualificationsWordRef.current;
    if (!row || !word) return;
    word.hidden = false;
    word.hidden = row.scrollWidth > row.clientWidth;
  }, [qualificationsWord, narrow, qualificationsButton]);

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
        ref={rowRef}
        data-testid="staff-controls-row"
        className={`flex items-center ${compact ? "gap-x-1 gap-y-2" : "gap-2"} flex-none ${stacked ? `${hideSelectionBar ? "" : "flex-wrap "}${compact ? "pb-2" : "pb-3"}` : compact ? "flex-wrap px-1 pb-2" : "px-1 pb-2"}`}
      >
        {compact && <h2 className="text-base font-bold m-0 whitespace-nowrap">{t("staff")}</h2>}
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            className={`inline-flex items-center gap-1 h-[26px] ${compact ? "ps-1.5 pe-2 whitespace-nowrap" : "px-3"} rounded-control border border-border bg-background text-foreground text-xs font-medium hover:bg-muted`}
          >
            <IconPlus size={13} />
            {t("addUserShort")}
          </button>
        )}
        {/* The tools: quiet, at the row's end. */}
        {sortMode && onSortChange && (
          <div className={`ms-auto flex items-center ${narrow ? "gap-x-0.5" : "gap-x-1"}`}>
            {qualificationsButton && (
              <button
                type="button"
                data-testid="staff-manage-qualifications"
                aria-label={t("manageQualifications")}
                title={t("manageQualifications")}
                onClick={() => manageQualifications.open("staff-header")}
                className={`${quietTool()} ${narrow ? "px-1.5" : "px-2"} gap-1 text-xs font-medium whitespace-nowrap`}
              >
                <IconCertificate size={16} className="flex-none" />
                <span ref={qualificationsWordRef}>{qualificationsWord}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="staff-search-toggle"
              aria-label={t("searchStaff")}
              title={t("searchStaff")}
              aria-expanded={searchOpen}
              onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
              className={`${quietTool(searchOpen)} w-7`}
            >
              <IconSearch size={16} />
            </button>
            <StaffMoreMenu
              sortMode={sortMode}
              onSortChange={onSortChange}
              onClearAll={staffCount > 0 ? onClearAll : undefined}
            />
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
