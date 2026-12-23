import { IconX } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/service/utils";
import { useQualificationNames } from "../../hooks/useQualifications";

// On a selected staff row (.staff-select-row, a grey fill) the tag turns to the page colour.
const TAG =
  "inline-flex items-center rounded-md bg-muted text-foreground/80 whitespace-nowrap [.staff-select-row_&]:bg-background";
const SMALL = "px-1.5 py-px text-[11px] leading-[14px]";

/**
 * A qualification on a person: a small grey tag. An id the team's list does not know is a muted
 * "unknown qualification".
 *
 * - `id`: the qualification
 * - `onRemove`: makes it the taller, editable form with an x button
 * - `held`: with several people selected, shows how many of them hold it ("2/3")
 * - `onApply`: makes the name a button (several people selected: a click gives it to all)
 * - `touch`: the phone size of the editable form
 */
export function QualificationTag({
  id,
  onRemove,
  held,
  onApply,
  touch = false,
  className,
}: {
  id: string;
  onRemove?: () => void;
  held?: { count: number; total: number };
  onApply?: () => void;
  touch?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const { nameOf, isKnown } = useQualificationNames();
  const name = nameOf(id);
  const editable = !!onRemove || !!onApply;
  const content = (
    <>
      <span className="truncate">{name}</span>
      {held && (
        <span dir="ltr" className="flex-none text-muted-foreground tabular-nums">
          {held.count}/{held.total}
        </span>
      )}
    </>
  );
  return (
    <span
      data-testid="qualification-tag"
      className={cn(
        TAG,
        "min-w-0 max-w-full",
        editable ? (touch ? "h-8 gap-1.5 px-2.5 text-[13px]" : "h-[26px] gap-1 px-2 text-xs") : `gap-1 ${SMALL}`,
        !isKnown(id) && "text-muted-foreground",
        className
      )}
    >
      {onApply ? (
        <button
          type="button"
          onClick={onApply}
          className="inline-flex h-full min-w-0 items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {content}
        </button>
      ) : (
        content
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={t("qualificationRemoveFromPerson", { name })}
          title={t("qualificationRemoveFromPerson", { name })}
          className={cn(
            "relative -me-1 grid h-5 w-5 flex-none place-items-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            // the finger's area is 44px; the x keeps its size
            touch && "after:absolute after:-inset-3 after:content-['']"
          )}
        >
          <IconX size={12} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}

/**
 * A person's qualifications on one line: the first `max` as tags, then "+N" whose tooltip lists the
 * rest. Nothing at all when there are none.
 *
 * - `ids`: the person's `qualificationIds`
 * - `max`: tags before the "+N" (2)
 * - `compact`: only "+N" for all of them (the 40px staff rows, which have no second line)
 */
export function QualificationTags({
  ids,
  max = 2,
  compact = false,
  className,
}: {
  ids: string[] | undefined;
  max?: number;
  compact?: boolean;
  className?: string;
}) {
  const { nameOf, inOrder } = useQualificationNames();
  if (!ids || ids.length === 0) return null;
  const ordered = inOrder(ids);
  const shown = compact ? [] : ordered.slice(0, max);
  const rest = ordered.slice(shown.length);
  const restNames = rest.map(nameOf).join(", ");
  return (
    <span data-testid="qualification-tags" className={cn("flex min-w-0 max-w-full items-center gap-1", className)}>
      {shown.map((id) => (
        <QualificationTag key={id} id={id} />
      ))}
      {rest.length > 0 && (
        <span
          role="img"
          dir="ltr"
          title={restNames}
          aria-label={restNames}
          data-testid="qualification-tags-more"
          className={`${TAG} flex-none ${SMALL}`}
        >
          +{rest.length}
        </span>
      )}
    </span>
  );
}
