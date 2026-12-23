import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { IconCertificate, IconChevronRight } from "@tabler/icons-react";
import { cn } from "@/service/utils";
import type { Qualification } from "../../models";
import { useQualifications } from "../../hooks/useQualifications";
import { NewQualificationForm } from "./NewQualificationForm";
import { QualificationPage, type PageAction } from "./QualificationPage";

/** The open page: its qualification, what goes on in its header, and the action just left there. */
type OpenPage = { id: string; action: PageAction | null; left: PageAction | null };

/** A new entry goes to the end of the list, which may be scrolled out of sight. */
const reveal = (row: HTMLLIElement | null) => row?.scrollIntoView({ block: "nearest" });

/** Where one is in the team's qualifications: on the list, or on one's page. Kept by the host. */
export function useQualificationPages() {
  const { list } = useQualifications();
  const [page, setPage] = useState<OpenPage | null>(null);
  // The page just left: its row takes the focus back.
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const current = (page && list.find((q) => q.id === page.id)) || null;
  // Deleted meanwhile, for example on another device: back on the list, also if it returns.
  if (page && !current) setPage(null);

  const backToList = () => {
    setReturnTo(page?.id ?? null);
    setPage(null);
  };
  // Leaving the name field for the trash must not end the question the trash asks.
  const finish = (action: PageAction, focusBack: boolean) =>
    setPage((now) => (now?.action === action ? { ...now, action: null, left: focusBack ? action : null } : now));

  return {
    page,
    current,
    returnTo,
    added,
    setAdded,
    backToList,
    finish,
    start: (id: string, action: PageAction) => setPage({ id, action, left: null }),
    openPage: (id: string) => {
      setAdded(null);
      setReturnTo(null);
      setPage({ id, action: null, left: null });
    },
    /** To the list as it is first seen: no row takes the focus. */
    reset: () => {
      setPage(null);
      setReturnTo(null);
      setAdded(null);
    },
    /** Esc leaves the page's action, then the page. False on the list: the host decides. */
    escape: (): boolean => {
      if (!page || !current) return false;
      if (page.action) finish(page.action, true);
      else backToList();
      return true;
    },
  };
}

/**
 * The team's qualifications: a field to add to the list and the list, or, in their place, the page of the
 * one whose row was pressed. The "manage qualifications" dialog, the pane on the main screen and the
 * phone's tab show it.
 *
 * - `header`, `footer`: the host's own, around the list; a page has none
 * - `narrow`: the pane's shape
 * - `tab`: the phone tab's: as in the dialog, with thumb-sized controls and no dialog around it
 */
export function QualificationsContent({
  pages,
  header,
  footer,
  narrow = false,
  tab = false,
}: {
  pages: ReturnType<typeof useQualificationPages>;
  header?: ReactNode;
  footer?: ReactNode;
  narrow?: boolean;
  tab?: boolean;
}) {
  const { t } = useTranslation();
  const { list } = useQualifications();
  const { page, current } = pages;

  if (page && current) {
    return (
      <QualificationPage
        key={current.id}
        qualification={current}
        action={page.action}
        left={page.left}
        onStart={(action) => pages.start(current.id, action)}
        onFinish={pages.finish}
        onBack={pages.backToList}
        narrow={narrow}
        tab={tab}
      />
    );
  }

  return (
    <>
      {header}
      <div className="flex-none">
        <NewQualificationForm onAdded={pages.setAdded} touch={tab} />
      </div>
      {list.length === 0 ? (
        <div
          data-testid="qualifications-empty"
          className={cn(
            "flex flex-col items-center gap-2 py-4 text-center",
            narrow && "min-h-0 gap-1 overflow-y-auto py-2"
          )}
        >
          <span
            aria-hidden="true"
            className={cn("grid h-12 w-12 flex-none place-items-center rounded-full bg-muted", narrow && "h-9 w-9")}
          >
            <IconCertificate size={narrow ? 20 : 24} className="text-muted-foreground" />
          </span>
          <p className="text-sm font-medium">{t("qualificationsNone")}</p>
          <p className="max-w-[18rem] text-xs text-muted-foreground">{t("qualificationsEmptyHint")}</p>
        </div>
      ) : (
        <ul className="-mx-3 min-h-0 overflow-y-auto">
          {list.map((q) => (
            <QualificationRow
              key={q.id}
              qualification={q}
              takesFocus={pages.returnTo === q.id}
              isNew={pages.added === q.id}
              onOpen={() => pages.openPage(q.id)}
              narrow={narrow}
            />
          ))}
        </ul>
      )}
      {footer}
    </>
  );
}

function QualificationRow({
  qualification: { id, name },
  takesFocus,
  isNew,
  onOpen,
  narrow,
}: {
  qualification: Qualification;
  takesFocus: boolean;
  isNew: boolean;
  onOpen: () => void;
  narrow: boolean;
}) {
  const { t } = useTranslation();
  const { usageOf } = useQualifications();
  const { people, requiredBy, preferredBy } = usageOf(id);
  const usage = t("qualificationUsage", { people, posts: requiredBy + preferredBy });

  return (
    <li ref={isNew ? reveal : undefined} className="mx-3 border-b border-border">
      {/* wider than the line under it, so the hover does not touch the text */}
      <button
        type="button"
        autoFocus={takesFocus}
        data-testid={`qualification-row-${id}`}
        onClick={onOpen}
        // the pane has no room for the sentence: it is the row's tooltip and description
        title={narrow ? usage : undefined}
        className={cn(
          "-mx-3 flex min-h-[48px] w-[calc(100%+1.5rem)] items-center gap-1 px-3 text-start hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          narrow && "min-h-[36px]"
        )}
      >
        {narrow ? (
          <>
            <span className="flex min-w-0 flex-1 text-sm font-medium">
              <bdi className="min-w-0 truncate" title={name}>
                {name}
              </bdi>
            </span>
            <span aria-hidden="true" className="flex-none text-xs tabular-nums text-muted-foreground">
              {people}
            </span>
          </>
        ) : (
          <>
            <span className="flex min-w-[104px] max-w-[50%] text-sm font-medium" title={name}>
              <bdi className="min-w-0 truncate">{name}</bdi>
            </span>
            <span
              className="min-w-[5.5rem] flex-1 text-xs text-muted-foreground"
              title={`${t("levelRequired")}: ${requiredBy} · ${t("levelPreferred")}: ${preferredBy}`}
            >
              {usage}
            </span>
          </>
        )}
        <IconChevronRight size={16} aria-hidden="true" className="icon-flip flex-none text-muted-foreground" />
      </button>
    </li>
  );
}
