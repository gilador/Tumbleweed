import { useRef, type ReactNode } from "react";
import { IconArrowUp } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { trackEvent } from "../lib/analytics";
import { useScrollMore } from "../hooks/useScrollMore";
import { ScrollMorePill } from "./ScrollMorePill";

/**
 * Wraps the staff list (WorkerList) and adds the "there is more" cue to its scroll area: a fade at
 * the edge with more people behind it and a "27 more ↓" pill, plus a back-to-top button once it is
 * scrolled. The list's scroll container lives inside WorkerList, so it is found by its test id from
 * here; both are overlaid on the wrapper. The button sits beside the "+" above the list, so it never
 * covers a row or meets the pill.
 */
export function StaffScrollCue({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  const { t } = useTranslation();
  const wrapRef = useRef<HTMLDivElement>(null);
  const more = useScrollMore({
    getScroller: () =>
      wrapRef.current?.querySelector<HTMLElement>('[data-testid="staff-section-content"]') ?? null,
    rowSelector: '[data-testid="staff-member"]',
    enabled,
  });
  // off (the legacy layout, which has its own chevrons): the list exactly as before, no wrapper
  if (!enabled) return <>{children}</>;
  return (
    <div ref={wrapRef} data-testid="staff-scroll-cue" className="relative flex-1 min-h-0 flex flex-col">
      {children}
      <ScrollMorePill
        show={more.canScrollDown}
        count={more.hiddenBelow}
        unit="people"
        onClick={more.pageDown}
        data-testid="staff-scroll-more"
      />
      {more.canScrollUp && (
        <button
          type="button"
          data-testid="staff-scroll-top"
          aria-label={t("scrollStaffListToTop")}
          title={t("scrollStaffListToTop")}
          onClick={() => {
            trackEvent("staff-scroll-top", { surface: "desktop" });
            more.scrollToTop();
          }}
          className="absolute top-0.5 end-1.5 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background/95 text-foreground shadow-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <IconArrowUp size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
