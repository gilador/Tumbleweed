import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/elements/button";
import type { Card } from "./index";
import { languageOf, stringsFor } from "./model/strings";

interface CardViewProps {
  card: Card;
  settled: boolean;
  outcome?: "applied" | "cancelled";
  disabled: boolean;
  /** Text direction (a model card in Hebrew is "rtl"); "ltr" when absent. */
  dir?: "rtl" | "ltr";
  onDecide: (yes: boolean) => void;
}

export function CardView({ card, settled, outcome, disabled, dir = "ltr", onDecide }: CardViewProps) {
  const { t, i18n } = useTranslation();
  const S = stringsFor(languageOf(i18n?.language));
  const blocked = card.rows.some((row) => row.blocked);
  const frame = "rounded-lg border bg-card p-3 text-sm text-card-foreground";

  if (settled) {
    // answered: one quiet line, what was offered and how it ended
    const marker = outcome === "applied" ? S.cardApplied : outcome === "cancelled" ? S.cardCancelled : t("chat.inactive");
    return (
      <div className={`${frame} flex items-start justify-between gap-3`} dir={dir} data-testid="chat-card" data-state={outcome ?? "inactive"}>
        <div className="min-w-0 text-muted-foreground" data-testid="chat-card-summary">
          {card.rows.map((row) => (
            <div key={row.id}>{row.text}</div>
          ))}
        </div>
        <span className="flex-none text-xs font-medium text-muted-foreground" data-testid="chat-card-outcome">
          {marker}
        </span>
      </div>
    );
  }

  return (
    <div className={frame} dir={dir} data-testid="chat-card" data-state="open">
      <ul className="flex flex-col gap-3">
        {card.rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-1">
            <div className="font-medium text-foreground">{row.text}</div>
            {row.note && <div className="text-xs text-muted-foreground">{row.note}</div>}
            {row.details && row.details.length > 0 && (
              <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground" data-testid="chat-card-details">
                {row.details.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
            {row.warning && (
              <div className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400" data-testid="chat-card-warning">
                <AlertTriangle className="mt-px h-3.5 w-3.5 flex-none" aria-hidden="true" />
                <span>{row.warning}</span>
              </div>
            )}
            {row.blocked && (
              <div className="text-xs text-destructive" data-testid="chat-card-blocked">
                {row.blocked}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Button className="min-h-10" data-testid="chat-yes" disabled={disabled || blocked} onClick={() => onDecide(true)}>
          {t("chat.yes")}
        </Button>
        <Button className="min-h-10" variant="ghost" data-testid="chat-no" disabled={disabled} onClick={() => onDecide(false)}>
          {t("chat.no")}
        </Button>
      </div>
    </div>
  );
}
