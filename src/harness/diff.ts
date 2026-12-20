/**
 * Minimal, pure card builder for the ops that need more than one change per card (swap, add + a
 * follow-up op) plus the simple assign / unassign / constraint rows they reuse. This is the
 * model-independent core of phase 2's build_diff: it reads the gazetteer and returns what a card
 * WOULD change. It never writes; applying a card (after Yes) is phase 2.
 */
import { checkAssignment, contradicts } from "./constraints";
import type { Gazetteer } from "./gazetteer";
import type { LangPack } from "./langpack";
import type { ResolveResult } from "./resolver";
import type { ConstraintKind, HarnessAssignment, SystemOne } from "./types";

/** "new:<name>" refers to a person the same card adds. */
export type PersonRef = string;

export type Change =
  | { op: "add_person"; name: string; ref: PersonRef }
  | { op: "assign" | "unassign"; personId: PersonRef; postId: string; slotId: string | null; day: string | null; hourId?: string }
  | { op: "constraint"; personId: PersonRef; kind: ConstraintKind; postIds: string[]; day?: string; slotId?: string; replaces: string[] };

export interface CardLine {
  text: string;
  /** Changes applied together (a swap line = unassign + assign on one cell). */
  changes: Change[];
  /** Constraint reasons that block this line, e.g. "Noa: kitchen only". */
  reasons: string[];
  blocked: boolean;
}

export interface Card {
  title: string;
  lines: CardLine[];
  /** Every card waits for an explicit Yes; nothing is written before it. */
  requiresYes: true;
  /** Set when the card has nothing to change (e.g. no shifts to swap). */
  info?: string;
}

const first = (spans: SystemOne[], kind: string) => spans.find((s) => s.kind === kind);
const numericDay = (d: string | null | undefined) => (d && /^\d$/.test(d) ? Number(d) : null);

function whenLabel(spans: SystemOne[]): string | undefined {
  const parts = [first(spans, "day")?.label, first(spans, "slot")?.label].filter(Boolean);
  return parts.length ? parts.join(" ") : undefined;
}

export function buildDiff(res: ResolveResult, gaz: Gazetteer, pack: LangPack): Card | null {
  if (res.outcome.type !== "proceed" || !res.op) return null;
  const { op, spans } = res;
  const persons = spans.filter((s) => s.kind === "person" && s.id);
  const posts = spans.filter((s) => s.kind === "post" && s.id);
  const slot = first(spans, "slot");
  const day = first(spans, "day");
  const slotId = slot?.id ?? null;
  const dayId = day?.id ?? null;
  const when = whenLabel(spans);
  const personName = (id: string) => (id.startsWith("new:") ? id.slice(4) : gaz.people.find((p) => p.id === id)?.name ?? id);
  const postName = (id: string) => gaz.posts.find((p) => p.id === id)?.name ?? id;
  const slotLabel = (id: string | null) => (id ? gaz.slots.find((s) => s.id === id)?.label ?? null : null);

  const assignLine = (personId: PersonRef, postId: string): CardLine => {
    const reasons = personId.startsWith("new:") ? [] : checkAssignment(gaz, pack, { personId, postId, slotId, day: numericDay(dayId) }).map((v) => v.reason);
    return {
      text: pack.render("card_assign", { person: personName(personId), post: postName(postId), when }),
      changes: [{ op: "assign", personId, postId, slotId, day: dayId }],
      reasons,
      blocked: reasons.length > 0,
    };
  };
  const constraintLine = (personId: PersonRef, kind: ConstraintKind): CardLine => {
    const postIds = posts.map((p) => p.id!);
    // a post rule has no time scope unless one was typed; existing time rules are untouched
    const scoped = kind === "unavailable" ? { ...(dayId ? { day: dayId } : {}), ...(slotId ? { slotId } : {}) } : {};
    const replaces = personId.startsWith("new:") ? [] : contradicts(gaz.constraints, { personId, kind, postIds }).map((c) => c.id);
    const key = kind === "post_allow" ? "card_constraint_post_allow" : kind === "post_deny" ? "card_constraint_post_deny" : "card_constraint_unavailable";
    return {
      text: pack.render(key, { person: personName(personId), posts: postIds.map(postName).join(", "), when: kind === "unavailable" ? when : undefined }),
      changes: [{ op: "constraint", personId, kind, postIds, ...scoped, replaces }],
      reasons: [],
      blocked: false,
    };
  };

  switch (op.type) {
    case "assign": {
      const lines = persons.flatMap((p) => posts.map((q) => assignLine(p.id!, q.id!)));
      return { title: lines.map((l) => l.text).join("; "), lines, requiresYes: true };
    }
    case "unassign": {
      const lines = persons.flatMap((p) => posts.map((q): CardLine => ({
        text: pack.render("card_unassign", { person: p.label, post: q.label, when }),
        changes: [{ op: "unassign", personId: p.id!, postId: q.id!, slotId, day: dayId }],
        reasons: [],
        blocked: false,
      })));
      return { title: lines.map((l) => l.text).join("; "), lines, requiresYes: true };
    }
    case "constraint": {
      if (!persons[0]) return null;
      const line = constraintLine(persons[0].id!, op.kind ?? pack.constraintKind(res.text, spans) ?? "unavailable");
      return { title: line.text, lines: [line], requiresYes: true };
    }
    case "swap": {
      if (persons.length !== 2) return null;
      const [a, b] = [persons[0].id!, persons[1].id!];
      const d = numericDay(dayId);
      const inScope = (x: HarnessAssignment) =>
        (!slotId || x.slotId === slotId) && (d === null || !gaz.hasDates || x.day === d);
      const lines: CardLine[] = [];
      const swapCell = (from: string, to: string, cell: HarnessAssignment) => {
        const reasons = checkAssignment(gaz, pack, { personId: to, postId: cell.postId, slotId: cell.slotId, day: cell.day }).map((v) => v.reason);
        const at = [postName(cell.postId), slotLabel(cell.slotId)].filter(Boolean).join(", ");
        lines.push({
          text: `${at}: ${personName(from)} → ${personName(to)}`,
          changes: [
            { op: "unassign", personId: from, postId: cell.postId, slotId: cell.slotId, day: cell.day === null ? null : String(cell.day), hourId: cell.hourId },
            { op: "assign", personId: to, postId: cell.postId, slotId: cell.slotId, day: cell.day === null ? null : String(cell.day), hourId: cell.hourId },
          ],
          reasons,
          blocked: reasons.length > 0,
        });
      };
      for (const x of gaz.assignments.filter((x) => x.personId === a && inScope(x))) swapCell(a, b, x);
      for (const x of gaz.assignments.filter((x) => x.personId === b && inScope(x))) swapCell(b, a, x);
      const title = pack.render("card_swap", { a: personName(a), b: personName(b), when });
      return lines.length
        ? { title, lines, requiresYes: true }
        : { title, lines, requiresYes: true, info: pack.render("info_nothing_to_swap", { a: personName(a), b: personName(b), when }) };
    }
    case "add_person": {
      const target = spans.find((s) => s.kind === "unknown");
      if (!target) return null;
      const name = pack.nameCase?.(target.label) ?? target.label;
      const ref = `new:${name}`;
      const lines: CardLine[] = [{ text: pack.render("card_add_person", { name }), changes: [{ op: "add_person", name, ref }], reasons: [], blocked: false }];
      let rest: string | null = null;
      if (op.then?.type === "assign" && posts[0]) {
        lines.push(assignLine(ref, posts[0].id!));
        rest = `assign to ${posts.map((p) => p.label).join(", ")}${when ? `, ${when}` : ""}`;
      } else if (op.then?.type === "constraint" && posts.length) {
        lines.push(constraintLine(ref, op.then.kind ?? "post_allow"));
        rest = op.then.kind === "post_deny" ? `never ${posts.map((p) => p.label).join(", ")}` : `${posts.map((p) => p.label).join(", ")} only`;
      }
      const title = rest ? pack.render("card_add_person_then", { name, rest }) : lines[0].text;
      return { title, lines, requiresYes: true };
    }
    default:
      return null; // remaining ops: phase 2
  }
}
