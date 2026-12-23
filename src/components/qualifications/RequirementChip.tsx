import { IconShieldCheck, IconStar } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/service/utils";
import type { PostRequirement, RequirementLevel } from "../../models";
import { useQualificationNames } from "../../hooks/useQualifications";

/** The word for a level: חובה / עדיף / לא. */
export const LEVEL_KEYS = {
  required: "levelRequired",
  preferred: "levelPreferred",
  none: "levelNone",
} as const;

/**
 * A post's requirements in one line: "חובה: נהג · עדיף: עזרה ראשונה". Empty without requirements.
 * `names`: what useQualificationNames (or useQualifications) returns.
 */
export function requirementsText(
  t: (key: string) => string,
  requirements: PostRequirement[] | undefined,
  names: Pick<ReturnType<typeof useQualificationNames>, "nameOf" | "orderRequirements">
): string {
  const ordered = names.orderRequirements(requirements ?? []);
  const part = (level: RequirementLevel) => {
    const list = ordered.filter((r) => r.level === level).map((r) => names.nameOf(r.qualificationId));
    return list.length > 0 ? `${t(LEVEL_KEYS[level])}: ${list.join(", ")}` : null;
  };
  return [part("required"), part("preferred")].filter((p) => p !== null).join(" · ");
}

/**
 * One requirement of a post. Required: a solid outline and a shield. Preferred: dashed, quieter, a star.
 *
 * - `requirement`: an item of the post's `requirements`
 * - `showLevel`: also writes the word (חובה / עדיף), where there is room; without it the icon is labelled
 */
export function RequirementChip({
  requirement,
  showLevel = false,
  className,
}: {
  requirement: PostRequirement;
  showLevel?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const { nameOf, isKnown } = useQualificationNames();
  const { qualificationId, level } = requirement;
  const name = nameOf(qualificationId);
  const word = t(LEVEL_KEYS[level]);
  const Icon = level === "required" ? IconShieldCheck : IconStar;
  return (
    <span
      data-testid="requirement-chip"
      data-level={level}
      title={`${word}: ${name}`}
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-[3px] whitespace-nowrap rounded-md border bg-background px-1.5 py-px text-[11px] font-medium leading-[14px]",
        level === "required"
          ? "border-solid border-primary text-primary"
          : "border-dashed border-muted-foreground/60 text-muted-foreground",
        !isKnown(qualificationId) && "text-muted-foreground",
        className
      )}
    >
      <Icon size={12} className="flex-none" {...(showLevel ? { "aria-hidden": true } : { role: "img", "aria-label": word })} />
      <span className="truncate">{name}</span>
      {showLevel && <span className="flex-none">· {word}</span>}
    </span>
  );
}

/** All of a post's requirements as chips, required first. Nothing when there are none. */
export function RequirementChips({
  requirements,
  showLevel = false,
  className,
}: {
  requirements: PostRequirement[] | undefined;
  showLevel?: boolean;
  className?: string;
}) {
  const { orderRequirements } = useQualificationNames();
  if (!requirements || requirements.length === 0) return null;
  return (
    <span data-testid="requirement-chips" className={cn("flex min-w-0 max-w-full items-center gap-1", className)}>
      {orderRequirements(requirements).map((r) => (
        <RequirementChip key={r.qualificationId} requirement={r} showLevel={showLevel} />
      ))}
    </span>
  );
}

/**
 * The one-line form for narrow rows (time view, week grid): a small shield and how many requirements
 * the post has; the tooltip lists them. Nothing when there are none. Pass the post's own
 * `requirements` array, never a rebuilt copy, so memoised rows stay memoised.
 */
export function RequirementMarker({
  requirements,
  className,
}: {
  requirements: PostRequirement[] | undefined;
  className?: string;
}) {
  const { t } = useTranslation();
  const names = useQualificationNames();
  if (!requirements || requirements.length === 0) return null;
  const text = requirementsText((key) => t(key), requirements, names);
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      data-testid="requirement-marker"
      className={cn(
        "inline-flex flex-none items-center gap-0.5 text-[11px] font-medium leading-[14px] text-muted-foreground",
        className
      )}
    >
      <IconShieldCheck size={12} aria-hidden="true" />
      {requirements.length}
    </span>
  );
}
