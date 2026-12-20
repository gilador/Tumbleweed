/**
 * LangPack: everything language-specific lives behind this interface (spec: "Keep language-specific
 * code behind a LangPack interface"). The resolver, gazetteer and precedence rules are language-
 * neutral; Hebrew becomes a second pack (phase H), not a rewrite.
 */
import type { ConstraintKind, OpGuess, SystemOne } from "./types";

export interface Token {
  /** Surface text as typed. */
  text: string;
  /** Matching key: NFKC, lowercased, contraction-expanded piece. Never shown to the user. */
  key: string;
  start: number;
  end: number;
}

export type JargonKind = "slot" | "day" | "cue" | "stop";

export interface JargonHit {
  kind: JargonKind;
  /** Canonical value: slot word ("evening"), day index as string ("5") or symbolic day ("tomorrow"), cue word. */
  value: string;
  /** Tokens consumed. */
  length: number;
}

export interface TemplateArgs {
  [k: string]: string | number | string[] | undefined;
}

export type TemplateKey =
  | "card_assign"
  | "card_unassign"
  | "card_add_person"
  | "card_add_post"
  | "card_remove_person"
  | "card_remove_post"
  | "card_add_slot"
  | "card_remove_slot"
  | "card_constraint_unavailable"
  | "card_constraint_post_deny"
  | "card_constraint_post_allow"
  | "card_remove_constraint"
  | "card_swap"
  | "card_add_person_then"
  | "ask_swap_who"
  | "info_nothing_to_swap"
  | "ask_is_person"
  | "ask_confirm_post"
  | "ask_did_you_mean"
  | "ask_which"
  | "ask_which_post"
  | "ask_which_person"
  | "ask_slot_hours"
  | "ask_slot_label"
  | "ask_slot_overlap"
  | "ask_label_collision"
  | "ask_remove_scope"
  | "ask_add_what"
  | "ask_allow_list_empties"
  | "ask_contradiction"
  | "block_not_on_roster"
  | "block_slot_not_in_roster"
  | "info_post_exists"
  | "info_person_exists"
  | "info_slot_exists"
  | "ask_which_day"
  | "ask_which_slot"
  | "ask_which_day_slot"
  | "ask_uncovered"
  | "ask_edit_what"
  | "ask_nothing_matches"
  | "card_staffing"
  | "card_remove_constraint_line";

/**
 * Command-layer lexicon (command.ts): clause connectors, reply edits, name slots, typo targets.
 * Optional so a pack can ship without it (the command layer then treats the text as one clause).
 */
export interface CommandLang {
  /** Clause boundaries that always split (";", "then", "also", "plus", "and also", ...). */
  strongSplit: RegExp;
  /** Clause boundaries that split only when both sides are complete commands ("and", ","). */
  weakSplit: RegExp;
  /** True when the text has its own op word (a verb or constraint cue), i.e. is not a fragment. */
  opCue(text: string): boolean;
  /** Words a typo may be corrected to before resolution (op verbs, slot / day / roster nouns). */
  lexicon: readonly string[];
  /** Token keys before / after a span that make it a name slot ("put X", "X on ..."). */
  nameBefore: ReadonlySet<string>;
  nameAfter: ReadonlySet<string>;
  /** Third-person pronouns that refer back to the previous clause's person. */
  pronouns: ReadonlySet<string>;
  /** Reply head split: returns [reply head, rest] when the text starts with a yes/no phrase. */
  splitReply(text: string): { answer: "yes" | "no"; rest: string } | null;
  /** Edit markers in the rest of a reply ("but", "instead", "make it", "not"). */
  editMarker: RegExp;
  /** Words after which a span is negated in an edit ("wednesday not monday"). */
  negators: ReadonlySet<string>;
  /** The weekend word, and the default weekend days (0 = Sunday). */
  weekendWord: RegExp;
  weekendDays: readonly number[];
  /** Words between two days that make a range ("thursday to saturday", "mon-wed"). */
  rangeWords: ReadonlySet<string>;
  /** Words that mark a trailing scope as shared by every clause ("..., both tuesday morning"). */
  sharedScope: ReadonlySet<string>;
  /** Prepositions for move: source and target. */
  moveFrom: ReadonlySet<string>;
  moveTo: ReadonlySet<string>;
  /** A fragment that hands the previous clause's cells to a person ("hugo on", "X instead"). */
  replacement: RegExp;
  /** Staffing: count + hours from the text (post / days come from spans). null = not staffing. */
  staffing(text: string): { count: number; hours: string | null; allDays: boolean } | null;
  /** Content words that never make a clause "uncovered" on their own. */
  isFiller(key: string): boolean;

  // ---- Phase 1 (plan completeness) ----
  /** Self-correction markers inside one message ("no wait", "sorry, I meant", "actually"). `scratch` drops everything before it. */
  correction(text: string): { index: number; end: number; scratch: boolean }[];
  /** A clause that only negates / excludes ("not wednesday", "but not the morning"): no op of its own. */
  negationOnly(text: string): boolean;
  /** Words that exclude the span after them ("except", "but not", "other than"). Token-key phrases. */
  exceptWords: readonly string[];
  /** "can work all week except thursday" -> "can not work thursday"; null when not that shape. */
  exceptionRewrite(text: string): string | null;
  /** A positive aside that needs no op ("thursday is fine though"). */
  acknowledgement(text: string): boolean;
  /** Undo request -> how many transactions; null if not an undo. */
  undo(text: string): number | null;
  /** Detailed query cue (kind + flags) for a clause already classified as a query. */
  queryKind(text: string): QueryCue;
  /** Leading request words before a query ("tell me", "show me", "can you tell me"). */
  queryPrefix: RegExp;
  /** Cross-clause references. */
  refs: { post: RegExp; shift: RegExp; too: RegExp; sameDay: RegExp; giveShift: RegExp };
  /** A clock-time range in the text ("10-12", "from 9 to 11", "1pm to 3pm"); null if none. */
  timeRange(text: string): { start: string; end: string; index: number; length: number } | null;
  /** True when a day span is meant as recurring ("fridays", "every friday", "weekends"). */
  recurringDay(text: string, spanStart: number, spanEnd: number): boolean;
  /** "this weekend" vs "weekends": the weekend word is plural / recurring. */
  recurringWeekend(text: string): boolean;
}

export type QueryKind = "assignments" | "free" | "conflicts" | "pending" | "constraints" | "staffing" | "gaps" | "roster" | "aggregate";
export interface QueryCue { kind: QueryKind; entity?: "person" | "post" | "slot" }

export interface LangPack {
  /** BCP-47 code, e.g. "en". */
  readonly lang: string;
  readonly dir: "ltr" | "rtl";

  /** Unicode NFKC + whitespace collapse (display-safe; casing kept). */
  normalize(text: string): string;
  /** Split into tokens with matching keys (contractions expanded, punctuation trimmed, names intact). */
  tokenize(text: string): Token[];
  /**
   * Matching key for a roster label or a typed phrase. Lowercase + NFKC + punctuation-trim. Does
   * NOT strip possessives or plurals: those are tried only after the plain key misses.
   */
  matchKey(text: string): string;
  /** Alternative keys to try after the plain key misses the roster (e.g. possessive 's stripped). */
  fallbackKeys(key: string): string[];

  /** Closed jargon starting at token i (slots, days, cues, stop/function words). Longest first. */
  jargonAt(tokens: Token[], i: number): JargonHit | null;
  /** Leading articles/determiners dropped from a candidate post or unknown span. */
  isArticle(key: string): boolean;

  /** Post prior (hint only, never creates). Lowercase phrases. Also goes into the LLM context. */
  readonly postPrior: readonly string[];
  /** Default slot table used when the store has none: label -> [start, end). */
  readonly defaultSlots: ReadonlyArray<{ label: string; aliases: string[]; start: string; end: string }>;
  /** Day names -> 0..6 (Sunday..Saturday). */
  readonly days: Readonly<Record<string, number>>;
  /** A slot word that also names a relative day ("tonight" -> "today"; "afternoon" after "this" -> "today"); null otherwise. */
  impliedDay?(key: string, prevKey?: string): string | null;
  /** Display label for a symbolic day id from jargon ("tomorrow", "this_week"); null if unknown. */
  dayLabel?(value: string): string | null;

  /**
   * Template-mode op router from the closed ops lexicon. Gets the resolved spans so it can use
   * "is there a person / post / slot" (e.g. "remove Noa from the gate" is always unassign).
   */
  classifyOp(text: string, spans: SystemOne[]): OpGuess | null;
  /** Constraint kind cue for an utterance already known to be a constraint. */
  constraintKind(text: string, spans: SystemOne[]): ConstraintKind | null;

  /** Reply lexicon for card answers in template mode. */
  replyKind(text: string): "yes" | "no" | null;

  /** Display form of a NEW name typed in chat ("zebulun" -> "Zebulun"); casing only, never spelling. */
  nameCase?(name: string): string;

  /** Command-layer lexicon (clause splitter, reply edits, name slots). */
  readonly cmd?: CommandLang;

  /** Reply templates. Facts only; the LLM may add one conversational sentence elsewhere. */
  render(key: TemplateKey, args?: TemplateArgs): string;
}
