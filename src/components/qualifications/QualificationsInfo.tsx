import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconInfoCircle } from "@tabler/icons-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * The "what is a qualification?" button beside the title. Its tooltip opens on hover and focus, and a
 * click (or tap) keeps it open or closes it. Needs a TooltipProvider above it.
 */
export function QualificationsInfo() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const clicked = useRef(false);
  // Pressing closes the tooltip before the click arrives, so the click goes by how it was at the press.
  const atPress = useRef<boolean | null>(null);

  const onOpenChange = (next: boolean) => {
    if (!next) clicked.current = false;
    setOpen(next);
  };

  return (
    <Tooltip open={open} onOpenChange={onOpenChange}>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-testid="qualifications-info"
          aria-label={t("qualificationsInfoLabel")}
          className="inline-flex h-6 w-6 flex-none items-center justify-center rounded-full bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onPointerDown={() => {
            atPress.current = clicked.current;
          }}
          onClick={(e) => {
            // the tooltip's own "a click closes it" is not wanted
            e.preventDefault();
            const next = !(atPress.current ?? clicked.current);
            atPress.current = null;
            clicked.current = next;
            setOpen(next);
          }}
        >
          <IconInfoCircle size={16} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent
        data-testid="qualifications-info-text"
        side="bottom"
        align="start"
        collisionPadding={8}
        className="max-w-[17rem] whitespace-normal text-start leading-5"
        // Esc closes the tooltip only: the pane, the dialog and the page do not get it
        onEscapeKeyDown={(e) => e.stopPropagation()}
      >
        {t("qualificationsInfo")}
      </TooltipContent>
    </Tooltip>
  );
}
