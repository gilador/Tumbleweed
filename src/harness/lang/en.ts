/**
 * English LangPack (spec: "English LangPack").
 *
 * Normalization: NFKC + whitespace collapse; lowercase for matching only; contractions expanded
 * (can't -> can not, cannot, won't, isn't, doesn't, ...); possessive 's / ’s stripped only as a
 * fallback after the plain key misses the roster; plurals only for jargon, never for names;
 * O'Brien and Anne-Marie stay intact.
 */
import type { CommandLang, JargonHit, LangPack, TemplateArgs, TemplateKey, Token } from "../langpack";
import type { ConstraintKind, OpGuess } from "../types";

const CONTRACTIONS: Record<string, string[]> = {
  "can't": ["can", "not"],
  cannot: ["can", "not"],
  "won't": ["will", "not"],
  "isn't": ["is", "not"],
  "doesn't": ["does", "not"],
  "don't": ["do", "not"],
  "aren't": ["are", "not"],
  "wasn't": ["was", "not"],
  "shouldn't": ["should", "not"],
  "couldn't": ["could", "not"],
  "he's": ["he", "is"],
  "she's": ["she", "is"],
  "it's": ["it", "is"],
  "who's": ["who", "is"],
  "what's": ["what", "is"],
  // typed without the apostrophe (chat style: "daniel cant do nights"). "wont"/"well"/"its" are
  // real words and stay as they are.
  cant: ["can", "not"],
  dont: ["do", "not"],
  doesnt: ["does", "not"],
  isnt: ["is", "not"],
  arent: ["are", "not"],
  wasnt: ["was", "not"],
  shouldnt: ["should", "not"],
  couldnt: ["could", "not"],
  wouldnt: ["would", "not"],
  "wouldn't": ["would", "not"],
  whos: ["who", "is"],
  whats: ["what", "is"],
  thats: ["that", "is"],
  hes: ["he", "is"],
  shes: ["she", "is"],
  "you're": ["you", "are"],
  youre: ["you", "are"],
  "i'm": ["i", "am"],
  "they're": ["they", "are"],
  theyre: ["they", "are"],
  "we're": ["we", "are"],
  "let's": ["let", "us"],
  "there's": ["there", "is"],
  theres: ["there", "is"],
  "hasn't": ["has", "not"],
  hasnt: ["has", "not"],
  "haven't": ["have", "not"],
  havent: ["have", "not"],
  "mustn't": ["must", "not"],
  "didn't": ["did", "not"],
  didnt: ["did", "not"],
};

export const EN_DAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

/**
 * Relative days. The value is a symbolic day id ("today", "tomorrow", "this_week"); the graph turns
 * it into a weekday from the clock (7d mode) or ignores it (24h mode). Typed short forms included.
 */
export const EN_RELATIVE_DAYS: Record<string, string> = {
  today: "today",
  tonight: "today", // also the night slot; see impliedDay
  tomorrow: "tomorrow",
  tmrw: "tomorrow",
  tmr: "tomorrow",
  tmrow: "tomorrow",
  tomorow: "tomorrow",
  tommorow: "tomorrow",
  tommorrow: "tomorrow",
  tonite: "today",
};
/** Two-token relative scopes ("this week", "next week"). */
const EN_RELATIVE_SCOPES: Record<string, string> = { "this week": "this_week", "next week": "next_week", "all week": "this_week", "whole week": "this_week", "entire week": "this_week" };

/** Slot words: default aliases for the store's slots, not a closed slot list. */
const SLOT_WORDS: Record<string, string> = {
  morning: "morning",
  dawn: "morning",
  noon: "noon",
  midday: "noon",
  afternoon: "afternoon",
  evening: "evening",
  night: "night",
  tonight: "night",
  overnight: "night",
  nite: "night",
  tonite: "night",
};

/** Post cues: stripped; a cue alone never creates anything. Longest first. */
const CUES: string[][] = [
  ["post", "called"], ["post", "named"],
  ["station", "called"], ["station", "named"],
  ["position", "called"], ["position", "named"],
  ["post"], ["station"], ["position"],
];

export const EN_POST_PRIOR: readonly string[] = [
  "gate", "main gate", "back gate", "tower", "guard tower", "watchtower", "kitchen", "field kitchen",
  "parking lot", "warehouse", "storage", "dining hall", "field", "fence", "bunker", "office", "guardhouse",
];

const ARTICLES = new Set(["the", "a", "an", "this", "that", "these", "those"]);

/**
 * Function words and closed op/query vocabulary. They never become unknown spans. Kept closed and
 * explicit; anything not here and not a roster/jargon/prior hit is a candidate name.
 */
const STOP = new Set([
  // articles / determiners / pronouns / prepositions / conjunctions
  "the", "a", "an", "this", "that", "these", "those", "my", "your", "his", "her", "its", "their", "our",
  "he", "she", "it", "they", "them", "him", "me", "i", "you", "we", "us",
  "on", "at", "to", "in", "into", "from", "for", "of", "with", "by", "until", "till", "between", "as",
  "and", "or", "but", "so", "if", "then", "than", "also", "too", "now", "up", "out", "over", "about",
  // verbs / auxiliaries / negation
  "is", "are", "was", "were", "be", "been", "am", "do", "does", "did", "done", "can", "could", "will",
  "would", "should", "shall", "may", "might", "must", "not", "no", "never", "has", "have", "had",
  "work", "works", "working", "worked", "go", "goes", "going", "want", "wants", "like", "likes",
  "hate", "hates", "let", "make", "get", "keep", "wait", "least", "minimum", "starts", "start", "begins",
  // ops lexicon (closed jargon; routing happens in classifyOp)
  "put", "assign", "assigned", "unassign", "schedule", "scheduled", "place", "set", "remove", "delete",
  "drop", "take", "off", "add", "enroll", "new", "create", "open", "cancel", "close", "closed", "clear",
  "lift", "left", "released", "release", "quit", "again", "only", "just", "more", "allowed", "available",
  "unavailable", "free", "busy", "swap", "switch", "trade", "exchange", "restriction", "restrictions", "constraint", "constraints", "limit", "limits", "rule", "rules",
  // query lexicon
  "who", "whom", "when", "what", "which", "where", "how", "many", "show", "list", "see", "tell",
  "everyone", "everybody", "anyone", "someone", "all", "any",
  // roster nouns / slot nouns / time words
  "roster", "team", "staff", "person", "people", "shift", "shifts", "slot", "slots", "called", "named",
  "week", "weekend", "day", "days", "hours", "hour", "time",
  // "new guy, Ido": role nouns before a name are never part of it
  "guy", "guys", "girl", "member", "soldier", "volunteer", "recruit",
  // replies
  "yes", "yep", "yeah", "sure", "ok", "okay", "please", "thanks", "nah", "nope", "actually", "first",
  // chat filler and light words: never a name, never "X isn't on the roster"
  "pls", "plz", "thx", "thanks", "thank", "ty", "hey", "hi", "hello", "um", "umm", "uh", "uhh", "hmm", "lol",
  "btw", "tbh", "imo", "asap", "rn", "idk", "fyi", "k", "kk", "u", "ur", "ya", "yo", "guess", "think",
  "maybe", "probably", "really", "kinda", "sorta", "basically", "anyway", "anyways", "anymore", "tho",
  "though", "still", "already", "instead", "else", "there", "here", "around", "away", "back", "again",
  "today", "good", "fine", "great", "perfect", "cool", "nice", "right", "well", "even", "ever", "very",
  "use", "used", "using", "need", "needs", "needed", "while", "at", "being", "got", "gonna", "wanna",
  "everything", "nothing", "whole", "every", "each", "both", "other", "others", "else", "some", "own",
  "approve", "approved", "lgtm", "confirm", "confirmed", "go", "ahead", "it", "one", "ones", "more",
  "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "couple", "few", "extra",
  "places", "spot", "spots", "duty", "duties", "schedule", "schedules", "rota", "calendar", "list",
  "from", "onto", "over", "until", "after", "before", "starting", "anymore", "longer", "good", "now",
  // ops lexicon, wider coverage (routing in classifyOp)
  "pop", "move", "moves", "transfer", "reassign", "give", "hand", "cover", "covers", "covering",
  "ban", "bans", "banned", "bar", "barred", "block", "blocked", "unban", "unblock", "lifted", "exclude",
  "forbid", "restrict", "restricted", "restricting", "limited", "exclusively", "mark", "pull", "fire",
  "fired", "kick", "scrap", "ditch", "rid", "leaving", "leaves", "hire", "hired", "onboard", "setup",
  "guard", "guards", "worker", "staffer", "hire", "kid", "someone", "somebody", "weekends", "people",
  "persons", "members", "gone", "except", "down", "stay", "stays", "staying", "sit", "help", "handle", "start",
  "come", "comes", "check", "look", "looks", "ship", "yesterday", "always", "sure", "gaps", "gap", "holes", "empty",
  "uncovered", "unfilled", "missing", "vacant", "coverage", "negative", "unschedule", "deschedule", "unbook", "wipe",
  "system", "app", "database", "crew", "rather", "cheers", "ta", "appreciated", "much", "thanks!", "bump", "both", "away", "dropping", "cut", "longer", "booked", "book", "stick", "get", "rid", "named", "around", "absent", "sick", "leave", "vacation", "sub", "replace",
]);

const TIME_RE = /^\d{1,2}(?::\d{2})?(?:am|pm)?$/;
const TOKEN_RE = /[\p{L}\p{N}]+(?:['’\-:.][\p{L}\p{N}]+)*/gu;

function nfkc(s: string): string {
  return s.normalize("NFKC");
}

function keyOf(s: string): string {
  return nfkc(s).toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim();
}

/** Singular form for jargon lookup only. */
function singular(k: string): string | null {
  if (k.endsWith("s") && k.length > 3) return k.slice(0, -1);
  return null;
}

function jargonSingle(k: string): JargonHit | null {
  // "wednesday's clinic shift", "tonight's": a possessive day / slot word is still that word
  if (/'s$/.test(k) && k.length > 3) return jargonSingle(k.slice(0, -2));
  if (k !== "tonight" && k !== "tonite" && k in EN_RELATIVE_DAYS) return { kind: "day", value: EN_RELATIVE_DAYS[k], length: 1 };
  if (k in SLOT_WORDS) return { kind: "slot", value: SLOT_WORDS[k], length: 1 };
  if (k in EN_DAYS) return { kind: "day", value: String(EN_DAYS[k]), length: 1 };
  const s = singular(k);
  if (s && s in SLOT_WORDS) return { kind: "slot", value: SLOT_WORDS[s], length: 1 };
  if (s && s in EN_DAYS && s.length > 3) return { kind: "day", value: String(EN_DAYS[s]), length: 1 };
  return null;
}

const T: Record<TemplateKey, (a: TemplateArgs) => string> = {
  card_assign: (a) => `${a.person} → ${a.post}${a.when ? `, ${a.when}` : ""}`,
  card_unassign: (a) => `Remove ${a.person} from ${a.post}${a.when ? `, ${a.when}` : ""}`,
  card_add_person: (a) => `Add person: ${a.name}`,
  card_add_post: (a) => `Add post: ${a.name}`,
  card_remove_person: (a) => `Remove ${a.name} from the roster`,
  card_remove_post: (a) => `Remove post: ${a.name}`,
  card_add_slot: (a) => `Add shift: ${a.label} (${a.start}–${a.end})`,
  card_remove_slot: (a) => `Remove shift: ${a.label}`,
  card_constraint_unavailable: (a) => `${a.person}: unavailable${a.when ? ` ${a.when}` : ""}`,
  card_constraint_post_deny: (a) => `${a.person}: never ${a.posts}${a.when ? ` (${a.when})` : ""}`,
  card_constraint_post_allow: (a) => `${a.person}: ${a.posts} only${a.when ? ` (${a.when})` : ""}`,
  card_remove_constraint: (a) => `${a.person}: remove restriction${a.what ? ` (${a.what})` : ""}`,
  card_swap: (a) => `Swap ${a.a} ↔ ${a.b}${a.when ? `, ${a.when}` : ""}`,
  card_add_person_then: (a) => `Add ${a.name} as a person and ${a.rest}?`,
  ask_swap_who: () => "Swap who with whom?",
  info_nothing_to_swap: (a) => `${a.a} and ${a.b} have no shifts to swap${a.when ? ` ${a.when}` : ""}.`,
  ask_is_person: (a) => `Is ${a.name} a person?`,
  ask_confirm_post: (a) => `Add ${a.name} as a post?`,
  ask_did_you_mean: (a) => `Did you mean ${a.name}?`,
  ask_which: (a) => `Which one did you mean: ${(a.options as string[]).join(" or ")}?`,
  ask_which_post: () => "Which post?",
  ask_which_person: () => "Who?",
  ask_slot_hours: (a) => `${a.label ? `The ${a.label} shift: from` : "From"} when to when?`,
  ask_slot_label: () => "What should the shift be called?",
  ask_slot_overlap: (a) => `${a.label} overlaps ${(a.overlaps as string[]).join(" and ")}. Add it anyway?`,
  ask_label_collision: (a) => `"${a.label}" is already a ${a.kind} name. Use it as a shift name anyway?`,
  ask_remove_scope: (a) => `Remove ${a.name} from the roster, or just from ${a.pronoun ?? "their"} shifts?`,
  ask_add_what: () => "Who or what should I add?",
  ask_allow_list_empties: (a) => `${a.post} is ${a.person}'s only allowed post. Remove the "${a.post} only" rule, or keep ${a.person} unable to work any post?`,
  ask_contradiction: (a) => `${a.person} already has "${a.existing}". Replace it with "${a.next}"?`,
  block_not_on_roster: (a) => `${a.name} isn't on the roster — add it first?`,
  block_slot_not_in_roster: (a) => `There is no ${a.name} shift in this roster.`,
  info_post_exists: (a) => `The post ${a.name} already exists.`,
  info_person_exists: (a) => `${a.name} is already on the roster.`,
  info_slot_exists: (a) => `The ${a.name} shift already exists.`,
  ask_which_day: (a) => `Which day${a.what ? ` for ${a.what}` : ""}?`,
  ask_which_slot: (a) => `Which shift${a.when ? ` on ${a.when}` : ""}${a.what ? ` for ${a.what}` : ""}?`,
  ask_which_day_slot: (a) => `Which day and shift${a.what ? ` for ${a.what}` : ""}?`,
  ask_uncovered: (a) => `I can't do "${a.text}" here. Do the rest without it, or rephrase?`,
  ask_edit_what: () => "What should I change on the card?",
  ask_nothing_matches: (a) => `Nothing matches: ${a.what}. Did you mean something else?`,
  card_staffing: (a) => `${a.post} needs ${a.count}${a.when ? `, ${a.when}` : ""}`,
  card_remove_constraint_line: (a) => `${a.person}: remove "${a.what}"`,
};

const has = (t: string, re: RegExp) => re.test(t);
/** Removal verbs with their inflections (remove / delete / drop / cut / scrap / ...). */
const REMOVE_V = String.raw`(remov(e|es|ed|ing)|delet(e|es|ed|ing)|drop(s|ped|ping)?|cut(s|ting)?|scrap(s|ped|ping)?|ditch(es|ed|ing)?|kill(s|ed|ing)?|cancel(s|led|ed|ling|ing)?|ax|axe|axed|rid|eliminat(e|es|ed|ing)|shut|shutting|clos(e|es|ed|ing)|wipe|wiped|retire|retired|discontinue|discontinued)`;
/** Unassign verbs (person off a duty). */
const UNASSIGN_V = String.raw`(unassign|unschedule|deschedule|unbook|pull|clear|wipe|free up|bump)`;

const keysOf = (text: string) => " " + englishPack.tokenize(text).map((x) => x.key).join(" ") + " ";
const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const FILLER_EXTRA = new Set(["shift", "shifts", "slot", "slots", "post", "posts", "opening", "creating", "adding", "making", "starting", "launching", "setting", "another", "least"]);

/** Command layer (command.ts): clause connectors, reply edits, name slots, typo targets. */
export const EN_CMD: CommandLang = {
  strongSplit: /\s*(?:;|(?<!\d)\.(?=\s|$)|!|\?(?=\s+\S)|,?\s*\band then\b|,?\s*\band also\b|,?\s*\bthen\b|,?\s*\balso\b|,?\s*\bplus\b|,?\s*\bas well as\b|,?\s*\bafter that\b|,?\s*\boh and\b|,?\s*\band (?=(?:can you |could you |please )?(?:tell|show|let) me\b))\s*/gi,
  weakSplit: /\s*(?:,\s*and\b|,|\band\b|&)\s*/gi,
  opCue(text) {
    const t = keysOf(text);
    return /\b(put|assign|schedule|place|pop|add|remove|delete|drop|take|swap|switch|trade|move|transfer|ban|bar|block|keep|never|only|just|unassign|create|enroll|fire|kick|cancel|clear|lift|unban|restrict|mark|pull|scrap|ditch|give|send|set|new|unavailable|available|off|away|busy|out|needs?|who|what|when|where|which|show|list|can|could|will|should|must|is|are)\b/.test(t.trim()) &&
      !/^ (on|at|in|to|for|from|with)\b/.test(t);
  },
  lexicon: [
    "assign", "schedule", "remove", "delete", "unassign", "swap", "switch", "trade", "transfer", "available",
    "unavailable", "restriction", "restrictions", "shift", "shifts", "roster", "people", "person", "please",
    "morning", "mornings", "afternoon", "afternoons", "evening", "evenings", "night", "nights", "tonight",
    "tomorrow", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "weekend",
    "weekends", "cancel", "except", "again", "only", "never", "allowed", "station", "position", "anymore",
    "cant", "dont", "wont", "isnt", "doesnt", "shouldnt", "unassign", "constraint", "available",
  ],
  nameBefore: new Set(["put", "assign", "schedule", "place", "pop", "remove", "take", "swap", "switch", "trade",
    "ban", "bar", "block", "unassign", "move", "fire", "let", "keep", "give", "kick", "add", "enroll", "and", "for",
    "called", "named", "get", "restrict", "unban", "mark", "pull", "clear", "between", "send", "is", "hire", "book"]),
  nameAfter: new Set(["on", "to", "off", "at", "from", "is", "are", "can", "will", "should", "has", "and", "only", "does",
    "do", "works", "goes", "gets", "takes", "covers", "into", "onto", "was", "isn't", "would", "could", "must", "wants", "needs", "may", "nights", "mornings"]),
  pronouns: new Set(["him", "her", "them", "he", "she", "they"]),
  splitReply(text) {
    const yes = String.raw`yes please|yes|yep|yeah|yup|ya|sure thing|sure|ok|okay|alright|all right|do it|go ahead|go for it|confirmed|confirm|correct|approved|approve|lgtm|sounds good|looks good|perfect|great|fine|ship it|works for me|good|y`;
    const no = String.raw`no thanks|no|nope|nah|negative|cancel that|cancel it|cancel|don't|do not|stop|never mind|nevermind|forget it|scrap that|hold off|wait|keep it|reject`;
    const m = new RegExp(String.raw`^\s*(${no}|${yes})\b[\s,.;:!—–-]*(.*)$`, "i").exec(text.normalize("NFKC"));
    if (!m) return null;
    const head = m[1].toLowerCase();
    const answer = new RegExp(String.raw`^(${no})$`, "i").test(head) ? "no" : "yes";
    return { answer, rest: m[2].trim() };
  },
  editMarker: /\b(but|instead|rather|make it|make that|change|not|use|move it|give it|put it|swap it|switch it|except|actually)\b/i,
  negators: new Set(["not", "instead of", "rather than", "no"]),
  weekendWord: /\b(weekends?|week-ends?)\b/i,
  weekendDays: [5, 6],
  rangeWords: new Set(["to", "through", "thru", "till", "until", "-", "–"]),
  sharedScope: new Set(["both", "all", "each", "everyone", "same"]),
  moveFrom: new Set(["from", "off"]),
  moveTo: new Set(["to", "onto", "into"]),
  replacement: /^\s*(?:and\s+)?(?:put\s+)?([\p{L}' -]+?)\s+(?:on|in|instead|takes over|covers(?: it)?|steps in)\s*$/iu,
  staffing(text) {
    const t = keysOf(text);
    const m = / (?:needs?|requires?|wants?|has|have|get) (\d+|one|two|three|four|five|six|someone|somebody|a person|an? guard|at least (\d+|one|two|three))/.exec(t);
    if (!m) return null;
    const w = (m[2] ?? m[1]).replace(/^at least /, "");
    const count = /^\d+$/.test(w) ? Number(w) : NUM[w] ?? 1;
    const around = / (24 7|24\/7|around the clock|all day and night|day and night|24 hours|always|at all times) /.test(t) || /24\s*\/\s*7/.test(text);
    const allDays = around || / (every|each) (day|night|morning|evening|afternoon|shift) | daily | nightly /.test(t);
    return { count, hours: around ? "24/7" : null, allDays };
  },
  isFiller(key) {
    return FILLER_EXTRA.has(key);
  },
  correction(text) {
    const out: { index: number; end: number; scratch: boolean }[] = [];
    const src = text.normalize("NFKC");
    // only after something was said (index > 0); "no," needs commas on both sides so "no clinic, no lobby" is not one
    const re = /(?:\s*[,.;!:—–-]+\s*|\s+)(?:\.\.\.\s*)?(no wait|wait,? no|no,? wait|wait|sorry,? i meant|sorry,? i mean|sorry|i meant|i mean|actually,? make (?:it|that)|actually|make that|make it|scratch that|forget that|correction|no(?=\s*,))\b[\s,:;.]*/gi;
    for (const m of src.matchAll(re)) {
      const i = m.index ?? 0;
      if (i === 0 || !/[\p{L}\p{N}]/u.test(src.slice(0, i))) continue;
      const word = m[1].toLowerCase();
      // "make it/that" only as a correction after a comma/period ("... actually make that the depot")
      if ((word === "make it" || word === "make that" || word === "wait" || word === "actually") && !/[,.;!:—–-]|\.\.\./.test(m[0])) continue;
      out.push({ index: i, end: i + m[0].length, scratch: /scratch that|forget that/.test(word) });
    }
    return out;
  },
  negationOnly(text) {
    return /^\s*(?:but\s+|and\s+)?(?:not|never on|except|excluding|other than|apart from)\b/i.test(text.normalize("NFKC"));
  },
  exceptWords: ["except", "excluding", "but not", "other than", "apart from", "besides", "not", "everything but", "all but", "anything but", "everywhere but"],
  exceptionRewrite(text) {
    const m = /^(.*?)\b(?:can|could|is able to|may)\s+(?:work|do|cover|take|be on)\s+(?:all week|the whole week|every day|any day|any post|every post|anything|any shift|every shift|all shifts|any station|everything|all posts)(?:\s+\w+)?\s+(?:except(?: for)?|but|other than|apart from|besides)\s+(.+)$/i.exec(text.normalize("NFKC"));
    if (!m) return null;
    return `${m[1]}can not work ${m[2]}`.replace(/\s+/g, " ").trim();
  },
  acknowledgement(text) {
    const t = keysOf(text);
    return / (is|are|'s) (fine|ok|okay|good|alright|all right)( though| tho| anyway)? $/.test(t) && !/ (again|now|can|available) /.test(t);
  },
  undo(text) {
    const t = keysOf(text).trim().replace(/^(please|pls|ok|okay|hey|oops|oh) /, "").replace(/ (please|pls|thanks)$/, "");
    if (!/^(undo|revert|roll back|rollback|take (that|it) back|reverse|cancel the last change|go back)\b/.test(t)) return null;
    if (!/^(undo|revert|roll back|rollback|take (that|it) back|reverse|cancel the last change|go back)( (that|it|this|the last( (change|one|card|thing|edit))?|my last( (change|one|edit))?|last (change|one|edit)|the last (two|2|three|3) (changes|ones|edits)|(two|2|three|3) changes|that last change|everything i just did))*$/.test(t)) return null;
    const n = / (two|2) /.test(` ${t} `) ? 2 : / (three|3) /.test(` ${t} `) ? 3 : 1;
    return n;
  },
  queryKind(text) {
    const t = keysOf(text);
    if (/ (most|least|fewest|fair|fairly|unfair|balanced?|evenly|how many hours|total|average|busiest|overtime|print|export|download|spreadsheet|pdf) /.test(t)) return { kind: "aggregate" };
    if (/ (on the card|pending|approving|the card say|card|remind me what) /.test(t)) return { kind: "pending" };
    if (/ (double[- ]?book\w*|double booked|booked twice|twice|clash\w*|conflicts?|overlap\w*|in two places) /.test(t)) return { kind: "conflicts" };
    if (/ (short|understaffed|under staffed|gaps?|holes?|uncovered|unfilled|unstaffed|missing people|below) /.test(t)) return { kind: "gaps" };
    if (/ how many (people|persons|guards|staff) (does|do|should|must|is|are) | staffing | (requirement|requirements|minimum) /.test(t)) return { kind: "staffing" };
    if (/ (restriction|restrictions|constraint|constraints|rule|rules|limits?|limitations?|blocked from|banned from) /.test(t)) return { kind: "constraints" };
    if (/ (who is on the (team|roster|list|crew)|who do we have|everyone on the (team|roster)|list (the |all )?(people|persons|names|team|staff|crew)|who is in the (team|unit)|(list|show) (me )?(the )?(team|roster members)) /.test(t)) return { kind: "roster", entity: "person" };
    if (/ (what|which|list|show) (me )?(the |all )?(posts|stations|positions)( do we have| are there| exist)?|what posts /.test(t)) return { kind: "roster", entity: "post" };
    if (/ (what|which|list|show) (me )?(the |all )?(shifts|slots)( do we have| are there| exist)? /.test(t) && !/ (does|do|has|have|is) (?!we |you |i )[^ ]+ (have|on|working) /.test(t)) return { kind: "roster", entity: "slot" };
    if (/ (free|available|around|can cover|could cover|can take|could take|not working|nothing on|spare|idle) /.test(t)) return { kind: "free" };
    return { kind: "assignments" };
  },
  queryPrefix: /^\s*(?:(?:and|also|so|ok|okay|then|now|please|pls|hey|quick question|q)[,:]?\s+)*(?:(?:can|could) you\s+)?(?:tell me|show me|let me know|let me see|i want to know|i need to know|find out|check)\s+/i,
  refs: {
    post: /\b(?:there|(?:on|to|in|at|onto|into|off|from)\s+it|(?:on|to|at|off)\s+that\s+(?:post|station))\b/i,
    shift: /\b(?:the same shift|same shift|that shift|this shift|(?:his|her|their) shift|the same slot|that slot|the same time|same time)\b/i,
    too: /\b(?:too|as well|also)\s*[.!]?\s*$/i,
    sameDay: /\b(?:the same day|same day|that day|that same day)\b/i,
    giveShift: /^\s*(?:and\s+)?(?:give|hand|pass|assign)\s+(?:that|the|his|her|their|this|those)\s+(?:[a-z]+\s+){0,2}?(?:shift|shifts|slot|spot|duty)\s+to\s+(.+?)\s*$|^\s*(?:and\s+)?(?:put|stick|get)\s+(.+?)\s+(?:on it|there)(?:\s+instead)?\s*$|^\s*(?:and\s+)?(.+?)\s+(?:takes it|takes that|takes over|covers it|covers that|gets it)\s*$/i,
  },
  timeRange(text) {
    const src = text.normalize("NFKC");
    const T = String.raw`(\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?|noon|midnight)`;
    const m = new RegExp(String.raw`\b(?:from\s+|between\s+)?${T}\s*(?:-|–|to|till|until|thru|through|and)\s*${T}(?!\s*(?:people|persons|guards))`, "i").exec(src);
    if (!m) return null;
    const conv = (raw: string, other?: string): string | null => {
      const r = raw.trim().toLowerCase().replace(/\./g, "");
      if (r === "noon") return "12:00";
      if (r === "midnight") return "00:00";
      const mm = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(r);
      if (!mm) return null;
      let h = Number(mm[1]);
      const min = Number(mm[2] ?? 0);
      let ap: string | undefined = mm[3];
      if (!ap && other) ap = /pm/.test(other) ? "pm" : undefined;
      if (ap === "pm" && h < 12) h += 12;
      if (ap === "am" && h === 12) h = 0;
      if (h > 24 || min > 59) return null;
      return `${String(h % 24).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
    };
    // a bare pair like "2-3" with no colon/am/pm and both <= 12 is often a count or a day range; require a time look
    const looksTime = /:|am|pm|noon|midnight|from|between/i.test(m[0]) || Number(m[1]) > 12 || Number(m[2]) > 12 || /\b(\d{1,2})\s*(?:-|–)\s*(\d{1,2})\b/.test(m[0]);
    // "friday 9 to 11": right after a day word it is hours, not a count
    const afterDay = /\b(to|till|until)\b/i.test(m[0]) && /\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\s+$|\b(today|tomorrow|tonight)\s+$/i.test(src.slice(0, m.index));
    if (!looksTime && !afterDay) return null;
    const start = conv(m[1], m[2]), end = conv(m[2]);
    if (!start || !end || start === end) return null;
    return { start, end, index: m.index, length: m[0].length };
  },
  recurringDay(text, a, b) {
    const src = text.normalize("NFKC");
    const word = src.slice(a, b).toLowerCase();
    const before = src.slice(Math.max(0, a - 12), a).toLowerCase();
    return (/s$/.test(word) && !/'s$/.test(word) && !/(tues|thurs|wednes)$/.test(word.replace(/day$/, ""))) || /\b(every|each|all)\s+$/.test(before);
  },
  recurringWeekend(text) {
    return /\bweekends\b|\bevery weekend\b|\bon weekends\b/i.test(text.normalize("NFKC"));
  },
};

export const englishPack: LangPack = {
  lang: "en",
  dir: "ltr",

  normalize(text) {
    return nfkc(text).replace(/\s+/g, " ").trim();
  },

  tokenize(text) {
    const out: Token[] = [];
    const src = nfkc(text);
    for (const m of src.matchAll(TOKEN_RE)) {
      const surface = m[0];
      const start = m.index ?? 0;
      const k = keyOf(surface);
      const exp = CONTRACTIONS[k];
      if (exp) {
        for (const piece of exp) out.push({ text: surface, key: piece, start, end: start + surface.length });
      } else {
        out.push({ text: surface, key: k, start, end: start + surface.length });
      }
    }
    return out;
  },

  matchKey(text) {
    return keyOf(text)
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
      .replace(/\s+/g, " ");
  },

  fallbackKeys(key) {
    const out: string[] = [];
    // possessive: "noa's" -> "noa", "o'brien's" -> "o'brien"; "james'" -> "james"
    const words = key.split(" ");
    const last = words[words.length - 1];
    if (/'s$/.test(last)) out.push([...words.slice(0, -1), last.slice(0, -2)].join(" "));
    else if (/s'$/.test(last)) out.push([...words.slice(0, -1), last.slice(0, -1)].join(" "));
    // leading articles before posts: "the main gate" -> "main gate"
    if (words.length > 1 && ARTICLES.has(words[0])) out.push(words.slice(1).join(" "));
    return out;
  },

  jargonAt(tokens, i) {
    const k = tokens[i]?.key;
    if (!k) return null;
    const two = `${k} ${tokens[i + 1]?.key ?? ""}`;
    if (two in EN_RELATIVE_SCOPES) return { kind: "day", value: EN_RELATIVE_SCOPES[two], length: 2 };
    for (const cue of CUES) {
      if (cue.every((w, j) => tokens[i + j]?.key === w || singular(tokens[i + j]?.key ?? "") === w)) {
        return { kind: "cue", value: cue.join(" "), length: cue.length };
      }
    }
    const j = jargonSingle(k);
    if (j) return j;
    if (STOP.has(k) || TIME_RE.test(k)) return { kind: "stop", value: k, length: 1 };
    return null;
  },

  isArticle(key) {
    return ARTICLES.has(key);
  },

  postPrior: EN_POST_PRIOR,
  defaultSlots: [
    { label: "morning", aliases: ["morning", "dawn"], start: "06:00", end: "12:00" },
    { label: "noon", aliases: ["noon", "midday"], start: "12:00", end: "14:00" },
    { label: "afternoon", aliases: ["afternoon"], start: "14:00", end: "17:00" },
    { label: "evening", aliases: ["evening"], start: "17:00", end: "20:00" },
    { label: "night", aliases: ["night", "tonight", "overnight"], start: "20:00", end: "06:00" },
  ],
  days: EN_DAYS,
  impliedDay(key, prevKey) {
    if (key === "tonight" || key === "tonite") return "today";
    return prevKey === "this" && (key === "morning" || key === "afternoon" || key === "evening") ? "today" : null;
  },
  dayLabel(value) {
    return { today: "today", tomorrow: "tomorrow", this_week: "this week", next_week: "next week" }[value] ?? null;
  },

  classifyOp(text, spans): OpGuess | null {
    const t = " " + englishPack.tokenize(text).map((x) => x.key).join(" ") + " ";
    const person = spans.some((s) => s.kind === "person" || (s.kind === "unknown" && !s.onPrior && !s.cued) || s.alts.some((a) => a.kind === "person" && a.id));
    const exactPerson = spans.some((s) => s.kind === "person" && s.tier === "exact");
    const post = spans.some((s) => s.kind === "post" || s.onPrior || s.cued);
    const slot = spans.some((s) => s.kind === "slot");
    const day = spans.some((s) => s.kind === "day");
    const times = /\b\d{1,2}(:\d{2})?\b/.test(t);
    const rosterWord = /\b(from|off|out of) (the )?([\p{L}]+ )?(roster|team|list|crew|unit|system|app|rota|database|staff)\b/u.test(t) ||
      /\b(left|leaving|leaves|was released|released|quit|quits|resigned|fired)\b/.test(t) ||
      / (fire|let [^ ]+( [^ ]+)? go|let go|kick [^ ]+( [^ ]+)? (off|out)) /.test(t);
    // leading chat filler does not hide a query ("actually who's free", "btw who is on")
    const tq = t.replace(/^ ((actually|so|ok|okay|hey|hi|um|umm|uh|btw|lol|and|also|then|please|pls|plz|quick|question|q|oh|also) )+/, " ");
    const writeCue = / (put|assign|schedule|place|add|remove|delete|drop|take|swap|switch|trade|move|ban|block|unassign|unschedule|give|send|book|stick|pop|get|keep|create|enroll|cancel|clear|lift) /.test(t);

    if (/^ (print|export|download) /.test(tq)) return { type: "query", cue: "export" };
    if (/^ (email|e mail|text|message|notify|share|call|phone|order|buy|ping|whatsapp|post) /.test(tq) && !/^ post (a|an|the)? ?(new )?(shift|slot)/.test(tq)) return null;
    if (/^ (who|when|what|which|where|show|list|is|are|does|do|how many|anyone|anybody|any|whose|whom|remind me|tell me) /.test(tq) && !(/^ (do|does|any) /.test(tq) && writeCue)) {
      const filter = has(t, / (free|available|not working|off) /) && !spans.some((s) => s.kind === "person") ? { filter: "available" as const } : {};
      return { type: "query", cue: tq.trim().split(" ")[0], ...filter };
    }
    if (text.trim().endsWith("?") && !writeCue && !has(t, / (can|could|will|would) you /)) return { type: "query", cue: "?" };
    // swap: symmetric, its own inverse. Needs two people; the policy asks if it doesn't get them.
    if (has(t, / (swap|switch|trade|exchange) /) && !has(t, / switch (it|that) /)) return { type: "swap", cue: "swap" };
    // move / transfer: X's cells change post ("move X from A to B") or person ("move X's shifts to Y")
    if (has(t, / (move|moves|moved|transfer|transferred|relocate|reassign) /) || has(t, / shift [^ ]+( [^ ]+)? over /) ||
        (has(t, / (hand|hands|give|gives|pass|passes) .* to /) && spans.filter((s) => s.kind === "person").length >= 2)) return { type: "move", cue: "move" };
    const ruleNoun = /(restriction|restrictions|constraint|constraints|limit|limits|rule|rules|ban|bans|block|blocks|bar)/;
    if ((has(t, / again /) && has(t, / (can|could) (do|work)| available| allowed| fine| ok| okay| good/) && !has(t, / can not | not available | not allowed /)) ||
        has(t, new RegExp(String.raw` (remove|clear|lift|delete|drop|cancel|undo|lifted|take away|get rid of|scrap|end|revoke|revoked|drop|waive|reverse) .*${ruleNoun.source} `)) ||
        has(t, new RegExp(String.raw` ${ruleNoun.source} .*(lifted|removed|cleared|dropped|gone|over|done|ended|finished) `)) ||
        (has(t, / (can|could|may) (work|do|be on|take) (any|every|all) (post|posts|station|stations) /)) ||
        has(t, / (unban|unbanned|unblock|unblocked) /) ||
        (has(t, / (only|just) /) && has(t, / (not|no longer) /) && has(t, / (anymore|any more|no longer) /)) ||
        has(t, / stop (restricting|limiting|banning|blocking) /) ||
        (has(t, / (can|could) (do|work) /) && has(t, / now /) && !has(t, / can not /) && !has(t, / (only|just) /))) {
      return { type: "remove_constraint", cue: "again/clear restrictions" };
    }
    // staffing: "<post> needs N people <when>"
    if ((has(t, / (needs?|requires?|want|wants) (\d+|one|two|three|four|five|six|someone|somebody|a person|an? guard|at least|people|more people|cover|coverage) /) ||
         has(t, / (always|at all times) (has|have|needs) (someone|somebody|a person|\d+|one|two) /) || has(t, / (has|have) (someone|somebody) (there )?(24 7|always|at all times) /) ||
         has(t, / (should|must) (have|get) (\d+|one|two|three|four|five|someone|somebody|a person|an? guard) /)) && (post || has(t, / (all|every|each) (post|posts|station|stations) /)) && !exactPerson) {
      return { type: "staffing", cue: "needs N" };
    }
    if ((has(t, / (add|create|new) /) || (times && has(t, / (need|needs|want|wants) (a|an|another) /))) && has(t, / (shift|slot) /) && (!person || times || has(t, / (called|named) /) || (has(t, / (new|another) (shift|slot) /) && !exactPerson) || (has(t, / (add|create) (a |an |another )?(new )?(shift|slot) /) && !exactPerson))) {
      return { type: "add_slot", cue: "add shift" };
    }
    if ((has(t, new RegExp(` ${REMOVE_V} `)) || has(t, / gone /) || has(t, / no more /) || has(t, / (do not|no|no longer) need /)) && has(t, / (shift|slot|shifts|slots) /) && !person && !post) {
      return { type: "remove_slot", cue: "remove shift" };
    }
    // "chen is off watch hill tuesday" is an unassign (a post right after "off"), not time off
    const offPost = spans.some((s) => (s.kind === "post" || s.onPrior) && /\boff\s+(the\s+)?$/i.test(text.normalize("NFKC").slice(0, s.start)));
    const timeOff = !offPost && has(t, / (is|are|'s) off /) || has(t, / off on /) || has(t, / day off /) || has(t, / (has|have|take|takes|taking|took|got|gets) (the )?(day|days|week|weekend|night|nights|morning|mornings|evening|evenings|afternoon|afternoons|sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thurs|fri|sat|tomorrow|today) off /);
    const cannot = has(t, / can not (do|work|make|cover|take|be) /) || has(t, / (will not|wont) (do|work|be|make) /) || has(t, / (could|would) not (do|work|make|be) /);
    const unavailable = has(t, / unavailable /) || has(t, / not available /) || has(t, / can not (work|do|make) (on )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|nights?|mornings?|evenings?|afternoons?|noon)/) ||
      (person && (day || slot || has(t, / (weekend|weekends) /)) && !post && !offPost && has(t, / (away|busy|absent|sick|leave|vacation|unavailable|out|not around|not in|off|be in) /) && !has(t, new RegExp(` (take|get|${UNASSIGN_V.slice(1, -1)}|${REMOVE_V.slice(1, -1)}) `))) ||
      (person && (day || slot) && !post && has(t, / (block|blocked|mark) /));
    const noWhen = person && (slot || day) && !post && has(t, / no ([^ ]+ )?(nights?|mornings?|evenings?|afternoons?|noons?|sundays?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|weekends?) /);
    const noFor = noWhen || has(t, / no ([\p{L}'-]+ ){1,2}for (him|her|them) /u) || (person && (post || slot || day) && has(t, / no ([\p{L}'-]+ ){1,3}for /u));
    // "sven: no clinic, no lobby": a name, then "no <post>"
    const nameNo = person && post && !day && !slot && /^ [\p{L}'-]+( [\p{L}'-]+)? no /u.test(t);
    const deny = person && post && (nameNo || has(t, / (never|do not|should not|must not|can not)( ever)? (put|assign|schedule|place|send|give|use|let|book|stick) /) || has(t, / never /) ||
      has(t, / (ban|bans|banned|bar|barred|exclude|excluded|forbid|forbidden|block|blocked) /) ||
      has(t, / keep ([^ ]+ ){1,4}(away|off|out) /) || has(t, / (should|must|may) not (ever )?(work|do|be|cover) /) || has(t, / not allowed /));
    const allow = person && post && (has(t, / (restrict|restricted|limit|limited|exclusively) /) || has(t, / only (put|assign|schedule|send|use|book) /));
    const only = has(t, / (only|just) /) && person && post && !has(t, / (put|assign|schedule|place|remove|take|drop) /);
    // "nights only" / "only does mornings": unavailable on every other slot
    const onlySlot = has(t, / (only|just) /) && person && (slot || day || has(t, / (weekend|weekends) /)) && !post && !has(t, / (put|assign|schedule|place|remove|take|drop) /);
    const newPerson = has(t, / (enroll|enrol|onboard|hire|hired|recruit) /) || has(t, / new (person|people|persons|member|members|guy|guys|girl|soldier|soldiers|volunteer|volunteers|recruit|recruits|guard|guards|hire|hires|worker|workers|staffer) /) ||
        (has(t, / add (a |an )?(new )?(person|people|persons|guy|guys|member|members|guard|soldier|volunteer|recruit|worker|staffer) /) && !has(t, / (guard|security|watch) (post|posts|station|booth|tower) /)) || has(t, / add (two|three|four|\d+) (new )?(people|persons|guys) /) ||
        (has(t, / add /) && has(t, / to the (team|roster|list|crew) /));
    // "new guy, Ido, kitchen only": one card, add_person + post_allow on the new person
    if (newPerson && only && !exactPerson) {
      return { type: "add_person", cue: "new person + only", then: { type: "constraint", kind: "post_allow", cue: "only" } };
    }
    if (onlySlot && !newPerson) return { type: "constraint", kind: "unavailable", complement: true, cue: "slot only" };
    if (deny) return { type: "constraint", kind: "post_deny", cue: "never/ban/keep off" };
    if (allow) return { type: "constraint", kind: "post_allow", cue: "restrict" };
    if (cannot || unavailable || timeOff || noFor || only) {
      const kind = englishPack.constraintKind(text, spans) ?? "unavailable";
      return { type: "constraint", kind, cue: cannot ? "can not" : only ? "only" : noFor ? "no X for" : "unavailable/off" };
    }
    if (newPerson) return { type: "add_person", cue: "enroll/new person" };
    // "add Zevulun to gate": an EXACT roster post as the target of add-to/into makes the unknown
    // lean person (context, not the prior). One card: add_person + assign; nothing before Yes.
    // put/assign X on <post> with an unknown X is NOT this rule: it blocks ("add first?").
    const exactPost = spans.some((s) => s.kind === "post" && s.tier === "exact" && s.id);
    const newName = spans.some((s) => s.kind === "unknown" && !s.alts.length && !s.onPrior && !s.cued);
    if (has(t, / add [^ ]+( [^ ]+)? (to|into) /) && exactPost && newName && !exactPerson) {
      return { type: "add_person", cue: "add X to known post", then: { type: "assign", cue: "add X to post" } };
    }
    if ((has(t, / (add|create|new|open|setup|make) /) || has(t, / set up /) || has(t, / (need|want) (a|an|another) /)) && has(t, / (post|station|position|posts|stations|positions) /) && !exactPerson) {
      return { type: "add_post", cue: "add post" };
    }
    // "clear the gate monday", "everyone off the dock friday": every cell of that post in scope
    if (!person && post && (has(t, / (clear|empty|vacate) /) || has(t, / (everyone|everybody|all people) (off|from|out of) /)) && (day || slot)) return { type: "unassign", cue: "clear post" };
    const removeVerb = has(t, new RegExp(` (${REMOVE_V.slice(1, -1)}|${UNASSIGN_V.slice(1, -1)}) `)) || has(t, / take .* off /) || has(t, / (get|take) [^ ]+( [^ ]+)? (off|out of) /);
    if (removeVerb && person && (post || slot) && !rosterWord) return { type: "unassign", cue: "remove X from post" };
    if (has(t, / unassign /) && person) return { type: "unassign", cue: "unassign" };
    // "take X off everything", "clear X's shifts", "remove X's friday shift": unassign, scope from the roster
    if (removeVerb && person && !rosterWord && (has(t, / (everything|all|every) /) || has(t, / (shift|shifts|duty|duties|schedule) /))) {
      return { type: "unassign", cue: "unassign all/scoped" };
    }
    if (has(t, new RegExp(` ${UNASSIGN_V} `)) && person && !rosterWord) return { type: "unassign", cue: "unschedule/free up" };
    if (removeVerb && person && day && !rosterWord) return { type: "unassign", cue: "take X off <day>" };
    // "X off <post> <day>" (no "is off" / "off on"): unassign
    if (person && post && !has(t, / keep /) && (offPost || (has(t, / off /) && !timeOff))) return { type: "unassign", cue: "X off post" };
    if ((has(t, / (remove|delete) /) || rosterWord) && person && !(post && !exactPerson && !rosterWord)) {
      return { type: "remove_person", cue: rosterWord ? "remove from roster" : "remove person", explicit: rosterWord };
    }
    if ((has(t, new RegExp(` ${REMOVE_V} `)) || has(t, / (is|are) (closed|gone) /) || has(t, / no more /) || has(t, / (do not|no longer) (use|need) /)) && (post || spans.some((s) => s.kind === "unknown"))) {
      return { type: "remove_post", cue: "remove post" };
    }
    if (has(t, / add /) && exactPerson && (post || slot)) return { type: "assign", cue: "add X to post" };
    if (has(t, / (add|create) /) || (has(t, / new /) && !has(t, / (put|assign|schedule|place|pop|send|book) /))) return { type: "add", cue: "add" };
    if (has(t, / (put|assign|schedule|place|set|pop|give|send|book) /) || (person && post)) return { type: "assign", cue: "put/assign" };
    return null;
  },

  constraintKind(text, spans): ConstraintKind | null {
    const t = " " + englishPack.tokenize(text).map((x) => x.key).join(" ") + " ";
    const post = spans.some((s) => s.kind === "post" || s.onPrior || s.cued || (s.kind === "unknown"));
    if (!post) return "unavailable";
    if (has(t, / (only|just|restrict|restricted|limit|limited|exclusively) /)) return "post_allow";
    if (has(t, / can not | will not | never | not allowed | should not | must not | (ban|bans|banned|bar|barred|exclude|forbid|block|blocked) /) ||
        has(t, / keep ([^ ]+ ){1,4}(away|off|out) /) || has(t, / no ([\p{L}'-]+ ){1,3}for /u) || /^ [\p{L}'-]+( [\p{L}'-]+)? no /u.test(t)) return "post_deny";
    return null;
  },

  replyKind(text) {
    const t = " " + englishPack.tokenize(text).map((x) => x.key).join(" ") + " ";
    if (/ (no|nope|nah|negative|cancel|do not|stop|never mind|nevermind|keep it|wait|scrap that|forget it|hold off|reject) /.test(t)) return "no";
    if (/ (yes|yep|yeah|yup|sure|ok|okay|do it|go ahead|confirm|confirmed|correct|right|apply|y|approve|approved|lgtm|go for it|sounds good|looks good|ship it|works for me|perfect|great|fine) /.test(t)) return "yes";
    return null;
  },

  cmd: EN_CMD,

  nameCase(name) {
    // only an all-lowercase chat name is title-cased; anything typed with capitals is kept as typed
    return name === name.toLowerCase() ? name.replace(/(^|[\s'-])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase()) : name;
  },

  render(key, args = {}) {
    return T[key](args);
  },
};
