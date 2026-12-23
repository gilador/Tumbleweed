import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { IconPlus } from "@tabler/icons-react";
import { shiftState } from "../../stores/shiftStore";
import { useQualifications } from "../../hooks/useQualifications";
import { useManageQualificationsDialog } from "../../hooks/useManageQualificationsDialog";
import { CheckMark } from "./CheckMark";
import { NewQualificationForm, QualificationNameErrorText } from "./NewQualificationForm";

interface QualificationPickerProps {
  /** The people it changes: one, or several (each row then shows n/N and a click applies to all). */
  userIds: string[];
  /** Closes the popover or sheet around it; called when "manage qualifications" opens its dialog. */
  onClose?: () => void;
  /** The phone size: 44px rows. */
  touch?: boolean;
}

/**
 * What people are qualified for, picked from the team's list: its title ("הסמכות: דנה"), a filter, the
 * list to tick, "+ new qualification" (added to the team's list) and "manage qualifications".
 * Content only, title included. The container gives it a frame and a width, for example the desktop
 * popover: `w-72 rounded-md border border-border bg-popover text-popover-foreground shadow-md`, or a
 * phone sheet. The container also handles Esc, clicks outside and its own role ("dialog").
 *
 * A click grants the qualification to everyone selected; when they all hold it, it is removed from
 * all. Creating one grants it at once. Enter in the filter: ticks the exact match, creates when
 * nothing matches, else moves to the first row. The arrow keys walk the rows. While the team's list is
 * empty there is no filter, and the form for the first one is open.
 */
export function QualificationPicker(props: QualificationPickerProps) {
  // other people: start over (the filter and the order of the rows belong to the ones before)
  return <PickerContent key={props.userIds.join("|")} {...props} />;
}

function PickerContent({ userIds, onClose, touch = false }: QualificationPickerProps) {
  const { t } = useTranslation();
  const { list, nameOf, isKnown, heldBy, nameError, add, setPeople } = useQualifications();
  const manage = useManageQualificationsDialog();
  const staff = useRecoilValue(shiftState).userShiftData ?? [];
  const people = staff.filter((u) => userIds.includes(u.user.id));
  const total = people.length;
  const held = new Map(heldBy(userIds).map((h) => [h.id, h.count]));

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(list.length === 0);
  // The form just left: the focus goes to the row it added, or back to its button.
  const [left, setLeft] = useState<{ added: string | null } | null>(null);
  // What they held when it opened comes first; rows do not jump while ticking.
  const [first] = useState(() => Array.from(held.keys()));
  const ids = [...first, ...list.map((q) => q.id).filter((id) => !first.includes(id))].filter(
    (id) => isKnown(id) || held.has(id) // deleted meanwhile, and nobody holds it any more
  );

  // After a frame: a popover is hidden, so not focusable, until it is placed. Not on the phone, where
  // the keyboard would cover the list.
  useEffect(() => {
    if (touch) return;
    const frame = requestAnimationFrame(() => rootRef.current?.querySelector("input")?.focus());
    return () => cancelAnimationFrame(frame);
  }, [touch]);

  useEffect(() => {
    if (!left) return;
    const row = rootRef.current?.querySelector<HTMLElement>(`[data-testid="qualification-option-${left.added}"]`);
    (row ?? newRef.current)?.focus();
  }, [left]);

  const search = query.trim().toLowerCase();
  const matches = ids.filter((id) => nameOf(id).toLowerCase().includes(search));
  const exact = matches.find((id) => isKnown(id) && nameOf(id).trim().toLowerCase() === search);
  // The field is a filter first: only a text that matches nothing is a possible new name.
  const isNewName = query !== "" && matches.length === 0;
  const error = isNewName ? nameError(query) : null;
  const canCreate = isNewName && error === null;

  const toggle = (id: string) => {
    const all = (held.get(id) ?? 0) === total;
    // an unknown one can only be removed
    setPeople(userIds, id, isKnown(id) && !all);
  };

  const create = () => {
    const { id } = add(query);
    if (id === null) return;
    setPeople(userIds, id, true);
    setQuery("");
    inputRef.current?.focus();
  };

  const closeForm = (added: string | null) => {
    setAdding(false);
    setLeft({ added });
  };

  const rows = () => Array.from(rootRef.current?.querySelectorAll<HTMLElement>("[data-picker-row]") ?? []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    if ((e.target as HTMLElement).closest("form")) return;
    const all = rows();
    if (all.length === 0) return;
    e.preventDefault();
    const at = all.indexOf(e.target as HTMLElement);
    const next = e.key === "ArrowDown" ? at + 1 : at - 1;
    // above the first row is the search field
    if (e.key === "ArrowUp" && at === 0) inputRef.current?.focus();
    else all[(next + all.length) % all.length]?.focus();
  };

  const onEnter = () => {
    if (search === "") rows()[0]?.focus();
    else if (exact) toggle(exact);
    else if (canCreate) create();
    else rows()[0]?.focus();
  };

  const several = userIds.length > 1;
  const name = people[0]?.user.name ?? "";
  const title = several ? t("qualificationsForSeveral", { count: total }) : t("qualificationsFor", { name });

  const inline = touch ? "px-4" : "px-3";
  const link = `inline-flex items-center gap-1 rounded-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
    touch ? "min-h-[44px] text-sm" : "text-xs"
  }`;
  const rowClass = `flex w-full items-center gap-2 ${inline} text-start text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
    touch ? "min-h-[44px]" : "py-1.5"
  }`;

  return (
    <div ref={rootRef} data-testid="qualification-picker" onKeyDown={onKeyDown}>
      <h3
        title={title}
        className={`flex font-semibold ${inline} ${touch ? "border-b border-border pb-3 pt-1 text-base" : "pb-1 pt-2.5 text-sm"}`}
      >
        {several ? (
          title
        ) : (
          <>
            <span className="flex-none whitespace-pre">{t("qualificationsFor", { name: "" })}</span>
            {/* a box of its own, so a long English name in the Hebrew title loses its end, not its start */}
            <bdi className="min-w-0 truncate">{name}</bdi>
          </>
        )}
      </h3>
      {list.length > 0 && (
        <div className="border-b border-border px-2 py-1.5">
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              onEnter();
            }}
            placeholder={t("qualificationFilter")}
            aria-label={t("qualificationFilter")}
            className={`w-full border-b border-border bg-background outline-none focus:border-primary ${
              touch ? "h-11 px-2 text-base" : "px-1 py-1 text-sm"
            }`}
          />
        </div>
      )}
      <div role="group" aria-label={t("qualifications")} className="max-h-64 overflow-y-auto py-1">
        {matches.map((id) => {
          const count = held.get(id) ?? 0;
          const state = count === 0 ? false : count === total ? true : "mixed";
          return (
            <button
              key={id}
              type="button"
              role="checkbox"
              aria-checked={state}
              data-picker-row
              data-testid={`qualification-option-${id}`}
              onClick={() => toggle(id)}
              className={rowClass}
            >
              <CheckMark state={state} />
              <span className={`truncate ${isKnown(id) ? "" : "text-muted-foreground"}`}>{nameOf(id)}</span>
              {several && (
                <span dir="ltr" className="ms-auto flex-none text-xs tabular-nums text-muted-foreground">
                  {count}/{total}
                </span>
              )}
            </button>
          );
        })}
        {canCreate && (
          <button type="button" data-picker-row data-testid="qualification-create" onClick={create} className={rowClass}>
            <IconPlus size={16} aria-hidden="true" className="flex-none text-muted-foreground" />
            <span className="truncate">{t("qualificationCreateNew", { name: query.trim() })}</span>
          </button>
        )}
        {error && <QualificationNameErrorText error={error} className={`${inline} py-1.5`} />}
        {list.length === 0 && (
          <p className={`${inline} py-1.5 text-sm text-muted-foreground`}>{t("qualificationsTeamNone")}</p>
        )}
      </div>
      <div className={`border-t border-border ${inline} ${touch ? (adding ? "py-3" : "py-1") : "py-2"}`}>
        {adding ? (
          <NewQualificationForm
            // on the phone the keyboard opens only for a form the user asked for
            autoFocus={!touch || list.length > 0}
            touch={touch}
            hint={t("qualificationNewHint")}
            onAdded={(id) => {
              setPeople(userIds, id, true);
              setQuery("");
              closeForm(id);
            }}
            onCancel={() => closeForm(null)}
          />
        ) : (
          <div className="flex items-center justify-between gap-3">
            <button ref={newRef} type="button" data-testid="qualification-new" onClick={() => setAdding(true)} className={link}>
              <IconPlus size={touch ? 16 : 12} aria-hidden="true" />
              {t("qualificationNew")}
            </button>
            <button
              type="button"
              data-testid="qualification-manage"
              onClick={() => {
                onClose?.();
                manage.open("picker");
              }}
              className={link}
            >
              {t("manageQualifications")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
