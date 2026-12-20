/**
 * Prompt for the proposer (zero-/few-shot pilot). The few-shot examples are OWN data on a toy roster
 * (not from any dev or blind set). The roster context lists names only: the model copies words, the
 * deterministic layer grounds them.
 */
import type { EvalFixture, EvalOp } from "../plan/evalTypes";
import type { Ir } from "./ir";

export const SYSTEM = `You turn a shift manager's message into JSON for a roster app. Output ONLY JSON.
{"reply": "yes"|"no"|"none", "clauses": [ ... ]}
reply (only when there is a pending card): "yes" approves it, "no" rejects it, "edit" changes it (then give the FULL changed card as clauses); else "none".
One clause per action. People, posts and shifts already in the roster are NEVER added: use add_person/add_post/add_shift only for something new the message creates. Copy names, posts, days and shifts as written (fix obvious typos to the roster spelling). hours only when the message itself gives clock times. Replace pronouns (him, her, there, that shift) with what they refer to. "" or [] = not said.
Clause types:
assign {who[],post[],day[],shift[],hours}; unassign {who[],post[],day[],shift[],except[]} (who [] + post = clear that post);
swap {who[2],day[],shift[]}; move {who[],from,to,day[],shift[]} (to another post); transfer {from,to,post[],day[],shift[]} (one person's shifts given to another);
add_person {name}; add_post {name}; add_shift {name,hours}; remove_person {who}; remove_post {post}; remove_shift {shift};
unavailable {who[],day[],shift[],hours,only,every} (only=true: "only works X"; every=true: every week);
available_again {who[],day[],shift[]}; post_deny {who[],post[]}; post_allow {who[],post[]} ("only X"); lift_post_rule {who[],post[]};
staffing {post ("" = every post),n,day[],shift[],hours};
query {q,who,post,day,shift} q: free|assignments|conflicts|pending_card|restrictions|gaps|people|posts|shifts|staffing|aggregate;
undo {n}; unsupported {text} (anything the app cannot do: messages, emails, orders, opinions).
Separate pairings: "X on A monday and B tuesday" = two assign clauses. Corrections ("no wait", "actually", "scratch that"): output only the final version.`;

export interface Shot { roster: string; text: string; ir: Ir }
const R = "People: Ada, Ben, Cal, Dov. Posts: gate, dock, tower. Shifts: morning, evening, night. Today: Sunday.";
const E = (op: string, o: Record<string, unknown>) => ({ op, ...o }) as Ir["clauses"][number];
export const SHOTS: Shot[] = [
  { roster: R, text: "put cal on the dock tuesday morning and dov on the gate wednesday night", ir: { reply: "none", clauses: [E("assign", { who: ["Cal"], post: ["dock"], day: ["tuesday"], shift: ["morning"], hours: "" }), E("assign", { who: ["Dov"], post: ["gate"], day: ["wednesday"], shift: ["night"], hours: "" })] } },
  { roster: R, text: "take ada off everything except the gate, and give her dock shift to ben", ir: { reply: "none", clauses: [E("unassign", { who: ["Ada"], post: [], day: [], shift: [], except: ["gate"] }), E("assign", { who: ["Ben"], post: ["dock"], day: [], shift: [], hours: "" })] } },
  { roster: R, text: "ben can't do fridays and cal only works nights", ir: { reply: "none", clauses: [E("unavailable", { who: ["Ben"], day: ["friday"], shift: [], hours: "", only: false, every: true }), E("unavailable", { who: ["Cal"], day: [], shift: ["night"], hours: "", only: true, every: false })] } },
  { roster: R, text: "add a post called the boathouse and keep dov off it", ir: { reply: "none", clauses: [E("add_post", { name: "boathouse" }), E("post_deny", { who: ["Dov"], post: ["boathouse"] })] } },
  { roster: R, text: "new shift brunch 10-13, then who's free saturday evening?", ir: { reply: "none", clauses: [E("add_shift", { name: "brunch", hours: "10-13" }), E("query", { q: "free", who: "", post: "", day: "saturday", shift: "evening" })] } },
  { roster: R, text: "swap ada and ben monday. scratch that, swap ada and cal monday", ir: { reply: "none", clauses: [E("swap", { who: ["Ada", "Cal"], day: ["monday"], shift: [] })] } },
  { roster: R, text: "hire Zoe and put her on the tower thursday evening", ir: { reply: "none", clauses: [E("add_person", { name: "Zoe" }), E("assign", { who: ["Zoe"], post: ["tower"], day: ["thursday"], shift: ["evening"], hours: "" })] } },
  { roster: R, text: "the gate needs 2 people every night; text the team about it", ir: { reply: "none", clauses: [E("staffing", { post: "gate", n: 2, day: [], shift: ["night"], hours: "" }), E("unsupported", { text: "text the team about it" })] } },
  { roster: `${R} Pending card: assign Cal to dock tuesday morning.`, text: "no, make it wednesday", ir: { reply: "edit", clauses: [E("assign", { who: ["Cal"], post: ["dock"], day: ["wednesday"], shift: ["morning"], hours: "" })] } },
  { roster: `${R} Pending card: assign Cal to dock tuesday morning.`, text: "yes", ir: { reply: "yes", clauses: [] } },
  { roster: R, text: "who works the most hours this week?", ir: { reply: "none", clauses: [E("query", { q: "aggregate", who: "", post: "", day: "", shift: "" })] } },
  { roster: R, text: "undo that", ir: { reply: "none", clauses: [E("undo", { n: 1 })] } },
];

/** Source words of each shot clause (IR v2). */
const SHOT_SRC: string[][] = [
  ["put cal on the dock tuesday morning", "dov on the gate wednesday night"],
  ["take ada off everything except the gate", "give her dock shift to ben"],
  ["ben can't do fridays", "cal only works nights"],
  ["add a post called the boathouse", "keep dov off it"],
  ["new shift brunch 10-13", "who's free saturday evening?"],
  ["swap ada and cal monday"],
  ["hire Zoe", "put her on the tower thursday evening"],
  ["the gate needs 2 people every night", "text the team about it"],
  ["make it wednesday"],
  [],
  ["who works the most hours this week?"],
  ["undo that"],
];
export const SYSTEM_SRC_NOTE = `\nEvery clause starts with "src": the exact words of the message it comes from (copied, not invented). No clause without its own words in the message.`;
export const SHOTS_SRC: Shot[] = SHOTS.map((s, i) => ({ ...s, ir: { ...s.ir, clauses: s.ir.clauses.map((c, k) => { const { op, ...rest } = c as Record<string, unknown>; return { op, src: SHOT_SRC[i][k] ?? "", ...rest } as unknown as Ir["clauses"][number]; }) } }));

const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const wd = (iso: string) => WD[new Date(iso + "T00:00:00Z").getUTCDay()];

/** Roster context: names only, plus the pending card in words. */
export function rosterContext(fx: EvalFixture): string {
  const name = (id: string) => fx.people.find((p) => p.id === id)?.name ?? fx.posts.find((p) => p.id === id)?.name ?? fx.slots.find((s) => s.id === id)?.name ?? id;
  const op = (o: EvalOp): string => {
    const x = o as unknown as Record<string, unknown>;
    if (o.type === "assign" || o.type === "unassign") return `${o.type} ${name(o.personId)} to ${name(o.postId)} ${wd(o.date).toLowerCase()} ${name(o.slotId)}`;
    return [o.type, ...["personId", "postId", "slotId", "name"].filter((k) => x[k]).map((k) => name(String(x[k])))].join(" ");
  };
  const shifts = fx.slots.map((s) => (s.start ? `${s.name} (${s.start}-${s.end})` : s.name)).join(", ");
  let r = `People: ${fx.people.map((p) => p.name).join(", ")}. Posts: ${fx.posts.map((p) => p.name).join(", ")}. Shifts: ${shifts}. Today: ${wd(fx.today)}.`;
  if (fx.pending) r += ` Pending card: ${fx.pending.ops.slice(0, 6).map(op).join("; ")}.`;
  return r;
}

export type ChatTurn = { role: "system" | "user" | "assistant"; content: string };
export function buildMessages(text: string, fx: EvalFixture, shots = SHOTS, src = false): ChatTurn[] {
  const m: ChatTurn[] = [{ role: "system", content: src ? SYSTEM + SYSTEM_SRC_NOTE : SYSTEM }];
  for (const s of shots) { m.push({ role: "user", content: `${s.roster}\nMessage: ${s.text}` }); m.push({ role: "assistant", content: JSON.stringify(s.ir) }); }
  m.push({ role: "user", content: `${rosterContext(fx)}\nMessage: ${text}` });
  return m;
}
