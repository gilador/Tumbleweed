import {
  forwardRef,
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { IconX } from "@tabler/icons-react";
import { useBackToClose } from "../../hooks/useBackToClose";
import { loadChatPanel } from "../../chat/loadChatPanel";
import { AssistantGrip } from "./AssistantPeek";
import { pullCloses, useVerticalDrag } from "./useVerticalDrag";

// Same lazy chunk as the desktop panel: the chat (and its model) load only when the drawer is first opened.
const ChatPanel = lazy(loadChatPanel);

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  /** The strip above the tab bar. The sheet rises from it and goes back down to it. */
  peekRef: RefObject<HTMLElement>;
}

/** Pulling the drawer up by its strip, before it is open. To open it, set `open`: it goes on from where it is. */
export interface AssistantDrawerHandle {
  /** The sheet's top edge is this far above the strip's. */
  pullTo: (distance: number) => void;
  /** Let go without opening: back down, and hidden. */
  cancelPull: () => void;
}

/** As long as the entrance of a tapped drawer. */
const SETTLE_MS = 200;

/**
 * The assignment assistant on the phone: a bottom sheet over the current screen (and the tab bar).
 * The shell mounts it on the first open and keeps it mounted while closed (hidden), so the
 * conversation and the loaded model survive closing.
 *
 * It follows the finger, up from the strip and down from its own header. The place is written straight to
 * the elements, so the chat is not drawn again on every move.
 */
export const AssistantDrawer = forwardRef<AssistantDrawerHandle, AssistantDrawerProps>(function AssistantDrawer(
  { open, onClose, peekRef },
  ref
) {
  const { t } = useTranslation();
  const sheetRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Shown while the strip is being pulled, before it is open.
  const [pulled, setPulled] = useState(false);
  // The entrance is for a tap: a pulled sheet is already on its way.
  const [entrance, setEntrance] = useState(true);
  const shown = open || pulled;
  const settling = useRef<number | undefined>(undefined);

  /** The furthest down the sheet goes: its top edge on the strip's. */
  const restOffset = () => {
    const sheet = sheetRef.current;
    const overlay = overlayRef.current;
    const peek = peekRef.current;
    if (!sheet || !overlay) return 0;
    const peekHeight = peek ? overlay.getBoundingClientRect().bottom - peek.getBoundingClientRect().top : 0;
    return Math.max(0, sheet.offsetHeight - peekHeight);
  };

  /** Puts the sheet this far below its open place; the backdrop fades with it. */
  const place = (offset: number, transition = "") => {
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    if (!sheet || !backdrop) return;
    const rest = restOffset();
    const at = Math.min(Math.max(0, offset), rest);
    sheet.style.transition = transition && `transform ${transition}`;
    backdrop.style.transition = transition && `opacity ${transition}`;
    sheet.style.transform = `translateY(${at}px)`;
    backdrop.style.opacity = String(rest > 0 ? 1 - at / rest : 1);
  };

  const clearPlace = () => {
    window.clearTimeout(settling.current);
    for (const el of [sheetRef.current, backdropRef.current]) {
      if (!el) continue;
      el.style.transition = "";
      el.style.transform = "";
      el.style.opacity = "";
    }
  };

  /** Slides there from where the finger left it; at once for reduced motion. */
  const settle = (offset: number, done: () => void) => {
    window.clearTimeout(settling.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      done();
      return;
    }
    sheetRef.current?.getBoundingClientRect(); // so it starts from there also when it was just placed
    place(offset, `${SETTLE_MS}ms ease-out`);
    settling.current = window.setTimeout(done, SETTLE_MS);
  };

  useImperativeHandle(ref, () => ({
    pullTo: (distance) => {
      if (open) return;
      window.clearTimeout(settling.current);
      if (!pulled) {
        // shown now, so it can be measured and a quick flick has something to slide
        flushSync(() => {
          setPulled(true);
          setEntrance(false);
        });
      }
      place(restOffset() - distance);
    },
    cancelPull: () => {
      if (!open && pulled) settle(restOffset(), () => setPulled(false));
    },
  }));

  useLayoutEffect(() => {
    if (open && pulled) {
      // opened by a pull: the rest of the way up
      settle(0, clearPlace);
      setPulled(false);
    } else if (!shown) {
      clearPlace();
      setEntrance(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pulled]);
  useEffect(() => () => window.clearTimeout(settling.current), []);

  const drag = useVerticalDrag("down", {
    onMove: (distance) => {
      if (!open) return;
      window.clearTimeout(settling.current);
      place(distance);
    },
    onEnd: (end) => {
      if (!open) return; // closed meanwhile, by the back button
      if (pullCloses(end, sheetRef.current?.offsetHeight ?? 0)) settle(restOffset(), onClose);
      else settle(0, clearPlace);
    },
  });
  // The phone's back button closes the drawer instead of leaving the app.
  useBackToClose(open, onClose);

  // Escape closes the drawer while it is open.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // On open, move focus into the drawer: the message input if the panel has rendered it, else the close button.
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      const input = sheetRef.current?.querySelector<HTMLElement>('[data-testid="chat-input"]');
      (input ?? closeRef.current)?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  return (
    <div
      ref={overlayRef}
      className={`fixed inset-0 z-[60] ${shown ? "flex" : "hidden"} items-end`}
      aria-hidden={open ? undefined : true}
    >
      {/* Backdrop: a tap closes the drawer */}
      <div ref={backdropRef} className="absolute inset-0 bg-black/40" onClick={onClose} data-testid="assistant-drawer-backdrop" />

      {/* Sheet */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("chat.title")}
        data-testid="assistant-drawer"
        className={`relative mx-auto flex w-full max-w-2xl flex-col h-[85dvh] max-h-[calc(100dvh-56px)] pb-[env(safe-area-inset-bottom)] bg-background rounded-t-2xl ${
          entrance ? "animate-in slide-in-from-bottom duration-200 motion-reduce:animate-none" : ""
        }`}
      >
        {/* Header: pulled down, it closes the drawer. The messages and the input below are not part of it. */}
        <div
          data-testid="assistant-drawer-header"
          className="flex-none touch-none select-none"
          {...drag}
        >
          <AssistantGrip className="pt-[5px] pb-2" />
          <div className="flex items-center justify-between ps-4 pe-2">
            <h2 className="m-0 text-base font-bold">{t("chat.title")}</h2>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label={t("chat.close")}
              title={t("chat.close")}
              data-testid="assistant-drawer-close"
              className="inline-flex h-11 w-11 items-center justify-center rounded-control text-muted-foreground hover:bg-accent"
            >
              <IconX size={20} />
            </button>
          </div>
        </div>

        {/* Body: the same panel as the desktop column, without its own frame and heading */}
        <div className="flex-1 min-h-0 px-4 pb-3">
          <Suspense fallback={null}>
            <ChatPanel variant="column" framed={false} showTitle={false} />
          </Suspense>
        </div>
      </div>
    </div>
  );
});
