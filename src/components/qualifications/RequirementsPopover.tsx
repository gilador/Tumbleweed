import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { atom, useRecoilState, useRecoilValue, useSetRecoilState } from "recoil";
import { getActiveRosterFromState, shiftState } from "../../stores/shiftStore";
import { computeMenuPosition } from "../schedule/contextMenuPosition";
import { RequirementsEditor } from "./RequirementsEditor";

export interface RequirementsPopoverTarget {
  /** A post of the active roster. */
  postId: string;
  /** What it was opened from: the popover goes under it, and Esc returns the focus to it. */
  anchorEl: HTMLElement | null;
  /** Opened from the context menu: the popover goes where the menu was. */
  point?: { x: number; y: number };
}

export const requirementsPopoverState = atom<RequirementsPopoverTarget | null>({
  key: "requirementsPopover",
  default: null,
  // anchorEl is a DOM element (see contextMenuState)
  dangerouslyAllowMutability: true,
});

/** Opens the popover without reading its state. */
export function useOpenRequirementsPopover(): (target: RequirementsPopoverTarget) => void {
  return useSetRecoilState(requirementsPopoverState);
}

const HEAD_INSET = 14; // the card head's side padding (px-3.5)

/** Under the anchor, from its start side; above it when there is no room below; always on screen. */
export function popoverUnder(args: {
  anchor: { left: number; right: number; top: number; bottom: number };
  width: number;
  height: number;
  rtl: boolean;
  viewportW: number;
  viewportH: number;
}): { left: number; top: number } {
  const { anchor, width, height, rtl, viewportW, viewportH } = args;
  const start = rtl ? anchor.right - width : anchor.left;
  const below = anchor.bottom + 4;
  return {
    left: Math.max(4, Math.min(start, viewportW - width - 4)),
    top: below + height > viewportH ? Math.max(0, anchor.top - height - 4) : below,
  };
}

/** The one requirements popover of the roster (the day view and the desktop week grid each show it). */
export function RequirementsPopoverHost() {
  const [target, setTarget] = useRecoilState(requirementsPopoverState);
  const roster = getActiveRosterFromState(useRecoilValue(shiftState));
  const close = useCallback(() => setTarget(null), [setTarget]);

  // Leaving the roster (another one, the week view) closes it, so it does not reappear on return.
  useEffect(() => close, [close, roster.id]);

  const post = target && roster.posts.find((p) => p.id === target.postId);
  if (!target || !post) return null;
  return <RequirementsPopover key={post.id} target={target} rosterId={roster.id} postName={post.value} onClose={close} />;
}

function RequirementsPopover({
  target: { postId, anchorEl, point },
  rosterId,
  postName,
  onClose,
}: {
  target: RequirementsPopoverTarget;
  rosterId: string;
  postName: string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const rtl = i18n.language === "he";
  const popoverRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const placed = pos !== null;

  // Again whenever its size changes (a new qualification adds a row).
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const place = () => {
      const { width, height } = el.getBoundingClientRect();
      const viewport = { viewportW: window.innerWidth, viewportH: window.innerHeight };
      if (point) {
        setPos(computeMenuPosition({ ...point, menuW: width, menuH: height, ...viewport }));
      } else if (anchorEl) {
        // on a card head: from the head's start, under all of it
        const head = anchorEl.closest(".post-head");
        const rect = (head ?? anchorEl).getBoundingClientRect();
        const inset = head ? HEAD_INSET : 0;
        const anchor = { left: rect.left + inset, right: rect.right - inset, top: rect.top, bottom: rect.bottom };
        setPos(popoverUnder({ anchor, width, height, rtl, ...viewport }));
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
  }, [anchorEl, point, rtl]);

  // Only once it is placed: a hidden element cannot take the focus.
  useEffect(() => {
    if (placed) popoverRef.current?.focus();
  }, [placed]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || popoverRef.current?.contains(e.target)) return;
      // the shield button closes it by its own click
      if (!point && anchorEl?.contains(e.target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      // the new qualification's field takes the first Esc
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
      anchorEl?.focus();
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchorEl, point, onClose]);

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t("requirementsFor", { name: postName })}
      data-testid="requirements-popover"
      tabIndex={-1}
      className="fixed z-[1000] w-72 max-h-screen overflow-y-auto rounded-md border border-border bg-popover text-popover-foreground shadow-md outline-none"
      style={{
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        visibility: placed ? "visible" : "hidden",
      }}
    >
      <RequirementsEditor rosterId={rosterId} postId={postId} onClose={onClose} />
    </div>,
    document.body
  );
}
