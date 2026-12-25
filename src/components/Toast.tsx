import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { IconAlertCircle, IconCheck, IconInfoCircle, IconX } from "@tabler/icons-react";

export interface ToastProps {
  message: string;
  type?: "success" | "error" | "info";
  duration?: number;
  onClose: () => void;
  highlightText?: string;
  actionLabel?: string;
  onAction?: () => void;
  anchor?: "viewport" | "container";
  /** How many newer toasts are showing; each new one halves this toast's remaining time. */
  newerCount?: number;
}

/** New deadline when a newer toast arrives: half of the remaining time (never in the past). */
export function halvedRemaining(deadlineMs: number, nowMs: number): number {
  const remaining = Math.max(0, deadlineMs - nowMs);
  return nowMs + remaining / 2;
}

export function Toast({
  message,
  type,
  duration = type === "error" ? 7000 : 3000,
  onClose,
  highlightText,
  actionLabel,
  onAction,
  anchor = "viewport",
  newerCount = 0,
}: ToastProps) {
  const { t } = useTranslation();
  const [isVisible, setIsVisible] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const deadlineRef = useRef(0);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const closeTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const ringRef = useRef<SVGCircleElement>(null);
  const prevNewerRef = useRef(newerCount);

  const scheduleHide = (delayMs: number) => {
    clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      setIsVisible(false);
      // Wait for animation to complete before calling onClose
      closeTimerRef.current = setTimeout(() => onCloseRef.current(), 300);
    }, delayMs);
  };

  useEffect(() => {
    // Show toast immediately
    setIsVisible(true);
    // Auto-hide after duration (the callback is read through a ref, so a re-render never restarts this)
    deadlineRef.current = Date.now() + duration;
    scheduleHide(duration);
    return () => clearTimeout(hideTimerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration]);

  // A newer toast arrived: halve the remaining time per new toast and keep the ring in sync.
  useEffect(() => {
    const added = newerCount - prevNewerRef.current;
    prevNewerRef.current = newerCount;
    if (added <= 0) return;
    const now = Date.now();
    let deadline = deadlineRef.current;
    for (let i = 0; i < added; i++) deadline = halvedRemaining(deadline, now);
    deadlineRef.current = deadline;
    const remaining = Math.max(0, deadline - now);
    scheduleHide(remaining);
    const ring = ringRef.current;
    if (ring) {
      // Freeze the ring where it is, then re-run its emptying over the new remaining time.
      const current = getComputedStyle(ring).strokeDashoffset;
      ring.style.transition = "none";
      ring.style.strokeDashoffset = current;
      void ring.getBoundingClientRect();
      ring.style.transition = `stroke-dashoffset ${remaining}ms linear`;
      ring.style.strokeDashoffset = String(2 * Math.PI * 9);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newerCount]);

  useEffect(() => () => clearTimeout(closeTimerRef.current), []);

  const handleClose = () => {
    setIsVisible(false);
    setTimeout(onClose, 300);
  };

  const handleAction = () => {
    if (onAction) onAction();
    handleClose();
  };

  const renderMessage = () => {
    if (!highlightText || !message.includes(highlightText)) {
      return <span className="flex-1 text-sm font-medium">{message}</span>;
    }

    const parts = message.split(highlightText);
    return (
      <span className="flex-1 text-sm font-medium">
        {parts.map((part, index) => (
          <span key={index}>
            {part}
            {index < parts.length - 1 && (
              <span
                className="font-bold"
                dir="ltr"
              >
                {highlightText}
              </span>
            )}
          </span>
        ))}
      </span>
    );
  };

  const isError = type === "error";
  // Countdown (ring / line) is a CSS transition started one frame after mount; it never resets on exit.
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setStarted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const Icon = isError ? IconAlertCircle : type === "success" ? IconCheck : IconInfoCircle;
  const iconColor = isError
    ? "text-red-600 dark:text-red-400"
    : type === "success"
      ? "text-green-600 dark:text-green-400"
      : "text-sky-600 dark:text-sky-400";

  const countdownTransition = `${duration}ms linear`;
  const RING_R = 9;
  const RING_C = 2 * Math.PI * RING_R;
  const closeButton = (
    <button
      onClick={handleClose}
      className="relative flex-shrink-0 inline-flex items-center justify-center h-6 w-6 rounded-full hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
      aria-label={t("closeToast")}
    >
      <svg className="absolute inset-0 -rotate-90" viewBox="0 0 24 24" aria-hidden="true">
        <circle
          data-testid="toast-countdown-ring"
          ref={ringRef}
          cx="12"
          cy="12"
          r={RING_R}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={RING_C}
          strokeDashoffset={started ? RING_C : 0}
          style={{ transition: `stroke-dashoffset ${countdownTransition}` }}
          className="text-foreground"
        />
      </svg>
      <IconX size={12} />
    </button>
  );

  const showAction = Boolean(actionLabel && onAction);

  const isContainer = anchor === "container";
  // Positioning lives on the stack wrapper in ToastManager; each toast is a normal flow child.
  const wrapperBase = "transition-all duration-300 motion-reduce:transition-opacity motion-reduce:translate-y-0";
  // Compact: width fits the text, never full-width.
  const boxSize = isContainer ? "w-fit max-w-full sm:max-w-[500px]" : "w-fit max-w-[min(500px,calc(100vw-2rem))]";

  return (
    <div
      className={`${wrapperBase} max-w-full ${
        isVisible ? "translate-y-0 opacity-100" : "translate-y-full opacity-0"
      }`}
    >
      <div
        role={isError ? "alert" : "status"}
        aria-live={isError ? "assertive" : "polite"}
        data-toast-style="a"
        className={`pointer-events-auto bg-background text-foreground border border-border rounded-full relative overflow-hidden ps-3 pe-3 py-2 shadow-lg flex items-center gap-2 ${boxSize}`}
      >
        <Icon size={18} className={`flex-shrink-0 ${iconColor}`} aria-hidden="true" />
        {renderMessage()}
        {showAction && (
          <button
            onClick={handleAction}
            className="flex-shrink-0 underline font-semibold text-sm hover:opacity-80 transition-opacity min-h-[44px] min-w-[44px] px-2"
          >
            {actionLabel}
          </button>
        )}
        {isError && closeButton}
      </div>
    </div>
  );
}

export interface ToastManagerProps {
  toasts: Array<{
    id: string;
    message: string;
    type?: "success" | "error" | "info";
    duration?: number;
    highlightText?: string;
    actionLabel?: string;
    onAction?: () => void;
    onClose?: () => void;
  }>;
  onRemoveToast: (id: string) => void;
  anchor?: "viewport" | "container";
  aboveFab?: boolean;
  /** Stays in the stack above the timed toasts (see usePinnedNotices). */
  pinned?: ReactNode;
}

export function ToastManager({ toasts, onRemoveToast, anchor, aboveFab, pinned }: ToastManagerProps) {
  if (toasts.length === 0 && !pinned) return null;
  // Container (phone) mode sits above the tab bar and stops 8px short of the round "+" button on the
  // other tabs (16px inset + 56px button + 8px gap = end-20). On the tab with the floating pill, the stack is lifted
  // instead so it never depends on the pill's width: its bottom edge is 8px above the pill's top edge
  // (pill: bottom 120px + height 48px = 168px; + 8px = 176px, above the safe area) and it uses the full width.
  const position =
    anchor === "container"
      ? aboveFab
        ? "fixed start-4 end-4 bottom-[calc(176px+env(safe-area-inset-bottom,0px))]"
        : "absolute start-4 end-20 bottom-4"
      : pinned
        ? "fixed bottom-9 left-1/2 -translate-x-1/2" // a notice that stays leaves the footer's links free
        : "fixed bottom-4 left-1/2 -translate-x-1/2";
  // A pinned notice stays for long, so alone it lies under the phone's bottom sheets (z-50).
  const layer = toasts.length > 0 ? "z-50" : "z-40";
  // One wrapper stacks all toasts: newest last (closest to the anchor), older ones above with an 8px gap.
  return (
    <div data-testid="toast-stack" className={`${position} ${layer} flex flex-col items-center gap-2 pointer-events-none`}>
      {pinned}
      {toasts.map((toast, index) => (
        <Toast
          key={toast.id}
          message={toast.message}
          type={toast.type}
          duration={toast.duration}
          highlightText={toast.highlightText}
          actionLabel={toast.actionLabel}
          onAction={toast.onAction}
          anchor={anchor}
          newerCount={toasts.length - 1 - index}
          onClose={() => {
            if (toast.onClose) toast.onClose();
            onRemoveToast(toast.id);
          }}
        />
      ))}
    </div>
  );
}
