/**
 * Turns the parser's non-proceed outcomes (ask, block, info, unrecognized) into a question with
 * buttons or a plain notice. Every button carries a complete command that the parser resolves
 * without asking the same thing again (a button with an empty command means "drop it").
 */
import type { CommandResult } from "../harness/command";
import { EN_DAYS, englishPack } from "../harness/lang/en";
import type { Outcome } from "../harness/resolver";
import type { SystemOne } from "../harness/types";
import { slotContaining } from "../harness/slots";
import type { ChatReply, Question, QuestionOption } from "./types";
import type { StoreViewResult } from "./storeView";

type Span = SystemOne;

export const NOT_UNDERSTOOD_TEXT =
  'I didn\'t understand that. Try: "put Noa on gate sunday morning" or "who is on tower monday".';

/**
 * A span's offsets are relative to its clause; this places it in the full text. Falls back to the
 * first occurrence of the span's words if the offsets do not land on them.
 */
function locate(result: CommandResult, text: string, span: Span): [number, number] {
  const clause = result.clauses.find((c) => c.outcome === result.outcome || (!!span && c.outcome.type !== "proceed" && "span" in c.outcome && c.outcome.span === span));
  const base = clause?.span?.[0] ?? 0;
  const [start, end] = [base + span.start, base + span.end];
  if (text.slice(start, end) === span.text) return [start, end];
  const at = text.indexOf(span.text);
  return at >= 0 ? [at, at + span.text.length] : [start, end];
}

const splice = (text: string, [start, end]: [number, number], replacement: string) => text.slice(0, start) + replacement + text.slice(end);

/**
 * The question's buttons answer it, and the answer is the confirmation. When the message held more
 * than the one thing asked about, a button runs only that part: it then shows the card instead of
 * applying, and the question says the rest is not handled.
 */
const REST_NOT_HANDLED = "I'll handle only this part. Send the rest again afterwards.";
const partial = (result: CommandResult) => result.clauses.length > 1 || result.ops.length > 1;
/** Options whose command is the whole message (one word replaced) always confirm; the others unless the message had more. */
const confirming = (options: QuestionOption[], confirms = true): QuestionOption[] =>
  options.map((o) => (o.command && confirms ? { ...o, confirms: true } : o));
const aboutPart = (text: string, result: CommandResult) => (partial(result) ? `${text} ${REST_NOT_HANDLED}` : text);

const question = (newId: () => string, text: string, options: QuestionOption[], extra: Partial<Question> = {}): ChatReply => ({
  type: "question",
  question: { id: newId(), text, options, ...extra },
});

/** A shift word ("night") that matched no single roster shift: ask which one, or say there is none. */
function shiftReply(result: CommandResult, text: string, span: Span, message: string, view: StoreViewResult, newId: () => string): ChatReply {
  const window = englishPack.defaultSlots.find((d) => d.label === span.label);
  const labels = view.gaz.slots.map((s) => s.label).join(", ");
  if (!window) return { type: "notice", code: "no_such_shift", text: message };
  const inWindow = view.gaz.slots.filter((s) => slotContaining([window], s.start));
  if (!inWindow.length) {
    return { type: "notice", code: "no_such_shift", text: `There is no ${span.label} shift. Shifts: ${labels}.` };
  }
  const at = locate(result, text, span);
  // "tonight" also meant today; keep that when the command names no other day
  const dayTyped = (text.slice(0, at[0]) + " " + text.slice(at[1])).toLowerCase().split(/[^a-z]+/).some((w) => w in EN_DAYS || w === "today" || w === "tomorrow");
  const implied = dayTyped ? null : englishPack.impliedDay?.(englishPack.matchKey(span.text));
  const prefix = implied ? `${englishPack.dayLabel?.(implied) ?? implied} ` : "";
  return question(
    newId,
    `Which ${span.label} shift?`,
    confirming(inWindow.map((s) => ({ label: s.start, command: splice(text, at, `${prefix}at ${s.start}`) }))),
  );
}

export function replyForOutcome(result: CommandResult, text: string, view: StoreViewResult, newId: () => string): ChatReply | null {
  const o: Outcome = result.outcome;
  switch (o.type) {
    case "proceed":
      return null;
    case "unrecognized":
      return { type: "notice", code: "not_understood", text: NOT_UNDERSTOOD_TEXT };
    case "info":
      return { type: "notice", code: "info", text: o.message };
    case "block": {
      const span = o.span;
      if (o.reason === "slot_not_in_roster") {
        return span ? shiftReply(result, text, span, o.message, view, newId) : { type: "notice", code: "no_such_shift", text: o.message };
      }
      const typed = span?.label.trim().toLowerCase();
      const sharing = typed ? view.gaz.people.filter((p) => p.name.trim().split(/\s+/).length > 1 && p.name.trim().split(/\s+/)[0].toLowerCase() === typed) : [];
      if (span && sharing.length >= 2) {
        const at = locate(result, text, span);
        const possessive = span.text.slice(span.label.length).startsWith("'") ? span.text.slice(span.label.length) : "";
        return question(newId, `Which ${span.label}?`, confirming(sharing.map((p) => ({ label: p.name, command: splice(text, at, p.name + possessive) }))));
      }
      if (!o.offer) return { type: "notice", code: "not_on_roster", text: o.message };
      const name = o.offer.name;
      const one = !partial(result);
      return question(newId, aboutPart(`${name} isn't on the roster.`, result), confirming([{ label: `Add ${name}`, command: `add person ${name}`, resend: text }], one));
    }
    case "ask": {
      const span = o.span;
      switch (o.reason) {
        case "is_person":
          if (span) {
            const one = !partial(result);
            return question(
              newId,
              aboutPart(`Is ${span.label} a person or a post?`, result),
              confirming([
                { label: "Add as person", command: `add person ${span.label}` },
                { label: "Add as post", command: `add post ${span.label}` },
                { label: "Cancel", command: "" },
              ], one),
            );
          }
          break;
        case "did_you_mean":
          if (span && o.options[0]) {
            const name = o.options[0];
            return question(newId, `Did you mean ${name}?`, confirming([
              { label: `Yes, ${name}`, command: splice(text, locate(result, text, span), name) },
              { label: "No", command: "" },
            ]), { yes: 0, no: 1 });
          }
          break;
        case "confirm_post":
          if (span) {
            return question(newId, aboutPart(o.message, result), confirming([
              { label: "Yes", command: `add post ${span.label}` },
              { label: "No", command: "" },
            ], !partial(result)), { yes: 0, no: 1 });
          }
          break;
        case "which":
          if (span && o.options.length) {
            return question(newId, o.message, confirming(o.options.map((name) => ({ label: name, command: splice(text, locate(result, text, span), name) }))));
          }
          break;
        case "remove_scope":
          if (span) {
            return question(newId, aboutPart(o.message, result), confirming([
              { label: "Roster", command: `remove ${span.label} from the roster` },
              { label: "Shifts only", command: `take ${span.label} off all shifts` },
            ], !partial(result)));
          }
          break;
        default:
          break;
      }
      // A choice the parser offers but no command can answer (shift names that collide with a post or
      // person, allow lists, overlapping shifts) belongs to a later stage: say so instead of asking.
      // "contradiction" is resolved before it gets here (resolveForCard); hours_no_slot has no fixed choices.
      if (o.options.length && o.reason !== "contradiction" && o.reason !== "hours_no_slot") {
        return { type: "notice", code: "unsupported", text: `${o.message} That isn't supported yet.` };
      }
      return question(newId, o.message, []);
    }
  }
}
