import { seedState7d, SUNDAY_NOON } from "../../__fixtures__/state";
import type { ShiftState } from "../../../stores/shiftStore";
import { fakeEngine } from "../__fixtures__/session-helpers";
import { checkNames } from "../checkNames";
import type { Change, FormsDoc, PlannerResponse } from "../contractTypes";
import { createModelChatSession } from "../modelSession";

beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

const naming = (form: string, said: string, store_as: string): FormsDoc => ({ forms: [{ form, name: { said }, store_as }] });
const check = (forms: FormsDoc, text: string, qualifications: string[] = [], waiting: FormsDoc | null = null) => checkNames(forms, text, waiting, qualifications);

describe("a new name is stored as typed", () => {
  it.each([
    ["issue 89: a Hebrew name on a roster of Latin names", "add_person", "להוסיף את אמה לצוות", "אמה", "Ammie", "אמה"],
    ["issue 119: an English name on a roster of Hebrew names", "add_person", "add Dana, Tom and Sam", "Dana", "דנה", "Dana"],
    ["a person who may be on the roster", "ensure_person", "put tom on the bar", "tom", "טום", "Tom"],
    ["a post", "add_post", "תוסיף עמדה ש״ג", "ש״ג", "חדר 3", "ש״ג"],
  ])("%s", (_what, form, text, said, written, stored) => {
    expect(check(naming(form, said, written), text)).toEqual(naming(form, said, stored));
  });

  it.each([
    ["add dana levi", naming("add_person", "dana levi", "Dana Levi")],
    ['תוסיף עמדה ש"ג', naming("add_post", 'ש"ג', "ש״ג")],
    ["תקראו לשירה שיר בבקשה", naming("rename", "לשירה", "שיר")],
  ])("a name that was typed is left alone: %s", (text, forms) => {
    expect(check(forms, text)).toEqual(forms);
  });

  it("a name from the waiting card counts as typed", () => {
    const waiting = naming("add_post", 'ש"ג', 'ש"ג');
    const edit: FormsDoc = { ...waiting, about_card: "edit" };
    expect(check(edit, "כן אבל גם ביום שני", [], waiting)).toEqual(edit);
  });

  it("nothing typed to go back to: not understood", () => {
    expect(check(naming("rename", "Emma", "אמילי"), "Emma should be Emily")).toBeNull();
    expect(check(naming("add_post", "Gate", "Tower"), "we have a new post")).toBeNull();
    expect(check({ forms: [{ form: "add_person", name: { said: "it", same_as: "p1" }, store_as: "Person" }] }, "please add it")).toBeNull();
  });
});

describe("a role is not a new name (issue 90)", () => {
  const refused = (said: string): FormsDoc => ({ forms: [{ form: "not_supported", said, why: "other" }] });

  it.each([
    ["Emma is a bartender", naming("rename", "Emma", "Bartender"), ["Bartender", "Chef"]],
    ["The Bar needs a bartender", naming("rename", "Emma", "Bartender"), []],
    ["Emma and Liam are bartenders", naming("rename", "Emma", "Bartenders"), ["Bartender"]],
    ["אמה ברמנית", naming("rename", "אמה", "ברמנית"), ["ברמן"]],
  ])("%s", (text, forms, qualifications) => {
    expect(check(forms, text, qualifications)).toEqual(refused(text));
  });

  it("the rest of the sentence stays", () => {
    const add = { form: "add_person", name: { said: "Zoe" }, store_as: "Zoe" };
    const forms: FormsDoc = { forms: [...naming("rename", "Emma", "Bartender").forms, add] };
    expect(check(forms, "Emma is a bartender, add Zoe")).toEqual({ forms: [...refused("Emma is a bartender").forms, add] });
  });

  it.each([
    ["rename the counter to Cashier", naming("rename", "counter", "Cashier"), ["Cashier"]],
    ["תשנו את השם של הדלפק לקופאי", naming("rename", "הדלפק", "קופאי"), ["קופאי"]],
    ["Nora is Norah on the books now", naming("rename", "Nora", "Norah"), ["Bartender"]],
    ["Stock is a mess, it's Back Room now", naming("rename", "Stock", "Back Room"), []],
  ])("a real rename is left alone: %s", (text, forms, qualifications) => {
    expect(check(forms, text, qualifications)).toEqual(forms);
  });
});

describe("in a conversation", () => {
  const CHANGE: Record<string, (name: string) => Change> = {
    add_person: (name) => ({ op: "add_person", key: `new:${name}`, name }),
    rename: (name) => ({ op: "rename_person", person: "u_noa", name }),
  };
  /** The planner's answer for one form: a card with its change, or the refusal. */
  const plan = (forms: FormsDoc): PlannerResponse => {
    const form = forms.forms[0] as { form: string; store_as: string; said: string };
    if (form.form === "not_supported") return { kind: "refusal", reason: "other", said: form.said };
    return { kind: "card", confirmable: true, changes: [CHANGE[form.form](form.store_as)], notes: [], not_done: [], blocked: [], answers: [] };
  };
  const send = (text: string, forms: FormsDoc) => {
    const state: ShiftState = { ...seedState7d(), qualifications: [{ id: "q1", name: "Bartender" }] };
    let n = 0;
    const session = createModelChatSession({ getState: () => state, setState: () => {}, engine: fakeEngine({ parse: () => forms, plan }), now: () => SUNDAY_NOON, newId: () => `id${++n}` });
    return session.send(text);
  };

  it("the card adds the name as typed", async () => {
    const replies = await send("להוסיף את אמה לצוות", naming("add_person", "אמה", "Ammie"));
    expect(replies).toMatchObject([{ type: "card", card: { rows: [{ text: "Add person: אמה" }] } }]);
  });

  it("a qualification gets a refusal and no rename card", async () => {
    const replies = await send("Noa is our bartender", naming("rename", "Noa", "Bartender"));
    expect(replies).toEqual([{ type: "notice", code: "unsupported", text: "That isn't supported yet." }]);
  });

  it("a name nobody typed is not understood", async () => {
    const replies = await send("Noa should be Noah", naming("rename", "Noa", "נוח"));
    expect(replies).toMatchObject([{ type: "notice", code: "not_understood" }]);
  });
});
