import { IconAlertTriangle, IconLoader2 } from "@tabler/icons-react";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/elements/button";
import { Input } from "@/components/elements/input";
import { CardView } from "./CardView";
import { TwinkleSparkles } from "./TwinkleSparkles";
import { useChatSession, type ChatMessage } from "./useChatSession";
import type { EngineStatus, FreeTextEngine, SlowReason } from "./model/engineTypes";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { en, engineStatusDisplay, languageOf, stringsFor, type Strings } from "./model/strings";
import { buildModelTooltip, modelRelease, tooltipText } from "./model/modelInfoLines";
import { readDownloadConsent, rememberDownloadConsent } from "./model/modelCache";
import { useFreeTextMode, type FreeTextMode } from "./model/useFreeTextMode";
import { getLastParse, subscribeLastParse } from "./model/parseDebug";
import { coiBuild } from "@/coi/coiBuild";
import { openDemoMessage } from "@/lib/demoActions";
import { isDemo } from "@/lib/demoMode";

function MessageView({
  message,
  busy,
  onChoose,
  onDecide,
}: {
  message: ChatMessage;
  busy: boolean;
  onChoose: (qid: string, i: number) => void;
  onDecide: (cardId: string, yes: boolean) => void;
}) {
  const { reply } = message;
  if (message.from === "you") {
    // dir="auto": typed Hebrew lays out right to left (punctuation on the right side), English left to right
    return (
      <div dir="auto" className="self-end rounded-md bg-primary px-2 py-1 text-start text-sm text-primary-foreground">
        {message.text}
      </div>
    );
  }
  if (!reply) return <div className="text-sm">{message.text}</div>;
  switch (reply.type) {
    case "card":
      return (
        <CardView
          card={reply.card}
          settled={!!message.settled}
          outcome={message.outcome}
          disabled={busy}
          dir={message.dir}
          onDecide={(yes) => onDecide(reply.card.id, yes)}
        />
      );
    case "question":
      return (
        <div className="text-sm" dir={message.dir}>
          <div>{reply.question.text}</div>
          <div className="mt-2 flex flex-col items-stretch gap-2" data-testid="chat-question-options">
            {reply.question.options.map((option, i) => {
              const chosen = !!message.settled && message.chosen === i;
              const muted = !!message.settled && !chosen;
              return (
                <Button
                  key={i}
                  // answered: the chosen option stays marked, the others go quiet
                  variant={chosen ? "secondary" : muted ? "ghost" : "outline"}
                  aria-pressed={message.settled ? chosen : undefined}
                  disabled={busy || !!message.settled}
                  onClick={() => onChoose(reply.question.id, i)}
                  className={`h-auto min-h-10 justify-start whitespace-normal py-2 text-start ${chosen ? "font-medium disabled:opacity-100" : ""} ${muted ? "text-muted-foreground" : ""}`}
                >
                  {chosen && <Check className="h-4 w-4 flex-none" aria-hidden="true" />}
                  {option.label}
                </Button>
              );
            })}
          </div>
        </div>
      );
    case "notice":
    case "answer":
      return (
        <div className="text-sm" dir={message.dir}>
          {reply.text}
        </div>
      );
  }
}

/** The "Done." / "Cancelled." line right after a card that now shows the same outcome itself is a duplicate. */
function isOutcomeEcho(messages: ChatMessage[], index: number): boolean {
  const reply = messages[index].reply;
  if (reply?.type !== "notice" || (reply.code !== "applied" && reply.code !== "cancelled")) return false;
  for (let i = index - 1; i >= 0; i--) {
    if (messages[i].from === "you") continue;
    const before = messages[i];
    return before.reply?.type === "card" && before.outcome === reply.code;
  }
  return false;
}

const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024)).toLocaleString("en-US");

/** Loading card: spinner and title, a progress bar (determinate with a known total, else a moving segment), a muted note. */
function LoadingCard({
  phase,
  title,
  note,
  progress,
}: {
  phase: EngineStatus["phase"];
  title: string;
  note: string | null;
  progress: { value: number; max: number } | null;
}) {
  return (
    <div className="mb-3 rounded-xl bg-muted p-3" data-testid="chat-model-status" data-phase={phase}>
      <div className="flex items-center gap-2">
        <IconLoader2 size={18} className="flex-none animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />
        <span className="text-sm font-medium text-foreground" role="status" aria-live="polite">
          {title}
        </span>
      </div>
      {progress ? (
        <div
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={progress.max}
          aria-valuenow={progress.value}
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (100 * progress.value) / progress.max)}%` }} />
        </div>
      ) : (
        <div dir="ltr" className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border" data-testid="chat-model-indeterminate">
          <div className="h-full w-1/3 animate-indeterminate rounded-full bg-primary motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40" />
        </div>
      )}
      {note && <div className="mt-2 text-xs text-muted-foreground">{note}</div>}
    </div>
  );
}

const READING_TIMER_AFTER_S = 5;
const READING_SLOW_AFTER_S = 30;

/** "Reading…" while the model works; after 5 s it counts the seconds, after 30 s it adds a slow-device note. */
export function ReadingLine({ T, dir }: { T: Strings; dir: "rtl" | "ltr" }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="text-sm text-muted-foreground" data-testid="chat-reading" dir={dir}>
      <div className="tabular-nums">{seconds >= READING_TIMER_AFTER_S ? T.readingTimed(seconds) : T.reading}</div>
      {seconds >= READING_SLOW_AFTER_S && (
        <div className="mt-1 text-xs" data-testid="chat-reading-slow">
          {T.readingSlow}
        </div>
      )}
    </div>
  );
}

/** `?diag=1` on the page address turns the diagnostics panel on. */
const diagRequested = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("diag") === "1";

const fmt = (v: unknown) => (v === undefined || v === null ? "n/a" : String(v));

/** Developer diagnostics (English only): load phase and timing, engine info, browser facts, last model call. */
export function DiagPanel({ status, engine }: { status: EngineStatus; engine: FreeTextEngine | null }) {
  const last = useSyncExternalStore(subscribeLastParse, getLastParse, getLastParse);
  const [now, setNow] = useState(() => Date.now());
  const marks = useRef<Partial<Record<EngineStatus["phase"], number>>>({});
  const phase = status.phase;
  if (phase !== "idle" && !marks.current[phase]) marks.current[phase] = Date.now();
  // a one-second tick only while a request runs
  const running = last.state === "running";
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  const m = marks.current;
  const secs = (from?: number, to?: number) => (from ? `${(((to ?? Date.now()) - from) / 1000).toFixed(1)}s` : "n/a");
  const lines: string[] = [];
  lines.push(
    phase === "downloading"
      ? `phase: downloading ${(status.loadedBytes / 1048576).toFixed(0)} / ${status.totalBytes ? (status.totalBytes / 1048576).toFixed(0) : "?"} MB`
      : phase === "error"
        ? `phase: error: ${status.message}`
        : `phase: ${phase}`,
  );
  const info = phase === "ready" ? engine?.info?.() : null;
  if (info) {
    lines.push(`backend: ${info.backend}${info.gpu ? ` (${info.gpu})` : ""}`);
    lines.push(`multiThread: ${info.multiThread}, threads: ${info.threads}, nCtx: ${info.nCtx}, llama.cpp: ${info.llamaCpp}`);
  }
  const nav = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { deviceMemory?: number; gpu?: unknown });
  lines.push(`crossOriginIsolated: ${fmt(typeof self === "undefined" ? undefined : self.crossOriginIsolated)}, coi build: ${coiBuild() ? "on" : "off"}`);
  lines.push(`hardwareConcurrency: ${fmt(nav?.hardwareConcurrency)}, deviceMemory: ${fmt(nav?.deviceMemory)}, navigator.gpu: ${!!nav?.gpu}`);
  lines.push(`userAgent: ${fmt(nav?.userAgent)}`);
  lines.push(`download: ${secs(m.downloading, m.starting ?? m.ready ?? m.error)}, start: ${secs(m.starting, m.ready ?? m.error)}`);
  if (last.state === "running") lines.push(`last request: running ${Math.max(0, Math.floor((now - last.startedAt) / 1000))}s`);
  else if (last.state === "failed") lines.push(`last request: failed: ${last.error}`);
  else if (last.state === "done") {
    const r = last.result;
    const tps = r.outputTokens && r.ms > 0 ? ` (${((r.outputTokens * 1000) / r.ms).toFixed(1)} tok/s)` : "";
    lines.push("last request: done");
    lines.push(`  ms: ${r.ms}, promptTokens: ${fmt(r.promptTokens)}, cachedTokens: ${fmt(r.cachedTokens)}`);
    lines.push(`  outputTokens: ${fmt(r.outputTokens)}${tps}, finishReason: ${fmt(r.finishReason)}`);
  } else lines.push("last request: idle");
  const textBlock = lines.join("\n");

  return (
    <div dir="ltr" className="mb-2 rounded border border-border p-1 font-mono text-[11px] leading-tight" data-testid="chat-diag">
      <pre className="m-0 whitespace-pre-wrap break-all font-mono">{textBlock}</pre>
      <button
        type="button"
        className="mt-1 rounded border border-border px-1"
        data-testid="chat-diag-copy"
        onClick={() => {
          try {
            void navigator.clipboard?.writeText(textBlock)?.catch(() => undefined);
          } catch {
            /* ignore */
          }
        }}
      >
        Copy
      </button>
    </div>
  );
}

/** Asks before the first download. */
function ConsentCard({ slow, onAgree, onDecline, T }: { slow: SlowReason | null; onAgree: () => void; onDecline: () => void; T: Strings }) {
  return (
    <div className="mb-3 rounded-xl bg-muted p-3 text-xs text-muted-foreground" data-testid="chat-model-status" data-phase="needsConsent">
      <div className="text-sm font-medium text-foreground">{T.consentTitle(slow)}</div>
      <div className="mt-1">{T.consentText(slow)}</div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" data-testid="chat-model-consent" onClick={onAgree}>
          {T.consentYes}
        </Button>
        <Button
          size="sm"
          variant="outline"
          data-testid="chat-model-decline"
          onClick={onDecline}
        >
          {T.consentNo}
        </Button>
      </div>
    </div>
  );
}

/** The model's load state, shown while it is not ready. */
export function EngineStatusView({
  status,
  engine,
  onRetry,
  onDownloadAnyway,
  onAgree,
  onDecline,
  T,
}: {
  status: EngineStatus;
  engine: FreeTextEngine | null;
  onRetry: () => void;
  onDownloadAnyway: () => void;
  onAgree: () => void;
  onDecline: () => void;
  T: Strings;
}) {
  switch (status.phase) {
    case "ready":
      return (
        <div className="mb-2 text-xs text-muted-foreground" data-testid="chat-model-status">
          {engine?.info?.()?.backend === "webgpu" ? T.readyGpu : T.readyCpu}
        </div>
      );
    case "downloading": {
      const { loadedBytes, totalBytes } = status;
      const percent = totalBytes ? Math.min(100, Math.floor((100 * loadedBytes) / totalBytes)) : null;
      return (
        <LoadingCard
          phase="downloading"
          title={status.updating ? T.updatingAssistant(percent) : T.loadingCardDownloading(percent, megabytes(loadedBytes))}
          note={status.updating ? null : T.loadingCardDownloadNote(megabytes(loadedBytes), totalBytes ? megabytes(totalBytes) : null)}
          progress={totalBytes ? { value: loadedBytes, max: totalBytes } : null}
        />
      );
    }
    case "needsDownload":
      return (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="chat-model-status" data-phase="needsDownload">
          <span>{T.assistantNeedsDownload}</span>
          <Button size="sm" variant="outline" data-testid="chat-model-retry" onClick={onRetry}>
            {T.retry}
          </Button>
          <Button size="sm" variant="outline" data-testid="chat-model-download" onClick={onDownloadAnyway}>
            {T.downloadAnyway}
          </Button>
        </div>
      );
    case "needsConsent":
      return <ConsentCard slow={status.slow} onAgree={onAgree} onDecline={onDecline} T={T} />;
    case "unsupported":
    case "crashed": {
      const crashed = status.phase === "crashed";
      return (
        <div className="mb-3 rounded-xl bg-muted p-3 text-xs text-muted-foreground" data-testid="chat-model-status" data-phase={status.phase}>
          <div className="text-sm font-medium text-foreground">{crashed ? T.crashedTitle : T.unsupportedTitle}</div>
          <div className="mt-1">{crashed ? T.crashedText : T.unsupportedText}</div>
          {crashed && (
            <Button size="sm" variant="outline" className="mt-2" data-testid="chat-model-retry" onClick={onRetry}>
              {T.retry}
            </Button>
          )}
        </div>
      );
    }
    case "asleep":
      return (
        <div className="mb-2 text-xs text-muted-foreground" data-testid="chat-model-status">
          {T.stateAsleepNote}
        </div>
      );
    case "starting":
      return <LoadingCard phase="starting" title={T.loadingCardPreparing} note={T.loadingCardStartingNote} progress={null} />;
    case "idle":
      return <LoadingCard phase="idle" title={T.loadingCardPreparing} note={null} progress={null} />;
    case "error":
      return (
        <div className="mb-2 flex items-center gap-2 text-xs text-destructive" data-testid="chat-model-status">
          <span>{T.loadFailed(status.message)}</span>
          <Button size="sm" variant="outline" data-testid="chat-model-retry" onClick={onRetry}>
            {T.retry}
          </Button>
        </div>
      );
  }
}

/** The AI icon at the start of the column title: its look follows the model's state, hovering shows the full text. */
function ModelIcon({ status, engine, modelUrl, model, T }: { status: EngineStatus; engine: FreeTextEngine | null; modelUrl?: string | null; model: boolean; T: Strings }) {
  if (!model) return <TwinkleSparkles size={18} className="flex-none" data-testid="chat-model-icon-plain" />;
  const display = engineStatusDisplay(status, engine?.info?.()?.backend, T);
  const tip = buildModelTooltip(status, modelRelease, modelUrl, engine?.info?.(), T);
  const icon =
    display.icon === "ready" ? (
      <TwinkleSparkles size={18} />
    ) : display.icon === "loading" ? (
      <IconLoader2 size={18} className="animate-spin text-muted-foreground" aria-hidden="true" />
    ) : (
      <IconAlertTriangle size={18} className="text-destructive" aria-hidden="true" />
    );
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex flex-none items-center justify-center border-0 bg-transparent p-0"
            data-testid="chat-model-icon"
            data-phase={status.phase}
            aria-label={tooltipText(tip)}
          >
            {icon}
          </button>
        </TooltipTrigger>
        <TooltipContent dir={T === en ? "ltr" : "rtl"} data-testid="chat-model-tooltip">
          <div>{tip.status}</div>
          {tip.details.map((d) => (
            <div key={d.label}>
              {d.label}
              {d.value && (
                <>
                  {" "}
                  {d.ltr ? <span dir="ltr">{d.value}</span> : d.value}
                </>
              )}
            </div>
          ))}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** The states in which the person can write: loaded, unloaded, or loading again. Null in every other one. */
function modelState(status: EngineStatus): "ready" | "asleep" | "waking" | null {
  if (status.phase === "ready" || status.phase === "asleep") return status.phase;
  return status.phase === "starting" && status.waking ? "waking" : null;
}

/** The model's state just above the message box; its explanation opens on hover, focus or tap. */
export function ModelStateLine({ status, loadingText, T }: { status: EngineStatus; loadingText: string | null; T: Strings }) {
  const [open, setOpen] = useState(false);
  const dir = T === en ? "ltr" : "rtl";
  if (loadingText) {
    return (
      <div dir={dir} role="status" className="mt-3 flex-none text-xs tabular-nums text-muted-foreground" data-testid="chat-model-state" data-phase={status.phase}>
        {loadingText}
      </div>
    );
  }
  const state = modelState(status);
  if (!state) return null;
  const { dot, text, note } = {
    ready: { dot: "bg-green-600", text: T.stateReady, note: T.stateReadyNote },
    asleep: { dot: "bg-muted-foreground/40", text: T.stateAsleep, note: T.stateAsleepNote },
    waking: { dot: "bg-amber-500 animate-pulse motion-reduce:animate-none", text: T.stateWaking, note: T.stateAsleepNote },
  }[state];
  return (
    <div dir={dir} className="mt-3 flex flex-none">
      <TooltipProvider delayDuration={0}>
        <Tooltip open={open} onOpenChange={setOpen}>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 border-0 bg-transparent p-0 text-xs text-muted-foreground"
              data-testid="chat-model-state"
              data-phase={status.phase}
              onClick={(e) => {
                // the tooltip closes on a press; a tap has no hover, so it opens it
                e.preventDefault();
                setOpen(true);
              }}
            >
              <span className={`h-2 w-2 flex-none rounded-full ${dot}`} aria-hidden="true" />
              {text}
            </button>
          </TooltipTrigger>
          {/* above the phone's assistant drawer (z-60) */}
          <TooltipContent dir={dir} align="start" collisionPadding={8} className="z-[70] max-w-[min(18rem,calc(100vw-2rem))]" data-testid="chat-model-state-note">
            {note}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}

/** "Rules / Model": shown only when a model is configured. */
function ModeSwitch({ free, disabled, T }: { free: FreeTextMode; disabled: boolean; T: Strings }) {
  return (
    <div className="flex gap-1" role="group" aria-label={T.modeLabel} data-testid="chat-mode">
      {(["rules", "model"] as const).map((m) => (
        <Button
          key={m}
          size="sm"
          variant={free.mode === m ? "default" : "outline"}
          aria-pressed={free.mode === m}
          disabled={disabled}
          data-testid={`chat-mode-${m}`}
          onClick={() => free.mode !== m && free.setMode(m)}
        >
          {m === "rules" ? T.modeRules : T.modeModel}
        </Button>
      ))}
    </div>
  );
}

export type ChatPanelVariant = "drawer" | "column";

/**
 * `column` is the panel in arrangement C (and the short-viewport region): always shown, no close
 * button, no Rules / Model switch, and Model mode whenever a model is configured (the rules chat
 * otherwise). `drawer` serves only the legacy "current" layout.
 */
export default function ChatPanel({
  open = true,
  onClose,
  variant = "drawer",
  framed = true,
  showTitle = true,
  belowTitle,
  opened,
}: {
  open?: boolean;
  onClose?: () => void;
  variant?: ChatPanelVariant;
  /** column only: false drops the card frame (border, padding) when a sheet already provides one. */
  framed?: boolean;
  /** column only: false drops the panel's own heading when the host (e.g. the phone drawer) shows it. */
  showTitle?: boolean;
  /** column only: the host's own block between the heading and the messages. */
  belowTitle?: ReactNode;
  /** The phone drawer, which stays mounted while closed: opening it wakes the model. */
  opened?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const drawer = variant === "drawer";
  // the model path's texts follow the app's language
  const language = languageOf(i18n.language);
  const T = stringsFor(language);
  const free = useFreeTextMode(isDemo ? "rules" : drawer ? undefined : "model");
  const model = free.mode === "model";
  const { messages, send, choose, decide, busy } = useChatSession(model ? free.engine : null, language);
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  // in Model mode, Send waits for the engine to exist (it says itself when it is still loading)
  // and while the model loads (not ready, not failed) Send stays off; typing is still allowed
  // after No the question is hidden, and the next message brings it back
  const [declined, setDeclined] = useState(() => readDownloadConsent() === "no");
  const asksLater = model && free.status.phase === "needsConsent" && declined;
  const needsAnswer = model && !asksLater && ["needsDownload", "needsConsent", "crashed", "unsupported"].includes(free.status.phase);
  // an unloaded model wakes when it is needed, so Send stays on
  const state = model ? modelState(free.status) : null;
  const modelLoading = model && !state && free.status.phase !== "error" && !needsAnswer && !asksLater;
  const canSend = text.trim() !== "" && !busy && !(model && !free.engine) && !modelLoading && !needsAnswer;

  useEffect(() => {
    // the demo has no messages, and in the landing page's window scrollIntoView would scroll that page too
    if (isDemo) return;
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages]);

  const { touch, setBusy } = free;
  useEffect(() => setBusy(busy), [busy, setBusy]);
  useEffect(() => {
    if (opened) touch();
    // once per opening: an open drawer that nobody uses lets the model sleep
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const submit = () => {
    if (!canSend) return;
    if (isDemo) {
      openDemoMessage("assistant");
      return;
    }
    if (asksLater) {
      setDeclined(false);
      return;
    }
    send(text);
    setText("");
  };

  const decline = () => {
    rememberDownloadConsent("no");
    setDeclined(true);
  };

  const status = model && !asksLater && (
    <div dir={language === "he" ? "rtl" : "ltr"}>
      <EngineStatusView status={free.status} engine={free.engine} onRetry={free.retry} onDownloadAnyway={free.downloadAnyway} onAgree={free.agreeToDownload} onDecline={decline} T={T} />
    </div>
  );

  const [diag] = useState(diagRequested);
  const diagView = model && diag ? <DiagPanel status={free.status} engine={free.engine} /> : null;

  const textDir = language === "he" ? "rtl" : "ltr";
  const phase = free.status.phase;
  const shortText = model && !state ? engineStatusDisplay(free.status, free.engine?.info?.()?.backend, T).short : null;
  // column: loading and ready are in the line above the message box (loading is a full card when the host owns the title); errors keep their row
  const columnStatus = model && (showTitle ? phase === "error" || needsAnswer : !state) ? status : null;

  const thread = (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto" dir="ltr">
      {messages.map((m, i) => (isOutcomeEcho(messages, i) ? null : <MessageView key={m.id} message={m} busy={busy} onChoose={choose} onDecide={decide} />))}
      {model && busy && (
        <ReadingLine T={T} dir={language === "he" ? "rtl" : "ltr"} />
      )}
      <div ref={endRef} />
    </div>
  );

  const composer = (className: string) => (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Input
        dir={textDir}
        data-testid="chat-input"
        value={text}
        placeholder={modelLoading ? T.loadingPlaceholder : t("chat.placeholder")}
        onPointerDown={model ? touch : undefined}
        onChange={(e) => {
          if (model) touch();
          setText(e.target.value);
        }}
      />
      <Button type="submit" size="sm" className={drawer ? undefined : "h-9"} data-testid="chat-send" disabled={!canSend}>
        {t("chat.send")}
      </Button>
    </form>
  );

  if (variant === "column") {
    return (
      <aside
        className={`ph-no-capture flex h-full w-full min-h-0 flex-col${framed ? " rounded-lg border bg-card p-4" : ""}`}
        data-ph-no-capture
        data-testid="chat-panel"
        data-variant="column"
      >
        {showTitle && (
          <div className="mb-3 flex h-7 flex-none items-center gap-2">
            <ModelIcon status={free.status} engine={free.engine} modelUrl={free.modelUrl} model={model} T={T} />
            <h2 className="m-0 text-base font-bold">{t("chat.title")}</h2>
          </div>
        )}
        {belowTitle}
        {columnStatus}
        {diagView}
        {thread}
        {model && <ModelStateLine status={free.status} loadingText={showTitle ? shortText : null} T={T} />}
        {composer(model && (state || (showTitle && shortText)) ? "mt-1.5 flex flex-none gap-2" : "mt-3 flex flex-none gap-2")}
      </aside>
    );
  }

  return (
    <aside
      className={`ph-no-capture ${open ? "flex" : "hidden"} h-full w-80 flex-none flex-col rounded-md border bg-card p-2 pb-20`}
      data-ph-no-capture
      data-testid="chat-panel"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold">{t("chat.title")}</h2>
        {free.available && <ModeSwitch free={free} disabled={busy} T={T} />}
        {onClose && (
          <button
            type="button"
            className="inline-flex h-6 w-6 items-center justify-center rounded-control text-sm hover:bg-accent"
            aria-label={t("chat.close")}
            title={t("chat.close")}
            data-testid="chat-close"
            onClick={onClose}
          >
            ×
          </button>
        )}
      </div>
      {status}
      {diagView}
      {thread}
      {composer("mt-2 flex gap-2")}
    </aside>
  );
}
