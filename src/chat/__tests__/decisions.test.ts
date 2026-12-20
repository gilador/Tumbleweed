/**
 * What the history marks as chosen: the card decision (button or typed yes / no) and the question
 * option (button or typed yes / no). A card or question that ended without one is marked with neither.
 */
import { markDecisions, type ChatMessage } from "../useChatSession";
import type { Card, ChatReply, Question } from "../types";

const card = (id: string): Card => ({ id, fingerprint: "", sourceText: "", ops: [], rows: [] });
const question: Question = { id: "q1", text: "Person or post?", options: [{ label: "Person", command: "a" }, { label: "Post", command: "b" }, { label: "Cancel", command: "" }], yes: 0, no: 2 };
const msg = (id: string, reply: ChatReply): ChatMessage => ({ id, from: "app", reply });
const notice = (code: "applied" | "cancelled" | "stale" | "dropped"): ChatReply => ({ type: "notice", code, text: code });
const history = (): ChatMessage[] => [msg("m1", { type: "card", card: card("c1") }), msg("m2", { type: "question", question })];
const at = (m: ChatMessage[], id: string) => m.find((x) => x.id === id)!;

describe("markDecisions", () => {
  it("a card applied by its button or by a typed yes", () => {
    for (const input of [{ kind: "decide" } as const, { kind: "text", text: "yes" } as const]) {
      const m = markDecisions(history(), { card: card("c1") }, {}, [notice("applied")], input);
      expect(at(m, "m1").outcome).toBe("applied");
    }
  });

  it("a card cancelled by a typed no, with more after it", () => {
    const m = markDecisions(history(), { card: card("c1") }, { question }, [notice("cancelled"), { type: "question", question }], { kind: "text", text: "no, and add Ben" });
    expect(at(m, "m1").outcome).toBe("cancelled");
  });

  it("a card that went stale, was dropped or still waits: no outcome", () => {
    expect(at(markDecisions(history(), { card: card("c1") }, { card: card("c2") }, [notice("stale"), { type: "card", card: card("c2") }], { kind: "decide" }), "m1").outcome).toBeUndefined();
    expect(at(markDecisions(history(), { card: card("c1") }, {}, [notice("dropped")], { kind: "text", text: "add post x" }), "m1").outcome).toBeUndefined();
    expect(at(markDecisions(history(), { card: card("c1") }, { card: card("c1") }, [notice("cancelled")], { kind: "choose", questionId: "q1", index: 2 }), "m1").outcome).toBeUndefined();
  });

  it("a question answered by a button marks that option", () => {
    const m = markDecisions(history(), { question }, {}, [], { kind: "choose", questionId: "q1", index: 1 });
    expect(at(m, "m2").chosen).toBe(1);
  });

  it("a question answered by a typed yes / no marks the option the answer selects", () => {
    expect(at(markDecisions(history(), { question }, {}, [], { kind: "text", text: "yes" }), "m2").chosen).toBe(0);
    expect(at(markDecisions(history(), { question }, {}, [], { kind: "text", text: "No" }), "m2").chosen).toBe(2);
  });

  it("a question dropped by other text, or still waiting: nothing chosen", () => {
    expect(at(markDecisions(history(), { question }, {}, [], { kind: "text", text: "add post gate" }), "m2").chosen).toBeUndefined();
    expect(at(markDecisions(history(), { question }, { question }, [], { kind: "text", text: "yes" }), "m2").chosen).toBeUndefined();
  });
});
