import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/elements/button";
import { Input } from "@/components/elements/input";
import { QUALIFICATION_NAME_MAX, type QualificationNameError } from "../../service/qualifications";
import { useQualifications } from "../../hooks/useQualifications";

const ERROR_KEYS = {
  empty: "qualificationNameEmpty",
  tooLong: "qualificationNameTooLong",
  duplicate: "qualificationNameDuplicate",
} as const;

/** Why a name cannot be used, in words. */
export function QualificationNameErrorText({
  error,
  id,
  className = "",
}: {
  error: QualificationNameError;
  id?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <p
      id={id}
      role="status"
      data-testid="qualification-name-error"
      className={`text-xs text-red-500 ${className}`}
    >
      {t(ERROR_KEYS[error], { max: QUALIFICATION_NAME_MAX })}
    </p>
  );
}

/**
 * A name field with an "add" button: adds a qualification to the team's list. A name that is too
 * long says so while typing; an empty or existing one on "add".
 *
 * - `onAdded(id)`: after adding (the field is empty again and keeps the focus)
 * - `onCancel`: Esc in the field; without it Esc does what it does around the form
 * - `hint`: a muted line under the field
 * - `touch`: the phone size; `autoFocus`: start in the field
 */
export function NewQualificationForm({
  onAdded,
  onCancel,
  hint,
  touch = false,
  autoFocus = false,
}: {
  onAdded?: (id: string) => void;
  onCancel?: () => void;
  hint?: string;
  touch?: boolean;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const { add, nameError } = useQualifications();
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const errorId = useId();
  const hintId = useId();
  const current = nameError(name);
  const error = tried || current === "tooLong" ? current : null;

  const submit = () => {
    const { id } = add(name);
    if (id === null) {
      setTried(true);
      return;
    }
    setName("");
    setTried(false);
    onAdded?.(id);
  };

  return (
    <form
      data-testid="qualification-new-form"
      className="w-full"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex items-center gap-2">
        <Input
          value={name}
          autoFocus={autoFocus}
          placeholder={t("qualificationNew")}
          aria-label={t("qualificationNew")}
          aria-invalid={error !== null}
          aria-describedby={[error && errorId, hint && hintId].filter(Boolean).join(" ") || undefined}
          className={`min-w-0 flex-1 ${touch ? "h-11" : "h-8"}`}
          onChange={(e) => {
            setName(e.target.value);
            setTried(false);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || !onCancel) return;
            // only the form closes, not the popover or sheet around it
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }}
        />
        <Button type="submit" size="sm" className={`flex-none ${touch ? "h-11 px-4" : ""}`}>
          {t("qualificationAdd")}
        </Button>
      </div>
      {error && <QualificationNameErrorText id={errorId} error={error} className="pt-1" />}
      {hint && (
        <p id={hintId} className="pt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </form>
  );
}
