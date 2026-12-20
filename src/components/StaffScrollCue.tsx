import { useRef, type ReactNode } from "react";
import { useScrollMore } from "../hooks/useScrollMore";
import { ScrollMorePill } from "./ScrollMorePill";

/**
 * Wraps the staff list (WorkerList) and adds the "there is more" cue to its scroll area: a fade at
 * the edge with more people behind it and a "27 more ↓" pill. The list's scroll container lives
 * inside WorkerList, so it is found by its test id from here; the pill is overlaid on the wrapper.
 */
export function StaffScrollCue({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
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
    </div>
  );
}
