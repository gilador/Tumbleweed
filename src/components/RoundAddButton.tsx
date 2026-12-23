import { IconPlus } from "@tabler/icons-react";
import { cn } from "@/service/utils";

interface RoundAddButtonProps {
  /** The button's name, for screen readers and on hover (it shows only a "+"). */
  label: string;
  onClick: () => void;
  "data-testid": string;
  className?: string;
}

/**
 * The round "+" that adds to a list: positions (AddPositionButton) and staff (WorkerList).
 * `border` + `rounded-control` give it the toolbar pills' fill and shadow (see index.css,
 * `[data-layout] button.border.rounded-control`).
 */
export function RoundAddButton({ label, onClick, "data-testid": testId, className }: RoundAddButtonProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-8 w-8 flex-none items-center justify-center rounded-control border border-border bg-background text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      <IconPlus size={16} />
    </button>
  );
}
