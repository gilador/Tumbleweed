import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/elements/button";
import { Input } from "@/components/elements/input";
import { useSavedRanges } from "../hooks/useSavedRanges";
import { isolated } from "../service/qualifications";
import { RANGE_NAME_MAX, SAVED_RANGES_MAX, type SavedRangeError } from "../service/savedRanges";

const ERROR_KEYS: Record<SavedRangeError["kind"], string> = {
  empty: "rangeNameEmpty",
  tooLong: "rangeNameTooLong",
  duplicate: "rangeNameDuplicate",
  hoursNamed: "rangeHoursNamed",
  full: "rangesFull",
};

/**
 * Saves the hours in the time fields (`start`, `end`) under a name, in the team's list. A name that is
 * too long says so while typing; anything else that is wrong, on "save". `onDone`: after saving, and
 * on cancel (the button, or Esc anywhere while the form is shown).
 */
export function NewRangeForm({ start, end, onDone }: { start: string; end: string; onDone: () => void }) {
  const { t } = useTranslation();
  const { add, errorOf } = useSavedRanges();
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const errorId = useId();
  const current = errorOf({ name, start, end });
  const error = tried || current?.kind === "tooLong" ? current : null;

  // Esc with the focus outside the form (a time was just picked) closes the form too, before the
  // popover's own Esc on the document sees it. The popover stays mounted while it is closed: then,
  // and inside a dialog over it, Esc is not ours.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const form = formRef.current;
      if (e.key !== "Escape" || !form) return;
      const target = e.target as Element;
      if (form.contains(target) || target.closest?.('[role="dialog"]')) return;
      if (getComputedStyle(form).visibility === "hidden") return;
      e.preventDefault();
      e.stopPropagation();
      onDoneRef.current();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  return (
    <form
      ref={formRef}
      data-testid="new-range-form"
      className="mt-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (add({ name, start, end })) onDone();
        else setTried(true);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // only the form closes, not the popover around it
        e.preventDefault();
        e.stopPropagation();
        onDone();
      }}
    >
      <div className="flex items-center gap-2">
        <Input
          value={name}
          autoFocus
          placeholder={t("rangeName")}
          aria-label={t("rangeName")}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          className="h-8 min-w-0 flex-1"
          onChange={(e) => {
            setName(e.target.value);
            setTried(false);
          }}
        />
        <Button type="submit" size="sm" className="flex-none">
          {t("saveName")}
        </Button>
        <Button type="button" variant="outline" size="sm" className="flex-none" onClick={onDone}>
          {t("cancel")}
        </Button>
      </div>
      {error && (
        <p id={errorId} role="status" data-testid="new-range-error" className="pt-1 text-xs text-red-500">
          {t(ERROR_KEYS[error.kind], {
            max: error.kind === "full" ? SAVED_RANGES_MAX : RANGE_NAME_MAX,
            name: error.kind === "hoursNamed" ? isolated(error.name) : undefined,
          })}
        </p>
      )}
    </form>
  );
}
