/**
 * The parser seam: one interface the session calls. Stage 1 has a single implementation, the rules
 * parser in src/harness (resolveCommand); a trained model can replace it later behind the same shape.
 */
import { resolveCommand, type CommandResult, type PlannedOp } from "../harness/command";
import type { Gazetteer } from "../harness/gazetteer";
import { englishPack } from "../harness/lang/en";

export interface ParseOptions {
  /** The waiting card's ops; null or absent when no card waits. */
  pending?: PlannedOp[] | null;
  /** Weekday index of today (0 = Sunday). */
  today?: number;
  /** Weekend days (0 = Sunday); defaults to the language pack's. */
  weekendDays?: number[];
}

export interface Parser {
  parse(text: string, gaz: Gazetteer, opts: ParseOptions): CommandResult;
}

export const rulesParser: Parser = {
  parse: (text, gaz, opts) => resolveCommand(text, gaz, englishPack, opts),
};
