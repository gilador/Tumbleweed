/** The model path's replies in Hebrew (the English ones are pinned in replyFromResponse.test.ts). */
import { SUNDAY_NOON } from "../../__fixtures__/state";
import type { ShiftState } from "../../../stores/shiftStore";
import type { Change, Note, NotDone, PlannerResponse } from "../contractTypes";
import { fixtureFromStore } from "../fixtureFromStore";
import { replyFromResponse, type ModelReply } from "../replyFromResponse";
import { en, he, languageOf, stringsFor } from "../strings";
import { recorded, roster24, roster7d } from "../__fixtures__/session-helpers";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

function render(response: PlannerResponse, state: ShiftState = roster7d()): ModelReply {
  const { fixture, maps } = fixtureFromStore(state, SUNDAY_NOON);
  let n = 0;
  return replyFromResponse(response, { state, fixture, maps, newId: () => `id${++n}`, sourceText: "x", language: "he" });
}
const fromRecorded = (name: string) => {
  const r = recorded(name);
  return render(r.response, r.roster === "7d" ? roster7d() : roster24());
};
/** Every text a reply shows, one string per row / notice / answer / question (with its buttons). */
const shown = (out: ModelReply): string[] =>
  out.replies.flatMap((r) => {
    if (r.type === "card") return r.card.rows.map((row) => [row.text, row.note, ...(row.details ?? []), row.warning, row.blocked].filter(Boolean).join(" | "));
    if (r.type === "question") return [[r.question.text, ...r.question.options.map((o) => `[${o.label}]`)].join(" ")];
    return [r.text];
  });
type CardResponse = Extract<PlannerResponse, { kind: "card" }>;
const card = (over: Partial<CardResponse>): PlannerResponse => ({ kind: "card", changes: [], notes: [], not_done: [], blocked: [], confirmable: true, answers: [], ...over });
const PUT_DAWN: Change = { op: "set_cell", post: "post_kitchen", day: "tuesday", shift: "06:00", person: "u_dawn" };

describe("Hebrew: cards", () => {
  it.each([
    ["reply-assign-range", ["שיבוץ: Noa ← gate, ראשון ושלישי עד חמישי, בוקר", "החלפה בעמדה gate: Noa במקום Daniel, שני, בוקר | באותה משמרת יש גם שיבוץ של Noa בעמדה tower (שני, בוקר)."]],
    ["reply-cant-work", ["אי־זמינות: Noa, שישי (כל המשמרות)"]],
    ["reply-blocked", ["שיבוץ: Eve ← kitchen, שישי, לילה | אי־זמינות של Eve בזמן הזה (שישי, לילה)."]],
    ["reply-offer-add-answered", ["הוספת איש צוות: Ami", "שיבוץ: Ami ← kitchen, שני, אחר הצהריים"]],
    ["reply-add-post-carry", ["הוספת עמדה: Parking", "נשארת אי־זמינות: Eve בעמדה Parking, שישי (כל המשמרות)"]],
    ["reply-remove-person", ["הסרת איש צוות: Daniel | גם השיבוץ של Daniel יוסר."]],
    ["reply-skipped", ["שיבוץ: Dawn ← kitchen, ראשון עד חמישי ושבת (כל המשמרות) | דילוג: שישי (כל המשמרות)."]],
    ["reply-still-holds", ["אי־זמינות: Daniel, שני (כל המשמרות) | השיבוץ של Daniel בזמן הזה לא מוסר."]],
    ["reply-read-as", ['שיבוץ: Jonathan ← tower, רביעי, לילה | הבנתי "jonatan" בתור Jonathan.']],
    ["reply-24h", ["שיבוץ: Noa ← gate, לילה"]],
    ["reply-swap", ["החלפה בעמדה gate: Noa במקום Daniel, שני, בוקר", "החלפה בעמדה tower: Daniel במקום Noa, שני, בוקר"]],
  ])("%s", (name, expected) => {
    expect(shown(fromRecorded(name))).toEqual(expected);
  });

  it("a person who lacks a required qualification: names it, and one the team's list does not have", () => {
    const s = roster7d();
    const requiring = (ids: string[]): ShiftState => ({
      ...s,
      qualifications: [{ id: "q-bar", name: "ברמן" }, { id: "q-car", name: "נהיגה" }],
      rosters: s.rosters.map((r) => ({ ...r, posts: r.posts.map((p) => (p.id === "post_kitchen" ? { ...p, requirements: ids.map((qualificationId) => ({ qualificationId, level: "required" as const })) } : p)) })),
    });
    const blocked = (ids: string[]) => shown(render(card({ changes: [PUT_DAWN] }), requiring(ids)));
    expect(blocked(["q-bar"])).toEqual(["שיבוץ: Dawn ← kitchen, שלישי, בוקר | אצל Dawn חסרה הסמכה: ברמן."]);
    expect(blocked(["q-bar", "q-car"])).toEqual(["שיבוץ: Dawn ← kitchen, שלישי, בוקר | אצל Dawn חסרה הסמכה: ברמן, נהיגה."]);
    expect(blocked(["q-gone"])).toEqual(["שיבוץ: Dawn ← kitchen, שלישי, בוקר | אצל Dawn חסרה הסמכה: הסמכה לא מזוהה."]);
  });

  it("take off, remove post, re-open, post rules, the whole week", () => {
    const state = roster7d();
    const { fixture } = fixtureFromStore(state, SUNDAY_NOON);
    const week = fixture.shifts.flatMap((s) =>
      ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((day) => ({ op: "set_availability" as const, person: "u_dawn", post: "post_kitchen", day, shift: s.start, available: false })),
    );
    const out = render(
      card({
        changes: [
          { op: "set_cell", post: "post_gate", day: "monday", shift: "06:00", person: null },
          { op: "set_availability", person: "u_eve", post: "post_gate", day: "friday", shift: "06:00", available: true },
          { op: "set_availability", person: "u_eve", post: "post_tower", day: "friday", shift: "06:00", available: true },
          { op: "set_availability", person: "u_eve", post: "post_kitchen", day: "friday", shift: "06:00", available: true },
          { op: "set_availability", person: "u_eve", post: "post_kitchen", day: "friday", shift: "14:00", available: true },
          ...week,
          { op: "remove_post", post: "post_tower" },
        ],
      }),
      state,
    );
    expect(shown(out)).toEqual([
      "הסרה משיבוץ: Daniel, עמדה gate, שני, בוקר",
      "זמינות מחדש: Eve, שישי, בוקר",
      "זמינות מחדש: Eve בעמדה kitchen, שישי, אחר הצהריים",
      "אי־זמינות: Dawn בעמדה kitchen, כל השבוע",
      "הסרת עמדה: tower | שיבוץ אחד בעמדה יוסר יחד עם העמדה.",
    ]);
  });
});

describe("Hebrew: notes", () => {
  const rows = (notes: Note[], changes: Change[] = [PUT_DAWN]) => shown(render(card({ changes, notes })));

  it("replaces, also_on with two posts", () => {
    expect(rows([{ key: "replaces", post: "post_kitchen", day: "tuesday", shift: "06:00", person: "u_jonathan", by: "u_dawn" }])).toEqual([
      "שיבוץ: Dawn ← kitchen, שלישי, בוקר | החלפה בעמדה kitchen: Dawn במקום Jonathan, שלישי, בוקר.",
    ]);
    expect(rows([{ key: "also_on", person: "u_dawn", post: "post_kitchen", day: "tuesday", shift: "06:00", others: ["post_gate", "post_tower"] }])).toEqual([
      "שיבוץ: Dawn ← kitchen, שלישי, בוקר | באותה משמרת יש גם שיבוץ של Dawn בעמדות gate, tower (שלישי, בוקר).",
    ]);
  });

  it("still_unavailable, ambiguous_rule, similar_exists, an unknown note", () => {
    const open: Change = { op: "set_availability", person: "u_eve", post: "post_gate", day: "friday", shift: "06:00", available: true };
    expect(
      rows(
        [
          { key: "still_unavailable", person: "u_eve", post: "post_kitchen", day: null, shift: null },
          { key: "still_unavailable", person: "u_eve", post: null, day: "saturday", shift: null },
          { key: "still_unavailable", person: "u_eve", post: null, day: null, shift: "22:00" },
          { key: "ambiguous_rule", person: "u_eve" },
        ],
        [open],
      ),
    ).toEqual([
      "זמינות מחדש: Eve בעמדה gate, שישי, בוקר | עדיין אי־זמינות בעמדה kitchen. עדיין אי־זמינות: שבת. עדיין אי־זמינות: משמרות לילה. אצל Eve הכול היה חסום, אז לא ברור איזו הגבלה הכוונה להסיר. נפתחות מחדש רק השעות שצוינו.",
    ]);
    expect(rows([{ key: "similar_exists", new: "new:Emanuel", similar: ["u_emmanuel"] }, { key: "brand_new" }], [{ op: "add_person", key: "new:Emanuel", name: "Emanuel" }])).toEqual([
      "הוספת איש צוות: Emanuel | שם דומה כבר קיים בסגל: Emmanuel. יש הערה נוספת שאינה מוצגת.",
    ]);
  });
});

describe("Hebrew: not done, answers, questions, refusals", () => {
  it("every why key", () => {
    const line = (why: string, extra: Partial<NotDone> = {}): NotDone => ({ action: "assign", target: { people: ["u_noa"], posts: ["post_gate"] }, why, said: null, ...extra });
    const out = render(
      card({
        confirmable: false,
        not_done: [
          line("not_on_roster", { action: "unassign", target: { people: ["zebulun"], posts: ["post_tower"] } }),
          line("already_on_roster", { action: "add_person", target: { people: ["u_noa"] } }),
          line("nothing_to_do", { action: "unassign", target: { people: "all" } }),
          line("no_days"),
          line("no_such_shift"),
          line("no_feasible_pairing"),
          line("two_in_one_shift", { target: { people: ["u_noa", "u_eve"], posts: ["post_tower"] }, cells: [{ post: "post_tower", day: "monday", shift: "06:00" }] }),
          line("scoped_post_rule", { action: "cant_do" }),
          line("custom_shift", { action: "not_supported", target: {}, said: "משמרת בשם לילה מאוחר" }),
          line("outside_period", { action: "not_supported", target: {}, said: null }),
          line("move", { action: "not_supported", target: {}, said: "העבר את המשמרות של נועה" }),
          line("condition", { action: "not_supported", target: {}, said: "רק אם יש מקום" }),
          line("other", { action: "not_supported", target: {}, said: "משהו אחר" }),
          line("mystery", { action: "not_supported", target: {}, said: "לטוס לירח" }),
        ],
      }),
    );
    expect(shown(out)).toEqual([
      "לא בוצע: הסרה משיבוץ של Zebulun בעמדה tower. Zebulun: לא בסגל.",
      "לא בוצע: הוספה של Noa. השם הזה כבר בסגל.",
      "לא בוצע: הסרה משיבוץ של כולם. אין מה לשנות.",
      "לא בוצע: שיבוץ של Noa בעמדה gate. לסגל הזה אין ימים. אפשר להשמיט את היום, או לעבור לתצוגה השבועית.",
      "לא בוצע: שיבוץ של Noa בעמדה gate. אין משמרת כזאת. המשמרות הן: בוקר, אחר הצהריים ולילה.",
      "לא בוצע: שיבוץ של Noa בעמדה gate. אין חלוקה לעמדות שמתאימה: יש אי־זמינות, או שתיווצר כפילות באותה משמרת.",
      "לא בוצע: שיבוץ של Noa, Eve בעמדה tower. בכל עמדה יש מקום לאחד בלבד בכל משמרת, וכאן יוצאים שניים באותה משמרת (tower, שני, בוקר). השיבוץ הקיים נשאר.",
      "לא בוצע: סימון אי־זמינות של Noa בעמדה gate. עדיין אין תמיכה בהגבלה לעמדה אחת בימים או במשמרות מסוימים.",
      'לא בוצע: "משמרת בשם לילה מאוחר". עדיין אין תמיכה במשמרות עם שם ושעות משלהן.',
      "לא בוצע: חלק מההודעה. זה מחוץ לתקופה של הסגל הזה.",
      'לא בוצע: "העבר את המשמרות של נועה". עדיין אין תמיכה בהעברת כל המשמרות מאחד לאחר. אפשר להשתמש בהחלפה.',
      'לא בוצע: "רק אם יש מקום". עדיין אין תמיכה בבקשות עם תנאי ("רק אם ...").',
      'לא בוצע: "משהו אחר". עדיין אין תמיכה בזה.',
      'לא בוצע: "לטוס לירח". לא הצלחתי לבצע את "לטוס לירח".',
    ]);
  });

  it("answers", () => {
    expect(shown(fromRecorded("reply-answer"))).toEqual(["שני: בוקר: Daniel (gate), Noa (tower)"]);
    const out = render({
      kind: "answer",
      notes: [],
      not_done: [],
      answers: [
        { query: "who_is_free", on: "roster", rows: [{ post: null, day: "monday", shift: "06:00", person: "u_dawn" }, { post: null, day: "monday", shift: "22:00", person: "u_eve" }] },
        { query: "shifts_of", on: "roster", rows: [{ post: "post_tower", day: "monday", shift: "06:00", person: "u_noa" }] },
        { query: "who_is_on", on: "roster", rows: [] },
        { query: "who_is_free", on: "roster", rows: [] },
      ],
    });
    expect(shown(out)).toEqual(["שני: בוקר: Dawn; לילה: Eve", "שני: tower, בוקר", "אין שיבוצים שם.", "אין זמינות בזמן הזה."]);
    const withCard = render(card({ changes: [PUT_DAWN], answers: [{ query: "who_is_on", on: "card", rows: [{ post: "post_kitchen", day: "tuesday", shift: "06:00", person: "u_dawn" }] }] }));
    expect(shown(withCard)[1]).toBe("אם הכרטיס יאושר:\nשלישי: בוקר: Dawn (kitchen)");
  });

  it("every question reason, and the button labels", () => {
    const q = (reason: string, choices: Extract<PlannerResponse, { kind: "question" }>["choices"] = [], state?: ShiftState) =>
      shown(render({ kind: "question", reason, answer_mode: choices.length ? "choices" : "free_text", said: "dana", choices }, state))[0];
    expect(q("person_or_post", [{ key: "person" }, { key: "post" }])).toBe('"dana": איש צוות או עמדה? [איש צוות] [עמדה]');
    expect(q("remove_scope", [{ key: "from_roster" }, { key: "from_shifts" }])).toBe("להסיר את dana מהסגל, או רק מהשיבוצים? [מהסגל] [רק מהשיבוצים]");
    expect(shown(fromRecorded("reply-pairing"))).toEqual(["מי לאיזו עמדה? [Noa ← gate, Dawn ← kitchen] [Noa ← kitchen, Dawn ← gate]"]);
    expect(q("pairing")).toBe('מי לאיזו עמדה? אפשר לכתוב, למשל "נועה בשער, דן במגדל".');
    expect(q("no_referent")).toBe('למי או למה הכוונה: "dana"? אפשר לכתוב את התשובה.');
    expect(q("contradiction")).toBe("בהודעה יש שני דברים סותרים. למה הכוונה? אפשר לכתוב את התשובה.");
    expect(q("time_unplaceable")).toBe("לא הצלחתי למקם את השעה. באיזה יום ובאיזו משמרת? אפשר לכתוב את התשובה.");
    expect(q("which_action")).toBe("איזה חלק בכרטיס לשנות? אפשר לכתוב את התשובה.");
    expect(q("which_person", [{ use: "u_dawn" }, { use: "u_daniel" }])).toBe('למי הכוונה: "dana"? [Dawn] [Daniel]');
    expect(q("which_person")).toBe('למי הכוונה: "dana"? אפשר לכתוב את השם המלא.');
    expect(q("which_post", [{ use: "post_gate" }])).toBe('לאיזו עמדה הכוונה: "dana"? [gate]');
    expect(shown(fromRecorded("reply-offer-add"))).toEqual(["Ami לא בסגל. להוסיף את Ami לסגל? [הוספת Ami]"]);
    expect(q("create_or_reuse", [{ create: "Dana" }, { use: "u_dawn" }])).toBe('"dana": איש צוות חדש, או שם שכבר בסגל? אפשר גם לכתוב שם מהסגל. [הוספת Dana] [Dawn]');
    expect(q("create_or_reuse")).toBe('"dana": איש צוות חדש, או שם שכבר בסגל? אפשר לכתוב שם מהסגל, או שם חדש.');
    expect(q("which_day_and_shift")).toBe("באיזה יום ובאיזו משמרת? אפשר לכתוב את התשובה.");
    expect(q("which_day_and_shift", [], roster24())).toBe("באיזה יום ובאיזו משמרת? [בוקר] [אחר הצהריים] [לילה]");
    expect(q("which_day_and_shift", [{ slot: { day: null, shift: "22:00" } }], roster24())).toBe("באיזה יום ובאיזו משמרת? [לילה (22:00)]");
    expect(q("no_shift_matches")).toBe("אין משמרת שמתאימה לשעה הזאת. המשמרות הן: בוקר, אחר הצהריים ולילה. אפשר לכתוב את התשובה.");
    expect(q("day_outside_period")).toBe("היום הזה מחוץ לתקופה של הסגל. לאיזה יום הכוונה? אפשר לכתוב את התשובה.");
  });

  it("refusals and the empty-roster notice", () => {
    expect(shown(fromRecorded("reply-nothing-to-do"))).toEqual(["אין מה לשנות: הסגל כבר נראה כך."]);
    expect(shown(render({ kind: "refusal", reason: "invalid_forms", said: null }))).toEqual(["לא הבנתי את זה."]);
    expect(shown(render({ kind: "refusal", reason: "not_on_roster", said: "zebulun" }))).toEqual(["Zebulun: לא בסגל."]);
    expect(shown(render(card({ changes: [PUT_DAWN] }), { ...roster7d(), userShiftData: [] }))).toEqual(["קודם צריך להוסיף אנשי צוות, עמדות ומשמרות."]);
  });
});

describe("Hebrew: the text sets", () => {
  it("both sets have the same keys", () => {
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });

  it("days, shift words, lists, the language helper, panel texts", () => {
    expect(["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map(he.dayName)).toEqual(["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"]);
    expect(["morning", "noon", "afternoon", "evening", "night", "A", "06:00"].map(he.shiftWord)).toEqual(["בוקר", "צהריים", "אחר הצהריים", "ערב", "לילה", "A", "06:00"]);
    expect(he.wordList(["ראשון", "שלישי", "רביעי"])).toBe("ראשון, שלישי ורביעי");
    expect(he.wordList(["06:00", "22:00"])).toBe("06:00 ו-22:00");
    expect(he.list(["Noa", "Dan"])).toBe("Noa, Dan");
    expect([languageOf("he"), languageOf("he-IL"), languageOf("en-US"), languageOf(undefined)]).toEqual(["he", "he", "en", "en"]);
    expect(stringsFor(undefined)).toBe(en);
    expect([he.readyGpu, he.readyCpu, he.downloading("312", "1,024"), he.starting, he.reading, he.retry, he.modeRules, he.modeModel]).toEqual([
      "מודל LLM מקומי מוכן להפעלה",
      "מודל LLM מקומי מוכן להפעלה · מעבד רגיל (איטי יותר)",
      "הורדת המודל: 312 מתוך 1,024 מגה-בייט",
      "המודל בטעינה…",
      "בקריאה…",
      "לנסות שוב",
      "כללים",
      "מודל",
    ]);
  });
});
