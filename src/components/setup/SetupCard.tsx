/**
 * The getting-started card on desktop, at the top of the assistant column: the same steps and colours
 * as the phone's card (`mobile/AssignmentsTab.tsx`).
 */
import { Fragment, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { IconCheck, IconMinus, IconPlus } from "@tabler/icons-react";
import { Button } from "@/components/elements/button";
import { isPassed, setupStepState, type SetupProgress, type SetupStepId } from "./setupSteps";
import type { SetupCardView } from "./useSetupCard";

const STEP_LABELS: Record<SetupStepId, string> = {
  posts: "posts",
  staff: "staff",
  qualifications: "qualifications",
  assign: "setupAssignShort",
};

function Steps({ progress }: { progress: SetupProgress }) {
  const { t } = useTranslation();
  const { steps } = progress;
  return (
    <ol className="flex items-start">
      {steps.map((step, index) => {
        const state = setupStepState(progress, index);
        return (
          <Fragment key={step.id}>
            {index > 0 && (
              <li
                aria-hidden="true"
                role="presentation"
                // foreground/20, not the border colour: in dark mode the border colour equals the panel's tint.
                className={`mt-[11px] h-0.5 flex-1 ${steps.slice(0, index).every(isPassed) ? "bg-primary" : "bg-foreground/20"}`}
              />
            )}
            <li
              data-testid={`setup-step-${step.id}`}
              data-state={state}
              aria-current={state === "current" ? "step" : undefined}
              className="flex w-14 flex-none flex-col items-center gap-1"
            >
              <span
                aria-hidden="true"
                className={`grid h-6 w-6 place-items-center rounded-full text-xs ${
                  state === "done"
                    ? "bg-primary text-primary-foreground"
                    : state === "current"
                      ? "border-2 border-foreground bg-background font-semibold text-foreground"
                      : "border border-foreground/25 bg-background text-muted-foreground"
                }`}
              >
                {state === "done" ? <IconCheck size={14} /> : state === "skipped" ? <IconMinus size={14} /> : index + 1}
              </span>
              {/* "Qualifications" is wider than its box: it overflows, centred, into the room its short neighbours leave. */}
              <span
                className={`${step.optional ? "whitespace-nowrap" : "max-w-full truncate"} text-[11px] ${
                  state === "current" ? "font-semibold text-foreground" : "text-muted-foreground"
                }`}
              >
                {t(STEP_LABELS[step.id])}
              </span>
              {step.optional && !step.done && (
                <span className="-mt-1 whitespace-nowrap text-[11px] text-muted-foreground">{t("setupOptional")}</span>
              )}
              {state === "done" && <span className="sr-only">{t("setupStepDone")}</span>}
              {state === "skipped" && <span className="sr-only">{t("setupStepSkipped")}</span>}
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

export function SetupCard({ view, className = "" }: { view: SetupCardView; className?: string }) {
  const { t } = useTranslation();
  const titleId = useId();
  const cardRef = useRef<HTMLElement>(null);
  const { progress, next, onSkip } = view;
  return (
    <section
      ref={cardRef}
      tabIndex={-1}
      data-testid="setup-checklist"
      aria-labelledby={titleId}
      className={`flex flex-none flex-col gap-3 rounded-lg bg-muted p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={titleId} className="text-sm font-semibold">{t("setupTitle")}</h2>
        <span data-testid="setup-progress" className="text-xs text-muted-foreground tabular-nums">
          {t("setupProgress", { done: progress.passedCount, total: progress.steps.length })}
        </span>
      </div>
      <Steps progress={progress} />
      {next && (
        <div className="flex flex-wrap gap-2">
          <Button data-testid="setup-next" onClick={next.onClick} className="focus-visible:ring-2">
            <IconPlus aria-hidden="true" />
            {next.label}
          </Button>
          {onSkip && (
            <Button
              data-testid="setup-skip"
              variant="outline"
              onClick={() => {
                onSkip();
                // this button goes away: the focus stays in the card
                cardRef.current?.focus({ preventScroll: true });
              }}
              className="text-muted-foreground focus-visible:ring-2"
            >
              {t("setupSkip")}
            </Button>
          )}
        </div>
      )}
      {view.problem && (
        <p data-testid="setup-need-staff" className="text-xs font-medium text-red-600 dark:text-red-400">{view.problem}</p>
      )}
      {view.hint && <p data-testid="setup-hint" className="text-xs text-muted-foreground">{view.hint}</p>}
    </section>
  );
}
