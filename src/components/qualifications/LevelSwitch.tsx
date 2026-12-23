import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { RequirementLevel } from "../../models";
import { LEVEL_KEYS } from "./RequirementChip";

const LEVELS: (RequirementLevel | null)[] = [null, "preferred", "required"];

/**
 * The three-way switch of one qualification: לא | עדיף | חובה. Native radio buttons, so Tab enters
 * the group and the arrow keys change the level (in the reading direction).
 *
 * - `value` / `onChange`: "required", "preferred", or null for "no"
 * - `label`: names the group for screen readers (the qualification's name)
 * - `touch`: the phone size, each option 40px high
 * - `removeOnly`: only "no" can be chosen (a qualification the team's list does not know)
 */
export function LevelSwitch({
  value,
  onChange,
  label,
  touch = false,
  removeOnly = false,
}: {
  value: RequirementLevel | null;
  onChange: (level: RequirementLevel | null) => void;
  label: string;
  touch?: boolean;
  removeOnly?: boolean;
}) {
  const { t } = useTranslation();
  const group = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-testid="level-switch"
      className={`inline-flex flex-none rounded-control bg-primary-soft p-0.5 ${touch ? "h-11" : "h-[26px]"}`}
    >
      {LEVELS.map((level) => {
        const checked = value === level;
        const disabled = removeOnly && level !== null && !checked;
        return (
          <label
            key={level ?? "none"}
            className={`relative flex h-full ${
              // the finger's area includes the track's padding: 44px
              touch ? "min-w-[56px] after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']" : "min-w-[42px]"
            } ${
              disabled ? "opacity-50" : "cursor-pointer"
            }`}
          >
            <input
              type="radio"
              name={group}
              value={level ?? "none"}
              checked={checked}
              disabled={disabled}
              onChange={() => onChange(level)}
              className="peer sr-only"
            />
            <span
              className={`flex w-full items-center justify-center whitespace-nowrap rounded-control px-2 font-medium text-muted-foreground transition-colors peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-background ${
                touch ? "text-[13px]" : "text-xs"
              }`}
            >
              {t(LEVEL_KEYS[level ?? "none"])}
            </span>
          </label>
        );
      })}
    </div>
  );
}
