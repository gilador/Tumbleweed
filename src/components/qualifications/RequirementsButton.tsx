import { useRef } from "react";
import { IconShieldPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useRecoilState } from "recoil";
import { cn } from "@/service/utils";
import { trackEvent, type CoreEventMap } from "../../lib/analytics";
import { useQualificationNames } from "../../hooks/useQualifications";
import type { PostRequirement } from "../../models";
import { RequirementChips, RequirementMarker, requirementsText } from "./RequirementChip";
import { requirementsPopoverState } from "./RequirementsPopover";

interface RequirementsButtonProps {
  postId: string;
  name: string;
  /** The post's own array, never a rebuilt copy. */
  requirements: PostRequirement[] | undefined;
  /** Where it is; a card head shows the requirements as chips, the narrow rows as the marker. */
  source: CoreEventMap["requirements-open"]["source"];
  className?: string;
}

/**
 * Opens a post's requirements popover, and shows what the post requires. Always visible: without
 * requirements it is a quiet icon. It stays the same element when the first requirement is added or
 * the last one removed, because the open popover is placed by it and returns the focus to it.
 */
export function RequirementsButton({ postId, name, requirements, source, className }: RequirementsButtonProps) {
  const { t } = useTranslation();
  const names = useQualificationNames();
  const [popover, setPopover] = useRecoilState(requirementsPopoverState);
  const ref = useRef<HTMLButtonElement>(null);
  // the time view has a button for the post in every card: only the pressed one is open
  const open = popover?.postId === postId && !popover.point && popover.anchorEl === ref.current;
  const text = requirementsText((key) => t(key), requirements, names);
  const label = t("requirementsFor", { name });
  const chips = source === "position-card" && text !== "";

  return (
    <button
      ref={ref}
      type="button"
      data-testid={`requirements-post-${postId}`}
      aria-label={text ? `${label}. ${text}` : label}
      title={text || label}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={cn(
        "inline-flex items-center rounded-control transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        chips
          ? "min-w-0 max-w-full -m-1 p-1 hover:bg-accent [@media(hover:none)]:-my-2 [@media(hover:none)]:py-2"
          : "h-6 w-7 flex-none justify-center text-muted-foreground hover:bg-accent hover:text-foreground [@media(hover:none)]:-my-2 [@media(hover:none)]:h-10 [@media(hover:none)]:w-10",
        className,
        open && (chips ? "ring-2 ring-primary" : "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground")
      )}
      onClick={(e) => {
        e.stopPropagation();
        if (!open) trackEvent("requirements-open", { source });
        setPopover(open ? null : { postId, anchorEl: ref.current });
      }}
    >
      {chips ? (
        <RequirementChips requirements={requirements} className="flex-wrap" />
      ) : text ? (
        <RequirementMarker requirements={requirements} className="text-current" />
      ) : (
        <IconShieldPlus size={14} aria-hidden="true" />
      )}
    </button>
  );
}
