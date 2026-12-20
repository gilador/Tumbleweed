/**
 * The conversation as one LangGraph graph: gate -> parse -> build -> apply.
 *
 * A run that leaves a card waiting stops before `apply` (static breakpoint, `interruptBefore`), so a
 * waiting card IS a paused thread. The session records the decision with `updateState` and resumes
 * with `invoke(null)`; any other message starts a new run at `gate`, which either keeps the card
 * waiting (routes back to the breakpoint) or drops it. `apply` is the only node that writes, and it
 * writes only through `deps.setState(prev => applyCard(prev, card))`.
 *
 * The nodes are thin: each calls a plain step function below. Parse results stay out of the
 * checkpoint (they hold the whole roster and a function); the channel carries only a key to them.
 */
import { Annotation, END, MemorySaver, START, StateGraph } from "@langchain/langgraph/web";
import { isWriteOp, type CommandResult, type PlannedOp, type PlannedOpType, type QuerySpec } from "../harness/command";
import { englishPack } from "../harness/lang/en";
import type { ShiftState } from "../stores/shiftStore";
import { answerQuery } from "./answer";
import { applyCard, applyChanges, BlockedCardError, InvalidChangeError, StaleCardError } from "./applyCard";
import { buildCard } from "./buildCard";
import { replyForOutcome } from "./questions";
import { resolveForCard } from "./resolveForCard";
import type { ChatDeps } from "./session";
import { viewOf, type StoreViewResult } from "./storeView";
import type { Card, ChatReply, NoticeCode, Question } from "./types";

export const NOTICE_TEXT = {
  applied: "Done.",
  cancelled: "Cancelled. Nothing was changed.",
  dropped: "Dropped the previous card.",
  stale: "The roster changed. Here is the updated card.",
  blocked: "Fix or remove the blocked row first.",
  emptyRoster: "Add people, posts and shifts first.",
  cannotAnswer: "I can't answer that yet.",
  answerQuestionFirst: "Answer the question above, or use the card's Yes or No.",
  sendAgain: "After that, send your command again.",
  stillWaiting: "The card above is still waiting.",
  restNotRun: "I didn't run the rest of your message. Answer the card, then send it again.",
} as const;

const notice = (code: NoticeCode, text: string): ChatReply => ({ type: "notice", code, text });
const cardReply = (card: Card): ChatReply => ({ type: "card", card });
const CANCELLED = notice("cancelled", NOTICE_TEXT.cancelled);
const blockedReplies = (card: Card): ChatReply[] => [notice("not_understood", NOTICE_TEXT.blocked), cardReply(card)];
const isBlocked = (card: Card) => card.rows.some((r) => r.blocked);

/** What starts a run: typed text, or a question's button. */
export type ChatInput = { kind: "text"; text: string } | { kind: "choose"; questionId: string; index: number };
type Next = "parse" | "build" | "apply" | "end";

/** One parsed message, with the state and view it was parsed against. */
export interface Parsed {
  result: CommandResult;
  view: StoreViewResult;
  state: ShiftState;
  text: string;
}

const last = <T>() => Annotation<T | null>({ reducer: (_, b) => b, default: () => null });

export const ChatGraphState = Annotation.Root({
  input: last<ChatInput>(),
  /** A message to handle as new (no card waiting): typed, a button's command, a reply's rest, a stale re-run. */
  text: last<string>(),
  /** Key of the parse result handed from gate/parse to build. */
  parsed: last<string>(),
  card: last<Card>(),
  question: last<Question>(),
  /** The gate read the message as Yes to the waiting card; the session records it as the decision. */
  verdict: last<"yes">(),
  /** The run came from a confirming button: a single plain row is applied at once. */
  autoApply: last<boolean>(),
  /** Reply text for a successful apply of such a card, in place of "Done.". */
  appliedText: last<string>(),
  decision: last<"yes" | "no">(),
  next: last<Next>(),
  /** Replies of the current call; `null` resets. */
  replies: Annotation<ChatReply[], ChatReply[] | null>({
    reducer: (a, b) => (b === null ? [] : [...a, ...b]),
    default: () => [],
  }),
});
type S = typeof ChatGraphState.State;
type U = typeof ChatGraphState.Update;

// ------------------------------------------------------------------ plain steps

/** Parses through resolveForCard, with today from the view. */
export function parseMessage(deps: ChatDeps, text: string, pending: PlannedOp[] | null): Parsed {
  const state = deps.getState();
  const now = deps.now();
  const today = viewOf(state, now).today ?? undefined;
  const { result, view } = resolveForCard((gaz) => deps.parser.parse(text, gaz, { pending, today }), state, now);
  return { result, view, state, text };
}

function answers(queries: QuerySpec[], state: ShiftState, view: StoreViewResult): ChatReply[] {
  return queries.map((q) => {
    const text = answerQuery(q, state, view);
    return text === null ? notice("cannot_answer", NOTICE_TEXT.cannotAnswer) : { type: "answer", text };
  });
}

const queriesOf = (ops: PlannedOp[]): QuerySpec[] => ops.flatMap((o) => (o.type === "query" && o.query ? [o.query] : []));

/** Adding people and posts sets a roster up, so it is always allowed ("add" = person or post, undecided). */
const SETUP = new Set<string>(["add", "add_person", "add_post"]);

/**
 * A write other than adding a person or a post, on an active roster without hours, people or posts.
 * Reads the parser's op guesses too: "put Noa on gate" with nobody on the roster has no ops, only a block.
 */
function needsFullRoster(result: CommandResult, state: ShiftState, view: StoreViewResult): boolean {
  if (view.roster.posts.length && view.roster.hours.length && state.userShiftData.length) return false;
  const types = [...result.ops.map((o) => o.type as string), ...result.clauses.flatMap((c) => (c.res?.op ? [c.res.op.type as string] : []))];
  return types.some((t) => !SETUP.has(t) && isWriteOp({ type: t as PlannedOpType }));
}

/** A parsed message (no card waiting, or an edit of one) -> its replies, and the card or question it leaves waiting. */
export function replyToMessage(p: Parsed, deps: ChatDeps): { replies: ChatReply[]; card?: Card; question?: Question } {
  const { result, view, state, text } = p;
  if (needsFullRoster(result, state, view)) return { replies: [notice("empty_roster", NOTICE_TEXT.emptyRoster)] };
  const reply = replyForOutcome(result, text, view, deps.newId);
  if (reply) return reply.type === "question" ? { replies: [reply], question: reply.question } : { replies: [reply] };
  const ops = result.ops.filter((o) => o.type !== "card_reply");
  const writes = ops.filter(isWriteOp);
  const queries = queriesOf(ops);
  if (!writes.length && queries.length) return { replies: answers(queries, state, view) };
  const built = buildCard({ ops, text, state, view, newId: deps.newId });
  if (built.type === "refused") return { replies: [notice(built.code, built.text)] };
  const { card } = built;
  if (!queries.length) return { replies: [cardReply(card)], card };
  // answer on the roster as the card would leave it
  const after = applyChanges(state, card.rows.filter((r) => !r.blocked).flatMap((r) => r.changes));
  return { replies: [cardReply(card), ...answers(queries, after, viewOf(after, deps.now()))], card };
}

/** The part of a reply to a card after "yes" / "no" ("yes and also add Ben" -> "add Ben"); "" when none. */
function restOf(result: CommandResult, text: string): string {
  const starts = result.clauses.flatMap((c) => (c.span ? [c.span[0]] : []));
  return starts.length ? text.slice(Math.min(...starts)).trim() : "";
}

/** A bare typed "yes" / "no" (nothing after it), or null. */
function bareAnswer(text: string): "yes" | "no" | null {
  const r = englishPack.cmd?.splitReply(text);
  return r && !r.rest ? r.answer : null;
}

/** Where a run goes when it leaves things as they are: back to the breakpoint if a card waits. */
const stay = (s: S): Next => (s.card ? "apply" : "end");

export function gateStep(s: S, deps: ChatDeps, keep: (p: Parsed) => string): U {
  // autoApply is cleared on every run: a value left by a run that threw before build is never picked up
  const base = { input: null, verdict: null, decision: null, autoApply: null } as const;
  const input = s.input;
  let text: string;
  let confirms = false;
  if (input?.kind === "choose") {
    const option = s.question?.id === input.questionId ? s.question.options[input.index] : undefined;
    if (!option) return { ...base, next: stay(s) };
    text = option.command;
    confirms = !!option.confirms;
  } else if (input?.kind === "text") {
    text = input.text;
    const answer = s.question ? bareAnswer(text) : null;
    if (s.question && answer) {
      const picked = s.question.options[(answer === "yes" ? s.question.yes : s.question.no) ?? -1];
      if (picked) {
        text = picked.command;
        confirms = !!picked.confirms;
      }
      // a card and a question both wait: a bare yes / no may be meant for the question, so it is not the card's
      else if (s.card) return { ...base, replies: [notice("not_understood", NOTICE_TEXT.answerQuestionFirst)], next: "apply" };
    }
  } else {
    return { ...base, next: stay(s) };
  }
  // any message answers or drops the waiting question
  const cleared = { ...base, question: null };
  // an option with an empty command: drop the question, send nothing
  if (!text.trim()) return { ...cleared, replies: [CANCELLED], next: stay(s) };
  const card = s.card;
  if (!card) return { ...cleared, text, autoApply: confirms, next: "parse" };

  const parsed = parseMessage(deps, text, card.ops);
  const { reply } = parsed.result;
  // a question about the roster while the card waits: answer it, keep the card
  if (!reply) return { ...cleared, replies: answers(queriesOf(parsed.result.ops), parsed.state, parsed.view), next: "apply" };
  // an edit: a new card replaces the old one (or, if it asks, the old one stays)
  if (reply.edit) return { ...cleared, parsed: keep(parsed), next: "build" };
  const rest = restOf(parsed.result, text) || null;
  if (reply.answer === "yes") {
    if (isBlocked(card)) return { ...cleared, replies: blockedReplies(card), next: "apply" };
    return { ...cleared, verdict: "yes", text: rest, next: "apply" };
  }
  if (reply.answer === "no") return { ...cleared, card: null, replies: [CANCELLED], text: rest, next: rest ? "parse" : "end" };
  // anything else: a message that is not understood keeps the card; one understood as something else drops it
  const out = replyToMessage(parsed, deps);
  if (out.replies.length === 1 && out.replies[0].type === "notice" && out.replies[0].code === "not_understood" && !out.card && !out.question) {
    return { ...cleared, replies: [out.replies[0], notice("info", NOTICE_TEXT.stillWaiting)], next: "apply" };
  }
  const next = out.card ?? null;
  return { ...cleared, card: next, question: out.question ?? null, replies: [notice("dropped", NOTICE_TEXT.dropped), ...out.replies], next: next ? "apply" : "end" };
}

/** A stale card rebuilt from its own ops (they hold any edit) against the current state and a fresh view. */
function rebuild(card: Card, deps: ChatDeps) {
  const state = deps.getState();
  return buildCard({ ops: card.ops, text: card.sourceText, state, view: viewOf(state, deps.now()), newId: deps.newId });
}

export function applyStep(s: S, deps: ChatDeps): U {
  const card = s.card;
  if (!card) return { decision: null, next: "end" };
  if (!s.decision) return { next: "apply" };
  const done = { decision: null, card: null, question: null, appliedText: null } as const;
  const then: Next = s.text ? "parse" : "end";
  if (s.decision === "no") return { ...done, replies: [CANCELLED], next: then };
  let failure: unknown = null;
  // applyCard validates against `prev`, the state actually being written
  deps.setState((prev) => {
    try {
      return applyCard(prev, card);
    } catch (e) {
      failure = e;
      return prev;
    }
  });
  // a change the writer rejects is handled like a stale card: rebuilt from its ops, never left waiting as it was
  if (failure instanceof StaleCardError || failure instanceof InvalidChangeError) {
    // the card was not applied, so the rest of a "yes and also ..." is not run either
    const rest = s.text ? [notice("dropped", NOTICE_TEXT.restNotRun)] : [];
    const fresh = rebuild(card, deps);
    const stale = notice("stale", NOTICE_TEXT.stale);
    if (fresh.type === "refused") return { ...done, text: null, replies: [stale, notice(fresh.code, fresh.text), ...rest], next: "end" };
    return { ...done, card: fresh.card, text: null, replies: [stale, cardReply(fresh.card), ...rest], next: "apply" };
  }
  if (failure instanceof BlockedCardError) return { decision: null, text: null, replies: blockedReplies(card), next: "apply" };
  if (failure) throw failure;
  return { ...done, replies: [notice("applied", s.appliedText ?? NOTICE_TEXT.applied)], next: then };
}

// ------------------------------------------------------------------ graph

export function createChatGraph(deps: ChatDeps) {
  const parses = new Map<string, Parsed>();
  let keys = 0;
  const keep = (p: Parsed) => {
    const key = `p${++keys}`;
    parses.set(key, p);
    return key;
  };
  const take = (key: string | null): Parsed => {
    const p = key ? parses.get(key) : undefined;
    if (!p || !key) throw new Error("chat graph: build without a parse");
    parses.delete(key);
    return p;
  };
  const route = (s: S) => (s.next === "end" || !s.next ? END : s.next);

  return new StateGraph(ChatGraphState)
    .addNode("gate", (s) => {
      // a new run: a parse left by a run that failed before build is never used
      parses.clear();
      return gateStep(s, deps, keep);
    })
    .addNode("parse", (s) => ({ parsed: keep(parseMessage(deps, s.text ?? "", null)), text: null, next: "build" as const }))
    .addNode("build", (s) => {
      const out = replyToMessage(take(s.parsed), deps);
      const card = out.card ?? s.card;
      const rows = out.card?.rows ?? [];
      // every row plain: the answer to the question is the confirmation (anything else tells the commander more, so the card waits)
      if (s.autoApply && out.card && out.replies.length === 1 && rows.length > 0 && rows.every((r) => r.tone === "normal" && !r.blocked && !r.note && r.changes.length > 0)) {
        // the confirming button is the confirmation: the session resumes this run as a Yes
        const added = rows.length === 1 && /^Add (person|post): /.test(rows[0].text) ? rows[0].text.replace(/^Add (person|post): /, "Added $1: ") + "." : `Done: ${rows.map((r) => r.text).join("; ")}.`;
        return { parsed: null, autoApply: null, replies: [], card, question: null, verdict: "yes", appliedText: added, next: "apply" } satisfies U;
      }
      return { parsed: null, autoApply: null, replies: out.replies, card, question: out.question ?? null, next: card ? "apply" : "end" } satisfies U;
    })
    .addNode("apply", (s) => applyStep(s, deps))
    .addEdge(START, "gate")
    .addConditionalEdges("gate", route, ["parse", "build", "apply", END])
    .addEdge("parse", "build")
    .addConditionalEdges("build", route, ["apply", END])
    .addConditionalEdges("apply", route, ["parse", "apply", END])
    .compile({ checkpointer: new MemorySaver(), interruptBefore: ["apply"] });
}

export type ChatGraph = ReturnType<typeof createChatGraph>;
