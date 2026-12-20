/**
 * Card rows for adding and removing people and posts, and the refusal for the op kinds the chat does
 * not build yet. Removing a person covers every roster; everything else is the active roster.
 */
import type { PlannedOp } from "../../harness/command";
import { refuse, rowsOf, createRowContext, type RowBuilder, type RowContext } from "./context";
import { viewOf } from "../storeView";
import { carriedTimeRules, peopleWithCardRules } from "./ruleRows";
import type { CardRow } from "../types";

const cleanName = (op: PlannedOp) => op.name?.trim() ?? "";

export const addPersonRows: RowBuilder = (op, ctx) => {
  const name = cleanName(op);
  if (!name) return refuse("not_understood", "Name the person to add.");
  return rowsOf([ctx.row(`Add person: ${name}`, [ctx.addPerson(name)])]);
};

/**
 * The post, then one row per person with a time rule standing at this point of the card (in the store
 * before the card, or made by an earlier row): the new post is unavailable to them at the rule's
 * hours (a time rule is read back only where every post is unavailable).
 */
export const addPostRows: RowBuilder = (op, ctx) => {
  const name = cleanName(op);
  if (!name) return refuse("not_understood", "Name the post to add.");
  const add = ctx.addPost(name);
  // rules standing at this point of the card: the store's, plus those earlier rows made
  const people = [...new Set([...ctx.state.userShiftData.map((u) => u.user.id), ...peopleWithCardRules(ctx)])];
  const carried = people.flatMap((userId): CardRow[] => {
    if (ctx.isRemovedPerson(userId)) return [];
    const rules = carriedTimeRules(ctx, userId);
    if (!rules.length) return [];
    const hours = new Set(rules.flatMap((r) => [...r.hours]));
    const changes = ctx.view.roster.hours.filter((h) => hours.has(h.id)).map((h) => ctx.setAvailability(userId, add.postId, h.id, false));
    return [ctx.row(`${ctx.personName(userId)} stays unavailable ${rules.map((r) => r.label).join(", ")} on ${name}`, changes)];
  });
  return rowsOf([ctx.row(`Add post: ${name}`, [add]), ...carried]);
};

/** One row per assignment the post holds (informational: removing the post drops them), then the post itself. */
export const removePostRows: RowBuilder = (op, ctx) => {
  const { postId } = op;
  if (!postId || !ctx.posts().includes(postId) || !ctx.view.roster.posts.some((p) => p.id === postId)) return refuse("not_understood", "Name the post to remove.");
  const held = ctx.view.roster.hours.flatMap((h) => {
    const who = ctx.holder(postId, h.id);
    return who ? [ctx.row(`${ctx.personName(who)} off ${ctx.whereText(postId, h.id)}`, [], { tone: "destructive" })] : [];
  });
  return rowsOf([...held, ctx.row(`Remove post: ${ctx.postName(postId)}`, [ctx.removePost(postId)], { tone: "destructive" })]);
};

/** Cells the person holds in one roster, as destructive rows. `prefix` names a roster other than the active one. */
function cellRows(ctx: RowContext, userId: string, prefix: string): CardRow[] {
  const { roster } = ctx.view;
  const name = ctx.personName(userId);
  return roster.hours.flatMap((hour) =>
    ctx
      .posts()
      .filter((postId) => ctx.holder(postId, hour.id) === userId)
      .map((postId) => ctx.row(`${prefix}${name} off ${ctx.whereText(postId, hour.id)}`, [ctx.setCell(postId, hour.id, null)], { tone: "destructive" })),
  );
}

export const removePersonRows: RowBuilder = (op, ctx) => {
  const userId = op.personId;
  if (!userId || !ctx.state.userShiftData.some((u) => u.user.id === userId)) return refuse("not_understood", "Name the person to remove.");
  const rows: CardRow[] = [];
  const cached: CardRow[] = [];
  for (const roster of ctx.state.rosters) {
    const active = roster.id === ctx.state.activeRosterId;
    // another roster's cells are labelled from that roster's own hours
    const rosterCtx = active ? ctx : createRowContext({ state: { ...ctx.state, activeRosterId: roster.id }, view: viewOf({ ...ctx.state, activeRosterId: roster.id }, new Date(0)), newId: ctx.newId });
    rows.push(...cellRows(rosterCtx, userId, active ? "" : `${roster.name}: `));
    const cache = roster.cachedWeeklyState;
    if (cache && (cache.assignments.some((r) => r.includes(userId)) || cache.userShiftData.some((u) => u.user.id === userId))) {
      cached.push(ctx.row(`Also removed from ${roster.name}'s saved weekly layout`, [{ kind: "clear_cached_weekly", rosterId: roster.id, userId }], { tone: "destructive" }));
    }
  }
  const name = ctx.personName(userId);
  return rowsOf([...rows, ...cached, ctx.row(`Remove ${name} from the roster`, [ctx.removePerson(userId)], { tone: "destructive" })]);
};

export const unsupportedRows: RowBuilder = () => refuse("unsupported", "Named shifts and staffing counts aren't supported yet.");
