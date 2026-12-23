/**
 * A planner response as what the panel shows: a confirm card (rows of StoreChange, grouped the way a
 * commander reads them), a question with buttons, a read-only answer, or notices. Pure apart from
 * `newId` (card, row and question ids, and the ids of people and posts the card creates).
 *
 * The planner lists cells, not forms, so rows are grouped from the changes themselves: cell writes
 * by (new holder, post, holder before, why blocked), availability by (person, open / close, which posts
 * at that hour), and each group's hours compressed into day ranges and "all shifts".
 */
import type { ShiftState } from "../../stores/shiftStore";
import { computeLevels, staffShortfall } from "../../service/shiftLevels";
import { missingQualifications } from "../missingQualifications";
import { fingerprint } from "../storeView";
import type { Card, CardRow, ChatReply, NoticeCode, Question, StoreChange } from "../types";
import type {
  AnswerBlock,
  Change,
  Fixture,
  FixtureCell,
  FixtureSlot,
  KnownNote,
  NotDone,
  Note,
  PlannerResponse,
  QuestionChoice,
  SetHoursChange,
  SetShiftsChange,
  WorkloadAnswer,
  WorkloadRow,
} from "./contractTypes";
import type { FixtureMaps } from "./fixtureFromStore";
import {
  allowedLevels,
  countForHours,
  hasSupportedGoal,
  layoutOf,
  minutesOf,
  resolveHours,
  resolveShifts,
  spanOf,
  summaryOf,
  unsupportedNumbers,
  type Layout,
  type ShiftsShortfall,
} from "./rosterSettings";
import { stringsFor, type Language, type Strings } from "./strings";

export interface ReplyContext {
  /** The state the fixture was built from (the card's fingerprint, and cells a removal clears). */
  state: ShiftState;
  fixture: Fixture;
  maps: FixtureMaps;
  newId(): string;
  /** The command the response answers (kept on the card). */
  sourceText: string;
  /** The language of every text shown; English when absent. */
  language?: Language;
}

export interface ModelReply {
  /** In display order. */
  replies: ChatReply[];
  /** The card the replies show, when it can wait for Yes / No (confirmable or not). */
  card?: Card;
  question?: Question;
  /** The planner's choices, one per question option. */
  choices?: QuestionChoice[];
  /**
   * In place of `choices`: words a button adds to the sentence that raised the question, one per
   * option ("<sentence>, <word>" is read again by the model).
   */
  joins?: string[];
  /** The question's reason when the app (not the planner) asks it: `feel_direction`. */
  reason?: string;
}

/** At most this many slots in the whole roster: `which_day_and_shift` offers each as a button. */
export const MAX_SLOT_BUTTONS = 4;

/** A change the app's card and apply machinery cannot express on this roster. */
export class UnrepresentableChangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnrepresentableChangeError";
    Object.setPrototypeOf(this, UnrepresentableChangeError.prototype);
  }
}

// ------------------------------------------------------------------ labels

export interface Labels {
  /** The text set of the reply's language. */
  s: Strings;
  person(id: string): string;
  post(id: string): string;
  /** "Sunday", or null on a 24-hour roster. */
  day(day: string | null): string | null;
  /** The app's word for the shift ("morning"), or its start time. */
  shift(start: string): string;
  /** "Monday morning", "morning". */
  slot(day: string | null, shift: string): string;
  /** Compressed text for a set of `{day, shift}`: "Sunday to Thursday, morning". */
  when(slots: FixtureSlot[]): string;
  /** The roster's shifts, for "the shifts are ...". */
  shiftList(): string;
}

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const fromKey = (key: string) => (key.startsWith("new:") ? key.slice(4) : null);

export function labelsFor(fixture: Fixture, maps: FixtureMaps, created: Map<string, string> = new Map(), language?: Language): Labels {
  const s = stringsFor(language);
  const people = new Map(fixture.people.map((p) => [p.id, p.name]));
  const posts = new Map(fixture.posts.map((p) => [p.id, p.name]));
  const shiftLabel = new Map(fixture.shifts.map((sh) => [sh.start, sh.label ? s.shiftWord(sh.label) : sh.start]));
  const name = (map: Map<string, string>, id: string) => map.get(id) ?? created.get(id) ?? fromKey(id) ?? id;

  const labels: Labels = {
    s,
    person: (id) => name(people, id),
    post: (id) => name(posts, id),
    day: (day) => (day ? s.dayName(day) : null),
    shift: (start) => shiftLabel.get(start) ?? start,
    slot: (day, shift) => (day ? s.oneDayShifts(labels.day(day)!, labels.shift(shift)) : labels.shift(shift)),
    when: (slots) => whenText(slots, maps, labels),
    shiftList: () => s.wordList(fixture.shifts.map((sh) => (sh.label ? s.shiftWord(sh.label) : sh.start))),
  };
  return labels;
}

function whenText(slots: FixtureSlot[], maps: FixtureMaps, labels: Labels): string {
  const S = labels.s;
  const shiftIdx = (s: string) => {
    const i = maps.shifts.indexOf(s);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const shiftsText = (starts: string[]) =>
    starts.length === maps.shifts.length && maps.shifts.every((s) => starts.includes(s))
      ? null
      : S.wordList([...starts].sort((a, b) => shiftIdx(a) - shiftIdx(b)).map(labels.shift));
  const byDay = new Map<string | null, Set<string>>();
  for (const s of slots) {
    const day = s.day?.toLowerCase() ?? null;
    if (!byDay.has(day)) byDay.set(day, new Set());
    byDay.get(day)!.add(s.shift);
  }
  if (byDay.size === 0) return "";
  // a 24-hour roster: shifts only
  if (byDay.size === 1 && byDay.has(null)) {
    const shifts = shiftsText([...byDay.get(null)!]);
    return shifts ?? S.wholeDay;
  }
  const dayIdx = (d: string | null) => {
    const i = maps.days.indexOf(d);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  // days with the same set of shifts form one part
  const groups = new Map<string, (string | null)[]>();
  const days = [...byDay.keys()].sort((a, b) => dayIdx(a) - dayIdx(b));
  for (const d of days) {
    const sig = [...byDay.get(d)!].sort().join(",");
    if (!groups.has(sig)) groups.set(sig, []);
    groups.get(sig)!.push(d);
  }
  const parts = [...groups.values()].map((group) => {
    const shifts = shiftsText([...byDay.get(group[0])!]);
    if (!shifts && group.length === maps.days.length && maps.days.length > 1) return S.wholePeriod;
    const daysText = compressDays(group, dayIdx, labels);
    if (!shifts) return S.daysAllShifts(daysText);
    return group.length === 1 ? S.oneDayShifts(daysText, shifts) : S.daysShifts(daysText, shifts);
  });
  return S.whenParts(parts);
}

/** Consecutive roster days of three or more read as a range: "Sunday to Tuesday and Friday". */
function compressDays(days: (string | null)[], dayIdx: (d: string | null) => number, labels: Labels): string {
  const S = labels.s;
  const runs: (string | null)[][] = [];
  for (const d of days) {
    const last = runs[runs.length - 1];
    if (last && dayIdx(d) === dayIdx(last[last.length - 1]) + 1) last.push(d);
    else runs.push([d]);
  }
  const name = (d: string | null) => labels.day(d) ?? "";
  const parts = runs.flatMap((run) => (run.length >= 3 ? [S.dayRange(name(run[0]), name(run[run.length - 1]))] : run.map(name)));
  return S.wordList(parts);
}

// ------------------------------------------------------------------ entry point

export function replyFromResponse(response: PlannerResponse, ctx: ReplyContext): ModelReply {
  const { fixture, maps } = ctx;
  const S = stringsFor(ctx.language);
  if (!maps.usable && needsFullRoster(response)) return { replies: [notice("empty_roster", S.emptyRoster)] };
  switch (response.kind) {
    case "card":
      return cardReply(response, ctx);
    case "answer": {
      const labels = labelsFor(fixture, maps, undefined, ctx.language);
      return { replies: [...notDoneReplies(response.not_done, labels, fixture), ...answerReplies(response.answers, labels, maps, null)] };
    }
    case "question":
      return questionReply(response, ctx);
    case "refusal": {
      const labels = labelsFor(fixture, maps, undefined, ctx.language);
      return { replies: [notice(noticeCode(response.reason), S.refusal(response.reason, { said: response.said, shifts: labels.shiftList() }))] };
    }
  }
}

const notice = (code: NoticeCode, text: string): ChatReply => ({ type: "notice", code, text });

const SETUP_OPS = new Set(["add_person", "add_post", "rename_person", "rename_post"]);
/** Questions that only an assignment (a write needing hours, people and posts) raises. */
const FULL_ROSTER_QUESTIONS = new Set(["offer_add", "pairing", "which_day_and_shift", "no_shift_matches", "day_outside_period", "time_unplaceable"]);

/** On a roster without hours, people or posts: anything but adding a person or a post (as the rules path). */
function needsFullRoster(response: PlannerResponse): boolean {
  if (response.kind === "card") return response.changes.some((c) => !SETUP_OPS.has(c.op));
  if (response.kind === "question") return FULL_ROSTER_QUESTIONS.has(response.reason);
  return false;
}

const NOT_SUPPORTED_KEYS = new Set(["custom_shift", "scoped_post_rule", "outside_period", "move", "condition", "other", "scoped_setting"]);

function noticeCode(reason: string): NoticeCode {
  if (reason === "invalid_forms") return "not_understood";
  if (reason === "not_on_roster" || reason === "no_days" || reason === "no_such_shift") return reason;
  if (NOT_SUPPORTED_KEYS.has(reason)) return "unsupported";
  return "info";
}

// ------------------------------------------------------------------ not done

function targetNames(ids: string[] | "all" | undefined, all: string, lookup: (id: string) => string, list: (items: string[]) => string): string {
  if (ids === "all") return all;
  return list((ids ?? []).map(lookup));
}

export function notDoneText(line: NotDone, labels: Labels, fixture: Fixture): string {
  const S = labels.s;
  const known = new Set([...fixture.people.map((p) => p.id), ...fixture.posts.map((p) => p.id)]);
  const people = line.target.people;
  const posts = line.target.posts;
  const unknown = [...(Array.isArray(people) ? people : []), ...(Array.isArray(posts) ? posts : [])]
    .filter((x) => !known.has(x) && !x.startsWith("new:"))
    .map(capital);
  const cells = line.cells?.length
    ? S.list(
        groupCells(line.cells, (c) => c.post).map(([post, cs]) => `${labels.post(post)}, ${labels.when(cs)}`),
      )
    : "";
  const why = S.why(line.why, { unknown, said: line.said, shifts: labels.shiftList(), cells });
  if (line.action === "not_supported") return line.said ? S.notDoneSaid(line.said, why) : S.notDone(S.actionText("not_supported", "", ""), why);
  const what = S.actionText(
    line.action,
    targetNames(people, S.everyone, (id) => (known.has(id) || id.startsWith("new:") ? labels.person(id) : capital(id)), S.list),
    targetNames(posts, S.everyPost, (id) => (known.has(id) || id.startsWith("new:") ? labels.post(id) : capital(id)), S.list),
  );
  return S.notDone(what, why);
}

function notDoneReplies(lines: NotDone[], labels: Labels, fixture: Fixture): ChatReply[] {
  return lines.map((line) => notice(noticeCode(line.why), notDoneText(line, labels, fixture)));
}

function groupCells<T extends FixtureSlot>(cells: T[], by: (c: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>();
  for (const c of cells) out.set(by(c), [...(out.get(by(c)) ?? []), c]);
  return [...out.entries()];
}

// ------------------------------------------------------------------ answers

/** `withCard`: the answer comes with a card (`true` confirmable); null when alone. */
export function answerText(block: AnswerBlock, labels: Labels, maps: FixtureMaps, withCard: boolean | null): string {
  const S = labels.s;
  const dayIdx = (d: string | null) => maps.days.indexOf(d?.toLowerCase() ?? null);
  const shiftIdx = (s: string) => maps.shifts.indexOf(s);
  const rows = [...block.rows].sort((a, b) => dayIdx(a.day) - dayIdx(b.day) || shiftIdx(a.shift) - shiftIdx(b.shift));
  const prefix = withCard === null ? [] : [block.on !== "card" ? S.answerPrefixRoster : withCard ? S.answerPrefixCard : S.answerPrefixCardBlocked];
  if (block.query === "workload") return [...prefix, ...workloadLines(block as unknown as WorkloadAnswer, labels)].join("\n");

  /** One line per day: "Monday: morning: Noa (Gate); night: Eve". */
  const byDay = (entry: (r: (typeof rows)[number]) => string) => {
    const lines: string[] = [];
    for (const [day, dayRows] of groupBy(rows, (r) => r.day?.toLowerCase() ?? null)) {
      const parts = groupBy(dayRows, (r) => r.shift).map(([shift, rs]) => S.answerShiftPart(labels.shift(shift), rs.map(entry)));
      lines.push(S.answerDayLine(labels.day(day), parts));
    }
    return lines;
  };

  let body: string[];
  switch (block.query) {
    case "who_is_on":
      body = rows.length ? byDay((r) => (r.person ? S.answerWithPost(labels.person(r.person), r.post ? labels.post(r.post) : "") : "")) : [S.answerNobodyOn];
      break;
    case "shifts_of": {
      const people = [...new Set(rows.map((r) => r.person).filter((p): p is string => !!p))];
      if (!rows.length) {
        body = [S.answerNoShiftsAnyone];
        break;
      }
      body = people.flatMap((person) => {
        const mine = rows.filter((r) => r.person === person);
        const lines: string[] = [];
        for (const [day, dayRows] of groupBy(mine, (r) => r.day?.toLowerCase() ?? null)) {
          const parts = dayRows.map((r) => S.answerPostShift(r.post ? labels.post(r.post) : "", labels.shift(r.shift)));
          lines.push(S.answerDayLine(labels.day(day), parts));
        }
        return people.length > 1 ? [S.answerShiftsOfTitle(labels.person(person)), ...lines] : lines;
      });
      break;
    }
    case "who_is_free":
      body = rows.length ? byDay((r) => (r.person ? (r.post ? S.answerWithPost(labels.person(r.person), labels.post(r.post)) : labels.person(r.person)) : "")) : [S.answerNobodyFree];
      break;
    default:
      body = [S.answerUnknownQuery];
  }
  return [...prefix, ...body].join("\n");
}

/**
 * Contract version 1.5, `workload`: "Most: Dana, 6 shifts (24 h). Fewest: Tom and Lee, 2 shifts (8 h)."; `all` one
 * line per person, most first (the planner's order); the scope the question named on a line before.
 */
function workloadLines(block: WorkloadAnswer, labels: Labels): string[] {
  const S = labels.s;
  const scope = [
    ...(block.posts?.length ? [S.list(block.posts.map(labels.post))] : []),
    ...(block.slots?.length ? [labels.when(block.slots)] : []),
  ];
  const head = scope.length ? [S.workloadScope(scope)] : [];
  if (!block.rows.length) return [...head, S.workloadNobody];
  const count = (r: WorkloadRow) => S.workloadCount(r.shifts, S.duration(Math.round(r.hours * 60)));
  /** People with the same shifts and hours share one entry: "Tom and Lee, 2 shifts (8 h)". */
  const entries = (rows: WorkloadRow[]) =>
    groupBy(rows, (r) => `${r.shifts}|${r.hours}`).map(([, rs]) => S.workloadEntry(rs.map((r) => labels.person(r.person)), count(rs[0])));
  switch (block.rank) {
    case "all":
      return [...head, S.workloadAllTitle, ...block.rows.map((r) => S.workloadLine(labels.person(r.person), count(r)))];
    case "most":
      return [...head, S.workloadMost(entries(block.rows))];
    case "fewest":
      return [...head, S.workloadFewest(entries(block.rows))];
    default: {
      const most = block.rows.filter((r) => r.end !== "fewest");
      const fewest = block.rows.filter((r) => r.end === "fewest");
      if (most.length && fewest.length && most[0].shifts === fewest[0].shifts) {
        // everyone has the same number of shifts: both ends list everyone
        const sameHours = block.rows.every((r) => r.hours === block.rows[0].hours);
        return [...head, S.workloadEven(sameHours ? count(most[0]) : S.workloadShifts(most[0].shifts))];
      }
      return [...head, [S.workloadMost(entries(most)), ...(fewest.length ? [S.workloadFewest(entries(fewest))] : [])].join(" ")];
    }
  }
}

function groupBy<T, K>(items: T[], key: (t: T) => K): [K, T[]][] {
  const out = new Map<K, T[]>();
  for (const it of items) out.set(key(it), [...(out.get(key(it)) ?? []), it]);
  return [...out.entries()];
}

function answerReplies(blocks: AnswerBlock[], labels: Labels, maps: FixtureMaps, withCard: boolean | null): ChatReply[] {
  return blocks.map((b) => ({ type: "answer", text: answerText(b, labels, maps, withCard) }));
}

// ------------------------------------------------------------------ questions

function questionReply(response: Extract<PlannerResponse, { kind: "question" }>, ctx: ReplyContext): ModelReply {
  const labels = labelsFor(ctx.fixture, ctx.maps, undefined, ctx.language);
  const S = labels.s;
  const freeText = response.answer_mode === "free_text" || response.choices.length === 0;
  const choices = freeText ? [] : response.choices;
  const said = response.said ?? "";
  // a typed day and shift on a small roster: one button per slot instead
  const slots = ctx.maps.days.length * ctx.fixture.shifts.length;
  if (freeText && response.reason === "which_day_and_shift" && slots > 0 && slots <= MAX_SLOT_BUTTONS) {
    // the button shows the shift as the app does, in the reply's language, and adds those words to the sentence
    const joins = ctx.maps.days.flatMap((day) => ctx.fixture.shifts.map((sh) => labels.slot(day, sh.start)));
    const question: Question = {
      id: ctx.newId(),
      text: S.question(response.reason, { said, freeText: false, shifts: labels.shiftList() }),
      options: joins.map((label) => ({ label, command: label })),
    };
    return { replies: [{ type: "question", question }], question, joins };
  }
  const options = choices.map((c) => {
    const label = choiceLabel(c, labels, ctx.fixture);
    return { label, command: label };
  });
  const question: Question = {
    id: ctx.newId(),
    text: S.question(response.reason, { said, freeText, shifts: labels.shiftList() }),
    options,
    // "Add Ami?": a bare typed yes picks the one create choice
    ...(response.reason === "offer_add" && choices.length === 1 && "create" in choices[0] ? { yes: 0 } : {}),
  };
  return { replies: [{ type: "question", question }], question, choices };
}

export function choiceLabel(c: QuestionChoice, labels: Labels, fixture: Fixture): string {
  const S = labels.s;
  if ("use" in c) return fixture.posts.some((p) => p.id === c.use) && !fixture.people.some((p) => p.id === c.use) ? labels.post(c.use) : labels.person(c.use);
  if ("create" in c) return S.choiceCreate(c.create);
  if ("key" in c) return S.choiceKey(c.key);
  if ("pair" in c) return S.choicePair(c.pair.map((p) => ({ person: labels.person(p.person), post: labels.post(p.post) })));
  const slotLabel = labels.slot(c.slot.day, c.slot.shift);
  return S.choiceSlot(slotLabel === c.slot.shift ? slotLabel : `${slotLabel} (${c.slot.shift})`);
}

// ------------------------------------------------------------------ cards

type RowKind =
  | "add_person"
  | "add_post"
  | "put"
  | "replace"
  | "take_off"
  | "clear"
  | "close"
  | "open"
  | "remove_person"
  | "remove_post"
  // contract version 1.5
  | "rename"
  // contract version 1.2 settings
  | "clear_roster"
  | "layout"
  | "fill_roster";

interface Group {
  kind: RowKind;
  /** Person id or key the row is about (holder, rule's person, added or removed person). */
  person: string | null;
  /** Post id or key (a cell row's post, an added or removed post). */
  post: string | null;
  /** The holder before (replace, take off). */
  before: string | null;
  /** Close / open rows: the posts this row covers at each of its hours ("*" = every post). */
  sig: string;
  /** The person is unavailable at the row's cells (the planner's `blocked`). */
  blocked: boolean;
  /** Names of the qualifications the post requires and the person lacks: the row is blocked for that. */
  unqualified?: string[];
  cells: FixtureCell[];
  changes: StoreChange[];
  tone: CardRow["tone"];
  notes: string[];
  /** Short facts about the row, one per line (shown as a muted list). */
  details?: string[];
  /** What the row removes or clears (shown as an amber line). */
  warnings?: string[];
  text?: string;
}

const cellKey = (post: string, day: string | null, shift: string) => `${post}\u0000${day?.toLowerCase() ?? ""}\u0000${shift}`;
const slotKey = (day: string | null, shift: string) => `${day?.toLowerCase() ?? ""}\u0000${shift}`;

function cardReply(response: Extract<PlannerResponse, { kind: "card" }>, ctx: ReplyContext): ModelReply {
  const { fixture, maps, state } = ctx;
  const created = new Map<string, string>(); // new:<name> -> app id
  const createdNames = new Map<string, string>(); // app id or key -> name
  for (const c of response.changes) {
    if (c.op === "add_person") {
      const id = `worker-${ctx.newId()}`;
      created.set(c.key, id);
      createdNames.set(id, c.name);
      createdNames.set(c.key, c.name);
    } else if (c.op === "add_post") {
      const id = `post-${ctx.newId()}`;
      created.set(c.key, id);
      createdNames.set(id, c.name);
      createdNames.set(c.key, c.name);
    }
  }
  // contract version 1.5: the card's other rows name a renamed entry by its new name; the rename row says both
  const renamed = new Map<string, string>();
  for (const c of response.changes) {
    if (c.op === "rename_person") renamed.set(`person:${c.person}`, c.name);
    else if (c.op === "rename_post") renamed.set(`post:${c.post}`, c.name);
  }
  const labelFixture: Fixture = renamed.size
    ? {
        ...fixture,
        people: fixture.people.map((p) => (renamed.has(`person:${p.id}`) ? { ...p, name: renamed.get(`person:${p.id}`)! } : p)),
        posts: fixture.posts.map((p) => (renamed.has(`post:${p.id}`) ? { ...p, name: renamed.get(`post:${p.id}`)! } : p)),
      }
    : fixture;
  const oldName = (list: Fixture["people"], id: string) => list.find((e) => e.id === id)?.name ?? fromKey(id) ?? id;
  const labels = labelsFor(labelFixture, maps, createdNames, ctx.language);
  const S = labels.s;
  const idOf = (x: string) => created.get(x) ?? x;
  const hourOf = (day: string | null, shift: string) => {
    const h = maps.hourOf(day, shift);
    if (!h) throw new UnrepresentableChangeError(`No roster hour for ${day ?? "(no day)"} ${shift}`);
    return h;
  };

  const roster = state.rosters.find((r) => r.id === maps.rosterId);
  const holderBefore = new Map(fixture.assignments.map((a) => [cellKey(a.post, a.day, a.shift), a.person]));
  const closedBefore = new Set(fixture.unavailable.map((u) => `${u.person}\u0000${cellKey(u.post, u.day, u.shift)}`));
  const blocked = new Set(response.blocked.map((b) => cellKey(b.post, b.day, b.shift)));
  const removedPosts = new Set(response.changes.flatMap((c) => (c.op === "remove_post" ? [c.post] : [])));
  const addedPosts = response.changes.flatMap((c) => (c.op === "add_post" ? [c.key] : []));
  const postsAfter = [...fixture.posts.map((p) => p.id).filter((id) => !removedPosts.has(id)), ...addedPosts];
  // the availability grid as the card leaves it
  const availAfter = new Map<string, boolean>();
  for (const c of response.changes) if (c.op === "set_availability") availAfter.set(`${c.person}\u0000${cellKey(c.post, c.day, c.shift)}`, c.available);
  const closedAfter = (person: string, post: string, day: string | null, shift: string) => {
    const k = `${person}\u0000${cellKey(post, day, shift)}`;
    return availAfter.has(k) ? !availAfter.get(k) : closedBefore.has(k);
  };
  // cells this card writes (a removal does not clear a cell the card gives to someone else)
  const written = new Set(response.changes.flatMap((c) => (c.op === "set_cell" ? [cellKey(c.post, c.day, c.shift)] : [])));

  const groups: Group[] = [];
  const byKey = new Map<string, Group>();
  // contract version 1.2: the setting changes, turned into rows after the roster's own changes
  const settingChanges: Extract<Change, { op: "set_hours" | "set_shifts" | "fill_roster" | "clear_roster" }>[] = [];
  const group = (key: string, make: () => Omit<Group, "cells" | "changes" | "notes" | "tone"> & { tone?: CardRow["tone"] }): Group => {
    let g = byKey.get(key);
    if (!g) {
      const base = make();
      g = { ...base, tone: base.tone ?? "normal", cells: [], changes: [], notes: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    return g;
  };

  // availability changes are grouped per (person, direction) first, then split by what they cover at each hour
  const avail = new Map<string, { person: string; available: boolean; hours: Map<string, { day: string | null; shift: string; changes: { post: string; change: StoreChange }[] }> }>();
  const availOrder: string[] = [];

  for (const c of response.changes) {
    switch (c.op) {
      case "add_person":
        group(`add_person:${c.key}`, () => ({ kind: "add_person", person: c.key, post: null, before: null, sig: "", blocked: false, text: S.rowAddPerson(c.name) })).changes.push({
          kind: "add_person",
          userId: idOf(c.key),
          name: c.name,
        });
        break;
      case "add_post":
        group(`add_post:${c.key}`, () => ({ kind: "add_post", person: null, post: c.key, before: null, sig: "", blocked: false, text: S.rowAddPost(c.name) })).changes.push({
          kind: "add_post",
          rosterId: maps.rosterId,
          postId: idOf(c.key),
          name: c.name,
        });
        break;
      case "remove_person": {
        const g = group(`remove_person:${c.person}`, () => ({ kind: "remove_person", person: c.person, post: null, before: null, sig: "", blocked: false, tone: "destructive", text: S.rowRemovePerson(labels.person(c.person)) }));
        const { changes, count } = clearPerson(state, c.person, maps.rosterId, (post, hourId) => {
          const cell = maps.cellOf(hourId);
          return !!cell && written.has(cellKey(post, cell.day, cell.shift));
        });
        g.changes.push(...changes, { kind: "remove_person", userId: c.person });
        if (count) (g.warnings ??= []).push(S.noteRemovedShifts(labels.person(c.person), count));
        break;
      }
      case "remove_post": {
        const g = group(`remove_post:${c.post}`, () => ({ kind: "remove_post", person: null, post: c.post, before: null, sig: "", blocked: false, tone: "destructive", text: S.rowRemovePost(labels.post(c.post)) }));
        g.changes.push({ kind: "remove_post", rosterId: maps.rosterId, postId: c.post });
        const held = fixture.assignments.filter((a) => a.post === c.post).length;
        if (held) (g.warnings ??= []).push(S.noteRemovedPostCells(held));
        break;
      }
      case "rename_person":
        group(`rename_person:${c.person}`, () => ({ kind: "rename", person: c.person, post: null, before: null, sig: "", blocked: false, text: S.rowRename(oldName(fixture.people, c.person), c.name) })).changes.push({
          kind: "rename_person",
          userId: idOf(c.person),
          name: c.name,
        });
        break;
      case "rename_post":
        group(`rename_post:${c.post}`, () => ({ kind: "rename", person: null, post: c.post, before: null, sig: "", blocked: false, text: S.rowRename(oldName(fixture.posts, c.post), c.name) })).changes.push({
          kind: "rename_post",
          rosterId: maps.rosterId,
          postId: idOf(c.post),
          name: c.name,
        });
        break;
      case "set_cell": {
        const k = cellKey(c.post, c.day, c.shift);
        const before = holderBefore.get(k) ?? null;
        const isBlocked = blocked.has(k);
        const kind: RowKind = c.person ? (before ? "replace" : "put") : before ? "take_off" : "clear";
        // the planner does not know qualifications, so this block is the app's own
        const unqualified = c.person === null ? [] : missingQualifications(state, roster, c.person, c.post, S.unknownQualification);
        const g = group(`cell:${kind}:${c.person ?? ""}:${c.post}:${before ?? ""}:${isBlocked}${unqualified.length ? ":unqualified" : ""}`, () => ({
          kind,
          person: c.person ?? before,
          post: c.post,
          before,
          sig: "",
          blocked: isBlocked,
          ...(unqualified.length ? { unqualified } : {}),
          tone: kind === "take_off" ? "destructive" : "normal",
        }));
        g.cells.push({ post: c.post, day: c.day, shift: c.shift });
        g.changes.push({ kind: "set_cell", rosterId: maps.rosterId, postId: idOf(c.post), hourId: hourOf(c.day, c.shift), userId: c.person === null ? null : idOf(c.person) });
        break;
      }
      case "set_availability": {
        const k = `${c.person}:${c.available}`;
        if (!avail.has(k)) {
          avail.set(k, { person: c.person, available: c.available, hours: new Map() });
          availOrder.push(k);
          // reserve the row position of the first availability change of this person and direction
          group(`avail-slot:${k}`, () => ({ kind: c.available ? "open" : "close", person: c.person, post: null, before: null, sig: "__slot__", blocked: false }));
        }
        const entry = avail.get(k)!;
        const sk = slotKey(c.day, c.shift);
        if (!entry.hours.has(sk)) entry.hours.set(sk, { day: c.day, shift: c.shift, changes: [] });
        entry.hours.get(sk)!.changes.push({
          post: c.post,
          change: { kind: "set_availability", rosterId: maps.rosterId, userId: idOf(c.person), postId: idOf(c.post), hourId: hourOf(c.day, c.shift), available: c.available },
        });
        break;
      }
      case "set_hours":
      case "set_shifts":
      case "fill_roster":
      case "clear_roster":
        settingChanges.push(c);
        break;
      default: {
        const unknown: never = c;
        throw new UnrepresentableChangeError(`Unknown change ${JSON.stringify(unknown as Change)}`);
      }
    }
  }

  // split each availability entry by what it covers at each hour, in place of its reserved slot
  const availGroups = new Map<string, Group[]>();
  for (const k of availOrder) {
    const { person, available, hours } = avail.get(k)!;
    const parts = new Map<string, Group>();
    for (const { day, shift, changes } of hours.values()) {
      const posts = changes.map((x) => x.post);
      const onlyNew = posts.every((p) => p.startsWith("new:") || addedPosts.includes(p));
      const every = postsAfter.every((p) => closedAfter(person, p, day, shift) === !available);
      const sig = onlyNew ? `carry:${[...posts].sort().join(",")}` : every ? "*" : [...posts].sort().join(",");
      let g = parts.get(sig);
      if (!g) {
        g = { kind: available ? "open" : "close", person, post: null, before: null, sig, blocked: false, tone: "normal", cells: [], changes: [], notes: [] };
        parts.set(sig, g);
      }
      for (const x of changes) {
        g.cells.push({ post: x.post, day, shift });
        g.changes.push(x.change);
      }
    }
    availGroups.set(`avail-slot:${k}`, [...parts.values()]);
  }
  const keyOf = new Map([...byKey.entries()].map(([k, g]) => [g, k]));
  const expanded = groups.flatMap((g) => (g.sig === "__slot__" ? availGroups.get(keyOf.get(g)!) ?? [] : [g]));

  // texts
  const slotsOf = (g: Group) => {
    const seen = new Set<string>();
    return g.cells.filter((c) => {
      const k = slotKey(c.day, c.shift);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  for (const g of expanded) {
    if (g.text) continue;
    const when = labels.when(slotsOf(g));
    const person = g.person ? labels.person(g.person) : "";
    const post = g.post ? labels.post(g.post) : "";
    const postsOfSig = () => g.sig.replace(/^carry:/, "").split(",").map(labels.post);
    switch (g.kind) {
      case "put":
        g.text = S.rowPut(person, post, when);
        break;
      case "replace":
        g.text = S.rowReplace(person, labels.person(g.before!), post, when);
        break;
      case "take_off":
        g.text = S.rowTakeOff(labels.person(g.before!), post, when);
        break;
      case "clear":
        g.text = S.rowClearCell(post, when);
        break;
      case "close":
        g.text = g.sig === "*" ? S.rowCantWork(person, when) : g.sig.startsWith("carry:") ? S.rowStaysUnavailable(person, postsOfSig(), when) : S.rowCantDo(person, postsOfSig(), when);
        break;
      case "open":
        g.text = g.sig === "*" ? S.rowCanWork(person, when) : S.rowCanDo(person, postsOfSig(), when);
        break;
      default:
        break;
    }
  }

  // notes on the rows they concern
  const cellRows = expanded.filter((g) => g.kind === "put" || g.kind === "replace" || g.kind === "take_off" || g.kind === "clear");
  const hasCell = (g: Group, post: string, day: string | null, shift: string) => g.cells.some((c) => cellKey(c.post, c.day, c.shift) === cellKey(post, day, shift));
  const rowAbout = (id: string) => expanded.find((g) => g.person === id || g.post === id || g.before === id) ?? null;
  const alsoOn = new Map<Group, Map<string, FixtureSlot[]>>();
  const skipped = new Map<Group, FixtureSlot[]>();
  const holds = new Map<Group, number>();
  const attach = (g: Group | null | undefined, text: string) => (g ?? expanded[0])?.notes.push(text);

  for (const raw of response.notes) {
    const note = raw as KnownNote | Note;
    switch (note.key) {
      case "replaces": {
        const n = note as Extract<KnownNote, { key: "replaces" }>;
        const g = cellRows.find((r) => hasCell(r, n.post, n.day, n.shift));
        if (g) {
          g.tone = "warning";
          if (g.kind !== "replace" || g.before !== n.person) attach(g, S.noteReplaces(labels.person(n.by), labels.person(n.person), labels.post(n.post), labels.slot(n.day, n.shift)));
        } else attach(null, S.noteReplaces(labels.person(n.by), labels.person(n.person), labels.post(n.post), labels.slot(n.day, n.shift)));
        break;
      }
      case "also_on": {
        const n = note as Extract<KnownNote, { key: "also_on" }>;
        const g = cellRows.find((r) => hasCell(r, n.post, n.day, n.shift) && r.person === n.person) ?? rowAbout(n.person) ?? expanded[0];
        if (!g) break;
        const byOthers = alsoOn.get(g) ?? new Map<string, FixtureSlot[]>();
        const k = [...n.others].sort().join(",");
        byOthers.set(k, [...(byOthers.get(k) ?? []), { day: n.day, shift: n.shift }]);
        alsoOn.set(g, byOthers);
        break;
      }
      case "still_unavailable": {
        const n = note as Extract<KnownNote, { key: "still_unavailable" }>;
        const g = expanded.find((r) => r.kind === "open" && r.person === n.person) ?? rowAbout(n.person);
        const text = n.post ? S.noteStillCantDo(labels.post(n.post)) : n.day ? S.noteStillUnavailableDay(labels.day(n.day) ?? n.day) : S.noteStillUnavailableShift(labels.shift(n.shift ?? ""));
        attach(g, text);
        break;
      }
      case "skipped": {
        const n = note as Extract<KnownNote, { key: "skipped" }>;
        const people = new Set(n.people);
        const posts = new Set(n.posts);
        const g =
          expanded.find((r) => r.person !== null && people.has(r.person) && (posts.size === 0 || (r.post !== null && posts.has(r.post)) || r.kind === "close" || r.kind === "open")) ??
          expanded.find((r) => r.person !== null && people.has(r.person)) ??
          expanded[0];
        if (g) skipped.set(g, [...(skipped.get(g) ?? []), ...n.cells]);
        break;
      }
      case "still_holds": {
        const n = note as Extract<KnownNote, { key: "still_holds" }>;
        const g = expanded.find((r) => r.kind === "close" && r.person === n.person) ?? rowAbout(n.person) ?? expanded[0];
        if (g) holds.set(g, (holds.get(g) ?? 0) + n.cells.length);
        break;
      }
      case "read_as": {
        const n = note as Extract<KnownNote, { key: "read_as" }>;
        attach(rowAbout(n.id), S.noteReadAs(n.said, n.entity === "post" ? labels.post(n.id) : labels.person(n.id)));
        break;
      }
      case "similar_exists": {
        const n = note as Extract<KnownNote, { key: "similar_exists" }>;
        const g = expanded.find((r) => (r.kind === "add_person" && r.person === n.new) || (r.kind === "add_post" && r.post === n.new));
        const names = n.similar.map((id) => (fixture.posts.some((p) => p.id === id) && !fixture.people.some((p) => p.id === id) ? labels.post(id) : labels.person(id)));
        attach(g, S.noteSimilarExists(names));
        break;
      }
      case "ambiguous_rule": {
        const n = note as Extract<KnownNote, { key: "ambiguous_rule" }>;
        attach(expanded.find((r) => r.kind === "open" && r.person === n.person) ?? rowAbout(n.person), S.noteAmbiguousRule(labels.person(n.person)));
        break;
      }
      default:
        attach(null, S.noteUnknown(note.key));
    }
  }
  for (const [g, byOthers] of alsoOn) {
    for (const [others, slots] of byOthers) g.notes.push(S.noteAlsoOn(labels.person(g.person ?? ""), others.split(",").map(labels.post), labels.when(slots)));
  }
  for (const [g, slots] of skipped) g.notes.push(S.noteSkipped(labels.when(slots)));
  for (const [g, n] of holds) g.notes.push(S.noteStillHolds(labels.person(g.person ?? ""), n));

  const settings = settingRows(settingChanges, response.changes, ctx, labels, postsAfter.length);
  if (settings.ask) {
    const notDone = notDoneReplies(response.not_done, labels, fixture);
    return { replies: [...notDone, ...settings.notices, { type: "question", question: settings.ask.question }], question: settings.ask.question, choices: settings.ask.choices, reason: "feel_direction" };
  }
  expanded.push(...settings.groups);

  // order: additions first, removals last (the apply order must create before use; removals come
  // after the cells they would otherwise clear). Cell writes are to distinct cells, so their order is free.
  // settings (contract version 1.2, the planner's order): clear_roster before the cells, the hours and
  // shifts after them (they re-cut the hours the cells name), fill_roster last
  const RANK: Partial<Record<RowKind, number>> = { add_person: 0, add_post: 0, rename: 0, clear_roster: 0.5, remove_person: 2, remove_post: 2, layout: 3, fill_roster: 4 };
  const rank = (g: Group) => RANK[g.kind] ?? 1;
  const ordered = [...expanded].sort((a, b) => rank(a) - rank(b));

  const rows: CardRow[] = ordered.map((g) => {
    const blockedText = [
      ...(g.blocked ? [S.blockedUnavailable(labels.person(g.person ?? ""), labels.when(slotsOf(g)))] : []),
      ...(g.unqualified ? [S.blockedUnqualified(labels.person(g.person ?? ""), g.unqualified)] : []),
    ].join(" ");
    return {
      id: ctx.newId(),
      text: g.text ?? "",
      tone: g.tone,
      changes: g.changes,
      ...(g.notes.length ? { note: g.notes.join(" ") } : {}),
      ...(g.details?.length ? { details: g.details } : {}),
      ...(g.warnings?.length ? { warning: g.warnings.join(" ") } : {}),
      ...(blockedText ? { blocked: blockedText } : {}),
    };
  });
  // the planner says it cannot be confirmed but no row carries the reason: the last row does
  if (!response.confirmable && rows.length && !rows.some((r) => r.blocked)) rows[rows.length - 1] = { ...rows[rows.length - 1], blocked: S.blockedNotConfirmable };

  const notDone = [...notDoneReplies(response.not_done, labels, fixture), ...settings.notices];
  const answers = answerReplies(response.answers, labels, maps, rows.length ? response.confirmable && !rows.some((r) => r.blocked) : null);
  if (!rows.length) return { replies: [...notDone, ...answers] };
  const card: Card = { id: ctx.newId(), fingerprint: fingerprint(state), sourceText: ctx.sourceText, ops: [], rows };
  return { replies: [{ type: "card", card }, ...notDone, ...answers], card };
}

// ------------------------------------------------------------------ settings (contract version 1.2)

interface SettingRows {
  groups: Group[];
  /** "Not done" lines for a goal that cannot be met or a number the app has no setting for. */
  notices: ChatReply[];
  /** A feeling whose direction the app asks about (FEEL_DIRECTION): the whole card waits for it. */
  ask?: { question: Question; choices: QuestionChoice[] };
}

/**
 * Rows for the setting changes, in the planner's order. Hours and shifts are read one after the
 * other against the layout the previous one leaves ("open until 22 and go easier" cuts the new
 * hours), with the posts and staff the card leaves.
 */
function settingRows(
  changes: Extract<Change, { op: "set_hours" | "set_shifts" | "fill_roster" | "clear_roster" }>[],
  all: Change[],
  ctx: ReplyContext,
  labels: Labels,
  posts: number,
): SettingRows {
  const out: SettingRows = { groups: [], notices: [] };
  if (!changes.length) return out;
  const S = labels.s;
  const { maps, fixture, state } = ctx;
  const roster = state.rosters.find((r) => r.id === maps.rosterId);
  if (!roster) throw new UnrepresentableChangeError(`No roster ${maps.rosterId}`);
  const week = roster.scheduleMode === "7d";
  const days = week ? 7 : 1;
  const staff = fixture.people.length + all.filter((c) => c.op === "add_person").length - all.filter((c) => c.op === "remove_person").length;
  // assignments that a new cut of the hours would clear (none once the card clears the roster)
  let assigned = all.some((c) => c.op === "clear_roster") ? 0 : roster.assignments.flat().filter((id) => id !== null).length;
  const writesCells = all.some((c) => c.op === "set_cell" && c.person !== null);
  let layout: Layout = layoutOf(roster);

  const row = (kind: RowKind, text: string, change: StoreChange, details: string[], tone: CardRow["tone"] = "normal", warnings: string[] = []): Group => ({
    kind,
    person: null,
    post: null,
    before: null,
    sig: "",
    blocked: false,
    cells: [],
    changes: [change],
    tone,
    notes: [],
    details,
    warnings,
    text,
  });
  const notDone = (what: string, why: string) => out.notices.push(notice("info", S.notDone(what, why)));
  const shiftsText = (shifts: number, span: number) => S.shiftsPerDay(shifts, S.duration(Math.round(span / shifts)));
  const why = (reason: string, closest = "", count = 0) => S.settingWhy(reason, { closest, count });

  /** Notes on a new layout: shifts before -> after, break, shifts per person, anyone without a shift, cleared assignments. */
  const layoutNotes = (before: Layout, after: Layout, withShifts: boolean): { details: string[]; warnings: string[] } => {
    const span0 = spanOf(before.start, before.end);
    const span1 = spanOf(after.start, after.end);
    const a = summaryOf(after.shifts, span1, posts, staff, days);
    const notes: string[] = [];
    const warnings: string[] = [];
    if (withShifts) {
      const changed = before.shifts !== after.shifts || span0 !== span1;
      notes.push(changed ? S.noteShiftsBecome(shiftsText(before.shifts, span0), shiftsText(after.shifts, span1)) : S.noteShiftsStay(shiftsText(after.shifts, span1)));
    }
    if (a.rest === null) notes.push(S.noteOneShift);
    else if (!withShifts) {
      const b = summaryOf(before.shifts, span0, posts, staff, days);
      notes.push(S.noteBreak(b.rest === null ? "—" : S.duration(b.rest), S.duration(a.rest)));
    }
    notes.push(S.notePerPerson(a.perPerson, week));
    if (a.noShift > 0) notes.push(S.noteNoShift(a.noShift));
    if (week) notes.push(S.noteEveryDay);
    if (before.shifts !== after.shifts && assigned > 0) warnings.push(S.noteAssignmentsCleared(assigned));
    return { details: notes, warnings };
  };
  const layoutChange = (l: Layout): StoreChange => ({ kind: "set_shift_layout", rosterId: roster.id, startTime: l.start, endTime: l.end, shifts: l.shifts });
  const tone = (before: Layout, after: Layout): CardRow["tone"] => (before.shifts !== after.shifts && assigned > 0 ? "warning" : "normal");

  for (const c of changes) {
    switch (c.op) {
      case "clear_roster":
        out.groups.push(row("clear_roster", S.rowClear, { kind: "clear_assignments", rosterId: roster.id }, [S.noteClearKeeps], "destructive"));
        break;
      case "fill_roster":
        out.groups.push(row("fill_roster", S.rowFill, { kind: "fill_roster", rosterId: roster.id }, writesCells ? [S.noteFillReplacesCard] : assigned > 0 ? [S.noteFillReplaces] : []));
        break;
      case "set_hours": {
        const hours = resolveHours(layout, c as SetHoursChange);
        if (!hours.ok) {
          notDone(S.settingHours, why(hours.reason === "same" ? "same_hours" : hours.reason));
          break;
        }
        const shifts = countForHours(allowedLevels(hours.start, hours.end, posts, staff), layout.shifts);
        if (shifts === null) {
          notDone(S.settingHours, why("needs_staff", "", staffShortfall(posts, staff)));
          break;
        }
        const next: Layout = { start: hours.start, end: hours.end, shifts };
        const lay = layoutNotes(layout, next, true);
        const notes = [...(hours.overnight ? [S.noteOvernight] : []), ...lay.details];
        out.groups.push(row("layout", S.rowSetHours(S.hoursRange(layout.start, layout.end), S.hoursRange(next.start, next.end)), layoutChange(next), notes, tone(layout, next), lay.warnings));
        if (next.shifts !== layout.shifts) assigned = 0;
        layout = next;
        break;
      }
      case "set_shifts": {
        const ch = c as SetShiftsChange;
        // contract version 1.5: work and rest said together; when the roster cannot meet both, the card names both
        const asked = workRestText(ch, S);
        for (const key of unsupportedNumbers(ch)) notDone(S.settingShifts, why(key));
        if (!hasSupportedGoal(ch)) break;
        const span = spanOf(layout.start, layout.end);
        const levels = allowedLevels(layout.start, layout.end, posts, staff);
        const all = computeLevels(span / 60, posts, staff);
        const outcome = resolveShifts({ levels, current: layout.shifts, posts, staff, days, all, span }, ch);
        // a count or length the pick does not meet as asked: each unmet part in its own words
        const shortfall = (o: ShiftsShortfall, shifts: number): string[] => {
          const parts: string[] = [];
          const dayText = S.duration(span);
          const asked = ch.length !== undefined ? S.duration(minutesOf(ch.length)) : "";
          if (o.target === "over_day") parts.push(S.noteLengthOverDay(asked, dayText));
          else if (o.target === "uneven") parts.push(ch.length !== undefined ? S.noteLengthUneven(asked, dayText) : S.noteCountUneven(ch.count ?? 0, dayText));
          else if (o.target === "trade_off" && ch.length !== undefined) parts.push(S.noteLengthTradeOff(asked));
          else if (o.target && o.target !== "staff") parts.push(S.noteClosest);
          if (o.staff) parts.push(S.noteNeedsStaff(shiftsText(o.staff.shifts, span), o.staff.more));
          for (const key of o.unmet ?? []) {
            if (key === "min_break") parts.push(S.noteBreakShort(S.duration(minutesOf(ch.min_break!)), S.duration(Math.round(span / shifts))));
            else if (key === "max_length") parts.push(S.noteMaxLengthUnmet(S.duration(minutesOf(ch.max_length!))));
            else if (key === "min_length") parts.push(S.noteMinLengthUnmet(S.duration(minutesOf(ch.min_length!))));
            else parts.push(S.noteMaxEachUnmet(ch.max_shifts_each ?? 0));
          }
          return parts;
        };
        const targeted = ch.count !== undefined || ch.length !== undefined;
        if (outcome.kind === "ask") {
          const choices: QuestionChoice[] = [];
          const options: Question["options"] = [];
          if (outcome.more !== null) {
            choices.push({ key: "more" });
            const label = S.choiceMoreShifts(shiftsText(outcome.more, span));
            options.push({ label, command: label });
          }
          if (outcome.fewer !== null) {
            choices.push({ key: "fewer" });
            const label = S.choiceFewerShifts(shiftsText(outcome.fewer, span));
            options.push({ label, command: label });
          }
          const question: Question = { id: ctx.newId(), text: S.question("feel_direction", { said: S.feelWord(ch.feel ?? ""), freeText: false, shifts: labels.shiftList() }), options };
          out.ask = { question, choices };
          return out;
        }
        if (outcome.kind === "same") {
          notDone(S.settingShifts, why("same_shifts"));
          break;
        }
        if (outcome.kind === "impossible") {
          const closest = outcome.closest === null ? "" : shiftsText(outcome.closest, span);
          if (targeted && outcome.reason === "numbers" && outcome.closest === layout.shifts) {
            // the nearest is the roster as it is: no card, say what cannot be met
            notDone(S.settingShifts, [...shortfall(outcome, layout.shifts), S.settingNearestIsNow(closest)].join(" "));
            break;
          }
          notDone(S.settingShifts, asked && outcome.reason === "numbers" ? S.settingWhyAsked(asked, closest) : why(outcome.reason, closest));
          break;
        }
        const next: Layout = { ...layout, shifts: outcome.shifts };
        const lay = layoutNotes(layout, next, false);
        const missed = targeted ? shortfall(outcome, next.shifts) : [];
        const closestNotes = targeted ? (missed.length ? [...missed, S.noteNearestLayout] : []) : outcome.exact ? [] : [asked ? S.noteClosestTo(asked) : S.noteClosest];
        const notes = [...closestNotes, ...lay.details];
        out.groups.push(row("layout", S.rowSetShifts(shiftsText(layout.shifts, span), shiftsText(next.shifts, span)), layoutChange(next), notes, tone(layout, next), lay.warnings));
        assigned = 0;
        layout = next;
        break;
      }
    }
  }
  return out;
}

/** "4 h shifts with at least 8 h off between them": a `set_shifts` with a work amount and `min_break`; else null. */
function workRestText(ch: SetShiftsChange, S: Strings): string | null {
  if (ch.min_break === undefined) return null;
  const [work, bound] =
    ch.length !== undefined ? [ch.length, "exact" as const] : ch.max_length !== undefined ? [ch.max_length, "max" as const] : ch.min_length !== undefined ? [ch.min_length, "min" as const] : [null, null];
  if (work === null || bound === null) return null;
  return S.workRest(S.duration(minutesOf(work)), bound, S.duration(minutesOf(ch.min_break)));
}

/**
 * Cells a person holds in every roster, cleared before the person is removed (the planner does not
 * list them: "their cells go with them"; the app's remove_person keeps them), plus the saved weekly
 * layouts that name them. `skip` leaves a cell of the active roster the card gives to someone else.
 */
function clearPerson(state: ShiftState, userId: string, activeRosterId: string, skip: (postId: string, hourId: string) => boolean): { changes: StoreChange[]; count: number } {
  const changes: StoreChange[] = [];
  let count = 0;
  for (const roster of state.rosters) {
    roster.hours.forEach((hour, h) => {
      roster.posts.forEach((post, p) => {
        if (roster.assignments[p]?.[h] !== userId) return;
        count++;
        if (roster.id === activeRosterId && skip(post.id, hour.id)) return;
        changes.push({ kind: "set_cell", rosterId: roster.id, postId: post.id, hourId: hour.id, userId: null });
      });
    });
    const cache = roster.cachedWeeklyState;
    if (cache && (cache.assignments.some((r) => r.includes(userId)) || cache.userShiftData.some((u) => u.user.id === userId))) {
      changes.push({ kind: "clear_cached_weekly", rosterId: roster.id, userId });
    }
  }
  return { changes, count };
}
