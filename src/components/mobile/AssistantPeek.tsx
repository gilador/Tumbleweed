import { forwardRef } from "react";
import { IconAi } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { TwinkleExtraStars } from "@/chat/TwinkleSparkles";
import { pullOpens, useVerticalDrag } from "./useVerticalDrag";

/** The short line that says "pull me": on the strip and at the top of the drawer it opens. In the colour of the assistant icon's glow. */
export function AssistantGrip({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`flex justify-center ${className}`}>
      <span className="h-[3px] w-[26px] rounded-full bg-blue-400" />
    </span>
  );
}

interface AssistantPeekProps {
  onOpen: () => void;
  /** Whether the assistant drawer is open (for aria-expanded). */
  open: boolean;
  /** The finger is pulling the strip and is this far above where it started. */
  onPull: (distance: number) => void;
  /** Let go without opening. */
  onPullCancel: () => void;
}

/**
 * The top edge of the assistant's drawer, peeking out above the tab bar: a tap opens the drawer, and so
 * does pulling it up. 40px tall, no more: it takes its height from the lists. What floats above the bar
 * (the "+" buttons, the find schedule pill, the toasts over it) is placed 40px higher because of it.
 */
export const AssistantPeek = forwardRef<HTMLButtonElement, AssistantPeekProps>(function AssistantPeek(
  { onOpen, open, onPull, onPullCancel },
  ref
) {
  const { t } = useTranslation();
  const drag = useVerticalDrag("up", {
    onMove: onPull,
    onEnd: (end) => (pullOpens(end) ? onOpen() : onPullCancel()),
  });
  return (
    <button
      ref={ref}
      type="button"
      {...drag}
      onClick={onOpen}
      aria-label={t("chat.open")}
      title={t("chat.open")}
      aria-haspopup="dialog"
      aria-expanded={open}
      data-testid="tab-assistant"
      className="relative block h-10 w-full flex-none touch-none select-none rounded-t-[14px] border border-b-0 border-border bg-background outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <AssistantGrip className="absolute inset-x-0 top-[5px]" />
      {/* The row lines up with the lists above it, also in the capped column of an upright tablet. */}
      <span className="mx-auto flex h-full w-full max-w-2xl items-center gap-2 px-4 pt-2">
        <span className="relative inline-flex flex-none text-foreground" data-testid="tab-assistant-icon">
          {/* The letters "AI", with two small stars that twinkle over them. The glow is on the letters only
              (two small blurs that hug their shape), so it is drawn once and the twinkling stars never redraw it. */}
          <IconAi
            size={22}
            stroke={2}
            className="[filter:drop-shadow(0_0_1.5px_rgb(96_165_250_/_0.95))_drop-shadow(0_0_3.5px_rgb(59_130_246_/_0.6))]"
          />
          <TwinkleExtraStars size={22} />
        </span>
        <span className="truncate text-[13px] leading-5 text-muted-foreground" aria-hidden="true">
          {t("chat.peekLabel")}
        </span>
      </span>
    </button>
  );
});
