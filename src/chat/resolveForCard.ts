/**
 * Parses a command for the card builder. "X can do kitchen only" replaces X's earlier post rules, so
 * the parser's contradiction question (new allow vs. a grid-derived deny) is not asked: the command is
 * parsed again without that person's grid-derived post rules. The returned view is always the real one.
 */
import type { CommandResult } from "../harness/command";
import type { Gazetteer } from "../harness/gazetteer";
import type { ShiftState } from "../stores/shiftStore";
import { viewOf, type StoreViewResult } from "./storeView";

const isGridPostRule = (id: string, personId: string) => id.startsWith(`grid:${personId}:post_`);

export function resolveForCard(
  parse: (gaz: Gazetteer) => CommandResult,
  state: ShiftState,
  now: Date,
): { result: CommandResult; view: StoreViewResult } {
  const view = viewOf(state, now);
  let result = parse(view.gaz);
  const replaced = new Set<string>();
  for (;;) {
    const { outcome } = result;
    const personId = outcome.type === "ask" && outcome.reason === "contradiction" ? outcome.span?.id : null;
    if (!personId || replaced.has(personId)) break;
    replaced.add(personId);
    const constraints = view.gaz.constraints.filter((c) => ![...replaced].some((id) => isGridPostRule(c.id, id)));
    result = parse({ ...view.gaz, constraints });
  }
  return { result, view };
}
