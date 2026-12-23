import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilState, useRecoilValue, useSetRecoilState } from "recoil";
import { IconCertificate, IconChevronsLeft, IconChevronsRight } from "@tabler/icons-react";
import { cn } from "@/service/utils";
import {
  manageQualificationsOpenState,
  qualificationsPaneFocusState,
  qualificationsPaneOpenState,
  qualificationsPaneReadyState,
  useManageQualificationsDialog,
} from "../../hooks/useManageQualificationsDialog";
import { SLIDE_EASING, prefersReducedMotion } from "../layout/animateLayoutChange";
import {
  QUALIFICATIONS_PANE_WIDTH,
  QUALIFICATIONS_SLIDE_MS,
  QUALIFICATIONS_STRIP_WIDTH,
  writeQualificationsPaneOpen,
} from "../layout/qualificationsPane";
import { QualificationsContent, useQualificationPages } from "./QualificationsContent";
import { QualificationsInfo } from "./QualificationsInfo";

/**
 * The team's qualifications on the main screen, at the end of the staff row (desktop arrangement C). It
 * collapses to a strip that is one button; the choice is stored. Its border slides between the two, and
 * the content keeps its width meanwhile (clipped).
 *
 * - `fits`: the row has room for it open; null until measured. Without room it is the strip whatever was
 *   chosen, and the strip opens the dialog.
 * - `hidden`: the row is off screen (maximized roster)
 */
export function QualificationsPane({ fits, hidden }: { fits: boolean | null; hidden: boolean }) {
  const { t } = useTranslation();
  const [chosenOpen, setChosenOpen] = useRecoilState(qualificationsPaneOpenState);
  const dialogOpen = useRecoilValue(manageQualificationsOpenState);
  const focusRequest = useRecoilValue(qualificationsPaneFocusState);
  const setReady = useSetRecoilState(qualificationsPaneReadyState);
  const manage = useManageQualificationsDialog();
  const pages = useQualificationPages();
  const bodyId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const controlRef = useRef<HTMLButtonElement>(null);

  // One surface at a time: a window made wider under the dialog opens the pane only once it is closed.
  const open = chosenOpen && fits === true && !dialogOpen;

  // The first measure is not a change to show: it only slides after that.
  const [last, setLast] = useState({ open, measured: fits !== null });
  const [sliding, setSliding] = useState(false);
  if (open !== last.open || (fits !== null) !== last.measured) {
    setLast({ open, measured: fits !== null });
    if (open !== last.open) {
      setSliding(last.measured && !prefersReducedMotion());
      // each opening starts on the list, and leaves the focus where it is
      if (open) pages.reset();
    }
  }
  useEffect(() => {
    if (!sliding) return;
    const id = window.setTimeout(() => setSliding(false), QUALIFICATIONS_SLIDE_MS + 60);
    return () => window.clearTimeout(id);
  }, [sliding, open]);

  const ready = fits === true && !hidden;
  useLayoutEffect(() => {
    setReady(ready);
    return () => setReady(false);
  }, [ready, setReady]);

  const focusFirst = () => {
    const content = contentRef.current;
    const first = content?.querySelector<HTMLElement>("ul button") ?? content?.querySelector<HTMLElement>("input");
    first?.focus({ preventScroll: true });
  };

  // "Manage qualifications" was pressed elsewhere. After a frame: the list is back in place of a page,
  // and the popover it was pressed in is gone.
  const answered = useRef(focusRequest);
  useEffect(() => {
    if (answered.current === focusRequest) return;
    answered.current = focusRequest;
    pages.reset();
    const frame = requestAnimationFrame(focusFirst);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  // Back from a page whose row is gone (deleted): the focus must not fall out of the pane.
  const pageId = pages.current?.id ?? null;
  const lastPageId = useRef(pageId);
  useEffect(() => {
    if (lastPageId.current !== null && pageId === null && document.activeElement === document.body) focusFirst();
    lastPageId.current = pageId;
  }, [pageId]);

  // The window got narrower while working in it: the focus goes to the strip, not nowhere.
  useLayoutEffect(() => {
    if (!open && contentRef.current?.contains(document.activeElement)) controlRef.current?.focus();
  }, [open]);

  // The dialog has no trigger of its own to give the focus back to.
  const askedForDialog = useRef(false);
  useEffect(() => {
    if (dialogOpen || !askedForDialog.current) return;
    askedForDialog.current = false;
    controlRef.current?.focus();
  }, [dialogOpen]);

  const toggle = () => {
    if (!open && !fits) {
      askedForDialog.current = true;
      manage.open("strip");
      return;
    }
    setChosenOpen(!open);
    writeQualificationsPaneOpen(!open);
  };

  const slide = (property: string) =>
    sliding ? `${property} ${QUALIFICATIONS_SLIDE_MS}ms ${SLIDE_EASING}` : undefined;
  const label = open ? t("qualificationsCollapse") : t("qualificationsExpand");

  return (
    <div
      role="region"
      aria-label={t("qualifications")}
      data-testid="qualifications-pane"
      className="relative h-full overflow-clip rounded-lg border bg-card"
      style={{ width: open ? QUALIFICATIONS_PANE_WIDTH : QUALIFICATIONS_STRIP_WIDTH, transition: slide("width") }}
    >
      {/* One control in two shapes, always the same element, so it keeps the focus. It stays at the
          row's end, which does not move. */}
      <button
        ref={controlRef}
        type="button"
        data-testid={open ? "qualifications-pane-collapse" : "qualifications-strip"}
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        aria-label={label}
        title={label}
        onClick={toggle}
        className={cn(
          "absolute z-10 inline-flex items-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          open
            ? "end-2.5 top-4 h-7 w-7 justify-center rounded-control hover:bg-accent"
            : "inset-y-0 end-0 w-[34px] flex-col gap-3 rounded-[inherit] py-[22px] hover:bg-muted"
        )}
      >
        {open ? (
          <IconChevronsRight size={16} aria-hidden="true" className="icon-flip" />
        ) : (
          <>
            <IconChevronsLeft size={16} aria-hidden="true" className="icon-flip flex-none" />
            <IconCertificate size={18} aria-hidden="true" className="flex-none" />
            {/* read downwards from the icon in both languages */}
            <span className="min-h-0 truncate text-sm font-semibold text-foreground [writing-mode:vertical-rl] rtl:rotate-180">
              {t("qualifications")}
            </span>
          </>
        )}
      </button>
      {(open || sliding) && (
        <div
          ref={contentRef}
          id={bodyId}
          aria-hidden={open ? undefined : true}
          className="absolute inset-y-0 start-0 flex flex-col gap-3 p-4"
          // inside the box's 1px borders
          style={{ width: QUALIFICATIONS_PANE_WIDTH - 2, opacity: open ? 1 : 0, transition: slide("opacity") }}
          onKeyDown={(e) => {
            // on the list Esc is the page's, as outside the pane
            if (e.key !== "Escape" || !pages.escape()) return;
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <div className="flex flex-none items-center gap-1 pe-8">
            <h2 className="m-0 min-w-0 truncate text-base font-bold leading-7">{t("qualifications")}</h2>
            <QualificationsInfo />
          </div>
          <QualificationsContent pages={pages} narrow />
        </div>
      )}
    </div>
  );
}
