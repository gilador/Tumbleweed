import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBackToClose } from "../../hooks/useBackToClose";

/** How much of the window's bottom the on-screen keyboard covers; 0 without one. */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const measure = () => {
      // zoomed in, the visible part is small for another reason
      const covered = viewport.scale > 1 ? 0 : window.innerHeight - viewport.height - viewport.offsetTop;
      setInset(Math.max(0, Math.round(covered)));
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, []);
  return inset;
}

/**
 * The phone's bottom sheet for editing qualifications, with the look of ReassignSheet: the content
 * scrolls, and a "close" button stays under it. Render it only while open, outside any `space-y-*`
 * container (its margin would move the sheet). A tap outside, Esc and the phone's back button close
 * it. It has text fields, so it stays above the on-screen keyboard.
 *
 * - `label`: what the sheet is, for screen readers
 */
export function BottomSheet({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const sheetRef = useRef<HTMLDivElement>(null);
  const keyboardInset = useKeyboardInset();
  useBackToClose(true, onClose);

  useEffect(() => sheetRef.current?.focus({ preventScroll: true }), []);

  // The sheet got shorter: keep the field being typed in within its scrolled part.
  useEffect(() => {
    const field = document.activeElement;
    if (keyboardInset > 0 && field !== sheetRef.current && sheetRef.current?.contains(field)) {
      field?.scrollIntoView({ block: "nearest" });
    }
  }, [keyboardInset]);

  return (
    <div className="fixed inset-0 z-50 flex items-end" style={{ paddingBottom: keyboardInset }}>
      <div data-testid="bottom-sheet-backdrop" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid="bottom-sheet"
        tabIndex={-1}
        onKeyDown={(e) => {
          // a field inside takes the first Esc
          if (e.key === "Escape" && !e.defaultPrevented) onClose();
        }}
        className={`relative mx-auto flex max-h-[85%] w-full max-w-2xl flex-col rounded-t-2xl bg-background outline-none animate-in slide-in-from-bottom duration-200 motion-reduce:animate-none ${
          keyboardInset === 0 ? "pb-[env(safe-area-inset-bottom)]" : ""
        }`}
      >
        <div className="flex flex-none justify-center py-3" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-border" />
        </div>
        <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain">{children}</div>
        <div className="flex-none border-t border-border px-4 py-3">
          <button
            type="button"
            data-testid="bottom-sheet-close"
            onClick={onClose}
            className="flex min-h-[44px] w-full items-center justify-center rounded-control border border-border text-sm hover:bg-accent"
          >
            {t("qualificationsClose")}
          </button>
        </div>
      </div>
    </div>
  );
}
