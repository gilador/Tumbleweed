/**
 * One chat conversation driven by the free-text engine (trained model + reference planner) instead
 * of the rules parser. Same `ChatSession` interface as ../session.ts; a small state machine, no graph.
 *
 * - Typed text: the fixture (with the waiting card's forms, if one waits) -> `engine.parse` ->
 *   `engine.plan(fixture, forms, [])` -> replies. The planner's `waiting_card` decides what happens to
 *   a waiting card (label guide section 9). A bare typed yes / no with a card waiting is the card's
 *   button and never reaches the model.
 * - A question button re-plans the same forms with the answer added (no model call). Every write
 *   goes through a card and a Yes, with one exception: when a tapped button's re-plan gives a card
 *   that only adds people or posts (`safeToApply`) and no other card waited, the tap is the Yes
 *   (same path) and an "applied" notice names the rows. A typed reply never applies anything by itself.
 * - Yes applies exactly the card's rows through `applyCard`; a card whose roster changed is planned
 *   again from its forms and shown instead.
 * - A card with `fill_roster` (contract version 1.2) runs the app's auto-assign on the roster as the
 *   card's other changes leave it, then writes everything at once; when the auto-assign fails, its
 *   message is shown and nothing is written.
 * Calls are handled one at a time, in order, so a double Yes writes once. Engine and planner
 * failures become notices; a waiting card is kept.
 * - The engine may have unloaded the model to free memory. A call that needs it wakes it first, and one
 *   that a release interrupted is made again: reading and planning write nothing.
 */
import { englishPack } from "../../harness/lang/en";
import { applyCard, applyChanges, BlockedCardError, InvalidChangeError, StaleCardError } from "../applyCard";
import { optimizationSignatureOf, willRecutShifts } from "../layoutWarning";
import type { AutoAssignResult } from "../../service/autoAssign";
import type { RequirementShortfall } from "../../service/qualifications";
import type { ShiftState } from "../../stores/shiftStore";
import type { ChatDeps, ChatSession } from "../session";
import { fingerprint } from "../storeView";
import type { Card, ChatReply, NoticeCode, Question, StoreChange } from "../types";
import { checkNames } from "./checkNames";
import type { AnswerChoice, FormsDoc, PlannerAnswer, PlannerResponse, QuestionChoice } from "./contractTypes";
import { EngineReleasedError, type FreeTextEngine } from "./engineTypes";
import { fixtureFromStore } from "./fixtureFromStore";
import { whenVisible } from "./modelMemory";
import { trackedParse } from "./parseDebug";
import { labelsFor, replyFromResponse, UnrepresentableChangeError } from "./replyFromResponse";
import { stringsFor, type Language, type MissingQualified } from "./strings";

export type ModelChatDeps = Omit<ChatDeps, "parser"> & {
  engine: FreeTextEngine;
  /** The app's language, read at reply time (a switch applies to the next reply). English when absent. */
  language?(): Language;
  /** The auto-assign a `fill_roster` card runs (the app's optimise button); service/autoAssign.ts when absent. */
  autoAssign?(state: ShiftState, rosterId: string): Promise<AutoAssignResult>;
  /** Resolves once the app is on screen: an unloaded model is not woken behind it. */
  whenVisible?(): Promise<void>;
};

interface WaitingCard {
  card: Card;
  /** The forms the card was planned from (without `about_card`), and the answers given for them. */
  forms: FormsDoc;
  answers: PlannerAnswer[];
  text: string;
}

interface WaitingQuestion {
  question: Question;
  reason: string;
  said: string | null;
  freeText: boolean;
  /** One per option. */
  choices: QuestionChoice[];
  /** Instead of `choices`: the word each button adds to `text` (a reply read again by the model). */
  joins: string[] | null;
  forms: FormsDoc;
  answers: PlannerAnswer[];
  /** The sentence that raised the question (a joined one, after an earlier typed reply). */
  text: string;
  /** The card that waited when that sentence was first read: a joined reply is read against it too. */
  cardBefore: WaitingCard | null;
}

/** Reasons the planner settles from an answer (README section 3, "Answering a question"). */
const PLANNER_ANSWERED = new Set(["which_person", "which_post", "offer_add", "create_or_reuse", "which_day_and_shift", "which_end"]);

const notice = (code: NoticeCode, text: string): ChatReply => ({ type: "notice", code, text });

/** The forms without `about_card` (the planner refuses it when no card waits). */
export function withoutAbout(forms: FormsDoc): FormsDoc {
  const { about_card: _ignored, ...rest } = forms;
  return rest as FormsDoc;
}

/** A bare typed "yes" / "no" (nothing after it), English or Hebrew; null otherwise. */
export function bareAnswer(text: string): "yes" | "no" | null {
  const t = text.normalize("NFKC").trim().replace(/[.!]+$/, "").trim();
  if (t === "כן") return "yes";
  if (t === "לא") return "no";
  const r = englishPack.cmd?.splitReply(text);
  return r && !r.rest ? r.answer : null;
}

export function createModelChatSession(deps: ModelChatDeps): ChatSession {
  const { engine } = deps;
  const lang = (): Language => deps.language?.() ?? "en";
  /** The text set of the reply being made. */
  const T = () => stringsFor(lang());
  let card: WaitingCard | null = null;
  let question: WaitingQuestion | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const serial = (work: () => Promise<ChatReply[]>): Promise<ChatReply[]> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };

  const nextStatus = () =>
    new Promise<void>((resolve) => {
      const stop = engine.subscribe(() => {
        stop();
        resolve();
      });
    });
  /** True once the model is loaded. False when that takes a download, an answer from the person, or fails: nothing waits for those. */
  async function wake(): Promise<boolean> {
    let retried = false;
    for (;;) {
      const status = engine.status();
      const { phase } = status;
      if (phase === "ready") return true;
      if (phase === "asleep" || (phase === "error" && !retried)) {
        // a failed load may have been a passing one (memory, connection): one more try
        if (phase === "error") retried = true;
        await (deps.whenVisible ?? whenVisible)();
        if (engine.status().phase === phase) void engine.load().catch(() => undefined);
        // still asleep: hidden again meanwhile, so wait for the next wake
        if (engine.status().phase === "asleep") await nextStatus();
      } else if ((phase === "starting" && status.waking) || (phase === "idle" && retried)) await nextStatus();
      else return false;
    }
  }
  /** Runs `work` on a loaded model, again when a release interrupted it. */
  async function withModel<R>(work: () => Promise<R>): Promise<R> {
    for (;;) {
      try {
        return await work();
      } catch (e) {
        if (!(e instanceof EngineReleasedError) || !(await wake())) throw e;
      }
    }
  }
  const failed = (why = T().engineFailed): ChatReply[] => [notice("info", why), ...(card ? [notice("info", T().stillWaiting)] : [])];
  /** Null once the model is loaded, else what to say instead. */
  async function modelMissing(): Promise<ChatReply[] | null> {
    if (await wake()) return null;
    const { phase } = engine.status();
    const isLoading = phase === "idle" || phase === "downloading" || phase === "starting";
    return isLoading ? [notice("info", T().modelLoading)] : failed(T().modelFailed);
  }

  /** The live fixture; with the waiting card's forms when one waits (or `waiting`'s, when given). */
  function snapshot(waiting: WaitingCard | null = card) {
    const built = fixtureFromStore(deps.getState(), deps.now());
    if (waiting) built.fixture.waiting_card = waiting.forms;
    return built;
  }

  /**
   * Shows a planner response and records what it leaves waiting. `forms` / `answers` / `text` are
   * what was planned (the card and question keep them for a re-plan). `had`: the card that was in
   * the fixture; it may already have been dropped (a reply joined to a sentence that dropped it):
   * then its fate applies as it did, and the drop is not announced twice.
   */
  function show(response: PlannerResponse, built: ReturnType<typeof snapshot>, forms: FormsDoc, answers: PlannerAnswer[], text: string, had: WaitingCard | null = card): ChatReply[] {
    const announced = had !== null && card === null;
    let out;
    try {
      out = replyFromResponse(response, { state: deps.getState(), fixture: built.fixture, maps: built.maps, newId: deps.newId, sourceText: text, language: lang() });
    } catch (e) {
      if (!(e instanceof UnrepresentableChangeError)) throw e;
      return [notice("info", T().cannotShowCard), ...(had ? [notice("info", T().stillWaiting)] : [])];
    }
    const replies = [...out.replies];
    const fresh = out.card ? { card: out.card, forms: withoutAbout(forms), answers, text } : null;
    let fate = had ? response.waiting_card ?? (response.kind === "card" && fresh ? "dropped" : "kept") : null;
    // an empty-roster notice in place of a card: nothing replaces the waiting card
    if (had && !fresh && (fate === "replaced" || fate === "dropped") && response.kind === "card") fate = "kept";
    if (!had) card = fresh;
    else if (fate === "replaced") card = fresh ?? had;
    else if (fate === "dropped") {
      card = fresh;
      if (!announced) replies.unshift(notice("dropped", T().dropped));
    } else {
      // kept / still_waiting: the card stays (or, dropped by the sentence's earlier question, waits again)
      card = had;
      if (fate === "still_waiting") replies.push(notice("info", T().stillWaiting));
    }

    question = out.question
      ? {
          question: out.question,
          reason: out.reason ?? (response.kind === "question" ? response.reason : ""),
          said: response.kind === "question" ? response.said : null,
          freeText: out.question.options.length === 0,
          choices: out.choices ?? [],
          joins: out.joins ?? null,
          // a question that belongs to a new command no longer has the card in its fixture
          forms: card ? forms : withoutAbout(forms),
          answers,
          text,
          cardBefore: had,
        }
      : null;
    return replies;
  }

  /** Plans `forms` against the live roster (with the waiting card, if any) and shows the result. */
  async function replan(forms: FormsDoc, answers: PlannerAnswer[], text: string): Promise<ChatReply[]> {
    const planned = card ? forms : withoutAbout(forms);
    let result: { built: ReturnType<typeof snapshot>; response: PlannerResponse };
    try {
      result = await withModel(async () => {
        const built = snapshot();
        return { built, response: await engine.plan(built.fixture, planned, answers) };
      });
    } catch {
      return failed();
    }
    return show(result.response, result.built, planned, answers, text);
  }

  /**
   * A typed command: model, then planner. `origin`: a reply joined to the sentence of a question,
   * read against the card that waited when that sentence was first read.
   */
  async function read(text: string, origin?: { cardBefore: WaitingCard | null }): Promise<ChatReply[]> {
    const had = origin ? origin.cardBefore : card;
    let result: { built: ReturnType<typeof snapshot>; forms: FormsDoc; response: PlannerResponse } | null;
    try {
      // the roster is read inside: it can have changed (a sync) before an interrupted reading is made again
      result = await withModel(async () => {
        const built = snapshot(had);
        const parsed = (await trackedParse(engine, built.fixture, text)).forms;
        const forms = parsed && checkNames(parsed, text, built.fixture.waiting_card, (deps.getState().qualifications ?? []).map((q) => q.name));
        if (!forms) return null;
        return { built, forms, response: await engine.plan(built.fixture, forms, []) };
      });
    } catch {
      return failed();
    }
    if (!result) return [notice("not_understood", T().notUnderstood), ...(card ? [notice("info", T().stillWaiting)] : [])];
    return show(result.response, result.built, result.forms, [], text, had);
  }

  /** "<sentence>, <reply>": a reply to a question read with the sentence that raised it. */
  const joined = (q: WaitingQuestion, reply: string) => read(`${q.text}, ${reply.trim()}`, { cardBefore: q.cardBefore });

  /** `appliedText`: the "applied" notice's text when the card is written (a direct apply names what it did). */
  async function decideNow(yes: boolean, appliedText?: string): Promise<ChatReply[]> {
    const waiting = card;
    if (!waiting) return [];
    if (!yes) {
      card = null;
      question = null;
      return [notice("cancelled", T().cancelled)];
    }
    if (waiting.card.rows.some((r) => r.blocked)) return [notice("not_understood", T().blocked), { type: "card", card: waiting.card }];
    question = null;
    if (fingerprint(deps.getState()) !== waiting.card.fingerprint) return stale(waiting);
    if (waiting.card.rows.some((r) => r.changes.some((c) => c.kind === "fill_roster"))) return fillAndApply(waiting);
    let failure: unknown = null;
    deps.setState((prev) => {
      try {
        return applyCard(prev, waiting.card);
      } catch (e) {
        failure = e;
        return prev;
      }
    });
    if (failure instanceof StaleCardError || failure instanceof InvalidChangeError) return stale(waiting);
    if (failure instanceof BlockedCardError) return [notice("not_understood", T().blocked), { type: "card", card: waiting.card }];
    if (failure) return [notice("info", T().applyFailed)];
    card = null;
    return [notice("applied", appliedText ?? T().applied)];
  }

  /**
   * A question button's result (`after`): a card that is safe to apply directly is applied as a Yes
   * would, and the "applied" notice names its rows; any failure shows what the Yes would have shown.
   * Anything else (a question, a notice, a card that is not safe, or a card that waited before the
   * question's sentence, or still waits beside the new one) is shown as it is.
   */
  async function directly(q: WaitingQuestion, after: () => Promise<ChatReply[]>): Promise<ChatReply[]> {
    const clear = card === null && q.cardBefore === null;
    const replies = await after();
    const only = replies.length === 1 ? replies[0] : null;
    if (!clear || question || !card || only?.type !== "card" || only.card !== card.card || !safeToApply(card.card, deps.getState())) return replies;
    return decideNow(true, T().appliedRows(card.card.rows.map((r) => r.text).filter((t) => t.trim())));
  }

  /**
   * A card with `fill_roster`: its other changes, then the auto-assign on the roster they leave, all
   * written in one update. A failed auto-assign writes nothing and says why (the button's message).
   */
  async function fillAndApply(waiting: WaitingCard): Promise<ChatReply[]> {
    const all = waiting.card.rows.flatMap((r) => r.changes);
    const others = all.filter((c) => c.kind !== "fill_roster");
    const fills = all.filter((c): c is Extract<StoreChange, { kind: "fill_roster" }> => c.kind === "fill_roster");
    let planned: ShiftState;
    try {
      planned = applyChanges(deps.getState(), others);
    } catch (e) {
      if (e instanceof InvalidChangeError) return stale(waiting);
      return [notice("info", T().applyFailed)];
    }
    // loaded on first use: the solver and its loader stay out of the chat's start-up
    const run = deps.autoAssign ?? ((state: ShiftState, rosterId: string) => import("../../service/autoAssign").then((m) => m.autoAssignRoster(state, rosterId)));
    const filled = new Map<string, (string | null)[][]>();
    for (const f of fills) {
      const result = await run(planned, f.rosterId);
      if (!result.ok) {
        card = null;
        const shortfall = "shortfall" in result ? result.shortfall : undefined;
        return [
          notice(
            "info",
            T().fillFailed(result.reason, {
              count: result.reason === "needs_staff" ? result.count : 0,
              slots: result.reason === "infeasible" ? result.slots : [],
              ...(shortfall ? { missing: missingQualified(planned, f.rosterId, shortfall, T().unknownQualification) } : {}),
            }),
          ),
        ];
      }
      filled.set(f.rosterId, result.assignments);
    }
    let failure: unknown = null;
    deps.setState((prev) => {
      try {
        if (fingerprint(prev) !== waiting.card.fingerprint) throw new StaleCardError();
        const after = applyChanges(prev, others);
        const solved: ShiftState = {
          ...after,
          rosters: after.rosters.map((r) => {
            const assignments = filled.get(r.id);
            // the solver's grid must still fit the roster (posts x hours)
            if (!assignments) return r;
            if (assignments.length !== r.posts.length || assignments.some((row) => row.length !== r.hours.length)) throw new InvalidChangeError("auto-assign result does not fit the roster");
            return { ...r, assignments };
          }),
        };
        return {
          ...solved,
          // as the button after a successful run: marked optimised for these inputs and this filled
          // roster (the signature covers the assignments, so it is taken after they are written)
          syncStatus: "synced",
          optimizationSignature: optimizationSignatureOf(solved),
          optimizationFailed: false,
        };
      } catch (e) {
        failure = e;
        return prev;
      }
    });
    if (failure instanceof StaleCardError || failure instanceof InvalidChangeError) return stale(waiting);
    if (failure) return [notice("info", T().applyFailed)];
    card = null;
    return [notice("applied", T().applied)];
  }

  /** The roster changed under a waiting card: plan its forms again and show the new result. */
  async function stale(waiting: WaitingCard): Promise<ChatReply[]> {
    const missing = await modelMissing();
    if (missing) return missing;
    card = null;
    const replies = await replan(waiting.forms, waiting.answers, waiting.text);
    const head = card ? T().stale : T().staleGone;
    return [notice("stale", head), ...replies];
  }

  /** A button of the waiting question; a safe card it produces is applied at once (`directly`). */
  async function chooseNow(index: number): Promise<ChatReply[]> {
    const q = question;
    if (!q) return [];
    return directly(q, () => answerWith(q, index));
  }

  /** The waiting question `q` answered by its button `index`: re-planned (or read again) with the answer. */
  async function answerWith(q: WaitingQuestion, index: number): Promise<ChatReply[]> {
    if (q.joins) {
      const word = q.joins[index];
      if (word === undefined) return [];
      const missing = await modelMissing();
      if (missing) return missing;
      question = null;
      return joined(q, word);
    }
    const choice = q.choices[index];
    if (!choice) return [];
    const missing = await modelMissing();
    if (missing) return missing;
    question = null;
    if (PLANNER_ANSWERED.has(q.reason)) {
      const answer = answerChoice(choice);
      if (!answer) return [notice("not_understood", T().notUnderstood)];
      return replan(q.forms, [...q.answers, { reason: q.reason, said: q.said ?? "", choice: answer }], q.text);
    }
    if (q.reason === "pairing" && "pair" in choice) {
      const built = snapshot();
      const labels = labelsFor(built.fixture, built.maps, undefined, lang());
      return replan(rewriteClarify(q.forms, "pairing", (f) => pairingForms(f, choice.pair, labels.post)), q.answers, q.text);
    }
    if (q.reason === "remove_scope" && "key" in choice) {
      return replan(rewriteClarify(q.forms, "remove_scope", (f) => removeScopeForms(f, choice.key)), q.answers, q.text);
    }
    if (q.reason === "feel_direction" && "key" in choice && (choice.key === "more" || choice.key === "fewer")) {
      // the app's own question (FEEL_DIRECTION): the feeling becomes a direction, the same `max`
      return replan(feelAsGoal(q.forms, choice.key), q.answers, q.text);
    }
    if (q.reason === "person_or_post" && "key" in choice && !hasClarify(q.forms, "person_or_post")) {
      // contract version 1.5: the planner asked (a `rename` whose name is a person and a post); it settles the answer
      return replan(q.forms, [...q.answers, { reason: q.reason, said: q.said ?? "", choice: { type: "key", key: choice.key } }], q.text);
    }
    if (q.reason === "person_or_post" && "key" in choice) {
      // the parser asked: the planner cannot settle this one; the sentence is read again with the answer in it
      return read(`${q.text} (${q.said ?? ""} is a ${choice.key})`);
    }
    return [notice("not_understood", T().notUnderstood)];
  }

  return {
    send: (text) =>
      text.trim()
        ? serial(async () => {
            const bare = bareAnswer(text);
            if (bare && card) {
              // an edit's question is open: a bare yes approves nothing (label guide section 9)
              if (question) return [notice("not_understood", T().answerQuestionFirst)];
              return decideNow(bare === "yes");
            }
            if (bare && question) {
              // typed, not tapped: the card it leads to still waits for Yes (only a tapped button applies directly)
              if (bare === "yes" && question.question.yes !== undefined) return answerWith(question, question.question.yes);
              if (bare === "no") {
                question = null;
                return [notice("cancelled", T().cancelled)];
              }
            }
            const missing = await modelMissing();
            if (missing) return missing;
            const q = question;
            // any message answers or drops the waiting question
            question = null;
            if (q && q.freeText && q.reason === "create_or_reuse") {
              return replan(q.forms, [...q.answers, { reason: q.reason, said: q.said ?? "", choice: { type: "text", text: text.trim() } }], q.text);
            }
            // any other typed-answer question: the reply finishes the sentence that raised it
            if (q && (q.freeText || q.joins)) return joined(q, text);
            return read(text);
          })
        : Promise.resolve([]),
    choose: (questionId, index) => serial(async () => (question?.question.id === questionId ? chooseNow(index) : [])),
    decide: (cardId, yes) => serial(async () => (card?.card.id === cardId ? decideNow(yes) : [])),
    waiting: () => ({ ...(card ? { card: card.card } : {}), ...(question ? { question: question.question } : {}) }),
  };
}

/** An auto-assign's shortfall by the names `state` (the one it ran on) has. */
function missingQualified(state: ShiftState, rosterId: string, shortfall: RequirementShortfall, unknown: string): MissingQualified {
  if (shortfall.kind === "qualification") {
    return { qualification: state.qualifications?.find((q) => q.id === shortfall.qualificationId)?.name ?? unknown, count: shortfall.missing };
  }
  const posts = state.rosters.find((r) => r.id === rosterId)?.posts ?? [];
  return { posts: posts.filter((p) => shortfall.postIds.includes(p.id)).map((p) => p.value), count: shortfall.missing };
}

/**
 * Change kinds a tapped answer may apply without a Yes: each only adds something new (a new id;
 * `applyCard` refuses one that already exists) and removes or overwrites nothing. Everything else
 * (assignments, availability, renames, removals, clears, the shift layout, the auto-assign) waits for Yes.
 */
const DIRECT_KINDS: ReadonlySet<StoreChange["kind"]> = new Set<StoreChange["kind"]>(["add_person", "add_post"]);

/**
 * Whether a card a tapped answer produced may be applied without a Yes: every row plain (not blocked,
 * no warning or note, normal tone) and non-empty, every change of a `DIRECT_KINDS` kind, and the
 * result does not make the app re-cut the roster's shifts (which clears every assignment).
 */
export function safeToApply(card: Card, state: ShiftState): boolean {
  if (!card.rows.length) return false;
  const plain = card.rows.every((r) => !r.blocked && !r.warning && !r.note && r.tone === "normal" && r.changes.length > 0 && r.changes.every((c) => DIRECT_KINDS.has(c.kind)));
  return plain && !willRecutShifts(state, card.rows.flatMap((r) => r.changes));
}

function answerChoice(c: QuestionChoice): AnswerChoice | null {
  if ("use" in c) return { type: "use", entry: c.use };
  if ("create" in c) return { type: "create", name: c.create };
  if ("slot" in c) return { type: "slot", day: c.slot.day, shift: c.slot.shift };
  if ("key" in c) return { type: "key", key: c.key };
  return null;
}

/** Every `set_shifts` with a feeling the app asks about, as a direction (`goal`), keeping `max`. Canonical key order. */
export function feelAsGoal(forms: FormsDoc, goal: "more" | "fewer"): FormsDoc {
  const list = forms.forms.map((f) => {
    if (!f || typeof f !== "object") return f;
    const form = f as Form;
    if (form.form !== "set_shifts" || (form.feel !== "looser" && form.feel !== "tighter")) return f;
    return { form: "set_shifts", goal, ...(form.max === true ? { max: true } : {}) };
  });
  return { ...forms, forms: list };
}

type Form = Record<string, unknown>;

/** The forms with the first `clarify` of `why` replaced by `make(form)`. */
function hasClarify(forms: FormsDoc, why: string): boolean {
  return forms.forms.some((f) => !!f && typeof f === "object" && (f as Form).form === "clarify" && (f as Form).why === why);
}

function rewriteClarify(forms: FormsDoc, why: string, make: (form: Form) => Form[]): FormsDoc {
  const i = forms.forms.findIndex((f) => !!f && typeof f === "object" && (f as Form).form === "clarify" && (f as Form).why === why);
  if (i < 0) return forms;
  const list = [...forms.forms];
  list.splice(i, 1, ...make(list[i] as Form));
  return { ...forms, forms: list };
}

/** A chosen pairing as one `assign` per pair, keeping the clarify's people references and time. */
function pairingForms(form: Form, pairs: { person: string; post: string }[], postName: (id: string) => string): Form[] {
  const who = Array.isArray(form.who) ? (form.who as unknown[]) : [];
  return pairs.map((pair, i) => ({
    form: "assign",
    // the planner lists pairs in the order of `who`
    who: [who.length === pairs.length ? who[i] : { said: pair.person }],
    where: [{ said: postName(pair.post) }],
    when: Array.isArray(form.when) ? form.when : [],
    except: Array.isArray(form.except) ? form.except : [],
  }));
}

function removeScopeForms(form: Form, key: string): Form[] {
  const ref = { said: String(form.said ?? "") };
  if (key === "from_roster") return [{ form: "remove_person", name: ref }];
  return [{ form: "unassign", who: [ref], where: [], when: [], except: [] }];
}
