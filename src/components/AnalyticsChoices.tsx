import { useCallback, useId, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { IconChartBar } from "@tabler/icons-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/elements/dialog";
import { cn } from "@/service/utils";
import { analyticsAvailable } from "../lib/analytics";
import {
  readAnswer,
  saveAnalyticsChoice,
  storedAnswer,
  subscribeAnalyticsConsent,
  type AnalyticsChoice,
} from "../lib/analyticsConsent";
import { isDemo } from "../lib/demoMode";
import { getLocalLoadState, subscribeLocalLoadState } from "../lib/localLoadState";
import { Button } from "./elements/button";

const useAnswer = () => readAnswer(useSyncExternalStore(subscribeAnalyticsConsent, storedAnswer, storedAnswer));

function Switch({ label, hint, checked, disabled, onChange }: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className={cn("flex items-center gap-3", disabled && "opacity-50")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative h-5 w-9 flex-none rounded-full transition-colors after:absolute after:-inset-2 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          checked ? "bg-primary" : "bg-muted-foreground/40"
        )}
      >
        <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-background transition-all", checked ? "end-0.5" : "start-0.5")} />
      </button>
      <div className="min-w-0 text-start">
        <div id={`${id}-label`} className="text-sm font-medium leading-tight">{label}</div>
        <div id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</div>
      </div>
    </div>
  );
}

function Switches({ choice, onChange, className }: {
  choice: AnalyticsChoice;
  onChange: (choice: AnalyticsChoice) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={className}>
      <Switch
        label={t("analyticsVisits")}
        hint={t("analyticsVisitsHint")}
        checked={choice.visits}
        onChange={(visits) => onChange({ ...choice, visits })}
      />
      <Switch
        label={t("analyticsUsage")}
        hint={t("analyticsUsageHint")}
        checked={choice.visits && choice.usage}
        disabled={!choice.visits}
        onChange={(usage) => onChange({ ...choice, usage })}
      />
    </div>
  );
}

/** Whether the one-time question is up (never in the demo), and how to put it away for this visit. */
export function useAnalyticsQuestion() {
  const answer = useAnswer();
  const loadState = useSyncExternalStore(subscribeLocalLoadState, getLocalLoadState);
  const [closed, setClosed] = useState(false);
  const close = useCallback(() => setClosed(true), []);
  // the newer-data screen lies over the app, and a modal under it would keep its button from being pressed
  const blocked = loadState === "newer" || loadState === "malformed";
  return [!isDemo && !closed && !blocked && !answer?.current && analyticsAvailable(), close] as const;
}

/** The one-time question. Only saving stores an answer; closing it any other way asks again next visit. */
export function AnalyticsPrompt({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const answer = useAnswer();
  const [edited, setEdited] = useState<AnalyticsChoice | null>(null);
  const choice = edited ?? answer?.choice ?? { visits: true, usage: true };

  return (
    <Dialog open={true} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="sm:max-w-md focus:outline-none"
        data-testid="analytics-prompt"
        // the dialog takes the focus itself: on the first switch it reads as a selected choice
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <div className="flex justify-center mb-2">
            <IconChartBar size={36} className="text-primary" />
          </div>
          <DialogTitle className="text-center">{t("analyticsTitle")}</DialogTitle>
          <DialogDescription className="text-center">{t("analyticsText")}</DialogDescription>
        </DialogHeader>
        <Switches choice={choice} onChange={setEdited} className="space-y-3" />
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button
            variant="default"
            className="px-8"
            onClick={() => {
              saveAnalyticsChoice(choice);
              onClose();
            }}
          >
            {t("analyticsSave")}
          </Button>
        </DialogFooter>
        <p className="text-center">
          <a href="#privacy_policy" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
            {t("privacyPolicy")}
          </a>
        </p>
      </DialogContent>
    </Dialog>
  );
}

/** The same choices in the settings dialog; each switch counts at once. */
export function PrivacySettings() {
  const { t } = useTranslation();
  const answer = useAnswer();
  const choice = answer?.current ? answer.choice : { visits: false, usage: false };
  return (
    <section className="space-y-3 text-start">
      <h3 className="text-sm font-semibold">{t("privacySection")}</h3>
      {analyticsAvailable() ? (
        <Switches choice={choice} onChange={saveAnalyticsChoice} className="space-y-3" />
      ) : (
        <p className="text-sm text-muted-foreground">{t("analyticsNothingCounted")}</p>
      )}
    </section>
  );
}
