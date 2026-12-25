import { useCallback, useEffect, useRef, useState } from "react";
import { useRecoilCallback } from "recoil";
import { shiftState } from "../stores/shiftStore";
import { revealStaffIdState, selectedStaffIdState } from "../stores/selectionStore";
import { englishPack } from "../harness/lang/en";
import { createChatSession, rulesParser, type ChatReply, type ChatSession } from "./index";
import type { FreeTextEngine } from "./model/engineTypes";
import { createModelChatSession } from "./model/modelSession";
import { stringsFor, type Language } from "./model/strings";

export interface ChatMessage {
  id: string;
  from: "you" | "app";
  text?: string;
  reply?: ChatReply;
  /** A card or question whose buttons are no longer live. */
  settled?: boolean;
  /** How a settled card ended: decided Yes ("applied") or No ("cancelled"); absent when it ended without a decision. */
  outcome?: "applied" | "cancelled";
  /** The option index that answered a settled question; absent when it was dropped. */
  chosen?: number;
  /** Text direction of a model reply (its language); absent on the rules path. */
  dir?: "rtl" | "ltr";
}

type Waiting = ReturnType<ChatSession["waiting"]>;
/** What started a call: typed text, a question button, or a card's Yes / No. */
export type CallInput = { kind: "text"; text: string } | { kind: "choose"; questionId: string; index: number } | { kind: "decide" };

/**
 * Records on the history what decided the card and the question that waited before a call:
 * a card that stopped waiting with an "applied" / "cancelled" notice in the replies was decided
 * (button or typed yes / no); a question that stopped waiting was answered by the chosen button, or
 * by a bare typed yes / no picking its yes / no option. Anything else ended without a decision.
 */
export function markDecisions(messages: ChatMessage[], before: Waiting, after: Waiting, replies: ChatReply[], input: CallInput): ChatMessage[] {
  const cardId = before.card && after.card?.id !== before.card.id ? before.card.id : null;
  const notice = replies.find((r) => r.type === "notice" && (r.code === "applied" || r.code === "cancelled"));
  const outcome = cardId && notice?.type === "notice" ? (notice.code as "applied" | "cancelled") : undefined;

  const q = before.question && after.question?.id !== before.question.id ? before.question : null;
  let chosen: number | undefined;
  if (q && input.kind === "choose" && input.questionId === q.id) chosen = input.index;
  if (q && input.kind === "text") {
    // as the session's gate: a bare yes / no (nothing after it) picks the question's yes / no option
    const r = englishPack.cmd?.splitReply(input.text);
    const index = r && !r.rest ? (r.answer === "yes" ? q.yes : q.no) : undefined;
    if (index !== undefined && q.options[index]) chosen = index;
  }

  return messages.map((m) => {
    if (outcome && m.reply?.type === "card" && m.reply.card.id === cardId) return { ...m, outcome };
    if (chosen !== undefined && m.reply?.type === "question" && m.reply.question.id === q?.id) return { ...m, chosen };
    return m;
  });
}

const newId = () => crypto.randomUUID();
const ERROR_TEXT = "Something went wrong. Nothing was changed.";

/** Marks cards and questions that are no longer waiting in the session. */
function refreshSettled(messages: ChatMessage[], waiting: ReturnType<ChatSession["waiting"]>): ChatMessage[] {
  let lastYou = -1;
  messages.forEach((m, i) => {
    if (m.from === "you") lastYou = i;
  });
  return messages.map((m, i) => {
    if (m.reply?.type === "card") return { ...m, settled: m.reply.card.id !== waiting.card?.id };
    if (m.reply?.type === "question") {
      return { ...m, settled: m.reply.question.id !== waiting.question?.id || i < lastYou };
    }
    return m;
  });
}

/**
 * `engine`: read commands with the free-text model instead of the rules parser (null: rules).
 * `language`: the app's language; the model path's replies follow it (read at reply time).
 */
export function useChatSession(engine: FreeTextEngine | null = null, language: Language = "en") {
  const languageRef = useRef(language);
  languageRef.current = language;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);

  const getState = useRecoilCallback(({ snapshot }) => () => snapshot.getLoadable(shiftState).getValue(), []);
  // The updater must run synchronously: the session reads its outcome right after this returns.
  const setState = useRecoilCallback(
    ({ snapshot, set }) =>
      (update: (prev: ReturnType<typeof getState>) => ReturnType<typeof getState>) => {
        const prev = snapshot.getLoadable(shiftState).getValue();
        const next = update(prev);
        set(shiftState, next);
        // as removeSingleUser in hooks/useUserHandlers.ts: a removed person is no longer selected
        const selected = snapshot.getLoadable(selectedStaffIdState).getValue();
        if (selected && !next.userShiftData.some((u) => u.user.id === selected)) set(selectedStaffIdState, null);
        // as addUser there: an added person is first in the stored list, and the staff list goes to them
        const first = next.userShiftData[0]?.user.id;
        if (first && !prev.userShiftData.some((u) => u.user.id === first)) set(revealStaffIdState, first);
      },
    []
  );

  const sessionRef = useRef<{ session: ChatSession; engine: FreeTextEngine | null } | null>(null);
  const replaced = useRef<ChatSession | null>(null);
  if (!sessionRef.current || sessionRef.current.engine !== engine) {
    replaced.current = sessionRef.current?.session ?? null;
    const session = engine
      ? createModelChatSession({ getState, setState, engine, now: () => new Date(), newId, language: () => languageRef.current })
      : createChatSession({ getState, setState, parser: rulesParser, now: () => new Date(), newId });
    sessionRef.current = { session, engine };
  }
  const session = sessionRef.current.session;

  // switching between rules and model starts a fresh conversation: a waiting card is dropped, and says so
  useEffect(() => {
    const old = replaced.current;
    if (!old) return;
    replaced.current = null;
    const lang = languageRef.current;
    const dropped: ChatMessage[] = old.waiting().card
      ? [{ id: newId(), from: "app", reply: { type: "notice", code: "dropped", text: stringsFor(lang).dropped }, ...(lang === "he" ? { dir: "rtl" as const } : {}) }]
      : [];
    setMessages((prev) => refreshSettled([...prev, ...dropped], session.waiting()));
  }, [session]);

  const append = useCallback(
    (replies: ChatReply[], before: Waiting, input: CallInput) => {
      const after = session.waiting();
      setMessages((prev) => {
        const base = markDecisions(prev, before, after, replies, input);
        // model replies are written in the app's language, and laid out in its direction
        const dir = sessionRef.current?.engine ? (languageRef.current === "he" ? "rtl" : "ltr") : undefined;
        const added = replies.map((reply): ChatMessage => ({ id: newId(), from: "app", reply, ...(dir ? { dir } : {}) }));
        return refreshSettled([...base, ...added], after);
      });
    },
    [session]
  );

  const run = useCallback(
    async (call: () => Promise<ChatReply[]>, before?: (m: ChatMessage[]) => ChatMessage[]) => {
      setBusy(true);
      if (before) setMessages((prev) => refreshSettled(before(prev), session.waiting()));
      try {
        return await call();
      } catch {
        setMessages((prev) => [...prev, { id: newId(), from: "app", text: ERROR_TEXT }]);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [session]
  );

  // `before` is read when the call is queued; calls run one at a time, as the session handles them
  const send = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      const before = session.waiting();
      void run(() => session.send(text), (m) => [...m, { id: newId(), from: "you", text }]).then((replies) => {
        if (replies) append(replies, before, { kind: "text", text });
      });
    },
    [run, session, append]
  );

  const choose = useCallback(
    (qid: string, i: number) => {
      const before = session.waiting();
      void run(() => session.choose(qid, i)).then((replies) => {
        if (replies) append(replies, before, { kind: "choose", questionId: qid, index: i });
      });
    },
    [run, session, append]
  );

  const decide = useCallback(
    (cardId: string, yes: boolean) => {
      const before = session.waiting();
      void run(() => session.decide(cardId, yes)).then((replies) => {
        if (replies) append(replies, before, { kind: "decide" });
      });
    },
    [run, session, append]
  );

  return { messages, send, choose, decide, busy };
}
