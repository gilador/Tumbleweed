/**
 * Checks on the names the model wrote, before the planner sees the forms. A new name is stored as typed
 * (label guide, section 3), so one that is neither in the sentence nor in the waiting card is the
 * model's own (a translation to other letters, a name from another roster), and a person or a post
 * described by a role ("Emma is a bartender") is not renamed to it.
 */
import type { FormsDoc } from "./contractTypes";

interface NameForm {
  form: string;
  name: { said: string; same_as?: string };
  store_as: string;
}

const NAMING_FORMS = new Set(["add_person", "ensure_person", "add_post", "rename"]);
const RENAME_WORDS = /\b(re-?(name|title|label)|name|call)(s|d|ed|ing)?\b(?! in\b)|שם|קרא|קורא|שנה|שנו|לשנות/i;
const FINAL_LETTERS: Record<string, string> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };

/** Case, spacing and quote marks aside (ש״ג, ש"ג, and ש\"ג inside JSON text are one name). */
const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/["'`״׳“”„‘’\\]/g, "").replace(/\s+/g, " ").trim();
const foldFinals = (s: string) => fold(s).replace(/[ךםןףץ]/g, (c) => FINAL_LETTERS[c]);

/** As the planner's `resolver.capitalise`: a name typed without capitals gets one on each word. */
const capitalise = (said: string) =>
  said !== said.toLowerCase() ? said.trim() : said.trim().split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

function isNameForm(f: unknown): f is NameForm {
  const form = f as Partial<NameForm> | null;
  return !!form && typeof form === "object" && NAMING_FORMS.has(form.form ?? "") && typeof form.store_as === "string" && typeof form.name?.said === "string" && form.name.said.trim() !== "";
}

/** The new name is a role: "a bartender" in the sentence, or one of the team's qualifications in any of its endings. */
function isRole(name: string, text: string, qualifications: string[]): boolean {
  const words = (s: string) => ` ${fold(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  if (words(text).includes(` a${words(name)}`) || words(text).includes(` an${words(name)}`)) return true;
  const role = foldFinals(name);
  return qualifications.map(foldFinals).some((q) => role.startsWith(q) && /^(s|ה|ת|ית|ימ|ות)?$/.test(role.slice(q.length)));
}

/** The forms with every new name as typed; null when a name cannot be traced to anything the user wrote. */
export function checkNames(forms: FormsDoc, text: string, waiting: FormsDoc | null | undefined, qualifications: string[]): FormsDoc | null {
  const typed = fold(`${text} ${waiting ? JSON.stringify(waiting) : ""}`);
  const list: unknown[] = [];
  for (const f of forms.forms) {
    if (!isNameForm(f)) {
      list.push(f);
    } else if (!typed.includes(fold(f.store_as))) {
      if (f.form === "rename" || f.name.same_as !== undefined || !typed.includes(fold(f.name.said))) return null;
      list.push({ ...f, store_as: capitalise(f.name.said) });
    } else if (f.form === "rename" && !RENAME_WORDS.test(text) && isRole(f.store_as, text, qualifications)) {
      const said = text.split(/[,.;!?\n]/).find((part) => fold(part).includes(fold(f.store_as))) ?? text;
      list.push({ form: "not_supported", said: said.trim(), why: "other" });
    } else {
      list.push(f);
    }
  }
  return { ...forms, forms: list };
}
