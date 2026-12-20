import { englishPack as en } from "../lang/en";
import { resolveSpans } from "../resolver";
import { gaz } from "../__fixtures__/roster";

const keys = (t: string) => en.tokenize(t).map((x) => x.key);

describe("English normalization", () => {
  it("NFKC + whitespace collapse, original casing kept for display", () => {
    expect(en.normalize("  put   Ｎｏａ\ton the gate ")).toBe("put Noa on the gate");
    expect(en.tokenize("put Ｎｏａ")[1].text).toBe("Noa");
    expect(en.tokenize("put Ｎｏａ")[1].key).toBe("noa");
  });
  it("expands contractions", () => {
    expect(keys("Daniel can't work Friday")).toEqual(["daniel", "can", "not", "work", "friday"]);
    expect(keys("June cannot do nights")).toEqual(["june", "can", "not", "do", "nights"]);
    expect(keys("he won't, it isn't, she doesn't")).toEqual(["he", "will", "not", "it", "is", "not", "she", "does", "not"]);
    expect(keys("Noa can’t do gate")).toEqual(["noa", "can", "not", "do", "gate"]);
  });
  it("keeps punctuation inside names: O'Brien, Anne-Marie", () => {
    expect(en.tokenize("add Anne-Marie O'Brien").map((t) => t.text)).toEqual(["add", "Anne-Marie", "O'Brien"]);
  });
  it("strips possessive 's / ’s only as a fallback key", () => {
    expect(en.matchKey("Noa's")).toBe("noa's");
    expect(en.fallbackKeys("noa's")).toEqual(["noa"]);
    expect(en.fallbackKeys(en.matchKey("Noa’s"))).toEqual(["noa"]);
    expect(en.fallbackKeys("o'brien's")).toEqual(["o'brien"]);
    expect(en.fallbackKeys("o'brien")).toEqual([]);
  });
  it("strips leading articles before posts", () => {
    expect(en.fallbackKeys("the main gate")).toContain("main gate");
    expect(en.isArticle("the")).toBe(true);
    expect(en.isArticle("an")).toBe(true);
  });
  it("plurals only for jargon, never for names", () => {
    const t = en.tokenize("nights Fridays mornings Daniels");
    expect(en.jargonAt(t, 0)).toEqual({ kind: "slot", value: "night", length: 1 });
    expect(en.jargonAt(t, 1)).toEqual({ kind: "day", value: "5", length: 1 });
    expect(en.jargonAt(t, 2)).toEqual({ kind: "slot", value: "morning", length: 1 });
    expect(en.jargonAt(t, 3)).toBeNull();
    expect(en.fallbackKeys("daniels")).toEqual([]);
  });
});

describe("English closed jargon", () => {
  it("days with short forms", () => {
    for (const [w, d] of [["Sunday", 0], ["mon", 1], ["Tues", 2], ["wed", 3], ["Thurs", 4], ["fri", 5], ["Saturday", 6]] as const) {
      expect(en.jargonAt(en.tokenize(w), 0)).toEqual({ kind: "day", value: String(d), length: 1 });
    }
  });
  it("slot words are aliases: morning, noon/midday, afternoon, evening, night (+tonight)", () => {
    for (const [w, s] of [["morning", "morning"], ["noon", "noon"], ["midday", "noon"], ["afternoon", "afternoon"], ["evening", "evening"], ["night", "night"], ["tonight", "night"]]) {
      expect(en.jargonAt(en.tokenize(w), 0)).toEqual({ kind: "slot", value: s, length: 1 });
    }
  });
  it("post cues: post, station, position, the post called / named X", () => {
    expect(en.jargonAt(en.tokenize("post called parking lot"), 0)).toEqual({ kind: "cue", value: "post called", length: 2 });
    expect(en.jargonAt(en.tokenize("station named X"), 0)).toEqual({ kind: "cue", value: "station named", length: 2 });
    expect(en.jargonAt(en.tokenize("position"), 0)).toEqual({ kind: "cue", value: "position", length: 1 });
  });
  it("a cue alone never creates anything", () => {
    const spans = resolveSpans("add a post", gaz(), en);
    expect(spans).toEqual([]);
  });
  it("post prior is the spec's list and is a hint only", () => {
    expect(en.postPrior).toEqual(expect.arrayContaining(["gate", "main gate", "back gate", "tower", "guard tower", "watchtower", "kitchen", "field kitchen", "parking lot", "warehouse", "storage", "dining hall", "field", "fence", "bunker", "office", "guardhouse"]));
    expect(en.postPrior).toHaveLength(17);
  });
  it("default slot table (half-open intervals)", () => {
    expect(en.defaultSlots.map((s) => [s.label, s.start, s.end])).toEqual([
      ["morning", "06:00", "12:00"], ["noon", "12:00", "14:00"], ["afternoon", "14:00", "17:00"], ["evening", "17:00", "20:00"], ["night", "20:00", "06:00"],
    ]);
  });
});

describe("English ops lexicon (template-mode router)", () => {
  const g = gaz();
  const op = (t: string) => {
    const r = en.classifyOp(t, resolveSpans(t, g, en));
    return r ? (r.kind ? `${r.type}:${r.kind}` : r.type) : null;
  };
  // The implementer-written phase 0 commands (scripts/spike/data/en-commands.json), gold ops.
  const table: [string, string][] = [
    ["put Noa on the gate in the morning", "assign"],
    ["Daniel at the tower at night", "assign"],
    ["put Eve on the gate this evening", "assign"],
    ["schedule Dawn at the kitchen on Sunday", "assign"],
    ["assign June to the tower for the afternoon shift", "assign"],
    ["put Dana Tower on the kitchen at noon", "assign"],
    ["place Jonathan at the gate Friday night", "assign"],
    ["set Emmanuel on the tower tomorrow morning", "assign"],
    ["put Zebulun on the gate", "assign"],
    ["Noa on the warehouse Monday evening", "assign"],
    ["take Daniel off the tower", "unassign"],
    ["remove Noa from the gate", "unassign"],
    ["unassign Eve from the kitchen on Tuesday", "unassign"],
    ["drop Dawn from the night shift at the gate", "unassign"],
    ["take Dana Tower off the tower", "unassign"],
    ["add Zebulun", "add"],
    ["enroll Miriam", "add_person"],
    ["new person: Anne-Marie O'Brien", "add_person"],
    ["add Yosef to the team", "add_person"],
    ["remove Jonathan from the roster", "remove_person"],
    ["Daniel left, delete him", "remove_person"],
    ["June was released, take her off the roster", "remove_person"],
    ["delete Zebulun", "remove_person"],
    ["add parking lot", "add"],
    ["add post called parking lot", "add_post"],
    ["create a new station named back gate", "add_post"],
    ["add kitchen", "add"],
    ["new position: watchtower", "add_post"],
    ["remove the tower", "remove_post"],
    ["the kitchen is closed, delete that post", "remove_post"],
    ["no more gate", "remove_post"],
    ["remove the parking lot", "remove_post"],
    ["add a shift called late night from 23:00 to 03:00", "add_slot"],
    ["add an evening shift", "add_slot"],
    ["add a shift 10:00-13:00 called brunch", "add_slot"],
    ["new shift dawn patrol from 04:00 to 06:00", "add_slot"],
    ["remove the noon shift", "remove_slot"],
    ["cancel the afternoon shift", "remove_slot"],
    ["no more night shift", "remove_slot"],
    ["Daniel can't work Friday", "constraint:unavailable"],
    ["Eve is unavailable on Saturday evening", "constraint:unavailable"],
    ["Dawn is off on Monday", "constraint:unavailable"],
    ["June cannot do nights", "constraint:unavailable"],
    ["Jonathan can't do gate", "constraint:post_deny"],
    ["Daniel can't do tower on Friday nights", "constraint:post_deny"],
    ["no kitchen for her, Noa hates it", "constraint:post_deny"],
    ["Noa can't do parking lot", "constraint:post_deny"],
    ["Noa can do kitchen only", "constraint:post_allow"],
    ["Noa can only do gate", "constraint:post_allow"],
    ["Emmanuel just tower", "constraint:post_allow"],
    ["Dana Tower should only work the kitchen", "constraint:post_allow"],
    ["Noa can do the gate again", "remove_constraint"],
    ["Jonathan can do gate again", "remove_constraint"],
    ["Daniel is available Friday again", "remove_constraint"],
    ["clear Eve's restrictions", "remove_constraint"],
    ["is Noa's shift at the kitchen?", "query"],
    ["who is on the gate tonight?", "query"],
    ["when does Dawn work this week?", "query"],
    ["show the tower schedule", "query"],
    ["list everyone working the evening", "query"],
    ["is Eve on the kitchen in the evening?", "query"],
    ["remove Noa", "remove_person"],
    ["add a post", "add_post"],
    ["put Emanuel on the tower", "assign"],
    ["assign Ofer to the guard tower", "assign"],
  ];
  it.each(table)("%s -> %s", (text, gold) => {
    expect(op(text)).toBe(gold);
  });
  it("every add op has its remove op in the lexicon (symmetry rule)", () => {
    const pairs = [["add_person", "remove_person"], ["add_post", "remove_post"], ["add_slot", "remove_slot"], ["assign", "unassign"], ["constraint", "remove_constraint"]];
    const seen = new Set(table.map(([, o]) => o.split(":")[0]));
    for (const [a, r] of pairs) {
      expect(seen.has(a)).toBe(true);
      expect(seen.has(r)).toBe(true);
    }
  });
});

describe("English replies and templates", () => {
  it("reply lexicon", () => {
    expect(en.replyKind("yes")).toBe("yes");
    expect(en.replyKind("yep, go ahead")).toBe("yes");
    expect(en.replyKind("nah, cancel that")).toBe("no");
    expect(en.replyKind("no wait, keep it")).toBe("no");
    expect(en.replyKind("who is on the kitchen tomorrow?")).toBeNull();
  });
  it("renders facts from templates", () => {
    expect(en.render("card_assign", { person: "Noa", post: "gate", when: "morning" })).toBe("Noa → gate, morning");
    expect(en.render("ask_is_person", { name: "Zebulun" })).toBe("Is Zebulun a person?");
    expect(en.render("block_not_on_roster", { name: "Zebulun" })).toBe("Zebulun isn't on the roster — add it first?");
    expect(en.render("ask_did_you_mean", { name: "Emmanuel" })).toBe("Did you mean Emmanuel?");
    expect(en.render("ask_remove_scope", { name: "Noa" })).toBe("Remove Noa from the roster, or just from their shifts?");
    expect(en.render("ask_slot_hours", { label: "evening" })).toBe("The evening shift: from when to when?");
    expect(en.render("card_constraint_post_allow", { person: "Noa", posts: "kitchen" })).toBe("Noa: kitchen only");
  });
});
