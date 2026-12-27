/**
 * Every user-visible text of the model path, in English and Hebrew. Logic never builds sentences
 * itself: it calls these functions with display names (people, posts, days and shifts as the app
 * labels them). `stringsFor(language)` picks the set; the language comes from the app's i18n,
 * read in the React glue (this file does not import i18n).
 *
 * Hebrew wording rule: a person's gender is unknown, so no gendered verb or adjective is used about
 * a person (noun phrases and neutral forms instead), and no prefix letter is glued to a name.
 */

import type { EngineStatus, SlowReason } from "./engineTypes";
import * as releaseModule from "../../../model-release.json";

/** Decimal gigabytes, one decimal. The manifest's byte size, not a binary gibibyte. */
export function formatModelGigabytes(bytes: number): string {
  const gb = Math.round((bytes / 1_000_000_000) * 10) / 10;
  return `${gb.toFixed(1)} GB`;
}

/** Jest's commonjs emit and Vite disagree on `export default` for JSON. */
function manifestBytes(mod: { bytes?: number; default?: { bytes?: number } }): number {
  if (typeof mod.bytes === "number") return mod.bytes;
  if (typeof mod.default?.bytes === "number") return mod.default.bytes;
  throw new Error("model-release.json has no byte size");
}

const modelDownloadSize = formatModelGigabytes(manifestBytes(releaseModule));

export type Language = "he" | "en";

/** Too few qualified people, by display names: `count` more holders of one qualification, or more people who can fill the posts. */
export type MissingQualified = { qualification: string; count: number } | { posts: string[]; count: number };

/** "a", "a and b", "a, b and c". */
export const listText = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const quoted = (s: string) => `"${s}"`;

/** Minutes as "2 h", "2 h 30 min", "45 min". */
const enDuration = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
};

export const en = {
  // ------------------------------------------------------------ lists, days, shift words
  /** A list of names. */
  list: listText,
  /** A list of the app's own words (days, shifts). */
  wordList: listText,
  /** A fixture weekday ("monday") as shown: "Monday". */
  dayName: (day: string): string => capital(day.toLowerCase()),
  /** The app's day-part word for a shift ("morning"), as shown; custom labels pass through. */
  shiftWord: (label: string): string => label,

  // ------------------------------------------------------------ time
  allShifts: "all shifts",
  wholePeriod: "the whole week",
  wholeDay: "the whole day",
  /** "Sunday to Thursday". */
  dayRange: (first: string, last: string) => `${first} to ${last}`,
  /** "Friday (all shifts)". */
  daysAllShifts: (days: string) => `${days} (all shifts)`,
  /** "Monday night", "Monday morning and night". */
  oneDayShifts: (day: string, shifts: string) => `${day} ${shifts}`,
  /** "Sunday to Thursday, morning". */
  daysShifts: (days: string, shifts: string) => `${days}, ${shifts}`,
  /** Several groups of a when-text. */
  whenParts: (parts: string[]) => parts.join("; "),

  // ------------------------------------------------------------ card rows
  rowAddPerson: (name: string) => `Add person: ${name}`,
  rowAddPost: (name: string) => `Add post: ${name}`,
  rowRemovePerson: (name: string) => `Remove person: ${name}`,
  rowRemovePost: (name: string) => `Remove post: ${name}`,
  /** Contract version 1.5: a person or a post, same entry, new name. */
  rowRename: (before: string, after: string) => `Rename: ${before} → ${after}`,
  rowPut: (person: string, post: string, when: string) => `Put ${person} on ${post}: ${when}`,
  rowReplace: (person: string, before: string, post: string, when: string) => `${person} replaces ${before} on ${post}: ${when}`,
  rowTakeOff: (person: string, post: string, when: string) => `Take ${person} off ${post}: ${when}`,
  rowClearCell: (post: string, when: string) => `Leave ${post} empty: ${when}`,
  rowCantWork: (person: string, when: string) => `${person} can't work: ${when}`,
  rowCantDo: (person: string, posts: string[], when: string) => `${person} can't do ${listText(posts)}: ${when}`,
  /** A new post carries a time rule the person already has. */
  rowStaysUnavailable: (person: string, posts: string[], when: string) => `${person} stays unavailable on ${listText(posts)}: ${when}`,
  rowCanWork: (person: string, when: string) => `${person} can work again: ${when}`,
  rowCanDo: (person: string, posts: string[], when: string) => `${person} can do ${listText(posts)} again: ${when}`,
  /** Note text for a replacement the row itself does not show. */
  noteReplaces: (person: string, before: string, post: string, when: string) => `${person} replaces ${before} on ${post}: ${when}.`,

  // ------------------------------------------------------------ row notes and blocked reasons
  noteRemovedShifts: (person: string, n: number) => `${person}'s ${plural(n, "shift is", "shifts are")} cleared with them.`,
  noteRemovedPostCells: (n: number) => `${plural(n, "assignment", "assignments")} on it ${n === 1 ? "goes" : "go"} with it.`,
  noteAlsoOn: (person: string, posts: string[], when: string) => `${person} is also on ${listText(posts)} then (${when}).`,
  noteStillUnavailableDay: (day: string) => `Still unavailable: ${day}.`,
  noteStillUnavailableShift: (shift: string) => `Still unavailable: ${shift} shifts.`,
  noteStillCantDo: (post: string) => `Still can't do: ${post}.`,
  noteSkipped: (when: string) => `Skipped: ${when}.`,
  noteStillHolds: (person: string, n: number) => `${person} still has ${plural(n, "shift", "shifts")} in that time. They are not removed.`,
  noteReadAs: (said: string, name: string) => `Read ${quoted(said)} as ${name}.`,
  noteSimilarExists: (names: string[]) => `A similar name is already on the roster: ${listText(names)}.`,
  noteAmbiguousRule: (person: string) =>
    `${person} was unavailable everywhere, so I can't tell which restriction you meant. Only the hours you named are reopened.`,
  noteUnknown: (key: string) => `Note: ${key}.`,
  blockedUnavailable: (person: string, when: string) => `${person} is marked unavailable there (${when}).`,
  /** The post requires qualifications the person lacks (every shift alike, so no when-text). */
  blockedUnqualified: (person: string, missing: string[]) => `${person} is not qualified there, missing: ${listText(missing)}.`,
  /** In place of the name of a qualification the team's list does not have. */
  unknownQualification: "Unknown qualification",
  blockedNotConfirmable: "This card can't be confirmed as it is.",

  // ------------------------------------------------------------ roster settings (contract version 1.2)
  duration: enDuration,
  /** "09:00–17:00". */
  hoursRange: (start: string, end: string) => `${start}–${end}`,
  /** "4 shifts a day of 2 h". */
  shiftsPerDay: (n: number, length: string) => `${plural(n, "shift", "shifts")} a day of ${length}`,
  rowSetHours: (before: string, after: string) => `Hours: ${before} → ${after}`,
  rowSetShifts: (before: string, after: string) => `Shifts: ${before} → ${after}`,
  rowFill: "Fill in the roster automatically",
  rowClear: "Clear every assignment",
  noteShiftsBecome: (before: string, after: string) => `Shifts: ${before} → ${after}.`,
  noteShiftsStay: (now: string) => `Shifts: ${now}.`,
  noteEveryDay: "The same every day of the week.",
  noteOvernight: "The day runs past midnight.",
  noteBreak: (before: string, after: string) => `Break between shifts: ${before} → ${after}.`,
  noteOneShift: "One shift a day: nobody works twice in a day.",
  notePerPerson: (n: number, week: boolean) => `About ${plural(n, "shift", "shifts")} per person ${week ? "a week" : "a day"}.`,
  noteNoShift: (n: number) => `${n === 1 ? "1 person gets" : `${n} people get`} no shift.`,
  noteClosest: "That exact number isn't possible here, so this is the closest.",
  /**
   * Contract version 1.5: work and rest asked together ("4 on, 8 off"), as the card names them. `bound`: the work
   * amount is exact (`length`), at most (`max_length`) or at least (`min_length`).
   */
  workRest: (work: string, bound: "exact" | "max" | "min", rest: string) =>
    `${bound === "exact" ? `${work} shifts` : `shifts of ${bound === "max" ? "at most" : "at least"} ${work}`} with at least ${rest} off between them`,
  noteClosestTo: (asked: string) => `${capital(asked)} isn't possible here, so this is the closest.`,
  settingWhyAsked: (asked: string, closest: string) =>
    `${capital(asked)} isn't possible on this roster.${closest ? ` The closest is ${closest}.` : ""}`,
  /** Why a shift length or count asked is not met exactly (the card's notes, or the not-done line). `day`: the day's length. */
  noteLengthOverDay: (length: string, day: string) => `${length} shifts don't fit in a ${day} day.`,
  noteLengthUneven: (length: string, day: string) => `${length} shifts don't divide the ${day} day evenly.`,
  noteCountUneven: (count: number, day: string) => `${plural(count, "shift", "shifts")} don't divide the ${day} day evenly.`,
  noteLengthTradeOff: (length: string) => `${capital(length)} shifts would leave only ${length} off between them.`,
  /** A nearer layout the staff cannot cover: "2 shifts a day of 5 h would need 2 more staff." */
  noteNeedsStaff: (layout: string, more: number) => `${capital(layout)} would need ${more} more staff.`,
  /** A bound the chosen layout misses. `got`: the shortest time off it promises (one shift). */
  noteBreakShort: (asked: string, got: string) => `At least ${asked} off between shifts can't be promised: someone working twice in a day may get only ${got} off.`,
  noteMaxLengthUnmet: (max: string) => `Shifts of at most ${max} aren't possible as well.`,
  noteMinLengthUnmet: (min: string) => `Shifts of at least ${min} aren't possible as well.`,
  noteMaxEachUnmet: (n: number) => `At most ${plural(n, "shift", "shifts")} per person isn't possible as well.`,
  noteNearestLayout: "This is the nearest the roster allows.",
  /** The nearest layout is the roster as it is: nothing to confirm. */
  settingNearestIsNow: (now: string) => `The roster already has the nearest: ${now}.`,
  noteAssignmentsCleared: (n: number) => `The ${plural(n, "current assignment is", "current assignments are")} cleared.`,
  noteFillReplaces: "Every current assignment is replaced.",
  noteFillReplacesCard: "Every assignment is rebuilt, including the ones on this card.",
  noteClearKeeps: "People, posts and availability stay.",
  settingHours: "changing the hours",
  settingShifts: "changing the shifts",
  settingWhy: (reason: string, ctx: { closest: string; count: number }): string => {
    switch (reason) {
      case "same_hours":
        return "The hours are already like that.";
      case "no_hours":
        return "The closing time would come at or before the opening time.";
      case "over_a_day":
        return "That's more than 24 hours.";
      case "starts_after_end":
        return "The roster would start after it ends.";
      case "quarter_hours":
        return "Hours go in quarters of an hour.";
      case "which_end":
        return "I couldn't tell which end of the day to move.";
      case "needs_staff":
        return ctx.count > 0 ? `There aren't enough staff to cover those hours: ${ctx.count} more needed.` : "There aren't enough staff to cover those hours.";
      case "same_shifts":
        return "The shifts are already like that.";
      case "at_most":
        return "There are already as many shifts as possible.";
      case "at_fewest":
        return "There are already as few shifts as possible.";
      case "numbers":
        return ctx.closest ? `That isn't possible on this roster. The closest is ${ctx.closest}.` : "That isn't possible on this roster.";
      case "none":
        return "No number of shifts works with these hours and staff.";
      case "max_hours_each":
        return "A limit on total hours per person isn't supported yet.";
      default:
        return "That isn't supported yet.";
    }
  },
  /** The feeling word of a `set_shifts` (looser / tighter), as the question quotes it. */
  feelWord: (feel: string) => feel,
  choiceMoreShifts: (what: string) => `More, shorter shifts: ${what}`,
  choiceFewerShifts: (what: string) => `Fewer, longer shifts: ${what}`,
  /** The auto-assign failed (the app's own messages for the optimise button). `missing`: too few qualified people, named in place of the reason. */
  fillFailed: (reason: string, ctx: { count: number; slots: string[]; missing?: MissingQualified }): string => {
    const head = (() => {
      if (ctx.missing) {
        return "posts" in ctx.missing
          ? `Not enough qualified staff for: \u2068${ctx.missing.posts.join(", ")}\u2069. Missing: ${ctx.missing.count}.`
          : `Missing people qualified as "\u2068${ctx.missing.qualification}\u2069": ${ctx.missing.count}.`;
      }
      switch (reason) {
        case "needs_staff":
          return `Not enough staff to cover all shifts: ${ctx.count} more needed.`;
        case "engine_unavailable":
          return "Couldn't load the scheduling engine. Try again.";
        case "error":
          return "An unexpected error occurred during optimization. Please try again.";
        default:
          return "Not enough staff to cover all shifts. Try adding more staff, reducing posts, or adjusting availability.";
      }
    })();
    const slots = ctx.slots.length ? ` Problem time slots: ${ctx.slots.join(", ")}.` : "";
    return `${head}${slots} Nothing was changed.`;
  },

  // ------------------------------------------------------------ "Not done" lines
  notDone: (what: string, why: string) => `Not done: ${what}. ${why}`,
  notDoneSaid: (said: string, why: string) => `Not done: ${quoted(said)}. ${why}`,
  actionText: (action: string, people: string, posts: string): string => {
    const who = people || "someone";
    switch (action) {
      case "assign":
        return posts ? `putting ${who} on ${posts}` : `putting ${who} on a shift`;
      case "unassign":
        return posts ? `taking ${who} off ${posts}` : `taking ${who} off their shifts`;
      case "swap":
        return `swapping ${who}`;
      case "replace":
        return `replacing ${who}`;
      case "add_person":
      case "ensure_person":
        return `adding ${who}`;
      case "remove_person":
        return `removing ${who}`;
      case "add_post":
        return `adding the post ${posts || "you named"}`;
      case "remove_post":
        return `removing the post ${posts || "you named"}`;
      case "rename":
        return `renaming ${people || posts || "that"}`;
      case "cant_work":
        return `marking ${who} unavailable`;
      case "only_work":
        return `limiting when ${who} works`;
      case "cant_do":
        return posts ? `marking ${who} unable to do ${posts}` : `${who}'s post rule`;
      case "only_do":
        return posts ? `limiting ${who} to ${posts}` : `${who}'s post rule`;
      case "lift_rule":
        return `lifting ${who}'s restriction`;
      case "query":
        return "the question";
      default:
        return "part of your message";
    }
  },
  everyone: "everyone",
  everyPost: "every post",

  /** Why a part was not done (README section 3 `not_done.why`, and the `not_supported` keys). */
  why: (why: string, ctx: { unknown: string[]; said: string | null; shifts: string; cells: string }): string => {
    switch (why) {
      case "not_on_roster":
        return ctx.unknown.length ? `${listText(ctx.unknown)} ${ctx.unknown.length === 1 ? "isn't" : "aren't"} on the roster.` : "That name isn't on the roster.";
      case "already_on_roster":
        return "That name is already on the roster.";
      case "nothing_to_do":
        return "Nothing would change.";
      case "no_days":
        return "This roster has no days. Leave the day out, or switch to the weekly view.";
      case "no_such_shift":
        return `The roster has no such shift. The shifts are ${ctx.shifts}.`;
      case "no_feasible_pairing":
        return "No way of pairing those people with those posts works: someone is unavailable or two would share a shift.";
      case "two_in_one_shift":
        return `A post holds one person per shift, and this would put two people in ${ctx.cells || "the same shift"}. Whoever holds it now stays.`;
      case "scoped_post_rule":
        return "Rules for one post on certain days or shifts aren't supported yet.";
      case "custom_shift":
        return "Named shifts with their own hours aren't supported yet.";
      case "outside_period":
        return "That is outside this roster's period.";
      case "move":
        return "Moving one person's shifts to another isn't supported yet. Use a swap or a replace.";
      case "condition":
        return "Requests with a condition (\"only if ...\") aren't supported yet.";
      case "other":
        return "That isn't supported yet.";
      case "scoped_setting":
        return "Hours and shifts are set for the whole roster. A setting for one person, post, day or part of the day isn't supported yet.";
      default:
        return ctx.said ? `I couldn't do ${quoted(ctx.said)}.` : "I couldn't do that.";
    }
  },

  // ------------------------------------------------------------ refusals
  refusal: (reason: string, ctx: { said: string | null; shifts: string }): string => {
    switch (reason) {
      case "invalid_forms":
        return "I didn't understand that.";
      case "nothing_to_do":
        return "Nothing to change: the roster already looks like that.";
      default:
        return en.why(reason, { unknown: ctx.said ? [capital(ctx.said)] : [], said: ctx.said, shifts: ctx.shifts, cells: "" });
    }
  },

  // ------------------------------------------------------------ questions
  question: (reason: string, ctx: { said: string; freeText: boolean; shifts: string }): string => {
    const said = ctx.said;
    const type = ctx.freeText ? " Type your answer." : "";
    switch (reason) {
      case "person_or_post":
        return `Is ${quoted(said)} a person or a post?`;
      case "remove_scope":
        return `Remove ${said} from the roster, or only from their shifts?`;
      case "pairing":
        return ctx.freeText ? 'Who goes where? Type it, for example "Noa on gate, Dan on tower".' : "Who goes where?";
      case "no_referent":
        return `Who or what do you mean by ${quoted(said)}?${type}`;
      case "contradiction":
        return `Your message says two different things. Which one do you mean?${type}`;
      case "time_unplaceable":
        return `I can't place that time. Which day and shift do you mean?${type}`;
      case "which_action":
        return `Which part of the card do you want to change?${type}`;
      case "which_person":
        return ctx.freeText ? `Which ${said} do you mean? Type the full name.` : `Which ${said} do you mean?`;
      case "which_post":
        return ctx.freeText ? `Which post do you mean by ${quoted(said)}? Type its name.` : `Which post do you mean by ${quoted(said)}?`;
      case "offer_add":
        return `${capital(said)} isn't on the roster. Add them?`;
      case "create_or_reuse":
        return ctx.freeText
          ? `Is ${quoted(said)} someone new, or someone already on the roster? Type the name of the person on the roster, or a new name.`
          : `Is ${quoted(said)} someone new, or someone already on the roster? You can also type a name on the roster.`;
      case "which_day_and_shift":
        return `Which day and shift?${type}`;
      case "no_shift_matches":
        return `No shift matches that time. The shifts are ${ctx.shifts}.${type}`;
      case "day_outside_period":
        return `That day is outside this roster's period. Which day do you mean?${type}`;
      case "which_end":
        return "Which end of the day should change: the start or the end?";
      case "feel_direction":
        return `${capital(quoted(said))} could go either way. Which do you mean?`;
      default:
        return `I need more detail about ${quoted(said)}.${type}`;
    }
  },
  choiceCreate: (name: string) => `Add ${name}`,
  choiceKey: (key: string): string =>
    ({ person: "A person", post: "A post", from_roster: "From the roster", from_shifts: "Only from their shifts", start: "The start", end: "The end" })[key] ?? capital(key.replace(/_/g, " ")),
  choicePair: (pairs: { person: string; post: string }[]) => pairs.map((p) => `${p.person} on ${p.post}`).join(", "),
  choiceSlot: (when: string) => when,

  // ------------------------------------------------------------ answers
  answerPrefixCard: "If you confirm the card:",
  /** The answer counts the card's changes, but the app blocked the card (a missing qualification). */
  answerPrefixCardBlocked: "With the card's changes (it can't be confirmed as it is):",
  answerPrefixRoster: "On the roster as it is now:",
  /** One line of a day: "Monday: morning: Noa (Gate), Dan (Tower); night: Eve". */
  answerDayLine: (day: string | null, parts: string[]) => (day ? `${day}: ${parts.join("; ")}` : parts.join("; ")),
  answerShiftPart: (shift: string, entries: string[]) => `${shift}: ${entries.join(", ")}`,
  answerWithPost: (name: string, post: string) => `${name} (${post})`,
  /** One of `shifts_of`'s entries: "tower morning". */
  answerPostShift: (post: string, shift: string) => `${post} ${shift}`.trim(),
  answerShiftsOfTitle: (person: string) => `${person}'s shifts:`,
  answerNobodyOn: "Nobody is on a shift there.",
  answerNoShiftsAnyone: "No shifts there.",
  answerNobodyFree: "Nobody is free then.",
  answerUnknownQuery: "I can't answer that yet.",
  /** Contract version 1.5, `workload`. The scope the question named: "For Bar, Saturday (all shifts):". */
  workloadScope: (parts: string[]) => `For ${parts.join(", ")}:`,
  /** "6 shifts (24 h)", "no shifts". */
  workloadCount: (shifts: number, hours: string) => (shifts ? `${plural(shifts, "shift", "shifts")} (${hours})` : "no shifts"),
  /** "Tom and Lee, 2 shifts (8 h)". */
  workloadEntry: (names: string[], count: string) => `${listText(names)}, ${count}`,
  workloadMost: (entries: string[]) => `Most: ${entries.join("; ")}.`,
  workloadFewest: (entries: string[]) => `Fewest: ${entries.join("; ")}.`,
  workloadEven: (count: string) => `Everyone has the same: ${count}.`,
  /** "3 shifts" (an even split whose hours differ). */
  workloadShifts: (shifts: number) => plural(shifts, "shift", "shifts"),
  workloadAllTitle: "Shifts per person:",
  workloadLine: (name: string, count: string) => `${name}: ${count}`,
  workloadNobody: "Nobody is assigned yet.",

  // ------------------------------------------------------------ session notices
  // the first seven are the rules path's own texts (graph.ts NOTICE_TEXT), so both paths read alike
  applied: "Done.",
  cancelled: "Cancelled. Nothing was changed.",
  dropped: "Dropped the previous card.",
  stale: "The roster changed. Here is the updated card.",
  blocked: "Fix or remove the blocked row first.",
  stillWaiting: "The card above is still waiting.",
  answerQuestionFirst: "Answer the question above, or use the card's Yes or No.",
  staleGone: "The roster changed, so that card no longer applies. Nothing was changed.",
  applyFailed: "Something went wrong. Nothing was changed.",
  /** A card applied straight from a question button: its row texts (joined), or the plain "Done." with none. */
  appliedRows: (rows: string[]): string => (rows.length ? `Done: ${rows.join("; ")}` : "Done."),
  modelLoading: "The model is still loading. Try again in a moment.",
  notUnderstood: "I didn't understand that.",
  engineFailed: "Something went wrong reading that. Nothing was changed.",
  modelFailed: "The model could not be loaded. Nothing was changed",
  emptyRoster: "Add people, posts and shifts first.",
  cannotShowCard: "I can't show that change on this roster. Nothing was changed.",

  // ------------------------------------------------------------ panel
  modeRules: "Rules",
  modeModel: "Model",
  modeLabel: "Reading mode",
  downloading: (loadedMb: string, totalMb: string | null) => (totalMb ? `Downloading the model: ${loadedMb} of ${totalMb} MB` : `Downloading the model: ${loadedMb} MB`),
  /** An update: an older model file was already cached. Not the first-download wording. */
  updatingAssistant: (percent: number | null) => (percent === null ? "Updating the assistant…" : `Updating the assistant (${percent}%)`),
  assistantNeedsDownload: `Data saver is on. The assistant needs a ${modelDownloadSize} download.`,
  /** Asked before the first download. */
  consentTitle: (slow: SlowReason | null): string => (slow ? "Download the AI assistant anyway?" : "Download the AI assistant?"),
  consentText: (slow: SlowReason | null): string => {
    const download = `It's a one-time ${modelDownloadSize} download, and what you write stays on this device`;
    if (!slow) return download;
    const why = slow === "phone" ? "On phones the assistant runs without the graphics chip (GPU)" : "This browser can't use your graphics chip (GPU)";
    return `${why}, so each reply can take 15 seconds or more. ${download}`;
  },
  consentYes: "Yes, download",
  consentNo: "No, thanks",
  /** A phone or tablet with too little memory (ADR 0007). */
  unsupportedTitle: "The assistant isn't available on this device",
  unsupportedText: "It needs more memory than this device has. You can still build the roster by hand",
  /** The last page closed while it loaded the model. */
  crashedTitle: "The assistant is off",
  crashedText: "The page closed while the assistant was loading, probably because this device is short of memory. You can still build the roster by hand",
  starting: "Starting the model…",
  /** Loading card (phone drawer): title, sub-lines and the message box placeholder. */
  loadingCardPreparing: "Getting the model ready…",
  loadingCardDownloading: (percent: number | null, loadedMb: string) => (percent === null ? `Downloading the model… ${loadedMb} MB` : `Downloading the model… ${percent}%`),
  loadingCardDownloadNote: (loadedMb: string, totalMb: string | null) =>
    totalMb ? `${loadedMb} of ${totalMb} MB · one-time download, kept on this device` : `${loadedMb} MB · one-time download, kept on this device`,
  loadingCardStartingNote: "You can write in a moment",
  loadingPlaceholder: "The model is loading…",
  /** The line above the message box, and its explanation: the model is loaded, unloaded, or loading again. */
  stateReady: "Ready",
  stateReadyNote: "The model is loaded and ready",
  stateAsleep: "Idle",
  stateAsleepNote: "The model is unloaded while unused, to free about 2 GB of memory. Your next message wakes it",
  stateWaking: "Waking up…",
  readyGpu: "Local LLM model, ready to run",
  readyCpu: "Local LLM model, ready to run · CPU (slower)",
  loadingShort: (percent: number | null) => (percent === null ? "Loading model…" : `Downloading model… ${percent}%`),
  loadFailed: (message: string) => `The model could not be loaded: ${message}`,
  /** Model info lines of the AI icon's tooltip. */
  modelVersionLabel: "Model version:",
  modelSizeLabel: "Size:",
  modelRunsOnLabel: "Runs on:",
  modelVersionCustom: "custom",
  modelRunsOnGpu: "GPU",
  modelRunsOnCpu: (cores: number | null) => (cores ? `processor (${cores} cores)` : "processor"),
  modelStoredLocally: "Stored on this device; nothing is sent out",
  retry: "Retry",
  downloadAnyway: "Download anyway",
  reading: "Reading…",
  /** The reading line after a few seconds of waiting, with the whole seconds elapsed. */
  readingTimed: (seconds: number) => `Reading… ${seconds}s`,
  readingSlow: "Reading is slow on this device. You can keep waiting.",
  /** Marker on a card that was answered Yes / No. */
  cardApplied: "Applied",
  cardCancelled: "Cancelled",
};

export type Strings = typeof en;

// ================================================================== Hebrew

const HE_DAYS: Record<string, string> = {
  sunday: "ראשון",
  monday: "שני",
  tuesday: "שלישי",
  wednesday: "רביעי",
  thursday: "חמישי",
  friday: "שישי",
  saturday: "שבת",
};
/** The day-part words the app derives for shifts (harness default slots). */
const HE_SHIFT_WORDS: Record<string, string> = {
  morning: "בוקר",
  noon: "צהריים",
  afternoon: "אחר הצהריים",
  evening: "ערב",
  night: "לילה",
};
const startsHebrew = (s: string) => /^[֐-׿]/.test(s);
/** Names: commas only (no "ו" glued to a name). */
const heList = (items: string[]) => items.join(", ");
/** The app's own words: "ראשון, שלישי ורביעי"; "ו-" before a word not in Hebrew letters ("ו-22:00"). */
const heWordList = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${startsHebrew(items[items.length - 1]) ? "ו" : "ו-"}${items[items.length - 1]}`;
/** Minutes as "שעתיים", "3 שעות ו-30 דק׳", "45 דק׳". */
const heDuration = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  const hours = h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`;
  return h && m ? `${hours} ו-${m} דק׳` : h ? hours : `${m} דק׳`;
};
const hePosts = (posts: string[]) => `${posts.length === 1 ? "בעמדה" : "בעמדות"} ${heList(posts)}`;

export const he: Strings = {
  list: heList,
  wordList: heWordList,
  dayName: (day) => HE_DAYS[day.toLowerCase()] ?? day,
  shiftWord: (label) => HE_SHIFT_WORDS[label.toLowerCase()] ?? label,

  allShifts: "כל המשמרות",
  wholePeriod: "כל השבוע",
  wholeDay: "כל היום",
  dayRange: (first, last) => `${first} עד ${last}`,
  daysAllShifts: (days) => `${days} (כל המשמרות)`,
  oneDayShifts: (day, shifts) => `${day}, ${shifts}`,
  daysShifts: (days, shifts) => `${days}, ${shifts}`,
  whenParts: (parts) => parts.join("; "),

  rowAddPerson: (name) => `הוספת איש צוות: ${name}`,
  rowAddPost: (name) => `הוספת עמדה: ${name}`,
  rowRemovePerson: (name) => `הסרת איש צוות: ${name}`,
  rowRemovePost: (name) => `הסרת עמדה: ${name}`,
  rowRename: (before, after) => `שינוי שם: ${before} ← ${after}`,
  rowPut: (person, post, when) => `שיבוץ: ${person} ← ${post}, ${when}`,
  rowReplace: (person, before, post, when) => `החלפה בעמדה ${post}: ${person} במקום ${before}, ${when}`,
  rowTakeOff: (person, post, when) => `הסרה משיבוץ: ${person}, עמדה ${post}, ${when}`,
  rowClearCell: (post, when) => `ריקון עמדה: ${post}, ${when}`,
  rowCantWork: (person, when) => `אי־זמינות: ${person}, ${when}`,
  rowCantDo: (person, posts, when) => `אי־זמינות: ${person} ${hePosts(posts)}, ${when}`,
  rowStaysUnavailable: (person, posts, when) => `נשארת אי־זמינות: ${person} ${hePosts(posts)}, ${when}`,
  rowCanWork: (person, when) => `זמינות מחדש: ${person}, ${when}`,
  rowCanDo: (person, posts, when) => `זמינות מחדש: ${person} ${hePosts(posts)}, ${when}`,
  noteReplaces: (person, before, post, when) => `החלפה בעמדה ${post}: ${person} במקום ${before}, ${when}.`,

  noteRemovedShifts: (person, n) => (n === 1 ? `גם השיבוץ של ${person} יוסר.` : `גם ${n} השיבוצים של ${person} יוסרו.`),
  noteRemovedPostCells: (n) => (n === 1 ? "שיבוץ אחד בעמדה יוסר יחד עם העמדה." : `${n} שיבוצים בעמדה יוסרו יחד עם העמדה.`),
  noteAlsoOn: (person, posts, when) => `באותה משמרת יש גם שיבוץ של ${person} ${hePosts(posts)} (${when}).`,
  noteStillUnavailableDay: (day) => `עדיין אי־זמינות: ${day}.`,
  noteStillUnavailableShift: (shift) => `עדיין אי־זמינות: משמרות ${shift}.`,
  noteStillCantDo: (post) => `עדיין אי־זמינות בעמדה ${post}.`,
  noteSkipped: (when) => `דילוג: ${when}.`,
  noteStillHolds: (person, n) => `${n === 1 ? "השיבוץ" : `${n} השיבוצים`} של ${person} בזמן הזה ${n === 1 ? "לא מוסר" : "לא מוסרים"}.`,
  noteReadAs: (said, name) => `הבנתי ${quoted(said)} בתור ${name}.`,
  noteSimilarExists: (names) => `שם דומה כבר קיים בסגל: ${heList(names)}.`,
  noteAmbiguousRule: (person) => `אצל ${person} הכול היה חסום, אז לא ברור איזו הגבלה הכוונה להסיר. נפתחות מחדש רק השעות שצוינו.`,
  noteUnknown: () => "יש הערה נוספת שאינה מוצגת.",
  blockedUnavailable: (person, when) => `אי־זמינות של ${person} בזמן הזה (${when}).`,
  blockedUnqualified: (person, missing) => `אצל ${person} חסרה הסמכה: ${heList(missing)}.`,
  unknownQualification: "הסמכה לא מזוהה",
  blockedNotConfirmable: "אי אפשר לאשר את הכרטיס כמו שהוא.",

  duration: heDuration,
  hoursRange: (start, end) => `${start}–${end}`,
  shiftsPerDay: (n, length) => (n === 1 ? `משמרת אחת ביום, ${length}` : `${n} משמרות ביום, ${length} כל אחת`),
  rowSetHours: (before, after) => `שעות פעילות: ${before} ← ${after}`,
  rowSetShifts: (before, after) => `משמרות: ${before} ← ${after}`,
  rowFill: "שיבוץ אוטומטי של כל הסגל",
  rowClear: "ניקוי כל השיבוצים",
  noteShiftsBecome: (before, after) => `משמרות: ${before} ← ${after}.`,
  noteShiftsStay: (now) => `משמרות: ${now}.`,
  noteEveryDay: "אותו דבר בכל ימי השבוע.",
  noteOvernight: "היום נמשך אחרי חצות.",
  noteBreak: (before, after) => `הפסקה בין משמרות: ${before} ← ${after}.`,
  noteOneShift: "משמרת אחת ביום: אף אחד לא עובד פעמיים באותו יום.",
  notePerPerson: (n, week) => `בערך ${n === 1 ? "משמרת אחת" : `${n} משמרות`} לכל איש צוות ${week ? "בשבוע" : "ביום"}.`,
  noteNoShift: (n) => (n === 1 ? "איש צוות אחד יישאר בלי משמרת." : `${n} אנשי צוות יישארו בלי משמרת.`),
  noteClosest: "המספר המדויק לא אפשרי כאן, אז זה הכי קרוב.",
  workRest: (work, bound, rest) => `משמרות של ${bound === "exact" ? "" : bound === "max" ? "עד " : "לפחות "}${work} עם לפחות ${rest} מנוחה ביניהן`,
  noteClosestTo: (asked) => `${asked}: לא אפשרי כאן, אז זה הכי קרוב.`,
  settingWhyAsked: (asked, closest) => `${asked}: לא אפשרי בסגל הזה.${closest ? ` הכי קרוב: ${closest}.` : ""}`,
  noteLengthOverDay: (length, day) => `משמרות של ${length} לא נכנסות ביום של ${day}.`,
  noteLengthUneven: (length, day) => `משמרות של ${length} לא מחלקות יום של ${day} באופן שווה.`,
  noteCountUneven: (count, day) => `${count === 1 ? "משמרת אחת לא מחלקת" : `${count} משמרות לא מחלקות`} יום של ${day} באופן שווה.`,
  noteLengthTradeOff: (length) => `משמרות של ${length} היו משאירות רק ${length} מנוחה בין משמרות.`,
  noteNeedsStaff: (layout, more) => `${layout}: ${more === 1 ? "נדרש עוד איש צוות אחד" : `נדרשים עוד ${more} אנשי צוות`}.`,
  noteBreakShort: (asked, got) => `אי אפשר להבטיח לפחות ${asked} מנוחה בין משמרות: בין שתי משמרות של אותו איש צוות באותו יום עשויות להיות רק ${got}.`,
  noteMaxLengthUnmet: (max) => `גם משמרות של עד ${max} לא אפשריות כאן.`,
  noteMinLengthUnmet: (min) => `גם משמרות של לפחות ${min} לא אפשריות כאן.`,
  noteMaxEachUnmet: (n) => `גם עד ${n === 1 ? "משמרת אחת" : `${n} משמרות`} לאיש צוות לא אפשרי כאן.`,
  noteNearestLayout: "זה הכי קרוב שהסגל מאפשר.",
  settingNearestIsNow: (now) => `הסגל כבר בהגדרה הכי קרובה: ${now}.`,
  noteAssignmentsCleared: (n) => (n === 1 ? "השיבוץ הקיים יימחק." : `${n} השיבוצים הקיימים יימחקו.`),
  noteFillReplaces: "כל השיבוצים הקיימים יוחלפו.",
  noteFillReplacesCard: "כל השיבוצים ייבנו מחדש, גם אלה שבכרטיס הזה.",
  noteClearKeeps: "אנשי הצוות, העמדות והזמינות נשארים.",
  settingHours: "שינוי שעות הפעילות",
  settingShifts: "שינוי המשמרות",
  settingWhy: (reason, ctx) => {
    switch (reason) {
      case "same_hours":
        return "שעות הפעילות כבר כאלה.";
      case "no_hours":
        return "שעת הסיום תצא לפני שעת ההתחלה או בדיוק בה.";
      case "over_a_day":
        return "זה יותר מ-24 שעות.";
      case "starts_after_end":
        return "ההתחלה תצא אחרי הסיום.";
      case "quarter_hours":
        return "שעות הפעילות הולכות ברבעי שעה.";
      case "which_end":
        return "לא היה ברור איזה צד של היום להזיז.";
      case "needs_staff":
        return ctx.count > 0 ? `אין מספיק אנשי צוות לכיסוי השעות האלה: חסרים עוד ${ctx.count}.` : "אין מספיק אנשי צוות לכיסוי השעות האלה.";
      case "same_shifts":
        return "המשמרות כבר כאלה.";
      case "at_most":
        return "כבר יש כמה שיותר משמרות.";
      case "at_fewest":
        return "כבר יש כמה שפחות משמרות.";
      case "numbers":
        return ctx.closest ? `זה לא אפשרי בסגל הזה. הכי קרוב: ${ctx.closest}.` : "זה לא אפשרי בסגל הזה.";
      case "none":
        return "אין מספר משמרות שמתאים לשעות ולצוות האלה.";
      case "max_hours_each":
        return "עדיין אין תמיכה בהגבלת סך השעות לאיש צוות.";
      default:
        return "עדיין אין תמיכה בזה.";
    }
  },
  feelWord: (feel) => ({ looser: "יותר מרווח", tighter: "יותר צפוף", easier: "יותר קל", harder: "יותר קשה" })[feel] ?? feel,
  choiceMoreShifts: (what) => `יותר משמרות, קצרות יותר: ${what}`,
  choiceFewerShifts: (what) => `פחות משמרות, ארוכות יותר: ${what}`,
  fillFailed: (reason, ctx) => {
    const head = (() => {
      if (ctx.missing) {
        return "posts" in ctx.missing
          ? `אין מספיק אנשי צוות מוסמכים לעמדות: \u2068${ctx.missing.posts.join(", ")}\u2069. חסרים: ${ctx.missing.count}.`
          : `חסרים בעלי הסמכה ״\u2068${ctx.missing.qualification}\u2069״: ${ctx.missing.count}.`;
      }
      switch (reason) {
        case "needs_staff":
          return `אין מספיק אנשי צוות לכיסוי כל המשמרות: חסרים עוד ${ctx.count}.`;
        case "engine_unavailable":
          return "לא ניתן לטעון את מנוע השיבוץ. נסו שוב.";
        case "error":
          return "אירעה שגיאה בלתי צפויה במהלך האופטימיזציה. אנא נסה שוב.";
        default:
          return "אין מספיק אנשי צוות לכיסוי כל המשמרות. נסה להוסיף צוות, להפחית עמדות, או לעדכן זמינות.";
      }
    })();
    const slots = ctx.slots.length ? ` משבצות זמן בעייתיות: ${ctx.slots.join(", ")}.` : "";
    return `${head}${slots} דבר לא השתנה.`;
  },

  notDone: (what, why) => `לא בוצע: ${what}. ${why}`,
  notDoneSaid: (said, why) => `לא בוצע: ${quoted(said)}. ${why}`,
  actionText: (action, people, posts) => {
    const who = people || "איש צוות";
    switch (action) {
      case "assign":
        return posts ? `שיבוץ של ${who} בעמדה ${posts}` : `שיבוץ של ${who}`;
      case "unassign":
        return posts ? `הסרה משיבוץ של ${who} בעמדה ${posts}` : `הסרה משיבוץ של ${who}`;
      case "swap":
        return `החלפה בין ${who}`;
      case "replace":
        return `החלפה של ${who}`;
      case "add_person":
      case "ensure_person":
        return `הוספה של ${who}`;
      case "remove_person":
        return `הסרה של ${who}`;
      case "add_post":
        return posts ? `הוספת העמדה ${posts}` : "הוספת העמדה";
      case "remove_post":
        return posts ? `הסרת העמדה ${posts}` : "הסרת העמדה";
      case "rename":
        return people || posts ? `שינוי השם של ${people || posts}` : "שינוי השם";
      case "cant_work":
        return `סימון אי־זמינות של ${who}`;
      case "only_work":
        return `הגבלת זמני העבודה של ${who}`;
      case "cant_do":
        return posts ? `סימון אי־זמינות של ${who} בעמדה ${posts}` : `הגבלת עמדה של ${who}`;
      case "only_do":
        return posts ? `הגבלה של ${who} לעמדה ${posts}` : `הגבלת עמדה של ${who}`;
      case "lift_rule":
        return `הסרת הגבלה של ${who}`;
      case "query":
        return "השאלה";
      default:
        return "חלק מההודעה";
    }
  },
  everyone: "כולם",
  everyPost: "כל העמדות",

  why: (why, ctx) => {
    switch (why) {
      case "not_on_roster":
        return ctx.unknown.length ? `${heList(ctx.unknown)}: לא בסגל.` : "השם הזה לא בסגל.";
      case "already_on_roster":
        return "השם הזה כבר בסגל.";
      case "nothing_to_do":
        return "אין מה לשנות.";
      case "no_days":
        return "לסגל הזה אין ימים. אפשר להשמיט את היום, או לעבור לתצוגה השבועית.";
      case "no_such_shift":
        return `אין משמרת כזאת. המשמרות הן: ${ctx.shifts}.`;
      case "no_feasible_pairing":
        return "אין חלוקה לעמדות שמתאימה: יש אי־זמינות, או שתיווצר כפילות באותה משמרת.";
      case "two_in_one_shift":
        return `בכל עמדה יש מקום לאחד בלבד בכל משמרת, וכאן יוצאים שניים באותה משמרת${ctx.cells ? ` (${ctx.cells})` : ""}. השיבוץ הקיים נשאר.`;
      case "scoped_post_rule":
        return "עדיין אין תמיכה בהגבלה לעמדה אחת בימים או במשמרות מסוימים.";
      case "custom_shift":
        return "עדיין אין תמיכה במשמרות עם שם ושעות משלהן.";
      case "outside_period":
        return "זה מחוץ לתקופה של הסגל הזה.";
      case "move":
        return "עדיין אין תמיכה בהעברת כל המשמרות מאחד לאחר. אפשר להשתמש בהחלפה.";
      case "condition":
        return 'עדיין אין תמיכה בבקשות עם תנאי ("רק אם ...").';
      case "other":
        return "עדיין אין תמיכה בזה.";
      case "scoped_setting":
        return "שעות ומשמרות נקבעות לכל הסגל יחד. עדיין אין תמיכה בהגדרה לאיש צוות אחד, לעמדה, ליום או לחלק מהיום.";
      default:
        return ctx.said ? `לא הצלחתי לבצע את ${quoted(ctx.said)}.` : "לא הצלחתי לבצע את זה.";
    }
  },

  refusal: (reason, ctx) => {
    switch (reason) {
      case "invalid_forms":
        return "לא הבנתי את זה.";
      case "nothing_to_do":
        return "אין מה לשנות: הסגל כבר נראה כך.";
      default:
        return he.why(reason, { unknown: ctx.said ? [capital(ctx.said)] : [], said: ctx.said, shifts: ctx.shifts, cells: "" });
    }
  },

  question: (reason, ctx) => {
    const said = ctx.said;
    const type = ctx.freeText ? " אפשר לכתוב את התשובה." : "";
    switch (reason) {
      case "person_or_post":
        return `${quoted(said)}: איש צוות או עמדה?`;
      case "remove_scope":
        return `להסיר את ${said} מהסגל, או רק מהשיבוצים?`;
      case "pairing":
        return ctx.freeText ? 'מי לאיזו עמדה? אפשר לכתוב, למשל "נועה בשער, דן במגדל".' : "מי לאיזו עמדה?";
      case "no_referent":
        return `למי או למה הכוונה: ${quoted(said)}?${type}`;
      case "contradiction":
        return `בהודעה יש שני דברים סותרים. למה הכוונה?${type}`;
      case "time_unplaceable":
        return `לא הצלחתי למקם את השעה. באיזה יום ובאיזו משמרת?${type}`;
      case "which_action":
        return `איזה חלק בכרטיס לשנות?${type}`;
      case "which_person":
        return ctx.freeText ? `למי הכוונה: ${quoted(said)}? אפשר לכתוב את השם המלא.` : `למי הכוונה: ${quoted(said)}?`;
      case "which_post":
        return ctx.freeText ? `לאיזו עמדה הכוונה: ${quoted(said)}? אפשר לכתוב את שם העמדה.` : `לאיזו עמדה הכוונה: ${quoted(said)}?`;
      case "offer_add":
        return `${capital(said)} לא בסגל. להוסיף את ${capital(said)} לסגל?`;
      case "create_or_reuse":
        return ctx.freeText
          ? `${quoted(said)}: איש צוות חדש, או שם שכבר בסגל? אפשר לכתוב שם מהסגל, או שם חדש.`
          : `${quoted(said)}: איש צוות חדש, או שם שכבר בסגל? אפשר גם לכתוב שם מהסגל.`;
      case "which_day_and_shift":
        return `באיזה יום ובאיזו משמרת?${type}`;
      case "no_shift_matches":
        return `אין משמרת שמתאימה לשעה הזאת. המשמרות הן: ${ctx.shifts}.${type}`;
      case "day_outside_period":
        return `היום הזה מחוץ לתקופה של הסגל. לאיזה יום הכוונה?${type}`;
      case "which_end":
        return "איזה צד של היום לשנות: ההתחלה או הסוף?";
      case "feel_direction":
        return `${quoted(said)} יכול להיות בשני הכיוונים. למה הכוונה?`;
      default:
        return `צריך עוד פרטים על ${quoted(said)}.${type}`;
    }
  },
  choiceCreate: (name) => `הוספת ${name}`,
  choiceKey: (key) => ({ person: "איש צוות", post: "עמדה", from_roster: "מהסגל", from_shifts: "רק מהשיבוצים", start: "ההתחלה", end: "הסוף" })[key] ?? "אפשרות אחרת",
  choicePair: (pairs) => pairs.map((p) => `${p.person} ← ${p.post}`).join(", "),
  choiceSlot: (when) => when,

  answerPrefixCard: "אם הכרטיס יאושר:",
  answerPrefixCardBlocked: "עם השינויים שבכרטיס (אי אפשר לאשר אותו כמו שהוא):",
  answerPrefixRoster: "לפי הסגל כרגע:",
  answerDayLine: (day, parts) => (day ? `${day}: ${parts.join("; ")}` : parts.join("; ")),
  answerShiftPart: (shift, entries) => `${shift}: ${entries.join(", ")}`,
  answerWithPost: (name, post) => `${name} (${post})`,
  answerPostShift: (post, shift) => (post ? `${post}, ${shift}` : shift),
  answerShiftsOfTitle: (person) => `השיבוצים של ${person}:`,
  answerNobodyOn: "אין שיבוצים שם.",
  answerNoShiftsAnyone: "אין שיבוצים שם.",
  answerNobodyFree: "אין זמינות בזמן הזה.",
  answerUnknownQuery: "עדיין אין לי תשובה לזה.",
  workloadScope: (parts) => `לגבי ${parts.join(", ")}:`,
  workloadCount: (shifts, hours) => (shifts ? `${shifts === 1 ? "משמרת אחת" : `${shifts} משמרות`} (${hours})` : "בלי משמרות"),
  workloadEntry: (names, count) => `${heList(names)}: ${count}`,
  workloadMost: (entries) => `הכי הרבה: ${entries.join("; ")}.`,
  workloadFewest: (entries) => `הכי מעט: ${entries.join("; ")}.`,
  workloadEven: (count) => `לכולם אותו דבר: ${count}.`,
  workloadShifts: (shifts) => (shifts === 1 ? "משמרת אחת" : `${shifts} משמרות`),
  workloadAllTitle: "משמרות לכל איש צוות:",
  workloadLine: (name, count) => `${name}: ${count}`,
  workloadNobody: "עדיין אין שיבוצים.",

  applied: "בוצע.",
  cancelled: "בוטל. דבר לא השתנה.",
  dropped: "הכרטיס הקודם בוטל.",
  stale: "הסגל השתנה. הנה הכרטיס המעודכן.",
  blocked: "קודם צריך לתקן או להסיר את השורה החסומה.",
  stillWaiting: "הכרטיס למעלה עדיין ממתין.",
  answerQuestionFirst: "אפשר לענות על השאלה למעלה, או ללחוץ כן או לא בכרטיס.",
  staleGone: "הסגל השתנה, אז הכרטיס כבר לא רלוונטי. דבר לא השתנה.",
  applyFailed: "משהו השתבש. דבר לא השתנה.",
  appliedRows: (rows) => (rows.length ? `בוצע: ${rows.join("; ")}` : "בוצע."),
  modelLoading: "המודל עדיין נטען. אפשר לנסות שוב עוד רגע.",
  notUnderstood: "לא הבנתי את זה.",
  engineFailed: "משהו השתבש בקריאת ההודעה. דבר לא השתנה.",
  modelFailed: "טעינת המודל נכשלה. דבר לא השתנה",
  emptyRoster: "קודם צריך להוסיף אנשי צוות, עמדות ומשמרות.",
  cannotShowCard: "אי אפשר להציג את השינוי הזה בסגל הזה. דבר לא השתנה.",

  modeRules: "כללים",
  modeModel: "מודל",
  modeLabel: "אופן קריאת הפקודות",
  downloading: (loadedMb, totalMb) => (totalMb ? `הורדת המודל: ${loadedMb} מתוך ${totalMb} מגה-בייט` : `הורדת המודל: ${loadedMb} מגה-בייט`),
  updatingAssistant: (percent) => (percent === null ? "מעדכן את העוזר…" : `מעדכן את העוזר (${percent}%)`),
  assistantNeedsDownload: `חיסכון בנתונים פועל. העוזר צריך הורדה של ${modelDownloadSize}.`,
  consentTitle: (slow) => (slow ? "להוריד את עוזר ה-AI בכל זאת?" : "להוריד את עוזר ה-AI?"),
  consentText: (slow) => {
    const download = `זו הורדה חד-פעמית של ${modelDownloadSize}, ומה שכותבים נשאר במכשיר`;
    if (!slow) return download;
    const why = slow === "phone" ? "בטלפון העוזר פועל בלי המעבד הגרפי (GPU)" : "הדפדפן הזה לא יכול להשתמש במעבד הגרפי (GPU)";
    return `${why}, ולכן כל תשובה יכולה לקחת 15 שניות או יותר. ${download}`;
  },
  consentYes: "כן, להוריד",
  consentNo: "לא, תודה",
  unsupportedTitle: "העוזר לא זמין במכשיר הזה",
  unsupportedText: "הוא צריך יותר זיכרון ממה שיש במכשיר. אפשר לבנות את הסידור ידנית",
  crashedTitle: "העוזר כבוי",
  crashedText: "הדף נסגר בזמן שהעוזר נטען, כנראה כי אין מספיק זיכרון במכשיר. אפשר להמשיך לבנות את הסידור ידנית",
  starting: "המודל בטעינה…",
  loadingCardPreparing: "מכין את המודל…",
  loadingCardDownloading: (percent, loadedMb) => (percent === null ? `מוריד את המודל… ${loadedMb} מגה-בייט` : `מוריד את המודל… ${percent}%`),
  loadingCardDownloadNote: (loadedMb, totalMb) =>
    totalMb ? `${loadedMb} מתוך ${totalMb} מגה-בייט · הורדה חד-פעמית, נשמרת במכשיר` : `${loadedMb} מגה-בייט · הורדה חד-פעמית, נשמרת במכשיר`,
  loadingCardStartingNote: "עוד רגע אפשר לכתוב",
  loadingPlaceholder: "המודל נטען…",
  stateReady: "מוכן",
  stateReadyNote: "המודל טעון ומוכן",
  stateAsleep: "במצב שינה",
  stateAsleepNote: "כשלא משתמשים במודל הוא יורד מהזיכרון ומפנה בערך 2 GB. ההודעה הבאה תעיר אותו",
  stateWaking: "מתעורר…",
  readyGpu: "מודל LLM מקומי מוכן להפעלה",
  readyCpu: "מודל LLM מקומי מוכן להפעלה · מעבד רגיל (איטי יותר)",
  loadingShort: (percent) => (percent === null ? "המודל נטען…" : `מוריד את המודל… ${percent}%`),
  loadFailed: (message) => `טעינת המודל נכשלה: ${message}`,
  modelVersionLabel: "גרסת מודל:",
  modelSizeLabel: "גודל:",
  modelRunsOnLabel: "רץ על:",
  modelVersionCustom: "מותאם",
  modelRunsOnGpu: "מעבד גרפי",
  modelRunsOnCpu: (cores) => (cores ? `מעבד (${cores} ליבות)` : "מעבד"),
  modelStoredLocally: "שמור במכשיר, לא נשלח החוצה",
  retry: "לנסות שוב",
  downloadAnyway: "להוריד בכל זאת",
  reading: "בקריאה…",
  readingTimed: (seconds) => `בקריאה… ${seconds} שנ׳`,
  readingSlow: "במכשיר הזה הקריאה איטית. אפשר להמשיך לחכות.",
  cardApplied: "בוצע",
  cardCancelled: "בוטל",
};

export const stringsFor = (language: Language | undefined): Strings => (language === "he" ? he : en);

/** The app's i18n language ("he", "he-IL", "en-US") as a text set key. */
export const languageOf = (i18nLanguage: string | undefined): Language => (i18nLanguage?.toLowerCase().startsWith("he") ? "he" : "en");

/** The English set (the default). */
export const S: Strings = en;


/** What the panel's title row shows for the model's state: an icon kind, its tooltip, and a short visible text while loading. */
export type EngineStatusDisplay = {
  icon: "ready" | "loading" | "error";
  tooltip: string;
  /** visible only while loading; null otherwise */
  short: string | null;
};

const toMb = (bytes: number) => Math.round(bytes / (1024 * 1024)).toLocaleString("en-US");

export function engineStatusDisplay(status: EngineStatus, backend: string | undefined, T: Strings): EngineStatusDisplay {
  switch (status.phase) {
    case "ready":
      return { icon: "ready", tooltip: backend === "webgpu" ? T.readyGpu : T.readyCpu, short: null };
    case "downloading": {
      const { loadedBytes, totalBytes } = status;
      const percent = totalBytes ? Math.floor((100 * loadedBytes) / totalBytes) : null;
      if (status.updating) {
        const text = T.updatingAssistant(percent);
        return { icon: "loading", tooltip: text, short: text };
      }
      return {
        icon: "loading",
        tooltip: T.downloading(toMb(loadedBytes), totalBytes ? toMb(totalBytes) : null),
        short: T.loadingShort(percent),
      };
    }
    case "starting":
    case "idle":
      return { icon: "loading", tooltip: T.starting, short: T.starting };
    case "asleep":
      return { icon: "ready", tooltip: T.stateAsleepNote, short: null };
    case "needsDownload":
      return { icon: "error", tooltip: T.assistantNeedsDownload, short: null };
    case "needsConsent":
      return { icon: "ready", tooltip: T.consentTitle(status.slow), short: null };
    case "unsupported":
      return { icon: "error", tooltip: T.unsupportedTitle, short: null };
    case "crashed":
      return { icon: "error", tooltip: T.crashedTitle, short: null };
    case "error":
      return { icon: "error", tooltip: T.loadFailed(status.message), short: null };
  }
}
