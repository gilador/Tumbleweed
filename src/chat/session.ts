/**
 * One chat conversation over the store. A thin driver of the graph in ./graph.ts: typed text and
 * question buttons start a run; a card's Yes / No is recorded on the paused run and resumes it.
 * Calls are handled one at a time, in order, so a double click on Yes writes once.
 */
import type { ShiftState } from "../stores/shiftStore";
import { createChatGraph, NOTICE_TEXT, type ChatInput } from "./graph";
import type { Parser } from "./parser";
import type { Card, ChatReply, Question } from "./types";

export interface ChatDeps {
  getState(): ShiftState;
  /** Must call `update` synchronously (applying a card relies on it). */
  setState(update: (prev: ShiftState) => ShiftState): void;
  parser: Parser;
  now(): Date;
  newId(): string;
}

export interface ChatSession {
  /** A typed message. */
  send(text: string): Promise<ChatReply[]>;
  /** A button of the waiting question. */
  choose(questionId: string, optionIndex: number): Promise<ChatReply[]>;
  /** The waiting card's Yes / No buttons. */
  decide(cardId: string, yes: boolean): Promise<ChatReply[]>;
  waiting(): { card?: Card; question?: Question };
}

let threads = 0;

export function createChatSession(deps: ChatDeps): ChatSession {
  const graph = createChatGraph(deps);
  const config = { configurable: { thread_id: `chat-${++threads}` } };
  let current: { card?: Card; question?: Question } = {};
  let queue: Promise<unknown> = Promise.resolve();

  const serial = (work: () => Promise<ChatReply[]>): Promise<ChatReply[]> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };

  /** Resumes a run the gate approved (typed yes), then reads what this call produced and what waits. */
  async function finish(): Promise<ChatReply[]> {
    let snap = await graph.getState(config);
    if (snap.next.includes("apply") && snap.values.verdict) {
      await graph.updateState(config, { decision: snap.values.verdict, verdict: null });
      await graph.invoke(null, config);
      snap = await graph.getState(config);
    }
    const { card, question } = snap.values;
    current = { ...(card ? { card } : {}), ...(question ? { question } : {}) };
    return snap.values.replies ?? [];
  }

  const run = async (input: ChatInput) => {
    await graph.invoke({ input, replies: null }, config);
    return finish();
  };
  const start = (input: ChatInput) => serial(() => run(input));

  return {
    send: (text) => (text.trim() ? start({ kind: "text", text }) : Promise.resolve([])),
    choose: (questionId, index) =>
      serial(async () => {
        const option = current.question?.id === questionId ? current.question.options[index] : undefined;
        const replies = await run({ kind: "choose", questionId, index });
        if (!option?.resend) return replies;
        // the offer to add a missing person: carry on with the command that was typed, once
        const sendAgain: ChatReply = { type: "notice", code: "info", text: NOTICE_TEXT.sendAgain };
        if (!replies.some((r) => r.type === "notice" && r.code === "applied")) return [...replies, sendAgain];
        try {
          return [...replies, ...(await run({ kind: "text", text: option.resend }))];
        } catch {
          // the add is already written: say so, and ask for the command again
          return [...replies, sendAgain];
        }
      }),
    decide: (cardId, yes) =>
      serial(async () => {
        const snap = await graph.getState(config);
        const card: Card | null = snap.values.card ?? null;
        if (!card || card.id !== cardId || !snap.next.includes("apply")) return [];
        if (yes && card.rows.some((r) => r.blocked)) {
          return [{ type: "notice", code: "not_understood", text: NOTICE_TEXT.blocked }, { type: "card", card }];
        }
        await graph.updateState(config, { decision: yes ? "yes" : "no", text: null, replies: null });
        await graph.invoke(null, config);
        return finish();
      }),
    waiting: () => current,
  };
}
