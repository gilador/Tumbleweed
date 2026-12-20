import { lazy, Suspense, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { IconX } from "@tabler/icons-react";
import { useBackToClose } from "../../hooks/useBackToClose";
import { loadChatPanel } from "../../chat/loadChatPanel";

// Same lazy chunk as the desktop panel: the chat (and its model) load only when the drawer is first opened.
const ChatPanel = lazy(loadChatPanel);

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
}

/**
 * The assignment assistant on the phone: a bottom sheet over the current screen (and the tab bar).
 * The shell mounts it on the first open and keeps it mounted while closed (hidden), so the
 * conversation and the loaded model survive closing.
 */
export function AssistantDrawer({ open, onClose }: AssistantDrawerProps) {
  const { t } = useTranslation();
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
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
      className={`fixed inset-0 z-[60] ${open ? "flex" : "hidden"} items-end`}
      aria-hidden={open ? undefined : true}
    >
      {/* Backdrop: a tap closes the drawer */}
      <div className="absolute inset-0 bg-black/40" onClick={onClose} data-testid="assistant-drawer-backdrop" />

      {/* Sheet */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("chat.title")}
        data-testid="assistant-drawer"
        className="relative mx-auto flex w-full max-w-2xl flex-col h-[85dvh] max-h-[calc(100dvh-56px)] pb-[env(safe-area-inset-bottom)] bg-background rounded-t-2xl animate-in slide-in-from-bottom duration-200 motion-reduce:animate-none"
      >
        {/* Header */}
        <div className="flex-none">
          <div className="flex justify-center pt-3 pb-1" aria-hidden="true">
            <div className="w-10 h-1 rounded-full bg-border" />
          </div>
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
}
