/**
 * Card rows for assign, unassign and swap. Cells come from personId / postId / slotId / day and the
 * live roster; op.cells is never read (it can be stale after an edit reply).
 */
import type { PlannedOp } from "../../harness/command";
import type { CardRow } from "../types";
import { refuse, rowsOf, type Refusal, type RowBuilder, type RowContext } from "./context";

const unavailableText = (ctx: RowContext, userId: string) => `${ctx.personName(userId)} is marked unavailable there`;
const unqualifiedText = (ctx: RowContext, userId: string, missing: string[]) => `${ctx.personName(userId)} is not qualified there, missing: ${missing.join(", ")}`;

/** Why the person cannot be put in the cell (unavailable, not qualified, or both), as the row's `blocked`; {} when they can. */
function blockedFor(ctx: RowContext, userId: string, postId: string, hourId: string): Pick<CardRow, "blocked"> {
  const missing = ctx.missingQualifications(userId, postId);
  const reasons = [
    ...(ctx.isUnavailable(userId, postId, hourId) ? [unavailableText(ctx, userId)] : []),
    ...(missing.length ? [unqualifiedText(ctx, userId, missing)] : []),
  ];
  return reasons.length ? { blocked: reasons.join("; ") } : {};
}

/** Hours for the op's stated shift and day, or a refusal for a shift the roster does not have. */
function scopeHours(op: PlannedOp, ctx: RowContext): { type: "hours"; hours: string[] } | Refusal {
  const shift = ctx.shiftOf(op);
  if (shift.type === "refused") return shift;
  return { type: "hours", hours: ctx.hourIds({ slotId: shift.slotId, day: op.day ?? null }) };
}

/** "<Person> → <post>, <Day> <shift>"; one row per hour in scope. */
export const assignRows: RowBuilder = (op, ctx) => {
  const { personId, postId } = op;
  if (!personId || !postId) return refuse("not_understood", "Name the person and the post.");
  const scope = scopeHours(op, ctx);
  if (scope.type === "refused") return scope;
  const { hours } = scope;
  if (!hours.length) return refuse("not_understood", "I can't tell which shift that is. Name the day and the shift.");
  const name = ctx.personName(personId);
  return rowsOf(
    hours.map((hourId): CardRow => {
      const text = `${name} → ${ctx.whereText(postId, hourId)}`;
      const current = ctx.holder(postId, hourId);
      if (current === personId) return ctx.row(text, [], { note: "already there" });
      // another post the person holds in that hour (live roster and earlier rows): noted, not blocked
      const also = ctx.posts().filter((p) => p !== postId && ctx.holder(p, hourId) === personId);
      const change = ctx.setCell(postId, hourId, personId);
      const notes = [current ? `replaces ${ctx.personName(current)}` : null, also.length ? `${name} is also on ${also.map((p) => ctx.postName(p)).join(", ")} then` : null].filter(Boolean);
      return ctx.row(text, [change], {
        ...(current ? { tone: "warning" as const } : {}),
        ...(notes.length ? { note: notes.join("; ") } : {}),
        ...blockedFor(ctx, personId, postId, hourId),
      });
    }),
  );
};

/** "<Person> off <post>, <Day> <shift>"; one row per cell the person holds in scope (every post when none is named). */
export const unassignRows: RowBuilder = (op, ctx) => {
  const { personId } = op;
  if (!personId) return refuse("not_understood", "Name the person to take off.");
  const scope = scopeHours(op, ctx);
  if (scope.type === "refused") return scope;
  const { hours } = scope;
  const posts = op.postId ? [op.postId] : ctx.posts();
  const name = ctx.personName(personId);
  const rows = hours.flatMap((hourId) =>
    posts
      .filter((postId) => ctx.holder(postId, hourId) === personId)
      .map((postId) => ctx.row(`${name} off ${ctx.whereText(postId, hourId)}`, [ctx.setCell(postId, hourId, null)], { tone: "destructive" })),
  );
  return rows.length ? rowsOf(rows) : refuse("not_understood", `${name} has no shift there.`);
};

/** "<post>, <Day> <shift>: A → B"; one row per cell either person holds in scope. */
export const swapRows: RowBuilder = (op, ctx) => {
  const names = op.persons ?? [];
  const ids = names.map((n) => ctx.personIdByName(n));
  if (ids.length !== 2 || ids.some((id) => !id) || ids[0] === ids[1]) return refuse("not_understood", "Name the two people to swap.");
  const [a, b] = ids as [string, string];
  const scope = scopeHours(op, ctx);
  if (scope.type === "refused") return scope;
  const { hours } = scope;
  const posts = ctx.posts();
  // read every affected cell before writing any of them
  const cells = hours.flatMap((hourId) =>
    posts.flatMap((postId) => {
      const from = ctx.holder(postId, hourId);
      return from === a || from === b ? [{ postId, hourId, from, to: from === a ? b : a }] : [];
    }),
  );
  if (!cells.length) return refuse("not_understood", `${ctx.personName(a)} and ${ctx.personName(b)} have no shifts to swap there.`);
  return rowsOf(
    cells.map(({ postId, hourId, from, to }) =>
      ctx.row(`${ctx.whereText(postId, hourId)}: ${ctx.personName(from)} → ${ctx.personName(to)}`, [ctx.setCell(postId, hourId, to)], {
        ...blockedFor(ctx, to, postId, hourId),
      }),
    ),
  );
};
