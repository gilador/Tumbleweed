import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { User } from "../../models";
import { StaffAvatar } from "../StaffAvatar";
import { shiftState, getActiveRosterFromState } from "../../stores/shiftStore";
import { candidateNote, freeFirst, type CandidateNote } from "../../service/assignmentConflicts";
import { teamQualificationsSelector } from "../../stores/assignmentConflictsStore";
import { candidateNoteColor, candidateNoteText } from "./ConflictIcon";

interface AssignWorkerPopoverProps {
  anchorEl: HTMLElement | null;
  users: User[];
  open: boolean;
  onSelect: (userId: string | null) => void;
  onClose: () => void;
  /** Label of the clear option. Defaults to the "click to assign" text. */
  unassignLabel?: string;
  /** Hide the clear option (e.g. the cell is already empty). */
  hideUnassign?: boolean;
  /** Size the popover to the longest name (10rem to 16rem) instead of a fixed 16rem. */
  fitContent?: boolean;
  /** The cell being filled. With it, people already working this shift elsewhere or unavailable
   *  for it get a short note and are listed after the free people, and people the position's
   *  requirements rule out come last (all still selectable). */
  slot?: { postIndex: number; shiftIndex: number } | null;
}

export function AssignWorkerPopover({
  anchorEl,
  users,
  open,
  onSelect,
  onClose,
  unassignLabel,
  hideUnassign = false,
  fitContent = false,
  slot = null,
}: AssignWorkerPopoverProps) {
  const { t } = useTranslation();
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [query, setQuery] = useState("");
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const shift = useRecoilValue(shiftState);
  const qualifications = useRecoilValue(teamQualificationsSelector);

  // Per person: not qualified for the position, already at another position this shift, or unavailable for it (no slot: no notes).
  const notes = useMemo(() => {
    const map = new Map<string, CandidateNote>();
    if (!open || !slot) return map;
    const roster = getActiveRosterFromState(shift);
    for (const u of users) {
      map.set(u.id, candidateNote(roster, shift.userShiftData || [], u.id, slot.postIndex, slot.shiftIndex));
    }
    return map;
  }, [open, slot?.postIndex, slot?.shiftIndex, shift, users]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = q ? users.filter((u) => u.name.toLowerCase().includes(q)) : users;
    return freeFirst(matching, (u) => notes.get(u.id) ?? null);
  }, [query, users, notes]);

  // Position next to the anchor element.
  useLayoutEffect(() => {
    if (!open || !anchorEl) return;
    const popoverEl = popoverRef.current;
    if (!popoverEl) return;
    const a = anchorEl.getBoundingClientRect();
    const p = popoverEl.getBoundingClientRect();
    let left = a.left;
    let top = a.bottom + 4;
    if (left + p.width > window.innerWidth) {
      left = Math.max(0, window.innerWidth - p.width - 4);
    }
    if (top + p.height > window.innerHeight) {
      top = Math.max(0, a.top - p.height - 4);
    }
    setPos({ left, top });
  }, [open, anchorEl, filtered.length]);

  // Reset query/highlight on open.
  useEffect(() => {
    if (open) {
      setQuery("");
      setHighlightedIdx(0);
      // Focus the search input after render.
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // Outside click + Esc dismissal.
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const el = popoverRef.current;
      if (!el) return;
      if (e.target instanceof Node && !el.contains(e.target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  // total list = unassign + filtered users
  const offset = hideUnassign ? 0 : 1;
  const total = Math.max(filtered.length + offset, 1);

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIdx((i) => (i + 1) % total);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIdx((i) => (i - 1 + total) % total);
    } else if (e.key === "Enter") {
      e.preventDefault();
      activateAt(highlightedIdx);
    }
  };

  const activateAt = (idx: number) => {
    if (!hideUnassign && idx === 0) {
      onSelect(null);
      return;
    }
    const u = filtered[idx - offset];
    if (u) onSelect(u.id);
  };

  // Width from ALL users, not the filtered list, so the popover does not resize while typing.
  // 4.5rem covers the avatar, the gap and the row padding.
  // A note adds its length (plus a gap) to the row.
  const longestName = users.reduce((max, u) => {
    const note = candidateNoteText(t, notes.get(u.id) ?? null, qualifications);
    return Math.max(max, u.name.length + (note ? note.length + 2 : 0));
  }, 0);
  const fitWidth = `clamp(10rem, calc(${longestName}ch + 4.5rem), 16rem)`;

  if (!open) return null;

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t("contextMenu.assignWorker")}
      className={`fixed z-[1000] ${fitContent ? "" : "w-64 "}rounded-md border border-border bg-popover text-popover-foreground shadow-md py-1`}
      style={{
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        visibility: pos ? "visible" : "hidden",
        ...(fitContent ? { width: fitWidth } : {}),
      }}
    >
      <div className="px-2 py-1.5 border-b border-border">
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            // Picker mode (custom clear label): once the user types, Enter
            // should pick the first match, not clear the cell.
            setHighlightedIdx(
              unassignLabel !== undefined && !hideUnassign && e.target.value.trim()
                ? 1
                : 0
            );
          }}
          onKeyDown={onInputKey}
          placeholder={t("contextMenu.assignWorker")}
          className="w-full px-2 py-1 text-sm bg-background outline-none border-b border-border focus:border-primary"
        />
      </div>
      <ul className="max-h-64 overflow-y-auto py-1" role="listbox">
        {!hideUnassign && (
        <li>
          <button
            type="button"
            role="option"
            aria-selected={highlightedIdx === 0}
            onClick={() => activateAt(0)}
            onMouseEnter={() => setHighlightedIdx(0)}
            className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-start italic text-muted-foreground ${
              highlightedIdx === 0 ? "bg-muted" : "hover:bg-muted"
            }`}
          >
            {unassignLabel ?? <>— {t("clickToAssign")}</>}
          </button>
        </li>
        )}
        {filtered.map((u, i) => {
          const idx = i + offset;
          const note = notes.get(u.id) ?? null;
          const noteText = candidateNoteText(t, note, qualifications);
          return (
            <li key={u.id}>
              <button
                type="button"
                role="option"
                aria-selected={highlightedIdx === idx}
                onClick={() => activateAt(idx)}
                onMouseEnter={() => setHighlightedIdx(idx)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-start ${
                  highlightedIdx === idx ? "bg-muted" : "hover:bg-muted"
                }`}
              >
                <StaffAvatar size="sm" id={u.id} name={u.name} />
                <span className="truncate">{u.name}</span>
                {noteText && (
                  <span
                    data-testid="candidate-note"
                    className={`ms-auto flex-none max-w-[55%] truncate text-xs ${candidateNoteColor(note)}`}
                    title={note?.kind === "unqualified" ? noteText : undefined}
                  >
                    {noteText}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>,
    document.body
  );
}
