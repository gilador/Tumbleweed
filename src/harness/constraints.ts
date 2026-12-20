/**
 * Rule-level constraint checks (spec: Constraints). Pure functions over the gazetteer; build_diff
 * (phase 2) uses these to block an assign with a reason, e.g. "Noa: kitchen only".
 */
import type { Gazetteer } from "./gazetteer";
import type { LangPack } from "./langpack";
import type { ConstraintKind, HarnessConstraint } from "./types";

export interface AssignProbe {
  personId: string;
  postId: string;
  slotId?: string | null;
  /** 0..6 the shift STARTS on (overnight rule). */
  day?: number | null;
}

export interface Violation {
  constraint: HarnessConstraint;
  reason: string;
}

function inScope(c: HarnessConstraint, p: AssignProbe): boolean {
  if (c.day !== undefined && p.day !== undefined && p.day !== null && c.day !== p.day) return false;
  if (c.day !== undefined && (p.day === undefined || p.day === null)) return true; // unknown day: be safe
  if (c.slotId !== undefined && p.slotId && c.slotId !== p.slotId) return false;
  return true;
}

export function checkAssignment(gaz: Gazetteer, pack: LangPack, p: AssignProbe): Violation[] {
  const name = (id: string) => gaz.people.find((x) => x.id === id)?.name ?? id;
  const postName = (id: string) => gaz.posts.find((x) => x.id === id)?.name ?? id;
  const dayName = (d: number) => Object.entries(pack.days).find(([k, v]) => v === d && k.length > 3)?.[0] ?? String(d);
  const out: Violation[] = [];
  for (const c of gaz.constraints) {
    if (c.personId !== p.personId || !inScope(c, p)) continue;
    const scope = [c.day !== undefined ? dayName(c.day) : null, c.slotId ? gaz.slots.find((s) => s.id === c.slotId)?.label : null]
      .filter(Boolean)
      .join(" ");
    if (c.kind === "unavailable") {
      out.push({ constraint: c, reason: `${name(c.personId)}: unavailable${scope ? " " + scope : ""}` });
    } else if (c.kind === "post_deny" && c.postIds.includes(p.postId)) {
      out.push({ constraint: c, reason: `${name(c.personId)}: never ${postName(p.postId)}${scope ? " " + scope : ""}` });
    } else if (c.kind === "post_allow" && !c.postIds.includes(p.postId)) {
      out.push({ constraint: c, reason: `${name(c.personId)}: ${c.postIds.map(postName).join(", ")} only` });
    }
  }
  return out;
}

/** A new allow and deny for the same person and post contradict: ask, don't merge. */
export function contradicts(existing: HarnessConstraint[], next: Pick<HarnessConstraint, "personId" | "kind" | "postIds">): HarnessConstraint[] {
  const opposite: Partial<Record<ConstraintKind, ConstraintKind>> = { post_allow: "post_deny", post_deny: "post_allow" };
  const opp = opposite[next.kind];
  if (!opp) return [];
  return existing.filter((c) => c.personId === next.personId && c.kind === opp && c.postIds.some((id) => next.postIds.includes(id)));
}

/** post_allow lists that would become empty if a post were removed (spec: ask). */
export function allowListsEmptiedBy(gaz: Gazetteer, postId: string): HarnessConstraint[] {
  return gaz.constraints.filter((c) => c.kind === "post_allow" && c.postIds.length === 1 && c.postIds[0] === postId);
}

/**
 * Constraints a remove_constraint utterance refers to ("Jonathan can do gate again" -> his gate
 * deny/allow; "Daniel is available Friday again" -> his Friday unavailability; "clear Eve's
 * restrictions" -> all of hers).
 */
export function matchingConstraints(gaz: Gazetteer, q: { personId: string; postId?: string | null; day?: number | null; slotId?: string | null }): HarnessConstraint[] {
  return gaz.constraints.filter((c) => {
    if (c.personId !== q.personId) return false;
    if (q.postId) return c.kind !== "unavailable" && c.postIds.includes(q.postId);
    if (q.day !== undefined && q.day !== null) return c.kind === "unavailable" && c.day === q.day;
    if (q.slotId) return c.slotId === q.slotId;
    return true;
  });
}
