/**
 * Card rows for availability rules. The app has no rule storage, so a rule is written as
 * true/false cells in each person's availability grid (set_availability changes); viewOf reads the
 * grid back as rules. Cells are computed from the op's person, posts, day and shift, never from
 * a constraint id.
 */
import type { PlannedOp } from "../../harness/command";
import type { CardRow, StoreChange } from "../types";
import { WEEKDAY_NAMES, weekdayOfHour } from "../cells";
import { gridOf } from "../storeView";
import { refuse, rowsOf, type Refusal, type RowBuilder, type RowContext } from "./context";

const isThisWeek = (op: PlannedOp) => op.scope?.toLowerCase() === "this week";
const statesWhen = (op: PlannedOp) => !!(op.day || op.slot || op.slotId);
const isTimeRule = (op: PlannedOp) => op.type === "constraint" && op.kind === "unavailable";

/**
 * "friday this week" reaches us as a Friday op plus a separate op with only the scope. That scope op
 * is a qualifier, not a rule: dropped when the command has another time rule for the same person and
 * action that states a day or shift. Alone ("can't work this week") it stays, meaning the whole week.
 */
export function dropScopeQualifiers(ops: PlannedOp[]): PlannedOp[] {
  return ops.filter(
    (op) =>
      !(isTimeRule(op) && isThisWeek(op) && !statesWhen(op) && ops.some((o) => o !== op && isTimeRule(o) && o.personId === op.personId && o.action === op.action && statesWhen(o))),
  );
}

const POST_RULE_SCOPED = "Rules for one post on certain days or shifts aren't supported yet.";

/** Stated scope: "this week" is the whole roster period, so it adds nothing; any other is refused. */
function scopeRefusal(op: PlannedOp): Refusal | null {
  if (!op.scope || op.scope.toLowerCase() === "this week") return null;
  return refuse("unsupported", "That time range isn't supported yet.");
}

const availability = (ctx: RowContext, userId: string, postId: string, hourId: string, available: boolean): StoreChange =>
  ctx.setAvailability(userId, postId, hourId, available);

const allHours = (ctx: RowContext) => ctx.view.roster.hours.map((h) => h.id);
/** The active roster's posts as the card leaves them at this row (earlier rows may add or remove posts). */
const allPosts = (ctx: RowContext) => ctx.posts();

/**
 * A row that makes cells unavailable. Assignments the person holds in those cells (live roster and
 * earlier rows of the card) stay, and the row says so.
 */
function denyRow(ctx: RowContext, personId: string, text: string, changes: StoreChange[], note?: string): CardRow {
  const held = new Set(
    changes.flatMap((c) => (c.kind === "set_availability" && !c.available && ctx.holder(c.postId, c.hourId) === personId ? [`${c.postId}\u0000${c.hourId}`] : [])),
  );
  const heldNote = held.size ? `${ctx.personName(personId)} still has ${held.size} shift${held.size === 1 ? "" : "s"} in that time. They are not removed.` : undefined;
  const notes = [note, heldNote].filter(Boolean);
  return ctx.row(text, changes, notes.length ? { note: notes.join("; ") } : {});
}
const postChanges = (ctx: RowContext, userId: string, postId: string, available: boolean) =>
  allHours(ctx).map((hourId) => availability(ctx, userId, postId, hourId, available));

/** Post ids for the names on a post rule; refused when one is not on the roster. */
function postsOf(op: PlannedOp, ctx: RowContext): { type: "posts"; ids: string[] } | Refusal {
  const ids: string[] = [];
  for (const name of op.posts ?? []) {
    const k = name.trim().toLowerCase();
    const hit = ctx.view.gaz.posts.find((p) => p.name.toLowerCase() === k) ?? ctx.view.gaz.posts.find((p) => p.aliases.some((a) => a.toLowerCase() === k));
    if (!hit) return refuse("not_understood", `There is no ${name} post.`);
    ids.push(hit.id);
  }
  return ids.length ? { type: "posts", ids } : refuse("not_understood", "Name the post.");
}

/** "Friday", "Friday night", "night", or "all day" / "this week" when no day or shift is stated. */
function whenLabel(op: PlannedOp, ctx: RowContext, hours: string[], hasShift: boolean): string {
  const first = hours[0];
  // only what the op states: with no day stated the hours span several days
  const parts = [op.day ? ctx.dayLabel(first) : null, hasShift ? ctx.shiftLabel(first) : null].filter(Boolean);
  if (parts.length) return parts.join(" ");
  return op.scope ? "all week" : "all day";
}


/** Rules this card removes, by person: grid rule ids (time) and "person:post" keys (post). Set by registerRemovals. */
const removedByCard = new WeakMap<RowContext, { time: Set<string>; posts: Set<string> }>();
const removed = (ctx: RowContext) => removedByCard.get(ctx) ?? { time: new Set<string>(), posts: new Set<string>() };

interface TimeRule { id: string; label: string; hours: Set<string> }

/** Time rules made by earlier rows of this card, by person, in row order. */
const madeByCard = new WeakMap<RowContext, Map<string, TimeRule[]>>();
const made = (ctx: RowContext) => {
  let byPerson = madeByCard.get(ctx);
  if (!byPerson) madeByCard.set(ctx, (byPerson = new Map()));
  return byPerson;
};

/** Posts a person was made unable to do by earlier rows of this card ("person" -> post ids). */
const madePostsByCard = new WeakMap<RowContext, Map<string, Set<string>>>();
const madePosts = (ctx: RowContext, personId: string) => {
  let byPerson = madePostsByCard.get(ctx);
  if (!byPerson) madePostsByCard.set(ctx, (byPerson = new Map()));
  let posts = byPerson.get(personId);
  if (!posts) byPerson.set(personId, (posts = new Set()));
  return posts;
};

/** People with a time rule made by an earlier row of this card (a person the card adds can have one). */
export const peopleWithCardRules = (ctx: RowContext): string[] => [...made(ctx).keys()];

/**
 * True when every cell of the person's grid is unavailable. The grid then cannot tell "unavailable
 * all week" from "can't do any post" (it derives both kinds of rule), so no derived rule is treated as
 * standing: a removal lifts exactly the cells the command names.
 */
function isFull(ctx: RowContext, personId: string): boolean {
  const user = ctx.state.userShiftData.find((u) => u.user.id === personId);
  return !!user && gridOf(user, ctx.view.roster).every((row) => row.length > 0 && row.every((c) => !c.availability));
}

/** The person's time rules read back from the grid (before this card), minus those this card removes. */
function standingTimeRules(ctx: RowContext, personId: string): TimeRule[] {
  const { gaz, roster } = ctx.view;
  if (isFull(ctx, personId)) return [];
  return gaz.constraints.flatMap((c): TimeRule[] => {
    if (c.personId !== personId || c.kind !== "unavailable" || removed(ctx).time.has(c.id)) return [];
    if (c.day !== undefined && c.day !== null) {
      const hours = roster.hours.filter((h) => weekdayOfHour(ctx.view, h.id) === c.day).map((h) => h.id);
      return [{ id: c.id, label: WEEKDAY_NAMES[c.day], hours: new Set(hours) }];
    }
    const slot = gaz.slots.find((s) => s.id === c.slotId);
    return slot ? [{ id: c.id, label: ctx.shiftLabel(slot.hourIds[0]), hours: new Set(slot.hourIds) }] : [];
  });
}

/**
 * Time rules a post added by this card must carry for the person: the standing rules, or, for a
 * person whose whole grid is unavailable, the whole roster period.
 */
export function carriedTimeRules(ctx: RowContext, personId: string): TimeRule[] {
  const before = isFull(ctx, personId)
    ? [{ id: "full", label: ctx.view.gaz.hasDates ? "all week" : "all day", hours: new Set(allHours(ctx)) }]
    : standingTimeRules(ctx, personId);
  // plus the rules earlier rows of this card made; a label already standing is not repeated
  const labels = new Set(before.map((r) => r.label));
  return [...before, ...(made(ctx).get(personId) ?? []).filter((r) => !labels.has(r.label) && (labels.add(r.label), true))];
}

/** Posts the person still can't do (a whole post row unavailable), minus those this card removes. */
function standingDeniedPosts(ctx: RowContext, personId: string): string[] {
  if (isFull(ctx, personId)) return [];
  const denied = new Set(
    ctx.view.gaz.constraints.filter((c) => c.personId === personId && c.kind === "post_deny" && !removed(ctx).posts.has(`${personId}:${c.postIds[0]}`)).flatMap((c) => c.postIds),
  );
  for (const id of madePosts(ctx, personId)) denied.add(id);
  return allPosts(ctx).filter((id) => denied.has(id));
}

/** Rows that lift a post rule: only cells no standing time rule covers become available. */
function liftPostRule(ctx: RowContext, personId: string, postId: string, text: string): CardRow {
  // time rules standing before the card, plus those earlier rows of this card made
  const rules = [...standingTimeRules(ctx, personId), ...(made(ctx).get(personId) ?? [])].map((r) => ({ ...r, hours: new Set(r.hours) }));
  madePosts(ctx, personId).delete(postId);
  const covering = (hourId: string) => rules.filter((r) => r.hours.has(hourId));
  const lifted = allHours(ctx).filter((h) => !covering(h).length);
  const kept = allHours(ctx).filter((h) => covering(h).length);
  const seen = new Set<string>();
  const names: string[] = [];
  for (const rule of rules) {
    if (kept.some((h) => rule.hours.has(h) && !seen.has(h))) {
      names.push(rule.label);
      kept.forEach((h) => rule.hours.has(h) && seen.add(h));
    }
  }
  const changes = lifted.map((hourId) => availability(ctx, personId, postId, hourId, true));
  return ctx.row(text, changes, names.length ? { note: `Still unavailable: ${names.join(", ")}` } : {});
}

/** Records which rules the card's remove ops lift, so no row treats them as standing. Call once before building rows. */
export function registerRemovals(ctx: RowContext, ops: PlannedOp[]): void {
  const state = { time: new Set<string>(), posts: new Set<string>() };
  removedByCard.set(ctx, state);
  for (const op of ops) {
    if (op.type !== "constraint" || !op.personId) continue;
    if (op.kind === "unavailable" && op.action === "remove") {
      const shift = ctx.shiftOf(op);
      if (shift.type === "refused") continue;
      const lifted = new Set(ctx.hourIds({ slotId: shift.slotId, day: op.day ?? null }));
      for (const r of standingTimeRules(ctx, op.personId)) if ([...r.hours].every((h) => lifted.has(h))) state.time.add(r.id);
    } else if ((op.kind === "post_deny" && op.action === "remove") || (op.kind === "post_allow" && op.action !== "remove")) {
      const posts = postsOf(op, ctx);
      if (posts.type === "posts") posts.ids.forEach((id) => state.posts.add(`${op.personId}:${id}`));
    }
  }
}

const timeRule: RowBuilder = (op, ctx) => {
  const { personId } = op;
  if (!personId) return refuse("not_understood", "Name the person.");
  const scope = scopeRefusal(op);
  if (scope) return scope;
  const shift = ctx.shiftOf(op);
  if (shift.type === "refused") return shift;
  const hours = ctx.hourIds({ slotId: shift.slotId, day: op.day ?? null });
  if (!hours.length) return refuse("not_understood", "I can't tell which shift that is. Name the day and the shift.");
  const available = op.action === "remove";
  const when = whenLabel(op, ctx, hours, !!shift.slotId);
  const name = ctx.personName(personId);
  // lifting a time rule keeps posts the person still can't do
  const keptPosts = available ? standingDeniedPosts(ctx, personId) : [];
  const changes = allPosts(ctx)
    .filter((postId) => !keptPosts.includes(postId))
    .flatMap((postId) => hours.map((hourId) => availability(ctx, personId, postId, hourId, available)));
  if (!available) {
    // a post a later row of this card adds inherits this rule
    const rules = made(ctx).get(personId) ?? [];
    made(ctx).set(personId, [...rules, { id: `card:${rules.length}`, label: when, hours: new Set(hours) }]);
    return rowsOf([denyRow(ctx, personId, `${name} unavailable: ${when}`, changes)]);
  }
  const note = keptPosts.length ? { note: `Still can't do: ${keptPosts.map((id) => ctx.postName(id)).join(", ")}` } : {};
  return rowsOf([ctx.row(`${name} available again: ${when}`, changes, note)]);
};

/** The row for "X can't do <post>"; later rows of the card see the rule as standing. */
function denyPostRow(ctx: RowContext, personId: string, postId: string, name: string): CardRow {
  madePosts(ctx, personId).add(postId);
  return denyRow(ctx, personId, `${name} can't do ${ctx.postName(postId)}`, postChanges(ctx, personId, postId, false));
}

const postDeny: RowBuilder = (op, ctx) => {
  const { personId } = op;
  if (!personId) return refuse("not_understood", "Name the person.");
  const posts = postsOf(op, ctx);
  if (posts.type === "refused") return posts;
  const available = op.action === "remove";
  const name = ctx.personName(personId);
  return rowsOf(
    posts.ids.map((postId) =>
      available
        ? liftPostRule(ctx, personId, postId, `${name} can do ${ctx.postName(postId)} again`)
        : denyPostRow(ctx, personId, postId, name),
    ),
  );
};

/** "X can do kitchen only": every other post is denied, each post that was denied and is now allowed is cleared. */
const postAllow: RowBuilder = (op, ctx) => {
  const { personId } = op;
  if (!personId) return refuse("not_understood", "Name the person.");
  if (op.action === "remove") return refuse("unsupported", "I can't undo an \"only\" rule here yet. Say what the person can or can't do.");
  const posts = postsOf(op, ctx);
  if (posts.type === "refused") return posts;
  const name = ctx.personName(personId);
  const allowed = new Set(posts.ids);
  const deniedAll = (postId: string) => allHours(ctx).every((hourId) => ctx.isUnavailable(personId, postId, hourId));
  const rows: CardRow[] = [];
  for (const postId of allPosts(ctx)) {
    if (allowed.has(postId)) {
      if (deniedAll(postId)) rows.push(liftPostRule(ctx, personId, postId, `${name} can do ${ctx.postName(postId)} again`));
    } else {
      rows.push(denyPostRow(ctx, personId, postId, name));
    }
  }
  // the direct apply of an answer relies on this change-less row to keep "only" rules behind a card
  rows.push(ctx.row("Posts added later are not covered by this rule.", []));
  return rowsOf(rows);
};

/** Dispatches a constraint op by kind; a post rule with a stated day or shift is refused. */
export const ruleRows: RowBuilder = (op, ctx) => {
  if (op.kind === "unavailable") return timeRule(op, ctx);
  if (op.kind !== "post_deny" && op.kind !== "post_allow") return refuse("unsupported", "I can't make that change here yet.");
  if (op.day || op.slot || op.slotId) return refuse("unsupported", POST_RULE_SCOPED);
  const scope = scopeRefusal(op);
  if (scope) return scope;
  return op.kind === "post_deny" ? postDeny(op, ctx) : postAllow(op, ctx);
};
