const f=["planner","refs","rules","queries","roster","validate","resolver"],i="/home/pyodide/tumbleweed_planner",c=`
import json, sys
sys.dont_write_bytecode = True
if ${JSON.stringify(i)} not in sys.path:
    sys.path.insert(0, ${JSON.stringify(i)})
import planner as _tw_planner

def _tw_plan(fixture_json, forms_json, answers_json):
    answers = json.loads(answers_json)
    return json.dumps(_tw_planner.plan(json.loads(fixture_json), json.loads(forms_json), answers),
                      ensure_ascii=False)
`;function h(n,e){n.FS.mkdirTree(i);for(const s of f){const r=e[s];if(typeof r!="string"||!r)throw new Error(`planner module ${s}.py is missing`);n.FS.writeFile(`${i}/${s}.py`,r,{encoding:"utf8"})}n.runPython(c);const t=n.globals.get("_tw_plan");return(s,r,l)=>t(s,r,l)}var p=`"""Reference planner: plan(fixture, forms, answers) -> response (label guide, contract version 1).

Version 1 (contract-v1.md) adds ranges of days and stretches across days to windows (roster.py),
the forms \`only_work\` and \`replace\`, and an optional \`where\` on \`swap\`. Version 0 forms keep their
responses, except that an \`until\` of 00:00 now means the end of the day.

Version 1.1 (contract-v1.1.md): windows with \`days\` \`outside\` are dropped with an \`outside_period\`
line (\`_drop_outside\`), a \`cant_do\` / \`only_do\` limited in time is refused \`scoped_post_rule\`
(\`_scoped_post_rule\`), both before any name is looked up and in the shape of a \`not_supported\` form;
part-of-day words and \`day_after_tomorrow\` are placed in roster.py; an unlinked pronoun in refs.py.

Version 1.2 (contract-v1.2.md): the roster settings \`set_hours\`, \`set_shifts\`, \`fill_roster\` and
\`clear_roster\` are not computed here (\`_setting\`). Each is checked (validate.py), a \`set_hours\` with
\`longer\` / \`shorter\` asks \`which_end\` (choices \`start\`, \`end\`) unless that question was answered, and
otherwise each passes its goal through as one change whose \`op\` is the form's name and whose other
keys are the form's, in canonical order. On the card they stand around the roster's own changes in
the order the app applies them (\`_assemble\`): \`clear_roster\`, then people / posts / cells /
availability, then \`set_hours\` and \`set_shifts\`, then \`fill_roster\`.

Version 1.5 (contract-v1.5.md): \`rename\` changes the name of a person or a post in place (refs.rename_entity; one
change \`rename_person\` {person, name} or \`rename_post\` {post, name}), and the query kind \`workload\` answers how the
shifts are shared (queries.answer: rows {person, shifts, hours}).

Pure and deterministic. The forms are run in sentence order against a working copy of the roster;
the card is the difference between the roster before and after, plus the notes, "Not done" lines and
blocked rows the guide asks for. The guide's "When one part of a sentence cannot go ahead" (section
6) is followed in order:

1. invalid forms fail the whole response (refusal \`invalid_forms\`);
2. any question (a \`clarify\` form or one the planner raises) holds the whole sentence: the first in
   sentence order is the response;
3. a part that cannot be done becomes a "Not done" line naming the action, its target and the
   reason; every change it would have made is discarded (its state is rolled back), including a
   person created only for it (an \`ensure_person\` / \`offer_add\` creation no surviving change uses);
4. a later form depends on an earlier one only through what it creates: references are bound
   before a form can fail, so "her" still reaches Noa when Noa's own assignment is not done;
5. a blocked row still makes the card unconfirmable;
6. a query is always answered;
7. with nothing to card and no query, the response is a refusal with the first reason.
"""
import json
from typing import Any, Dict, List, Optional

import refs
import rules
from queries import answer, pairing_question
from roster import (OUTSIDE, Outcome, clock_forms, copy_state, full_days, initial_state, is_stretch, is_whole_days, load,
                    question, refusal, scope, union_hours)
from validate import (PARSER_CLARIFY, SET_HOURS_KEYS, SET_SHIFTS_KEYS, SETTING_FORMS, WHICH_END, link_same_as_by_name,
                      validate_fixture, validate_forms)

# model-release.json "contract" must equal this (packages/core/scripts/check-model-release.mjs).
CONTRACT_VERSION = "1.6"

WRITE_FORMS = ("assign", "unassign", "swap", "replace", "cant_work", "only_work", "cant_do", "only_do", "lift_rule")


def plan(fixture: Dict[str, Any], forms: Any, answers: Optional[List[Dict]] = None) -> Dict[str, Any]:
    """\`answers\`: prior answers to planner questions about this sentence, e.g.
    {"reason": "offer_add", "said": "ami", "choice": {"type": "create", "name": "Ami"}} or
    {"reason": "which_person", "said": "dana", "choice": {"type": "use", "entry": "dana_l"}}.
    Reasons applied: which_person, which_post, offer_add, create_or_reuse, and which_day_and_shift
    for \`tonight\` on a 24-hour roster ({"reason": "which_day_and_shift", "said": "tonight",
    "choice": {"slot": {"day": None, "shift": "00:00"}}}), and (version 1.2) which_end
    ({"reason": "which_end", "choice": {"type": "key", "key": "end"}} or {"key": "end"}). A typed answer to create_or_reuse is
    {"type": "text", "text": "..."}: it resolves by the resolver's exact rules (full name, a first
    name only one person has, Hebrew prefixes) and never by a close spelling; zero or two matches
    ask again."""
    errors = validate_fixture(fixture)
    if errors:
        raise ValueError("invalid fixture: " + "; ".join(errors))
    if answers is not None and (not isinstance(answers, list) or any(not isinstance(a, dict) for a in answers)):
        raise ValueError("answers must be a list of objects")
    if isinstance(forms, list):
        forms = {"forms": forms}
    waiting = "waiting_card" in fixture
    if validate_forms(forms, waiting_card=waiting):
        response: Dict[str, Any] = {"kind": "refusal", "reason": "invalid_forms", "said": None}
    else:
        try:
            # tolerances added after the first scoring: a \`same_as\` naming its reference
            # (validate.link_same_as_by_name, as validate_forms reads it) and bare hours (_plan)
            response = _plan(fixture, link_same_as_by_name(forms["forms"]), answers or [])
        except Outcome as stop:
            response = stop.response
    if waiting:
        _waiting_card(response, forms if isinstance(forms, dict) else {})
    return response


def _waiting_card(response: Dict, forms: Dict) -> None:
    """Section 9's table: what happens to the waiting card, and what a question is tied to."""
    kind = response["kind"]
    items = forms.get("forms") if isinstance(forms.get("forms"), list) else []
    about = forms.get("about_card")
    pure_query = bool(items) and all(isinstance(f, dict) and f.get("form") == "query" for f in items) and about is None
    if pure_query and kind == "refusal" and response.get("reason") != "invalid_forms":
        # Pilot ruling R8: a pure query refused (a person not on the roster) keeps the card, and the
        # app says it is still waiting. Read for every refusal of a pure query but invalid forms.
        response["waiting_card"] = "still_waiting"
        return
    if response.get("reason") == "invalid_forms" or pure_query:
        # only a question about the roster (or nothing usable): the card is kept.
        # CONTRACT-GAP(query-question-waiting): a pure query that raises a question (e.g. which_person)
        # is not in the table; the card is kept and the question is tied to nothing.
        response["waiting_card"] = "kept"
        return
    if kind == "card":
        response["waiting_card"] = "replaced" if about == "edit" else "dropped"
    elif kind == "question":
        response["waiting_card"] = "kept" if about == "edit" else "dropped"
        response["tied_to"] = about
    elif kind == "answer":
        # a new command that yields only an answer because none of its changes could be done: the
        # card is kept and the app says it is still waiting. CONTRACT-GAP(edit-answer-waiting): the
        # same for an edit, which the table does not list.
        response["waiting_card"] = "still_waiting"
    else:
        response["waiting_card"] = "kept"


def _plan(fixture: Dict, forms: List[Dict], answers: List[Dict]) -> Dict:
    roster = load(fixture)
    roster["answers"] = answers  # read by \`tonight\` (a slot answer to which_day_and_shift)
    forms = clock_forms(roster, forms)  # a bare hour ("15") is its clock string (roster.bare_hour)
    orig = initial_state(fixture, roster)
    ctx = {
        "roster": roster,
        "orig": orig,
        "state": copy_state(orig),
        "answers": answers,
        "bound": {},  # local id -> {kind, id, how, said}
        "resolved": {},  # id(reference) -> entry id, or the refusal it led to
        "failed_ids": {},  # local id -> reason, when the first mention could not be resolved
        "notes": [],
        "not_done": [],  # (form index, line)
        "created": {},  # new key -> the form kind that created it
        "intents": {},  # cell -> {person: first form index} from assign forms
        "assigned": set(),  # cells written by assign forms
        "queries": [],
        "settings": [],  # (form index, change) of the version 1.2 setting forms
    }
    ctx["forms"] = forms  # read by an unlinked pronoun (version 1.1, section 5)
    for index, form in enumerate(forms):
        if form["form"] == "not_supported":
            _not_supported(ctx, index, form["why"], form["said"])
            continue
        if form["form"] in SETTING_FORMS:
            _setting(ctx, index, form)  # version 1.2: passed through, never computed
            continue
        # version 1.1, section 2 (before section 1): windows outside the period are dropped
        original = form
        form, dropped = _drop_outside(form)
        if dropped:
            _not_supported(ctx, index, "outside_period", None)
            if form is None:
                refs.defer(ctx, original)
                continue  # every stated window was outside: nothing else, no name looked up
        if _scoped_post_rule(form):
            # version 1.1, section 1: refused before any name is looked up, so it asks nothing
            _not_supported(ctx, index, "scoped_post_rule", None)
            refs.defer(ctx, form)
            continue
        ctx["index"] = index
        _run(ctx, index, form)
    return _assemble(ctx)


def _not_supported(ctx: Dict, index: int, why: str, said: Optional[str]) -> None:
    """The "Not done" line of a \`not_supported\` form; alone in the request it becomes the refusal
    (\`_assemble\`). Version 1.1 refusals by sections 1 and 2 use exactly this shape."""
    line = {"action": "not_supported", "target": {"people": [], "posts": []}, "why": why, "said": said}
    ctx["not_done"].append((index, line))


# ---------------------------------------------------------------- version 1.2 settings

_SETTING_KEYS = {"set_hours": SET_HOURS_KEYS, "set_shifts": SET_SHIFTS_KEYS, "fill_roster": [], "clear_roster": []}


def _setting(ctx: Dict, index: int, form: Dict) -> None:
    """Contract version 1.2, section 5: the planner does not compute a roster for a setting form. A
    \`set_hours\` with \`longer\` / \`shorter\` (which end was not said) asks \`which_end\`; an answer turns it
    into a move of that end (\`_which_end\`). Every other setting form is one change: \`op\` the form's
    name, then the form's keys as written, in canonical order (a \`{"bare": "10:00"}\` time is passed on
    unresolved: the app reads it against the roster's real hours). The roster itself is not changed, so
    a later form sees the roster as it was (assignments, queries)."""
    kind = form["form"]
    goal = {k: form[k] for k in _SETTING_KEYS[kind] if k in form}
    if kind == "set_hours" and ("longer" in goal or "shorter" in goal):
        goal = _which_end(ctx, goal)
    change = {"op": kind}
    change.update(goal)
    ctx["settings"].append((index, change))


def _which_end_answer(answers: List[Dict]) -> Optional[str]:
    """A prior answer to \`which_end\`: {"choice": {"type": "key", "key": "end"}} or {"choice": {"key": "end"}}.
    \`said\` is not read (the question has none). Any other value is no answer, so the question is asked again."""
    for a in answers:
        if a.get("reason") != "which_end":
            continue
        c = a.get("choice") if isinstance(a.get("choice"), dict) else {}
        if c.get("key") in WHICH_END and c.get("type", "key") == "key":
            return c["key"]
    return None


def _which_end(ctx: Dict, goal: Dict) -> Dict:
    """Section 1 and 4: "add two hours" names neither end, so the planner asks \`which_end\`. Answered,
    the same amount goes on that end (contract-v1.2.md section 4, "the same amount, now on end or
    start"): longer moves the start earlier or the end later; shorter the start later or the end
    earlier.
    ruled(which-end-answer): one answer settles every \`longer\` / \`shorter\` of the sentence."""
    end = _which_end_answer(ctx["answers"])
    if end is None:
        raise question("which_end", [{"key": k} for k in WHICH_END])
    longer = "longer" in goal
    amount = goal["longer"] if longer else goal["shorter"]
    if end == "end":
        move = "later" if longer else "earlier"
    else:
        move = "earlier" if longer else "later"
    return {end: {move: amount}}


def _is_outside(window: Dict) -> bool:
    if is_stretch(window):
        return False  # \`outside\` is not a stretch end (rejected by validate_forms)
    days = window.get("days", "all")
    items = [days] if isinstance(days, str) else list(days)
    return any(isinstance(d, str) and d.lower() == OUTSIDE for d in items)


def _drop_outside(form: Dict):
    """Version 1.1, section 2: (the form without its windows outside the period, or None when it
    stated \`when\` windows and none is left; whether any window was dropped)."""
    dropped = any(isinstance(w, dict) and _is_outside(w) for f in ("when", "except") for w in (form.get(f) or []))
    if not dropped:
        return form, False
    out = dict(form)
    for f in ("when", "except"):
        if form.get(f):
            kept = [w for w in form[f] if not _is_outside(w)]
            if kept:
                out[f] = kept
            else:
                del out[f]
    # ruled(outside-except-only): "the form stated windows and none is left" is read for \`when\`; a
    # form whose only outside windows were in \`except\` runs with that exception removed
    if form.get("when") and not out.get("when"):
        return None, True
    return out, True


def _is_whole_period(window: Dict) -> bool:
    """Version 1.1, section 1: \`days\` all, \`shifts\` all, no clock times (not a stretch)."""
    if is_stretch(window) or window.get("from") or window.get("until"):
        return False

    def all_of(v: Any) -> bool:
        items = [v] if isinstance(v, str) else list(v)
        return bool(items) and all(isinstance(x, str) and x.strip().lower() == "all" for x in items)

    return all_of(window.get("days", "all")) and all_of(window.get("shifts", "all"))


def _scoped_post_rule(form: Dict) -> bool:
    """Version 1.1, section 1: a \`cant_do\` / \`only_do\` limited to part of the period. A \`when\` of
    whole-period windows with no \`except\` is not a limit.
    ruled(whole-period-when): every \`when\` window must be the whole period (days all, shifts all,
    no times); \`days\` such as \`weekdays\`+\`weekend\` or a range covering the period still refuse.
    \`lift_rule\` with both \`where\` and \`when\` keeps its version 0 refusal (rules.lift_rule)."""
    if form["form"] not in ("cant_do", "only_do"):
        return False
    if form.get("except"):
        return True
    return any(not _is_whole_period(w) for w in form.get("when") or [])


def _run(ctx: Dict, index: int, form: Dict) -> None:
    """One form; a refusal becomes a "Not done" line and rolls the form's changes back (rule 3)."""
    saved = (copy_state(ctx["state"]), len(ctx["notes"]), dict(ctx["created"]),
             {c: dict(p) for c, p in ctx["intents"].items()}, set(ctx["assigned"]), len(ctx["queries"]))
    try:
        kind = form["form"]
        refs.prescan(ctx, form, put=kind == "assign" or (kind == "clarify" and form["why"] == "pairing"))
        HANDLERS[kind](ctx, form, index)
        if kind in WRITE_FORMS and _same(saved[0], ctx["state"]):
            # no-change (ruled): a form that changes nothing is "nothing to do"
            raise refusal("nothing_to_do")
    except Outcome as stop:
        if stop.response["kind"] != "refusal":
            raise
        state, n_notes, created, intents, assigned, n_queries = saved
        # a person staged by an answered \`offer_add\` is kept for later forms; it is dropped at the
        # end if no surviving change uses it
        for key, how in ctx["created"].items():
            if how == "offer_add" and key not in created:
                state["people"][key] = ctx["state"]["people"].get(key, key[4:])
                created[key] = how
        ctx["state"], ctx["created"], ctx["intents"], ctx["assigned"] = state, created, intents, assigned
        del ctx["notes"][n_notes:]
        del ctx["queries"][n_queries:]
        # CONTRACT-GAP(not-done-unlisted): rule 3 lists not on the roster, a missing shift, nothing to
        # do, a contested cell and an unsupported request. The planner's other refusals (no_days,
        # already_on_roster, scoped_post_rule, no_feasible_pairing) are treated the same way.
        action = "assign" if form["form"] == "clarify" else form["form"]
        line = {"action": action, "target": refs.target_of(ctx, form), "why": stop.response["reason"], "said": None}
        ctx["not_done"].append((index, line))


def _same(a: Dict, b: Dict) -> bool:
    return a["cells"] == b["cells"] and a["closed"] == b["closed"] and a["people"] == b["people"] and a["posts"] == b["posts"]


# ---------------------------------------------------------------- forms


def _clarify(ctx: Dict, form: Dict, index: int) -> None:
    why = form["why"]
    if why == "pairing":
        # Section 8 (pairing-fields, ruled): the form carries who / where / when / except. Unclear
        # names were settled first by prescan (pairing-name-first, ruled); the exception is kept.
        people = refs.resolve_people(ctx, form["who"], put=True)
        posts = refs.resolve_posts(ctx, form["where"])
        when, excepts = form.get("when", []), form.get("except", [])
        hours = scope(ctx["roster"], when, excepts)[0] if (when or excepts) else []
        raise pairing_question(ctx["state"], people, posts, hours, form["said"])
    # clarify-choices (ruled, reading kept): the guide's fixed choices for the reason are used.
    raise question(why, [{"key": k} for k in PARSER_CLARIFY[why]], form["said"])


def _skipped(ctx: Dict, skipped: List, people: List[str], posts: List[str]) -> None:
    """skipped-shape (ruled, reading kept): one note per form with an exception, listing the hours of
    the form's base that the exception removed, for assign, unassign and cant_work alike."""
    if skipped:
        cells = [{"day": d, "shift": s} for (d, s) in skipped]
        ctx["notes"].append({"key": "skipped", "people": people, "posts": posts, "cells": cells})


def _assign(ctx: Dict, form: Dict, index: int) -> None:
    people = refs.resolve_people(ctx, form["who"], put=True)
    posts = refs.resolve_posts(ctx, form["where"])
    when, excepts = form.get("when", []), form.get("except", [])
    if not when and not excepts:
        raise question("which_day_and_shift")  # D3
    hours, skipped = scope(ctx["roster"], when, excepts)
    _skipped(ctx, skipped, people, posts)
    for person in people:
        for post in posts:
            for (d, s) in hours:
                cell = (post, d, s)
                ctx["intents"].setdefault(cell, {}).setdefault(person, index)
                ctx["assigned"].add(cell)
                ctx["state"]["cells"][cell] = person


def _unassign(ctx: Dict, form: Dict, index: int) -> None:
    people = refs.resolve_people(ctx, form["who"])
    named = refs.resolve_posts(ctx, form.get("where", []))
    posts = named or list(ctx["state"]["posts"])
    hours, skipped = scope(ctx["roster"], form.get("when", []), form.get("except", []))
    _skipped(ctx, skipped, people, named)
    cells = ctx["state"]["cells"]
    for cell in [(p, d, s) for (d, s) in hours for p in posts if cells.get((p, d, s)) in people]:
        del cells[cell]  # nothing held: nothing_to_do (nothing-held, ruled)


def _swap(ctx: Dict, form: Dict, index: int) -> None:
    a = refs.resolve_ref(ctx, form["who"][0], "person")
    b = refs.resolve_ref(ctx, form["who"][1], "person")
    # version 1, section 5: an optional \`where\` limits the exchange to those posts
    posts = refs.resolve_posts(ctx, form.get("where", [])) or list(ctx["state"]["posts"])
    hours, _ = scope(ctx["roster"], form.get("when", []), [])
    cells = ctx["state"]["cells"]
    moves = [((p, d, s), b if cells.get((p, d, s)) == a else a) for (d, s) in hours for p in posts if a != b and cells.get((p, d, s)) in (a, b)]
    # swap-contest (ruled, reading kept): only \`assign\` writes count toward a contested cell
    for cell, person in moves:  # every cell read before any is written
        cells[cell] = person


def _replace(ctx: Dict, form: Dict, index: int) -> None:
    """Version 1, section 4: \`with\` takes over the cells \`who\` holds on \`where\` within \`when\` minus
    \`except\`, selected exactly as \`unassign\` selects them (an empty \`when\` is every shift held
    there; never a shift \`who\` does not hold). Each cell handed over carries the \`replaces\` note and
    \`also_on\` exactly as an \`assign\` over a held cell does, so one \`replace\` gives the response of
    the version 0 pair (\`unassign\` the holder, \`assign\` the other). A blocked cell is a blocked row.
    A \`who\` removed from the roster earlier in the request hands over the cells held at its start
    (point 6); no \`replaces\` note then, as for an \`assign\` into a cell whose holder was removed.
    Nothing held, or \`who\` and \`with\` the same person: \`nothing_to_do\`."""
    leaving = refs.resolve_ref(ctx, form["who"][0], "person", removed=True)
    taking = refs.resolve_ref(ctx, form["with"][0], "person", put=True)
    named = refs.resolve_posts(ctx, form.get("where", []))
    posts = named or list(ctx["state"]["posts"])
    hours, skipped = scope(ctx["roster"], form.get("when", []), form.get("except", []))
    if leaving == taking:
        raise refusal("nothing_to_do")
    # CONTRACT-GAP(replace-skipped): the spec is silent; an exception is reported as the version 0
    # pair reports it: one \`skipped\` note for the unassignment and one for the assignment
    _skipped(ctx, skipped, [leaving], named)
    _skipped(ctx, skipped, [taking], named)
    cells = ctx["state"]["cells"]
    # contract-v1.md section 4, point 6: \`who\` removed from the roster by an earlier form of this
    # request hands over the cells they held when the request started
    holding = ctx["orig"]["cells"] if leaving not in ctx["state"]["people"] else cells
    # CONTRACT-GAP(replace-contest): as \`swap\` (swap-contest), these writes never make a contested cell
    held = [(p, d, s) for (d, s) in hours for p in posts if holding.get((p, d, s)) == leaving]
    if not held:
        # said here, not left to the no-change test: a person staged by \`offer_add\` changes the state
        raise refusal("nothing_to_do")
    for cell in held:
        cells[cell] = taking
        ctx["assigned"].add(cell)  # read for \`replaces\` and \`also_on\`, as an assign's cell


def _cant_work(ctx: Dict, form: Dict, index: int) -> None:
    people = refs.resolve_people(ctx, form["who"])
    when, excepts = form.get("when", []), form.get("except", [])
    if not when:
        raise question("which_day_and_shift")  # cant-work-except-only (ruled): asks, even with an except
    hours, skipped = scope(ctx["roster"], when, excepts)
    _skipped(ctx, skipped, people, [])
    for person in people:
        rules.cant_work(ctx["roster"], ctx["state"], person, hours)


def _only_work(ctx: Dict, form: Dict, index: int) -> None:
    """Version 1, section 3: the times a person can work. Allowed hours: \`when\` minus \`except\`. A
    rule of whole days (every \`when\` window a version 0 window with all shifts and no times) governs
    every day of the period; otherwise it governs the days its \`when\` selects, minus any day an
    \`except\` removes in full. On the governed days every hour that is not allowed is closed on every
    post, as \`cant_work\` would close it. It only closes; no \`skipped\` note."""
    people = refs.resolve_people(ctx, form["who"])
    when, excepts = form.get("when", []), form.get("except", [])
    if not when:
        raise question("which_day_and_shift")  # as cant_work
    roster = ctx["roster"]
    allowed = set(scope(roster, when, excepts)[0])
    if all(is_whole_days(w) for w in when):
        governed = set(roster["days"])
    else:
        governed = {d for (d, _) in union_hours(roster, when)}
        for w in excepts:
            governed -= full_days(roster, w)
    closing = [h for h in roster["hours"] if h[0] in governed and h not in allowed]
    for person in people:
        rules.cant_work(roster, ctx["state"], person, closing)


def _post_rule(ctx: Dict, form: Dict, index: int) -> None:
    people = refs.resolve_people(ctx, form["who"])
    posts = refs.resolve_posts(ctx, form["where"])
    for person in people:
        if form["form"] == "cant_do":
            rules.cant_do(ctx["roster"], ctx["state"], person, posts)
        else:
            rules.only_do(ctx["roster"], ctx["state"], person, posts, ctx["notes"])


def _lift_rule(ctx: Dict, form: Dict, index: int) -> None:
    people = refs.resolve_people(ctx, form["who"])
    posts = refs.resolve_posts(ctx, form.get("where", []))
    hours = union_hours(ctx["roster"], form["when"]) if form.get("when") else None
    for person in people:
        full_before = person in ctx["orig"]["people"] and rules.is_full(ctx["roster"], ctx["orig"], person)
        rules.lift_rule(ctx["roster"], ctx["state"], person, posts, hours, ctx["notes"], full_before)


def _query(ctx: Dict, form: Dict, index: int) -> None:
    # query-except (ruled, reading kept): a \`query\` with \`except\` is invalid.
    who = form.get("who", [])
    people = refs.resolve_people(ctx, who) if who else None
    posts = refs.resolve_posts(ctx, form["where"]) if form.get("where") else None
    hours = union_hours(ctx["roster"], form["when"]) if form.get("when") else list(ctx["roster"]["hours"])
    spec = {"kind": form["kind"], "people": people, "posts": posts, "hours": hours}
    if form["kind"] == "workload":
        spec["rank"] = form["rank"]  # version 1.5; the scope goes with the answer, for the app to say it
        spec["slots"] = hours if form.get("when") else None
    ctx["queries"].append(spec)


HANDLERS = {
    "assign": _assign,
    "unassign": _unassign,
    "swap": _swap,
    "replace": _replace,
    "ensure_person": lambda ctx, f, i: refs.ensure_person(ctx, f),
    "add_person": lambda ctx, f, i: refs.add_entity(ctx, f, "person"),
    "add_post": lambda ctx, f, i: refs.add_entity(ctx, f, "post"),
    "remove_person": lambda ctx, f, i: refs.remove_entity(ctx, f, "person"),
    "remove_post": lambda ctx, f, i: refs.remove_entity(ctx, f, "post"),
    "rename": lambda ctx, f, i: refs.rename_entity(ctx, f),
    "cant_work": _cant_work,
    "only_work": _only_work,
    "cant_do": _post_rule,
    "only_do": _post_rule,
    "lift_rule": _lift_rule,
    "query": _query,
    "clarify": _clarify,
}


# ---------------------------------------------------------------- the response


def _contested(ctx: Dict) -> None:
    """D4: nobody is assigned to a cell two assign writes contest, and whoever holds it now stays.
    One "Not done" line per post and set of people, placed at the first form that wrote there."""
    roster, orig, state = ctx["roster"], ctx["orig"], ctx["state"]
    groups: Dict = {}
    for (d, s) in roster["hours"]:
        for p in state["posts"]:
            who = ctx["intents"].get((p, d, s), {})
            if len(who) < 2:
                continue
            before = orig["cells"].get((p, d, s))
            if before is not None and before in state["people"]:
                state["cells"][(p, d, s)] = before
            else:
                state["cells"].pop((p, d, s), None)
            key = (p, tuple(sorted(who)))
            g = groups.setdefault(key, {"index": min(who.values()), "people": sorted(who), "cells": []})
            g["index"] = min(g["index"], *who.values())
            g["cells"].append({"post": p, "day": d, "shift": s})
    for (p, _), g in groups.items():
        line = {"action": "assign", "target": {"people": g["people"], "posts": [p]}, "why": "two_in_one_shift", "said": None, "cells": g["cells"]}
        ctx["not_done"].append((g["index"], line))


def _assemble(ctx: Dict) -> Dict:
    roster, orig, state = ctx["roster"], ctx["orig"], ctx["state"]
    _contested(ctx)
    not_done = [line for _, line in sorted(ctx["not_done"], key=lambda x: x[0])]
    changes = _diff(roster, orig, state)
    changes = _drop_unused_creations(ctx, changes)
    # read-as-dropped (ruled, reading kept): a \`read_as\` note of a form that lost its cells to a
    # contested cell stays; a form that was not done at all has its notes discarded.
    notes = list(ctx["notes"])
    blocked = []
    for c in changes:
        if c["op"] != "set_cell" or c["person"] is None:
            continue
        cell, who = (c["post"], c["day"], c["shift"]), c["person"]
        if (who, c["post"], c["day"], c["shift"]) in state["closed"]:
            blocked.append({"post": c["post"], "day": c["day"], "shift": c["shift"], "person": who})
        if cell not in ctx["assigned"]:
            continue
        before = orig["cells"].get(cell) if c["post"] in orig["posts"] else None
        if before is not None and before != who and before in state["people"]:
            notes.append({"key": "replaces", "post": c["post"], "day": c["day"], "shift": c["shift"], "person": before, "by": who})
        _also_on(notes, state, c, who)
    notes += _still_holds(roster, orig, state)
    changes = _with_settings(ctx, changes)
    confirmable = bool(changes) and not blocked
    on_card = confirmable
    # ruled(setting-query): a card whose changes include a version 1.2 setting still answers \`on\`
    # \`card\` when confirmable, computed on the cells the planner knows (settings are not applied)
    answers = [answer(roster, state if on_card else orig, q, "card" if on_card else "roster") for q in ctx["queries"]]
    notes = sorted(notes, key=lambda n: json.dumps(n, sort_keys=True))
    if changes:
        return {"kind": "card", "changes": changes, "notes": notes, "not_done": not_done, "blocked": blocked, "confirmable": confirmable, "answers": answers}
    if answers:
        return {"kind": "answer", "answers": answers, "notes": notes, "not_done": not_done}
    if not_done:
        raise refusal(not_done[0]["why"], not_done[0]["said"])
    raise refusal("nothing_to_do")


def _with_settings(ctx: Dict, changes: List[Dict]) -> List[Dict]:
    """Version 1.2: the setting changes placed around the roster's own, in the order the app applies
    them: \`clear_roster\` first (so "start over and put noa on the gate" keeps Noa), then the roster's
    changes, then \`set_hours\` and \`set_shifts\` (sentence order), then \`fill_roster\` (so "put noa on
    the gate and fill in the rest" fills around her). Compared as a multiset (compare.py).
    ruled(setting-order): the response has no order between forms; this fixed order is the planner's."""
    settings = [c for _, c in sorted(ctx["settings"], key=lambda x: x[0])]
    first = [c for c in settings if c["op"] == "clear_roster"]
    middle = [c for c in settings if c["op"] in ("set_hours", "set_shifts")]
    last = [c for c in settings if c["op"] == "fill_roster"]
    return first + changes + middle + last


def _also_on(notes: List[Dict], state: Dict, c: Dict, who: str) -> None:
    # also-on-final (ruled, reading kept): read on the roster as the card leaves it
    others = [p for p in state["posts"] if p != c["post"] and state["cells"].get((p, c["day"], c["shift"])) == who]
    if others:
        notes.append({"key": "also_on", "person": who, "post": c["post"], "day": c["day"], "shift": c["shift"], "others": others})


def _still_holds(roster: Dict, orig: Dict, state: Dict) -> List[Dict]:
    """Pilot ruling R4: a rule (\`cant_work\`, \`only_work\`, \`cant_do\`, \`only_do\`) assigns and removes nothing. When
    an availability cell went from open (before the plan) to closed (as the plan leaves it) and the
    person held that cell before the plan and still holds it at the end, the assignment stays and
    the card says so: one note per person, cells in roster order (hours, then posts). A rule made and
    lifted in the same request, or an unassignment of the cell in it, leaves no note; a new
    assignment into a closed cell is a blocked row, not this note."""
    newly = state["closed"] - orig["closed"]
    out = []
    for person in state["people"]:
        cells = [{"post": p, "day": d, "shift": s} for (d, s) in roster["hours"] for p in state["posts"]
                 if (person, p, d, s) in newly and orig["cells"].get((p, d, s)) == person and state["cells"].get((p, d, s)) == person]
        if cells:
            out.append({"key": "still_holds", "person": person, "cells": cells})
    return out


def _diff(roster: Dict, orig: Dict, state: Dict) -> List[Dict]:
    out: List[Dict] = []
    for pid, name in state["people"].items():
        if pid not in orig["people"]:
            out.append({"op": "add_person", "key": pid, "name": name})
    out += [{"op": "remove_person", "person": pid} for pid in orig["people"] if pid not in state["people"]]
    # version 1.5: an entry on the roster before and after under another name
    out += [{"op": "rename_person", "person": pid, "name": name} for pid, name in state["people"].items()
            if pid in orig["people"] and orig["people"][pid] != name]
    for pid, name in state["posts"].items():
        if pid not in orig["posts"]:
            out.append({"op": "add_post", "key": pid, "name": name})
    out += [{"op": "remove_post", "post": pid} for pid in orig["posts"] if pid not in state["posts"]]
    out += [{"op": "rename_post", "post": pid, "name": name} for pid, name in state["posts"].items()
            if pid in orig["posts"] and orig["posts"][pid] != name]
    # cells of a removed person or post go with it (implied, not listed)
    for post in state["posts"]:
        for (d, s) in roster["hours"]:
            before = orig["cells"].get((post, d, s)) if post in orig["posts"] else None
            if before is not None and before not in state["people"]:
                before = None
            after = state["cells"].get((post, d, s))
            if before != after:
                out.append({"op": "set_cell", "post": post, "day": d, "shift": s, "person": after})
    changed = orig["closed"] ^ state["closed"]
    for (person, post, d, s) in sorted(changed, key=lambda c: (c[0], c[1], _hour_index(roster, (c[2], c[3])))):
        if person in state["people"] and post in state["posts"]:
            out.append({"op": "set_availability", "person": person, "post": post, "day": d, "shift": s, "available": (person, post, d, s) not in state["closed"]})
    return out


def _hour_index(roster: Dict, hour) -> int:
    return roster["hours"].index(hour)


def _drop_unused_creations(ctx: Dict, changes: List[Dict]) -> List[Dict]:
    """Rule 3 (ensure-orphan, ruled): a person created only for a part that was not done is not
    created. An \`ensure_person\` or answered \`offer_add\` creation that no surviving change uses is
    dropped."""
    used = {c.get("person") for c in changes if c["op"] in ("set_cell", "set_availability")}
    drop = {k for k, form in ctx["created"].items() if form in ("ensure_person", "offer_add") and k not in used}
    for k in drop:
        ctx["state"]["people"].pop(k, None)
    return [c for c in changes if not (c["op"] == "add_person" and c["key"] in drop)]
`,u=`"""References, creation and removal (label guide, sections 2 and 3).

Every name is resolved against the roster of the fixture (resolver.py). A reference that carries
\`id\` binds it to what it resolved to and how (exact, close spelling, answered, created), so a later
\`same_as\` reaches the same entry and is treated exactly like the first mention (section 2).

Prior answers (plan(..., answers=[...])) settle a question already asked, so it is not asked again.
"""
from typing import Dict, List, Optional

import resolver
import rules
from roster import Outcome, copy_state, question, refusal
from validate import is_name_link

KIND_QUESTION = {"person": "which_person", "post": "which_post"}


def entries(ctx: Dict, kind: str):
    return ctx["roster"]["people"] if kind == "person" else ctx["roster"]["posts"]


def _live(ctx: Dict, kind: str) -> Dict:
    return ctx["state"]["people"] if kind == "person" else ctx["state"]["posts"]


def _bind(ctx: Dict, ref: Dict, kind: str, eid: str, how: str) -> str:
    ctx["resolved"][id(ref)] = eid
    ctx.setdefault("how", {})[id(ref)] = how  # read by an unlinked pronoun (version 1.1, section 5)
    if "id" in ref:
        ctx["bound"][ref["id"]] = {"kind": kind, "id": eid, "how": how, "said": ref["said"]}
    return eid


def _use_choices(ctx: Dict, ids: List[str], kind: str) -> List[Dict]:
    return [{"use": i} for i in resolver.candidates_sorted(ids, entries(ctx, kind))]


# ---------------------------------------------------------------- prior answers


def answer_for(ctx: Dict, reason: str, said: str) -> Optional[Dict]:
    """The prior answer to \`reason\` about \`said\` as {"type": "use"|"create", "entry"|"name": ...}."""
    key = resolver.normalise(said)
    for a in ctx["answers"]:
        if a.get("reason") == reason and resolver.normalise(a.get("said", "")) == key:
            c = a.get("choice", {})
            if "type" in c:
                return c
            if "use" in c:
                return {"type": "use", "entry": c["use"]}
            if "create" in c:
                return {"type": "create", "name": c["create"]}
    return None


def _answered_use(ctx: Dict, reason: str, said: str, kind: str) -> Optional[str]:
    a = answer_for(ctx, reason, said)
    if a and a["type"] == "use" and a.get("entry") in _live(ctx, kind):
        return a["entry"]
    return None


# ---------------------------------------------------------------- resolving


def resolve_ref(ctx: Dict, ref: Dict, kind: str, put: bool = False, removed: bool = False) -> str:
    """The entry a reference names, or a question / refusal (section 2's table). \`put\` is true where
    the person is being put on a shift: an unknown name there asks \`offer_add\` (section 3).
    \`removed\` (the \`who\` of a version 1 \`replace\`): a person on the roster when the request started
    and removed by an earlier form of it is still reached (contract-v1.md section 4, point 6)."""
    cached = ctx["resolved"].get(id(ref))
    if isinstance(cached, Outcome):
        raise cached
    if cached is not None:
        return cached
    try:
        return _resolve(ctx, ref, kind, put, removed)
    except Outcome as stop:
        if stop.response["kind"] == "refusal":
            ctx["resolved"][id(ref)] = stop
            if "id" in ref:
                ctx["failed_ids"][ref["id"]] = stop.response["reason"]
        raise


def _was_on_roster(ctx: Dict, kind: str, eid: str, removed: bool) -> bool:
    return removed and kind == "person" and eid in ctx["orig"]["people"]


def _resolve(ctx: Dict, ref: Dict, kind: str, put: bool, removed: bool = False) -> str:
    if "same_as" in ref:
        b = ctx["bound"].get(ref["same_as"])
        deferred = ctx.get("deferred", {}).get(ref["same_as"])
        if b is None and deferred is not None and ref["same_as"] not in ctx["failed_ids"]:
            # version 1.1, sections 1 and 2: the id was given in a form refused before any lookup; its
            # reference is looked up here, as if this form had named it
            proxy, first_kind = deferred
            if first_kind != kind:
                raise refusal("invalid_forms", ref["said"])
            eid = resolve_ref(ctx, proxy, kind, put, removed)
            ctx["resolved"][id(ref)] = eid
            return eid
        if b is None:
            # CONTRACT-GAP(same-as-unbound): the first mention could not be resolved (its own form was
            # not done); the later mention is not done for the same reason.
            raise refusal(ctx["failed_ids"].get(ref["same_as"], "not_on_roster"), ref["said"])
        if b["kind"] != kind:
            raise refusal("invalid_forms", ref["said"])
        if b["id"] not in _live(ctx, kind) and not _was_on_roster(ctx, kind, b["id"], removed):
            raise refusal("not_on_roster", ref["said"])
        ctx["resolved"][id(ref)] = b["id"]
        return b["id"]
    if kind == "person":
        earlier = pronoun_antecedent(ctx, ref)
        if earlier is not None:
            return _via_antecedent(ctx, ref, earlier, put, removed)
    said = ref["said"]
    chosen = _answered_use(ctx, KIND_QUESTION[kind], said, kind)
    if chosen:
        return _bind(ctx, ref, kind, chosen, "answered")
    r = resolver.resolve(said, entries(ctx, kind), kind)
    if r["status"] == "none":
        r = _old_name(ctx, said, kind) or r
    if r["status"] == "ambiguous":
        raise question(KIND_QUESTION[kind], _use_choices(ctx, r["candidates"], kind), said)
    if r["status"] == "none":
        if put and kind == "person":
            return _offer_add(ctx, ref)
        raise refusal("not_on_roster", said)
    eid = r["id"]
    if eid not in _live(ctx, kind) and not _was_on_roster(ctx, kind, eid, removed):
        raise refusal("not_on_roster", said)  # removed by an earlier form of the plan
    if r["status"] == "close" and r.get("short"):
        # R2 (pending Gilad's confirmation): a short name read by a close spelling is offered, not used.
        raise question(KIND_QUESTION[kind], [{"use": eid}], said)
    if r["status"] == "close":
        note = {"key": "read_as", "said": said, "entity": kind, "id": eid}
        if note not in ctx["notes"]:
            ctx["notes"].append(note)
    return _bind(ctx, ref, kind, eid, r["status"])


def _old_name(ctx: Dict, said: str, kind: str) -> Optional[Dict]:
    """Version 1.5: an entry renamed earlier in the sentence is found by its new name (the roster's entry now holds
    it, \`rename_entity\`) and, exactly only, still by its old one. None when no old name fits."""
    old = ctx.get("renamed", {}).get(kind)
    if not old:
        return None
    r = resolver.resolve(said, old, kind)
    return r if r["status"] == "exact" else None


#: Version 1.1, section 5: pronouns that may stand for a person without a \`same_as\` link.
PRONOUNS = {"he", "him", "his", "she", "her", "hers", "they", "them",
            "הוא", "היא", "אותו", "אותה", "לו", "לה", "שלו", "שלה"}
#: Hebrew letters that attach to the front of a word (one may be attached to a pronoun).
HEBREW_PREFIXES = "בלושמהכ"


def is_pronoun(said: str) -> bool:
    word = said.strip().lower()
    if word in PRONOUNS:
        return True
    return len(word) > 1 and word[0] in HEBREW_PREFIXES and word[1:] in PRONOUNS


def pronoun_antecedent(ctx: Dict, ref: Dict) -> Optional[Dict]:
    """Version 1.1, section 5: for a person reference with no \`id\`, no \`same_as\` and a pronoun as
    \`said\`, the one person reference of the nearest earlier form that names people, when it names
    exactly one; otherwise None (the pronoun is looked up as a name, as before).
    ruled(pronoun-nearest): "the nearest earlier form" is the nearest earlier form that names a
    person in \`who\` (or \`name\` of add_person / ensure_person / remove_person); forms naming no
    person are passed over. If that form names two people or a group, there is no fallback (an
    earlier form further back is not tried).
    ruled(pronoun-name): a \`said\` that is exactly a roster person's name (e.g. "בלה", which is also
    ב + לה) is that person, not a pronoun."""
    # an \`id\` given only because a later \`same_as\` named this reference (validate.NAME_LINK) does not
    # stop the pronoun being read as its antecedent
    if ("id" in ref and not is_name_link(ref["id"])) or "same_as" in ref or "group" in ref or not is_pronoun(ref.get("said", "")):
        return None
    if resolver.exact_ids(ref["said"], entries(ctx, "person"), "person"):
        return None
    forms, index = ctx.get("forms"), ctx.get("index")
    if not forms or index is None:
        return None
    for form in reversed(forms[:index]):
        if form["form"] == "rename" and ctx.get("rename_kind", {}).get(id(form["name"])) == "post":
            continue  # version 1.5: a rename of a post names no person
        if form["form"] in ("add_person", "ensure_person", "remove_person", "rename"):
            people = [form["name"]]
        else:
            people = form.get("who") or []
        if not people:
            continue
        if len(people) == 1 and "group" not in people[0] and people[0] is not ref:
            return people[0]
        return None
    return None


def _via_antecedent(ctx: Dict, ref: Dict, earlier: Dict, put: bool, removed: bool) -> str:
    """The pronoun reaches what its antecedent resolved to, exactly as a \`same_as\` link would. An
    antecedent in a form refused before any lookup (version 1.1, sections 1 and 2) is looked up here."""
    got = ctx["resolved"].get(id(earlier))
    deferred = ctx.get("deferred_refs", {}).get(id(earlier))
    if got is None and deferred is not None:
        got = resolve_ref(ctx, deferred[0], "person", put, removed)
    if isinstance(got, Outcome):
        raise refusal(got.response["reason"], ref["said"])
    if got is None:
        # ruled(pronoun-unresolved): an antecedent never looked up: not done, \`not_on_roster\`
        raise refusal("not_on_roster", ref["said"])
    if got not in _live(ctx, "person") and not _was_on_roster(ctx, "person", got, removed):
        raise refusal("not_on_roster", ref["said"])
    ctx["resolved"][id(ref)] = got
    if "id" in ref:
        # a name link (validate.link_same_as_by_name) to this pronoun: a later \`same_as\` reaches what
        # the antecedent reached
        ctx["bound"][ref["id"]] = {"kind": "person", "id": got, "how": ctx.get("how", {}).get(id(earlier), "exact"),
                                   "said": earlier["said"]}
    return got


def _offer_add(ctx: Dict, ref: Dict) -> str:
    """Section 3: an unknown person being put on a shift. Asks \`offer_add\` with create(<name>); with
    that answer given, the person is staged and the sentence continues. A staged person that no
    surviving change uses is not added.

    CONTRACT-GAP(offer-add-name): the offered name is \`said\` capitalised (section 3's storing rule);
    for Hebrew, an attached prefix cannot be told from the name without the roster, so it stays in
    the offered name. A gold \`create\` may list the accepted spellings."""
    said = ref["said"]
    a = answer_for(ctx, "offer_add", said)
    if not a or a["type"] != "create":
        raise question("offer_add", [{"create": resolver.capitalise(said)}], said)
    key = "new:" + a["name"]
    if key not in ctx["state"]["people"]:
        ctx["state"]["people"][key] = a["name"]
        ctx["created"][key] = "offer_add"
    return _bind(ctx, ref, "person", key, "created")


def resolve_people(ctx: Dict, refs: List[Dict], put: bool = False) -> List[str]:
    """People named by a \`who\` list; \`{"group": "all"}\` is everyone on the roster minus its except."""
    out: List[str] = []
    for ref in refs:
        if "group" in ref:
            left_out = {resolve_ref(ctx, e, "person") for e in ref.get("except", [])}
            ids = [p for p in ctx["state"]["people"] if p not in left_out]
        else:
            ids = [resolve_ref(ctx, ref, "person", put)]
        out += [i for i in ids if i not in out]
    return out


def resolve_posts(ctx: Dict, refs: List[Dict]) -> List[str]:
    out: List[str] = []
    for ref in refs:
        p = resolve_ref(ctx, ref, "post")
        if p not in out:
            out.append(p)
    return out


def defer(ctx: Dict, form: Dict) -> None:
    """Version 1.1, sections 1 and 2: a form refused before any lookup leaves its references for
    later. Each is kept as a stand-in copy: an \`id\` given there is looked up by the first later
    \`same_as\` to it (and an unlinked pronoun reaching it), with that later form's terms."""
    fields = [("who", "person"), ("with", "person"), ("where", "post")]
    for field, kind in fields:
        for ref in form.get(field, []) or []:
            for r in (ref.get("except", []) if "group" in ref else [ref]):
                proxy = dict(r)
                ctx.setdefault("deferred_refs", {})[id(r)] = (proxy, kind)
                if "id" in r:
                    ctx.setdefault("deferred", {})[r["id"]] = (proxy, kind)


def prescan(ctx: Dict, form: Dict, put: bool) -> None:
    """Resolve every reference of a form before anything else (rules 2 and 4 of "When one part of a
    sentence cannot go ahead"): the first reference that needs a question asks, even after one that
    is not on the roster; every reference that can be resolved is bound, so a later \`same_as\` still
    reaches it when this form is not done. The first refusal is raised at the end. \`put\` is for the
    people of \`who\`; the person of \`with\` (version 1 \`replace\`) is always being put on shifts."""
    first: Optional[Outcome] = None
    for field, kind in (("who", "person"), ("with", "person"), ("where", "post")):
        for ref in form.get(field, []):
            for r in (ref.get("except", []) if "group" in ref else [ref]):
                try:
                    resolve_ref(ctx, r, kind, (put and field == "who" and "group" not in ref) or field == "with",
                                removed=field == "who" and form["form"] == "replace")
                except Outcome as stop:
                    if stop.response["kind"] == "question":
                        raise
                    first = first or stop
    if first:
        raise first


def target_of(ctx: Dict, form: Dict) -> Dict[str, List[str]]:
    """What a "Not done" line names: people and posts as roster ids or \`new:\` keys where they were
    resolved, \`all\` for a group, otherwise the name as said."""
    out: Dict[str, List[str]] = {"people": [], "posts": []}

    def one(ref: Dict) -> str:
        got = ctx["resolved"].get(id(ref))
        if isinstance(got, str):
            return got
        if "same_as" in ref and ref["same_as"] in ctx["bound"]:
            return ctx["bound"][ref["same_as"]]["id"]
        return ref["said"]

    kind = form["form"]
    if kind in ("add_person", "ensure_person", "add_post"):
        got = ctx["resolved"].get(id(form["name"]))
        out["posts" if kind == "add_post" else "people"].append(got if isinstance(got, str) else "new:" + form["store_as"])
        return out
    if kind in ("remove_person", "remove_post"):
        out["people" if kind == "remove_person" else "posts"].append(one(form["name"]))
        return out
    if kind == "rename":
        # CONTRACT-GAP(rename-target): a name found nowhere is listed with the people
        out["posts" if ctx.get("rename_kind", {}).get(id(form["name"])) == "post" else "people"].append(one(form["name"]))
        return out
    for ref in form.get("who", []) + form.get("with", []):
        out["people"].append("all" if "group" in ref else one(ref))
    for ref in form.get("where", []):
        out["posts"].append(one(ref))
    return out


# ---------------------------------------------------------------- creation forms


def _new_key(ctx: Dict, kind: str, store_as: str, form: str) -> str:
    key = "new:" + store_as
    if key in _live(ctx, kind):
        # created-twice (ruled, reading kept): the second creation is "already on the roster".
        raise refusal("already_on_roster", store_as)
    _live(ctx, kind)[key] = store_as
    ctx["created"][key] = form
    return key


def ensure_person(ctx: Dict, form: Dict) -> None:
    """Section 3: reuse an exact entry, create a clearly new one, ask about a close spelling, and
    (R10) ask about a name typed in another script. Answers to \`create_or_reuse\`: \`create\`, \`use\`
    an entry, or \`text\` that is an entry's exact roster spelling."""
    ref, store_as = form["name"], form["store_as"]
    said = ref["said"]
    people = entries(ctx, "person")
    a = answer_for(ctx, "create_or_reuse", said)
    if a and a["type"] == "create":
        _bind(ctx, ref, "person", _new_key(ctx, "person", a.get("name") or store_as, "ensure_person"), "created")
        return
    chosen = (a and a["type"] == "use" and a.get("entry") in _live(ctx, "person") and a["entry"]) or _answered_use(ctx, "which_person", said, "person")
    if not chosen and a and a["type"] == "text":
        # R10: a typed answer that is an existing entry's exact roster spelling reuses that entry
        typed = [i for i in resolver.exact_ids(a.get("text", ""), people, "person") if i in _live(ctx, "person")]
        chosen = typed[0] if len(typed) == 1 else None
    if chosen:
        _bind(ctx, ref, "person", chosen, "answered")
        return
    r = resolver.resolve(said, people, "person")
    if r["status"] == "exact":
        _bind(ctx, ref, "person", r["id"], "exact")
        return
    if resolver.exact_ids(said, people, "person"):
        # ensure-two-exact (ruled, reading kept): an identity question.
        raise question("which_person", _use_choices(ctx, r["candidates"], "person"), said)
    if r["close"]:
        # D2; ensure-several-close (ruled, reading kept): \`use\` for every close entry.
        choices = [{"create": store_as}] + _use_choices(ctx, r["close"], "person")
        raise question("create_or_reuse", choices, said)
    if resolver.cross_script(said, people):
        # R10: a name in a script none of the roster's names use cannot be matched and is not assumed
        # new. One listed choice, create(name); a typed answer may name an existing entry instead.
        raise question("create_or_reuse", [{"create": store_as}], said)
    _bind(ctx, ref, "person", _new_key(ctx, "person", store_as, "ensure_person"), "created")


def add_entity(ctx: Dict, form: Dict, kind: str) -> None:
    """\`add_person\` / \`add_post\`: never reuses. Exactly on the roster: not done, but the reference is
    bound to that entry, so a later mention still reaches it (rule 4: "an earlier form that found the
    person already there still satisfies a later reference"). Similar: created with a
    \`similar_exists\` note (D7; add-post-similar ruled: posts too). add-person-alias (ruled): a unique
    first name counts as exactly on the roster."""
    ref, store_as = form["name"], form["store_as"]
    said = ref["said"]
    ents = entries(ctx, kind)
    found = resolver.exact_ids(said, ents, kind) or resolver.exact_ids(store_as, ents, kind)
    if found:
        if len(found) == 1:
            _bind(ctx, ref, kind, found[0], "exact")
        raise refusal("already_on_roster", said)
    close = resolver.resolve(said, ents, kind)["close"]
    before = copy_state(ctx["state"])
    key = _new_key(ctx, kind, store_as, form["form"])
    if close:
        ctx["notes"].append({"key": "similar_exists", "new": key, "similar": resolver.candidates_sorted(close, ents)})
    if kind == "post":
        rules.carry_rules_to_new_post(ctx["roster"], before, ctx["state"], key)
    _bind(ctx, ref, kind, key, "created")


def remove_entity(ctx: Dict, form: Dict, kind: str) -> None:
    """\`remove_person\` / \`remove_post\`. A close spelling asks first (D1), also when reached through
    \`same_as\` from a first mention that was read as a close spelling (section 2).
    remove-post-close (ruled, reading kept): posts ask the same way."""
    ref = form["name"]
    reason = KIND_QUESTION[kind]
    if "same_as" in ref:
        eid = resolve_ref(ctx, ref, kind)
        b = ctx["bound"].get(ref["same_as"])  # read after: a deferred id is bound by this lookup
        if b and b["how"] == "close" and _answered_use(ctx, reason, b["said"], kind) != eid:
            raise question(reason, [{"use": eid}], b["said"])
    elif kind == "person" and pronoun_antecedent(ctx, ref) is not None:
        # version 1.1, section 5: an unlinked pronoun is treated exactly as a \`same_as\` link.
        # ruled(pronoun-remove-close): so an antecedent read by a close spelling is asked about first
        earlier = pronoun_antecedent(ctx, ref)
        eid = resolve_ref(ctx, ref, kind)
        if ctx.get("how", {}).get(id(earlier)) == "close" and _answered_use(ctx, reason, earlier["said"], kind) != eid:
            raise question(reason, [{"use": eid}], earlier["said"])
    else:
        said = ref["said"]
        eid = _answered_use(ctx, reason, said, kind)
        if eid:
            _bind(ctx, ref, kind, eid, "answered")
        else:
            r = resolver.resolve(said, entries(ctx, kind), kind)
            if r["status"] in ("close", "ambiguous"):
                raise question(reason, _use_choices(ctx, r["candidates"], kind), said)
            if r["status"] == "none" or r["id"] not in _live(ctx, kind):
                raise refusal("not_on_roster", said)
            eid = _bind(ctx, ref, kind, r["id"], "exact")
    state = ctx["state"]
    if kind == "person":
        del state["people"][eid]
        state["cells"] = {c: p for c, p in state["cells"].items() if p != eid}
        state["closed"] = {c for c in state["closed"] if c[0] != eid}
    else:
        del state["posts"][eid]
        state["cells"] = {c: p for c, p in state["cells"].items() if c[0] != eid}
        state["closed"] = {c for c in state["closed"] if c[1] != eid}


# ---------------------------------------------------------------- version 1.5: rename


def _person_or_post_answer(ctx: Dict, said: str) -> Optional[str]:
    """A prior answer to the \`person_or_post\` question about \`said\`: {"choice": {"key": "person"|"post"}}."""
    key = resolver.normalise(said)
    for a in ctx["answers"]:
        if a.get("reason") == "person_or_post" and resolver.normalise(a.get("said") or "") == key:
            c = a.get("choice") if isinstance(a.get("choice"), dict) else {}
            if c.get("key") in ("person", "post"):
                return c["key"]
    return None


def _rename_target(ctx: Dict, ref: Dict):
    """(kind, entry) the \`name\` of a \`rename\` reaches (contract-v1.5.md section 1). A \`same_as\` and an unlinked
    pronoun reach what they reach elsewhere. Otherwise the name is looked up among the people and the posts, with
    the \`said\` rules of \`remove_person\`: one entry exactly is used; a close spelling or two entries ask
    (which_person / which_post); nothing is \`not_on_roster\` (never an offer to add).
    ruled(rename-both): a name found among the people and among the posts asks \`person_or_post\`, unless exactly one
    of the two lookups is exact (then that one), or an answer to \`person_or_post\` says which."""
    if "same_as" in ref:
        b = ctx["bound"].get(ref["same_as"])
        deferred = ctx.get("deferred", {}).get(ref["same_as"])
        kind = b["kind"] if b else (deferred[1] if deferred else "person")
        return kind, resolve_ref(ctx, ref, kind)
    if pronoun_antecedent(ctx, ref) is not None:
        return "person", resolve_ref(ctx, ref, "person")
    said = ref["said"]
    for kind in ("person", "post"):
        eid = _answered_use(ctx, KIND_QUESTION[kind], said, kind)
        if eid:
            return kind, _bind(ctx, ref, kind, eid, "answered")
    found = {}
    for kind in ("person", "post"):
        r = resolver.resolve(said, entries(ctx, kind), kind)
        if r["status"] == "none":
            r = _old_name(ctx, said, kind) or r
        if r["status"] == "exact" and r["id"] not in _live(ctx, kind):
            continue  # removed by an earlier form of the sentence
        if r["status"] != "none":
            found[kind] = r
    if len(found) == 2:
        chosen = _person_or_post_answer(ctx, said)
        exact = [k for k, r in found.items() if r["status"] == "exact"]
        if chosen is None and len(exact) == 1:
            chosen = exact[0]
        if chosen is None:
            raise question("person_or_post", [{"key": "person"}, {"key": "post"}], said)
        found = {chosen: found[chosen]}
    if not found:
        raise refusal("not_on_roster", said)
    kind, r = next(iter(found.items()))
    ctx.setdefault("rename_kind", {})[id(ref)] = kind
    if r["status"] != "exact":
        raise question(KIND_QUESTION[kind], _use_choices(ctx, r["candidates"], kind), said)
    return kind, _bind(ctx, ref, kind, r["id"], "exact")


def _matched_said(ctx: Dict, ref: Dict) -> str:
    """The words that found the entry: the reference's \`said\`, or for a \`same_as\` / an unlinked pronoun the \`said\` of
    the mention it reaches."""
    if "same_as" in ref and ref["same_as"] in ctx["bound"]:
        return ctx["bound"][ref["same_as"]]["said"]
    if "same_as" not in ref:
        earlier = pronoun_antecedent(ctx, ref)
        if earlier is not None:
            return earlier.get("said", ref["said"])
    return ref["said"]


def _new_name(current: str, said: str, store_as: str) -> str:
    """Version 1.5, ruled(rename-part): when \`store_as\` is one word and \`said\` (or a Hebrew prefix-stripped form of
    it) is a run of whole words of the current name but not all of it, that run is replaced and the rest kept
    ("Main Gate", said "gate", store_as "Entrance" -> "Main Entrance"); a one-word \`said\` that is a close spelling of
    one word of the name replaces that word. Otherwise \`store_as\` is the whole new name."""
    if len(store_as.split()) != 1:
        return store_as
    words = current.split()
    folded = [resolver.normalise(w) for w in words]
    s = resolver.normalise(said)
    for form in [s] + resolver.strip_variants(s):
        part = form.split()
        n = len(part)
        if not part or n >= len(words):
            continue
        for i in range(len(words) - n + 1):
            if folded[i:i + n] == part:
                return " ".join(words[:i] + [store_as] + words[i + n:])
    # a one-word \`said\` read by a close spelling ("Yosf" for "Yosef Cohen", after the question): the one word of the
    # name closest to it, when that word is close (resolver.MIN_SIMILARITY) and clearly the closest
    if len(words) > 1 and len(s.split()) == 1:
        scored = sorted(((max(resolver.similarity(f, w) for f in [s] + resolver.strip_variants(s)), i)
                         for i, w in enumerate(folded)), reverse=True)
        best, i = scored[0]
        if best >= resolver.MIN_SIMILARITY[resolver.lang_of(s)] and best > scored[1][0]:
            return " ".join(words[:i] + [store_as] + words[i + 1:])
    return store_as


def rename_entity(ctx: Dict, form: Dict) -> None:
    """Version 1.5, section 1: the entry keeps its id (its cells, availability and rules stay); only its name
    changes. Refused \`already_on_roster\` when another entry of the same kind has the new name (full name, compared
    after normalising), \`nothing_to_do\` when the name is already exactly the new one. A later form finds the entry by
    \`same_as\`, by its new name, and (exactly) by its old one.
    ruled(rename-part): a one-word \`store_as\` for a name said as part of a longer entry name replaces only that part
    ("Yosef" on "Yosef Cohen" to "Yossi" is "Yossi Cohen"; \`_new_name\`)."""
    ref = form["name"]
    kind, eid = _rename_target(ctx, ref)
    ctx.setdefault("rename_kind", {})[id(ref)] = kind
    live = _live(ctx, kind)
    if eid not in live:
        raise refusal("not_on_roster", ref["said"])
    store_as = _new_name(live[eid], _matched_said(ctx, ref), form["store_as"].strip())
    if live[eid] == store_as:
        raise refusal("nothing_to_do", ref["said"])
    key = resolver.normalise(store_as)
    if any(other != eid and resolver.normalise(name) == key for other, name in live.items()):
        raise refusal("already_on_roster", store_as)
    live[eid] = store_as
    listed = ctx["roster"]["people" if kind == "person" else "posts"]
    for i, (rid, name) in enumerate(listed):
        if rid == eid:
            ctx.setdefault("renamed", {}).setdefault(kind, []).append((rid, name))
            listed[i] = (rid, store_as)
`,_=`"""Availability rules (label guide, sections 5, 6 "Post rules" and 7).

A rule is not stored: it is a set of closed availability cells (person, post, day, start) in the
working state. Rules are read back from a person's grid the way stage 1 does (storeView.ts,
constraintsFromGrid):

- a post rule: the person is closed on that post in every hour of the period;
- a day rule (7-day rosters only): closed on every post in every shift of that day;
- a shift rule: closed on every post in that shift on every day.

When the person's whole grid is closed, no rule is readable (stage 1 isFull): the grid cannot tell
"off all week" from "can't do any post".
"""
from typing import Any, Dict, List, Optional, Tuple

from roster import Hour, refusal

Rule = Dict[str, Optional[str]]  # {"post": p} | {"day": d} | {"shift": s}


def is_closed(state: Dict, person: str, post: str, hour: Hour) -> bool:
    return (person, post, hour[0], hour[1]) in state["closed"]


def set_open(state: Dict, person: str, post: str, hour: Hour, available: bool) -> None:
    key = (person, post, hour[0], hour[1])
    if available:
        state["closed"].discard(key)
    else:
        state["closed"].add(key)


def is_full(roster: Dict, state: Dict, person: str) -> bool:
    posts = list(state["posts"])
    return bool(posts) and all(is_closed(state, person, p, h) for p in posts for h in roster["hours"])


def readable_rules(roster: Dict, state: Dict, person: str) -> List[Rule]:
    """The rules the grid shows for a person, in a fixed order: posts, days, shifts."""
    if is_full(roster, state, person):
        return []
    posts = list(state["posts"])
    hours = roster["hours"]
    out: List[Rule] = []
    for p in posts:
        if all(is_closed(state, person, p, h) for h in hours):
            out.append({"post": p})
    if roster["mode"] == "7d":
        for d in roster["days"]:
            hs = [h for h in hours if h[0] == d]
            if posts and all(is_closed(state, person, p, h) for p in posts for h in hs):
                out.append({"day": d})
    for s in roster["starts"]:
        hs = [h for h in hours if h[1] == s]
        if posts and all(is_closed(state, person, p, h) for p in posts for h in hs):
            out.append({"shift": s})
    return out


def covers(rule: Rule, post: str, hour: Hour) -> bool:
    if "post" in rule:
        return rule["post"] == post
    if "day" in rule:
        return rule["day"] == hour[0]
    return rule["shift"] == hour[1]


def rule_hours(roster: Dict, rule: Rule) -> List[Hour]:
    if "day" in rule:
        return [h for h in roster["hours"] if h[0] == rule["day"]]
    if "shift" in rule:
        return [h for h in roster["hours"] if h[1] == rule["shift"]]
    return list(roster["hours"])


def note_still(person: str, rule: Rule) -> Dict[str, Any]:
    return {"key": "still_unavailable", "person": person, "post": rule.get("post"), "day": rule.get("day"), "shift": rule.get("shift")}


# ---------------------------------------------------------------- forms


def cant_work(roster: Dict, state: Dict, person: str, hours: List[Hour]) -> None:
    """A time rule: closed on every post in the hours. Assigns and removes nothing (section 5)."""
    for p in state["posts"]:
        for h in hours:
            set_open(state, person, p, h, False)


def cant_do(roster: Dict, state: Dict, person: str, posts: List[str]) -> None:
    for p in posts:
        for h in roster["hours"]:
            set_open(state, person, p, h, False)


def only_do(roster: Dict, state: Dict, person: str, posts: List[str], notes: List[Dict]) -> None:
    """Section 6: replaces earlier post restrictions. Every other post is closed; an allowed post
    that a post rule closed is re-opened, except hours a standing time rule covers.

    ruled(only-do-stray-cells): "the kitchen is available" could mean every kitchen cell is
    opened. Stage 1 (ruleRows.ts postAllow) re-opens an allowed post only when it is closed as a
    whole post rule and otherwise leaves it as it is; that reading writes less and is the one kept.
    """
    before = readable_rules(roster, state, person)
    full = is_full(roster, state, person)
    time_rules = [r for r in before if "post" not in r]
    for p in list(state["posts"]):
        if p not in posts:
            for h in roster["hours"]:
                set_open(state, person, p, h, False)
    for p in posts:
        if {"post": p} in before or full:
            _reopen_post(roster, state, person, p, time_rules, notes)


def _reopen_post(roster: Dict, state: Dict, person: str, post: str, time_rules: List[Rule], notes: List[Dict]) -> None:
    kept = set()
    for h in roster["hours"]:
        holding = [r for r in time_rules if covers(r, post, h)]
        if holding:
            for r in holding:
                kept.add(_rule_key(r))
        else:
            set_open(state, person, post, h, True)
    for r in time_rules:
        if _rule_key(r) in kept:
            _add_note(notes, note_still(person, r))


def lift_rule(roster: Dict, state: Dict, person: str, posts: List[str], hours: Optional[List[Hour]], notes: List[Dict],
              full_before: bool = False) -> None:
    """Section 7: re-open the cells the sentence names; cells another readable rule still covers stay
    closed, with a note per rule that keeps a cell. A fully closed grid has no readable rules, so
    exactly the named cells re-open. \`full_before\`: the grid was fully closed before the plan; then
    the card carries an \`ambiguous_rule\` note (pilot ruling R9), also for a lift of every rule."""
    if posts and hours is not None:
        # ruled(lift-both): \`lift_rule\` takes where OR when; both together is a post rule
        # limited to some hours, which version 0 does not support.
        raise refusal("scoped_post_rule")
    before = readable_rules(roster, state, person)
    if full_before:
        # Pilot ruling R9 (only for a grid fully closed before the plan, not one this plan filled): the grid cannot tell "off all week" from "can't do any post"; exactly the
        # named cells re-open and the card carries a visible \`ambiguous_rule\` note.
        _add_note(notes, {"key": "ambiguous_rule", "person": person})
    if posts:
        time_rules = [r for r in before if "post" not in r]
        for p in posts:
            _reopen_post(roster, state, person, p, time_rules, notes)
        return
    if hours is not None:
        named = set(hours)
        # ruled(lift-time-vs-stage1): stage 1 (ruleRows.ts timeRule) keeps only post rules when
        # a time rule is lifted and re-opens cells another time rule covers. The guide (section 7)
        # says any other readable rule keeps its cells closed; the guide is followed.
        # a time rule whose every hour the sentence names is the rule being lifted (stage 1
        # registerRemovals); every other readable rule stands
        standing = [r for r in before if "post" in r or not set(rule_hours(roster, r)) <= named]
        kept = set()
        for p in state["posts"]:
            for h in hours:
                holding = [r for r in standing if covers(r, p, h)]
                if holding and is_closed(state, person, p, h):
                    kept |= {_rule_key(r) for r in holding}
                elif not holding:
                    set_open(state, person, p, h, True)
        for r in standing:
            if _rule_key(r) in kept:
                _add_note(notes, note_still(person, r))
        return
    # ruled(lift-all): "neither" lifts all the person's rules. Read as every closed cell of
    # the person, including cells no readable rule explains (e.g. "can't work monday night").
    state["closed"] = {c for c in state["closed"] if c[0] != person}


def carry_rules_to_new_post(roster: Dict, before: Dict, state: Dict, post: str) -> None:
    """ruled(new-post-carry): the guide is silent on a post added while people have time
    rules. Stage 1 (entityRows.ts addPostRows) closes the new post at the hours of each standing
    time rule, or at every hour for a fully closed grid, so the rule stays readable. Kept here."""
    for person in state["people"]:
        if is_full(roster, before, person):
            hours = list(roster["hours"])
        else:
            hours = []
            for r in readable_rules(roster, before, person):
                if "post" not in r:
                    hours += [h for h in rule_hours(roster, r) if h not in hours]
        for h in hours:
            set_open(state, person, post, h, False)


def _rule_key(rule: Rule) -> Tuple:
    return tuple(sorted((k, v) for k, v in rule.items()))


def _add_note(notes: List[Dict], note: Dict) -> None:
    if note not in notes:
        notes.append(note)
`,m=`"""Queries (label guide, section 6 "Queries") and the pairing question (section 8).

An answer is {"query": kind, "on": "roster" | "card", "rows": [...]}, rows in roster order:

- \`who_is_on\`, \`shifts_of\`: one row {post, day, shift, person} per held cell in scope.
- \`who_is_free\`: one row {post, day, shift, person} per free person and hour; \`post\` is null when
  the question names no post (free for at least one post) and a post id when it names posts.
  "Free" (as stage 1 answer.ts): the person holds no post in that hour and is available for the
  post (or for any post when none is named).
- \`workload\` (version 1.5): {"query", "on", "rank", "posts", "slots", "rows"}, rows {person, shifts, hours}
  (\`_workload\`); \`posts\` / \`slots\` the question's scope (null when it named none).
"""
from typing import Dict, List, Optional

from rules import is_closed
from roster import Hour, question, refusal


def answer(roster: Dict, state: Dict, spec: Dict, on: str) -> Dict:
    people: Optional[List[str]] = spec["people"]
    posts: Optional[List[str]] = spec["posts"]
    hours: List[Hour] = spec["hours"]
    rows: List[Dict] = []
    post_order = list(state["posts"])
    if spec["kind"] == "workload":
        return _workload(roster, state, spec, on)
    if spec["kind"] in ("who_is_on", "shifts_of"):
        for (d, s) in hours:
            for p in post_order:
                holder = state["cells"].get((p, d, s))
                if holder is None or (posts is not None and p not in posts) or (people is not None and holder not in people):
                    continue
                rows.append({"post": p, "day": d, "shift": s, "person": holder})
        return {"query": spec["kind"], "on": on, "rows": rows}
    who = people if people is not None else list(state["people"])
    for h in hours:
        busy = {holder for (p, d, s), holder in state["cells"].items() if (d, s) == h and p in state["posts"]}
        for person in who:
            if person in busy or person not in state["people"]:
                continue
            if posts is None:
                if any(not is_closed(state, person, p, h) for p in post_order):
                    rows.append({"post": None, "day": h[0], "shift": h[1], "person": person})
            else:
                for p in posts:
                    if p in state["posts"] and not is_closed(state, person, p, h):
                        rows.append({"post": p, "day": h[0], "shift": h[1], "person": person})
    return {"query": "who_is_free", "on": on, "rows": rows}


def _workload(roster: Dict, state: Dict, spec: Dict, on: str) -> Dict:
    """Contract-v1.5.md section 2. Per person on the roster: the cells held within the question's hours (\`when\`) on
    its posts (\`where\`; every post when absent): \`shifts\` the count, \`hours\` their length (each shift runs to the next
    start, the last one to \`close\` when the fixture has it: roster.load), a whole number when whole. A person holding nothing counts, with 0.
    Rows: \`all\` everyone, most shifts first; \`most\` / \`fewest\` everyone at that end (ties kept); \`both\` the most rows
    then the fewest rows, each with \`end\` (when everyone has the same, both ends list everyone). Ties and \`all\` are
    ordered by shifts, then hours (more first; fewer first at the fewest end), then roster order. Nobody holding any
    shift in scope: no rows, whatever the rank. \`posts\` (ids) and \`slots\` ({day, shift}, roster order) say the scope
    the question named, each null when it named none, so the app can say it.
    ruled(workload-rank-by-shifts): the ends are by number of shifts; hours only order the rows."""
    posts = [p for p in state["posts"] if spec["posts"] is None or p in spec["posts"]]
    hours = set(spec["hours"])
    held: Dict[str, List[int]] = {p: [0, 0] for p in state["people"]}
    for (p, d, s), who in state["cells"].items():
        if who in held and p in posts and (d, s) in hours:
            start, end = roster["spans"][s]
            held[who][0] += 1
            held[who][1] += end - start
    order = {p: n for n, p in enumerate(state["people"])}
    rows = [{"person": p, "shifts": n, "hours": _hours(m)} for p, (n, m) in held.items()]
    rank = spec["rank"]
    slots = [{"day": d, "shift": s} for (d, s) in spec["hours"]] if spec.get("slots") is not None else None
    out = {"query": "workload", "on": on, "rank": rank, "posts": spec["posts"], "slots": slots, "rows": []}
    if not any(r["shifts"] for r in rows):
        return out
    most_first = sorted(rows, key=lambda r: (-r["shifts"], -held[r["person"]][1], order[r["person"]]))
    fewest_first = sorted(rows, key=lambda r: (r["shifts"], held[r["person"]][1], order[r["person"]]))
    top = [r for r in most_first if r["shifts"] == most_first[0]["shifts"]]
    bottom = [r for r in fewest_first if r["shifts"] == fewest_first[0]["shifts"]]
    if rank == "all":
        out["rows"] = most_first
    elif rank == "most":
        out["rows"] = top
    elif rank == "fewest":
        out["rows"] = bottom
    else:
        out["rows"] = [dict(r, end="most") for r in top] + [dict(r, end="fewest") for r in bottom]
    return out


def _hours(minutes: int):
    h = minutes / 60
    return int(h) if minutes % 60 == 0 else round(h, 2)


PAIRING_LIMIT = 5  # one more than the four listed choices: enough to know the answer is typed


def pairing_question(state: Dict, people: List[str], posts: List[str], hours: List[Hour], said: str):
    """The pairings that can actually be done: each person on a different post, no two people in
    one cell, nobody on a post they are unavailable for in the hours (section 8). One to four are
    listed; five or more give a typed answer; none is not a question but a "Not done" line or a
    refusal \`no_feasible_pairing\` (raised here as a refusal).

    The search binds people in order, skips a post the person cannot do, and drops a partial binding
    as soon as the people left cannot all still get a different doable post (a matching check), so
    an impossible case is found without walking the permutations. It stops at five.

    pairing-shape (ruled, reading kept): with fewer people than posts each person still gets a
    different post; with more people than posts nothing can be done. A form with no time checks no
    hours.
    """
    can = {p: [q for q in posts if all(not is_closed(state, p, q, h) for h in hours)] for p in people}
    found: List[List] = []

    def matchable(rest: List[str], taken: set) -> bool:
        owner: Dict[str, str] = {}

        def augment(p: str, seen: set) -> bool:
            for q in can[p]:
                if q in taken or q in seen:
                    continue
                seen.add(q)
                if q not in owner or augment(owner[q], seen):
                    owner[q] = p
                    return True
            return False

        return all(augment(p, set()) for p in rest)

    def search(i: int, chosen: List[str]) -> None:
        if len(found) >= PAIRING_LIMIT:
            return
        if i == len(people):
            found.append(list(chosen))
            return
        for q in can[people[i]]:
            if q in chosen:
                continue
            chosen.append(q)
            if matchable(people[i + 1:], set(chosen)):
                search(i + 1, chosen)
            chosen.pop()

    if people and posts and len(people) <= len(posts) and matchable(people, set()):
        search(0, [])
    if not found:
        raise refusal("no_feasible_pairing", said)
    options = [{"pair": [{"person": p, "post": q} for p, q in zip(people, combo)]} for combo in found]
    return question("pairing", options, said)
`,w=`"""Roster snapshot and time windows (label guide, sections 4 and 6; contract-v1.md sections 1, 2, 6).

A fixture is loaded into a plain dict (the "roster"). An hour is the pair (day, start): \`day\` is a
lower-case weekday name in a 7-day roster and None in a 24-hour roster; \`start\` is the shift's
start "HH:MM". A cell is (post, day, start).

The working state the planner edits is a separate dict (see \`initial_state\`).
"""
import datetime
import re
from typing import Any, Dict, List, Optional, Set, Tuple

WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
#: Version 1.1 adds \`day_after_tomorrow\` (section 4) and \`outside\` (section 2).
DAY_TOKENS = ["all", "today", "tomorrow", "tonight", "weekdays", "weekend", "day_after_tomorrow", "outside"]
#: Version 1.1, section 2: a time the roster period does not contain (handled by the planner).
OUTSIDE = "outside"
#: Version 1: the ends of a range of days ({"from", "to"}) and of a stretch ({"start": {"day"}, "end": {"day"}}).
# ruled(day-after-tomorrow-range): version 1.1 adds \`day_after_tomorrow\` as a \`days\` item only; it
# is not a range or stretch end (neither is \`outside\`, by section 2).
RANGE_FROM = WEEKDAYS + ["today", "tomorrow"]
RANGE_TO = RANGE_FROM + ["end"]
#: Version 1, section 6: an \`until\` that means the end of the day.
END_OF_DAY = ("00:00", "24:00")
#: Pilot ruling R5: the shift label that \`tonight\` looks for, in each roster language.
NIGHT_LABELS = ("night", "לילה")
#: Version 1.1, section 3: a part-of-day word (and its plural) -> (base word, the clock time whose
#: running shift it selects).
PART_OF_DAY = {
    "morning": ("morning", "09:00"), "mornings": ("morning", "09:00"),
    "noon": ("noon", "12:00"),
    "afternoon": ("afternoon", "16:00"), "afternoons": ("afternoon", "16:00"),
    "evening": ("evening", "20:00"), "evenings": ("evening", "20:00"),
    "night": ("night", "02:00"), "nights": ("night", "02:00"),
    "בוקר": ("בוקר", "09:00"), "בקרים": ("בוקר", "09:00"),
    "צהריים": ("צהריים", "16:00"),
    "אחר הצהריים": ("אחר הצהריים", "16:00"),
    "ערב": ("ערב", "20:00"), "ערבים": ("ערב", "20:00"),
    "לילה": ("לילה", "02:00"), "לילות": ("לילה", "02:00"),
}
#: Version 1.1, section 3: ordinals read as words when a shift word is looked up.
ORDINALS = {"1st": "first", "2nd": "second", "3rd": "third", "4th": "fourth"}
#: Version 1.6: the Hebrew position words, with and without the article, read as the English ones.
ORDINALS.update({prefix + he: en for he, en in (
    ("ראשונה", "first"), ("שנייה", "second"), ("שניה", "second"), ("שלישית", "third"),
    ("רביעית", "fourth"), ("אחרונה", "last")) for prefix in ("", "ה")})
#: Version 1.6: position words select a shift by its place in the roster's own order (when no label matches).
POSITIONS = {"first": 0, "second": 1, "third": 2, "fourth": 3, "last": -1}

Hour = Tuple[Optional[str], str]


class Outcome(Exception):
    """Raised to stop planning with a final response (a question or a refusal)."""

    def __init__(self, response: Dict[str, Any]):
        super().__init__(response.get("reason"))
        self.response = response


def refusal(reason: str, said: Optional[str] = None) -> Outcome:
    return Outcome({"kind": "refusal", "reason": reason, "said": said})


def question(reason: str, choices: Optional[List[dict]] = None, said: Optional[str] = None) -> Outcome:
    """A question. More than four listed choices become a typed (free text) answer (section 8)."""
    choices = choices or []
    if not choices or len(choices) > MAX_LISTED_CHOICES:
        return Outcome({"kind": "question", "reason": reason, "answer_mode": "free_text", "choices": [], "said": said})
    return Outcome({"kind": "question", "reason": reason, "answer_mode": "choices", "choices": choices, "said": said})


MAX_LISTED_CHOICES = 4


def minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


# ---------------------------------------------------------------- bare hours (a tolerance)

#: Tolerance added after the first scoring (contract-v1.1.md, last section): an hour written without
#: minutes ("15", "6", "06").
BARE_HOUR = re.compile(r"^[0-9]{1,2}$")


def bare_hour(text: Any, end_of_day: bool = False) -> Optional[str]:
    """The clock string an hour without minutes stands for: "15" -> "15:00", "6" -> "06:00" (0-23).
    "24" is "24:00" only where 24:00 is accepted (\`end_of_day\`: an \`until\`). Anything else: None.
    The one place this tolerance is read: \`validate\` (from / until) and \`clock_forms\` (the planner)."""
    if not isinstance(text, str) or not BARE_HOUR.match(text):
        return None
    hour = int(text)
    if hour <= 23:
        return "%02d:00" % hour
    return "24:00" if hour == 24 and end_of_day else None


def _bare_shift(roster: Dict[str, Any], text: Any) -> Any:
    """A \`shifts\` item or a stretch's \`at\` that is a bare hour, as its clock string, unless the roster
    has a shift labelled exactly that (a roster word wins, as over part-of-day words). 24:00 is not
    accepted in these places, so neither is "24"."""
    clock = bare_hour(text)
    return clock if clock and not _label_hits(roster, text) else text


def clock_forms(roster: Dict[str, Any], forms: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """The forms with every bare hour in a window read as its clock string (\`bare_hour\`): \`shifts\`
    items, \`from\`, \`until\` and a stretch's \`at\`. Windows are copied, references are not (they keep
    their identity for refs.py); every value that is not a bare hour is kept as it is, so a response
    that does not use the tolerance cannot change."""
    def window(w: Any) -> Any:
        if not isinstance(w, dict):
            return w
        out = dict(w)
        if is_stretch(w):
            for end in ("start", "end"):
                if isinstance(w.get(end), dict) and "at" in w[end]:
                    out[end] = dict(w[end], at=_bare_shift(roster, w[end]["at"]))
            return out
        shifts = w.get("shifts")
        if isinstance(shifts, list):
            out["shifts"] = [_bare_shift(roster, s) for s in shifts]
        elif isinstance(shifts, str):
            out["shifts"] = _bare_shift(roster, shifts)
        for field, end_of_day in (("from", False), ("until", True)):
            clock = bare_hour(w.get(field), end_of_day)
            if clock:
                out[field] = clock
        return out

    def form(f: Any) -> Any:
        if not isinstance(f, dict) or not any(isinstance(f.get(k), list) for k in ("when", "except")):
            return f
        out = dict(f)
        for k in ("when", "except"):
            if isinstance(f.get(k), list):
                out[k] = [window(w) for w in f[k]]
        return out

    return [form(f) for f in forms]


def _ahead(frm: str, to: str) -> int:
    """Minutes from \`frm\` forward to the next \`to\` on the clock (1 to 24 hours; the same time is a whole day)."""
    return (minutes(to) - minutes(frm)) % (24 * 60) or 24 * 60


def opening_start(starts: List[str], open_: Optional[str], close: Optional[str]) -> str:
    """Version 1.6, "The operating day": the effective opening start. \`open\` when it is one of the starts;
    otherwise, with \`close\`, the first start at or after \`close\` going round the clock; otherwise the
    earliest start. \`starts\` is in clock order."""
    if open_ in starts:
        return open_  # type: ignore[return-value]
    if close:
        return min(starts, key=lambda s: (minutes(s) - minutes(close)) % (24 * 60))
    return starts[0]


def operating_order(starts: List[str], open_: Optional[str], close: Optional[str]) -> List[str]:
    """The starts (clock order) rotated so the effective opening start comes first."""
    i = starts.index(opening_start(starts, open_, close))
    return starts[i:] + starts[:i]


def load(fixture: Dict[str, Any]) -> Dict[str, Any]:
    """The static view of a fixture: days of the period, shifts with their spans, today/tomorrow.

    Spans: a shift runs to the next start, the last one to the first start of the next day, unless the optional
    \`close\` (the end of the operating day, HH:MM) comes first. A \`close\` equal to the effective opening start
    never comes first (the day never closes); a valid fixture's \`close\` falls after its last shift of the
    operating day (validate_fixture), so it only cuts that shift.

    Version 1.6: \`order\` is the operating order (operating_order) that position words index."""
    mode = fixture["mode"]
    shifts = fixture["shifts"]
    starts = [s["start"] for s in shifts]
    spans = {}
    close = fixture.get("close")
    order = operating_order(starts, fixture.get("open"), close)
    for i, s in enumerate(starts):
        nxt = starts[(i + 1) % len(starts)]
        # each shift runs to the next start (the last one to the first start of the next day) ...
        length = _ahead(s, nxt)
        # ... or to the closing time when the day closes first (a 08:00-18:00 roster's last shift ends at 18:00)
        if close:
            length = min(length, _ahead(s, close))
        spans[s] = (minutes(s), minutes(s) + length)
    if mode == "7d":
        start = datetime.date.fromisoformat(fixture["start_date"])
        dates = [start + datetime.timedelta(days=i) for i in range(7)]
        days: List[Optional[str]] = [WEEKDAYS[(d.weekday() + 1) % 7] for d in dates]
        today_day = tomorrow_day = after_day = None
        if fixture.get("today"):
            t = datetime.date.fromisoformat(fixture["today"])
            off = (t - start).days
            today_day = days[off] if 0 <= off <= 6 else None
            tomorrow_day = days[off + 1] if 0 <= off + 1 <= 6 else None
            after_day = days[off + 2] if 0 <= off + 2 <= 6 else None
    else:
        days = [None]
        today_day = tomorrow_day = after_day = None
    return {
        "mode": mode,
        "days": days,
        "starts": starts,
        "order": order,
        "labels": {s["start"]: (s.get("label") or None) for s in shifts},
        "spans": spans,
        "hours": [(d, s) for d in days for s in starts],
        "today": today_day,
        "tomorrow": tomorrow_day,
        "day_after_tomorrow": after_day,
        "weekend": [d.lower() for d in fixture.get("weekend", [])],
        "weekdays": [d.lower() for d in fixture.get("weekdays", [])],
        "people": [(p["id"], p["name"]) for p in fixture["people"]],
        "posts": [(p["id"], p["name"]) for p in fixture["posts"]],
    }


def initial_state(fixture: Dict[str, Any], roster: Dict[str, Any]) -> Dict[str, Any]:
    """The editable roster: people and posts (ordered dicts id -> name), cells, closed cells."""
    cells = {}
    for a in fixture.get("assignments", []):
        cells[(a["post"], _day(a.get("day"), roster), a["shift"])] = a["person"]
    closed = set()
    for u in fixture.get("unavailable", []):
        closed.add((u["person"], u["post"], _day(u.get("day"), roster), u["shift"]))
    return {
        "people": dict(roster["people"]),
        "posts": dict(roster["posts"]),
        "cells": cells,
        "closed": closed,
    }


def _day(day: Optional[str], roster: Dict[str, Any]) -> Optional[str]:
    return None if roster["mode"] == "24h" else day.lower()


def copy_state(state: Dict[str, Any]) -> Dict[str, Any]:
    return {"people": dict(state["people"]), "posts": dict(state["posts"]), "cells": dict(state["cells"]), "closed": set(state["closed"])}


# ---------------------------------------------------------------- windows


def day_set(roster: Dict[str, Any], days: Any) -> Set[Optional[str]]:
    """The days a window's \`days\` field names. Raises a question or refusal for days it cannot place."""
    items = [days] if isinstance(days, str) else list(days)
    out: Set[Optional[str]] = set()
    for raw in items:
        if isinstance(raw, dict):
            out |= set(range_days(roster, raw))
            continue
        d = raw.lower()
        if d == "tonight":
            continue  # placed with its shift by \`tonight_hour\` (R5)
        if d == "all":
            out |= set(roster["days"])
        elif roster["mode"] == "24h":
            # a 24-hour roster has no weekdays: today is accepted, any other day is refused (section 4).
            # ruled(today-24h): \`today\` is accepted whatever the fixture's \`today\` date is, as
            # in stage 1; \`all\` days is the one day.
            if d != "today":
                raise refusal("no_days", raw)
            out.add(None)
        elif d in WEEKDAYS:
            out.add(d)
        elif d in ("today", "tomorrow", "day_after_tomorrow"):
            # version 1.1, section 4: \`day_after_tomorrow\` is \`tomorrow\` one day later, with the same
            # question past the end of the period (and \`no_days\` on a 24-hour roster, above)
            day = roster[d]
            if day is None:
                raise question("day_outside_period", said=raw)
            out.add(day)
        elif d == OUTSIDE:
            # version 1.1, section 2: the planner drops such windows before they are read
            # (planner._drop_outside); reached only if a caller did not, so refused as outside
            raise refusal("outside_period", raw)
        elif d == "weekdays":
            out |= set(roster["weekdays"])
        elif d == "weekend":
            out |= set(roster["weekend"])
        else:
            raise refusal("invalid_forms", raw)
    return out


def day_index(roster: Dict[str, Any], raw: str) -> int:
    """Version 1: the position in the period of one end of a range or stretch: a weekday, \`today\`,
    \`tomorrow\` or \`end\` (the last day). A 24-hour roster has one day: \`today\` and \`end\` are it, any
    other day is refused \`no_days\` (as in version 0). \`today\` / \`tomorrow\` outside the period ask
    \`day_outside_period\`."""
    d = raw.lower()
    if roster["mode"] == "24h":
        if d not in ("today", "end"):
            raise refusal("no_days", raw)
        return 0
    if d == "end":
        return len(roster["days"]) - 1
    if d in ("today", "tomorrow"):
        if roster[d] is None:
            raise question("day_outside_period", said=raw)
        d = roster[d]
    if d not in roster["days"]:
        raise refusal("invalid_forms", raw)
    return roster["days"].index(d)


def range_days(roster: Dict[str, Any], rng: Dict[str, str]) -> List[Optional[str]]:
    """Version 1, section 1: a range of days, both ends included; never a question by itself.

    - both ends weekday names (a \`to\` of today / tomorrow is read as its weekday name): the names
      going forward through the week from \`from\` to \`to\`, each the day of that name in the period,
      as if listed ("friday to monday" on a Sunday-start period is Fri, Sat, Sun, Mon);
    - \`from\` today / tomorrow: forward from that day to \`to\`, never back to earlier days of the
      period, stopping at the period's last day if \`to\` is not reached;
    - \`to\` end: to the period's last day."""
    lo, hi = day_index(roster, rng["from"]), day_index(roster, rng["to"])
    days = roster["days"]
    if roster["mode"] == "24h":
        return days[:1]
    if rng["to"].lower() == "end":
        return days[lo:]
    target = days[hi]
    if rng["from"].lower() in WEEKDAYS:
        start = WEEKDAYS.index(days[lo])
        names = []
        for k in range(7):
            names.append(WEEKDAYS[(start + k) % 7])
            if names[-1] == target:
                break
        return [d for d in days if d in names]
    out = []
    for d in days[lo:]:
        out.append(d)
        if d == target:
            break
    return out


def tonight_hour(roster: Dict[str, Any]) -> Hour:
    """Pilot ruling R5: \`tonight\` is the roster's one night-labelled shift, as the upcoming night.

    - no shift labelled night (NIGHT_LABELS), or more than one: \`which_day_and_shift\`;
    - a night starting at 12:00 or later: that shift on today's date;
    - a night starting 00:00-04:59: on a 7-day roster, that shift on tomorrow's date (past the end
      of the period: \`day_outside_period\`); on a 24-hour roster, \`which_day_and_shift\`;
    - a night starting 05:00-11:59: \`which_day_and_shift\`.
    Another shift is never substituted. (\`today\` with the night label keeps its plain meaning.)"""
    nights = [s for s in roster["starts"] if (roster["labels"].get(s) or "").strip().lower() in NIGHT_LABELS]
    if len(nights) != 1:
        raise question("which_day_and_shift", said="tonight")
    start = nights[0]
    m = minutes(start)
    if m >= 12 * 60:
        which = "today"
    elif m < 5 * 60 and roster["mode"] == "7d":
        which = "tomorrow"
    elif m < 5 * 60:
        # 24-hour roster: one operating day cannot tell which night. The night slot is offered as
        # the one choice, so choosing it settles the question in one reply.
        if _slot_answer(roster) == (None, start):
            return (None, start)
        raise question("which_day_and_shift", [{"slot": {"day": None, "shift": start}}], said="tonight")
    else:
        raise question("which_day_and_shift", said="tonight")
    if roster["mode"] == "24h":
        return (None, start)
    if roster[which] is None:
        raise question("day_outside_period", said="tonight")
    return (roster[which], start)


def _slot_answer(roster: Dict[str, Any]) -> Optional[Hour]:
    """A prior answer to the \`tonight\` question choosing a slot: {"slot": {"day", "shift"}} or
    {"type": "slot", "day", "shift"} (README section 3, answers)."""
    for a in roster.get("answers", []):
        if a.get("reason") != "which_day_and_shift" or str(a.get("said", "")).strip().lower() != "tonight":
            continue
        c = a.get("choice", {})
        slot = c.get("slot") if isinstance(c.get("slot"), dict) else (c if c.get("type") == "slot" else None)
        if slot is not None:
            return (slot.get("day"), slot.get("shift"))
    return None


def _shift_word(text: str) -> str:
    """A shift word as compared with the roster's labels; version 1.1 reads \`1st\`..\`4th\` as
    \`first\`..\`fourth\`."""
    word = text.strip().lower()
    return ORDINALS.get(word, word)


def _label_hits(roster: Dict[str, Any], word: str) -> Set[str]:
    word = _shift_word(word)
    return {s for s, label in roster["labels"].items() if label and _shift_word(label) == word}


def running_at(roster: Dict[str, Any], clock: str) -> Optional[str]:
    """Version 1.1, section 3, corrected by version 1.6: the one shift whose span (roster.load, wrapped
    spans too) contains a clock time, or None when no shift is running then (after \`close\`). Without
    \`close\` a shift runs up to the next start and the last one wraps past midnight, so a shift is always
    running (a roster with one shift: that shift)."""
    t = minutes(clock)
    for s in roster["starts"]:
        lo, hi = roster["spans"][s]
        if (t - lo) % (24 * 60) < hi - lo:
            return s
    return None


def shift_set(roster: Dict[str, Any], shifts: Any, part_of_day: bool = True) -> Set[str]:
    """The shift starts a window's \`shifts\` field names: shift words, start times or \`all\`.

    Version 1.1, section 3: a word that is neither a roster word nor a start time and is a
    part-of-day word (PART_OF_DAY, plurals too) selects the one shift running at the table's time,
    on the window's own days (also for a stretch's \`at\`).

    Version 1.6: a position word (POSITIONS, \`1st\`..\`4th\` too) that is no roster word selects the shift
    at that place in the roster's operating order (\`order\`, roster.load), not clock order; a place the roster
    lacks is \`no_such_shift\`. A part-of-day word with no shift running at its time (after \`close\`) is
    \`no_such_shift\` too."""
    items = [shifts] if isinstance(shifts, str) else list(shifts)
    out: Set[str] = set()
    for raw in items:
        word = raw.strip().lower()
        if word == "all":
            out |= set(roster["starts"])
            continue
        if word in roster["spans"]:
            out.add(word)
            continue
        hits = _label_hits(roster, word)
        position = POSITIONS.get(_shift_word(word))
        if not hits and position is not None:
            try:
                hits = {roster["order"][position]}
            except IndexError:
                hits = set()
        if not hits and part_of_day and word in PART_OF_DAY:
            base, clock = PART_OF_DAY[word]
            # ruled(part-of-day-plural-label): a plural ("nights") is first looked up as its base
            # word among the roster's words, so a roster word still wins over the table
            running = running_at(roster, clock)
            hits = _label_hits(roster, base) or ({running} if running else set())
        if not hits:
            # ruled(no-such-shift): the guide does not say what a shift word or start time that
            # the roster does not have produces. Conservative: a refusal, as stage 1 does.
            raise refusal("no_such_shift", raw)
        out |= hits
    return out


def overlaps(roster: Dict[str, Any], start: str, frm: Optional[str], until: Optional[str]) -> bool:
    """Section 4: a shift from s to e overlaps the part of the day [from, until) when s < until and e > from.

    \`from\` missing is 00:00; \`until\` missing is the end of the day (24:00). Clock times are read
    on the day's own clock: "until 03:00" never reaches into the next calendar day.
    """
    s, e = roster["spans"][start]
    lo = minutes(frm) if frm else 0
    hi = _until_minutes(until)
    return s < hi and e > lo


def _until_minutes(until: Optional[str]) -> int:
    """\`until\` missing is the end of the day; so is \`00:00\` or \`24:00\` (version 1, section 6)."""
    return 24 * 60 if not until or until in END_OF_DAY else minutes(until)


def window_hours(roster: Dict[str, Any], window: Dict[str, Any]) -> List[Hour]:
    """The hours one window selects, in roster order. A window whose clock times leave no shift asks."""
    if is_stretch(window):
        return stretch_hours(roster, window)
    raw_days = window.get("days", "all")
    items = [raw_days] if isinstance(raw_days, str) else list(raw_days)
    extra = [tonight_hour(roster)] if any(isinstance(d, str) and d.lower() == "tonight" for d in items) else []
    days = day_set(roster, raw_days)
    shifts = shift_set(roster, window.get("shifts", "all"))
    frm, until = window.get("from"), window.get("until")
    if frm and until and minutes(frm) > _until_minutes(until):
        # Section 4 (overnight-range, ruled): a clock range that crosses midnight cannot be one window;
        # a range that fits no shift word is \`clarify\` (\`time_unplaceable\`). CONTRACT-GAP(overnight-
        # side): that reason is "raised only by the parser" (section 8), but such a window can still
        # reach the planner; the planner asks the same question rather than guess.
        raise question("time_unplaceable", said=_window_text(window))
    base = [(d, s) for (d, s) in roster["hours"] if (d in days or (d, s) in extra) and s in shifts]
    picked = [(d, s) for (d, s) in base if overlaps(roster, s, frm, until)]
    if not picked:
        raise question("no_shift_matches", said=_window_text(window))
    return picked


def is_stretch(window: Dict[str, Any]) -> bool:
    """Version 1, section 2: a window is either the version 0 shape or one stretch (start, end)."""
    return "start" in window or "end" in window


def stretch_hours(roster: Dict[str, Any], window: Dict[str, Any]) -> List[Hour]:
    """Version 1, section 2: one continuous stretch across days, as hours of the roster (a shift
    belongs to the day it starts on). On the start day: with a clock time T every shift that ends
    after T, with a shift word that shift and every later one, with no time every shift. Every day
    strictly between: every shift. On the end day: with a clock time T every shift that starts before
    T, with a shift word every shift up to and including it, with no time every shift. The same day:
    the shifts that satisfy both. An end day before the start day: the stretch stops at the period's
    last shift. The same day with the end not after the start asks \`time_unplaceable\`; a stretch
    that selects nothing asks \`no_shift_matches\`."""
    start, end = window["start"], window["end"]
    lo, hi = day_index(roster, start["day"]), day_index(roster, end["day"])
    start_at, end_at = _point_word(roster, start.get("at")), _point_word(roster, end.get("at"))
    if hi < lo:
        # the end day before the start day: the stretch runs forward and stops at the period's last shift
        hi, end_at = len(roster["days"]) - 1, None
    first, last = _start_test(roster, start_at), _end_test(roster, end_at)
    if hi == lo and _end_point(roster, end_at) <= _start_point(roster, start_at):
        raise question("time_unplaceable", said=_window_text(window))
    picked = []
    for (d, s) in roster["hours"]:
        i = roster["days"].index(d)
        if lo <= i <= hi and (i > lo or first(s)) and (i < hi or last(s)):
            picked.append((d, s))
    if not picked:
        raise question("no_shift_matches", said=_window_text(window))
    return picked


#: Version 1.1, section 3: words that are a point in time at a stretch end: the clock time 12:00.
POINT_WORDS = {"noon": "12:00", "midday": "12:00"}


def _point_word(roster: Dict[str, Any], at: Optional[str]) -> Optional[str]:
    """\`noon\` / \`midday\` as a stretch's \`at\` is the clock time 12:00 (as in version 1), unless the
    roster has a shift with that word."""
    if isinstance(at, str) and at.strip().lower() in POINT_WORDS and not _label_hits(roster, at):
        return POINT_WORDS[at.strip().lower()]
    return at


def _at_shift(roster: Dict[str, Any], at: str, last: bool) -> str:
    """The shift a shift word names (the first of several with the label, or the last when \`last\`)."""
    # version 1.1, section 3: a stretch's \`at\` takes a part-of-day word on the same terms as \`shifts\`
    hits = sorted(shift_set(roster, [at]), key=minutes)
    return hits[-1] if last else hits[0]


def _is_clock(at: Optional[str]) -> bool:
    return bool(at) and len(at) == 5 and at[2] == ":" and at.replace(":", "").isdigit()


def _start_test(roster: Dict[str, Any], at: Optional[str]):
    if not at:
        return lambda s: True
    if _is_clock(at):
        t = minutes(at)
        return lambda s: roster["spans"][s][1] > t
    first = minutes(_at_shift(roster, at, last=False))
    return lambda s: minutes(s) >= first


def _end_test(roster: Dict[str, Any], at: Optional[str]):
    if not at:
        return lambda s: True
    if _is_clock(at):
        t = minutes(at)
        return lambda s: minutes(s) < t
    last = minutes(_at_shift(roster, at, last=True))
    return lambda s: minutes(s) <= last


def _start_point(roster: Dict[str, Any], at: Optional[str]) -> int:
    """Where a stretch starts on its day, in minutes (a shift word: the shift's start)."""
    if not at:
        return 0
    return minutes(at) if _is_clock(at) else minutes(_at_shift(roster, at, last=False))


def _end_point(roster: Dict[str, Any], at: Optional[str]) -> int:
    """Where a stretch ends on its day, in minutes (a shift word: the shift's end; none: past the
    day's last shift)."""
    if not at:
        return 48 * 60
    return minutes(at) if _is_clock(at) else roster["spans"][_at_shift(roster, at, last=True)][1]


def full_days(roster: Dict[str, Any], window: Dict[str, Any]) -> Set[Optional[str]]:
    """The days a window removes in full (version 1, section 3, for \`only_work\`): a version 0 window
    with \`shifts: "all"\` and no times names whole days; a stretch covers a day in full when it
    selects every shift of that day."""
    if is_stretch(window):
        hours = set(stretch_hours(roster, window))
        return {d for d in roster["days"] if all((d, s) in hours for s in roster["starts"])}
    if is_whole_days(window):
        return day_set(roster, window.get("days", "all"))
    return set()


def is_whole_days(window: Dict[str, Any]) -> bool:
    """A version 0 window with \`shifts: "all"\` and no \`from\` or \`until\`."""
    if is_stretch(window) or window.get("from") or window.get("until"):
        return False
    shifts = window.get("shifts", "all")
    items = [shifts] if isinstance(shifts, str) else list(shifts)
    return any(s.strip().lower() == "all" for s in items)


def _window_text(window: Dict[str, Any]) -> str:
    if is_stretch(window):
        ends = [window.get(k) or {} for k in ("start", "end")]
        return " to ".join(" ".join(str(x) for x in (e.get("day"), e.get("at")) if x) for e in ends)
    parts = [str(window.get("days")), str(window.get("shifts"))]
    if window.get("from"):
        parts.append("from " + window["from"])
    if window.get("until"):
        parts.append("until " + window["until"])
    return " ".join(parts)


def union_hours(roster: Dict[str, Any], windows: List[Dict[str, Any]]) -> List[Hour]:
    chosen: Set[Hour] = set()
    for w in windows:
        chosen |= set(window_hours(roster, w))
    return [h for h in roster["hours"] if h in chosen]


def scope(roster: Dict[str, Any], when: List[dict], excepts: List[dict]) -> Tuple[List[Hour], List[Hour]]:
    """(hours, skipped): the base (\`when\`, or the whole period when \`when\` is empty) minus the
    exceptions, and the hours of the base an exception removed. Callers decide beforehand what an
    empty \`when\` means for their form. A stated base that the exceptions empty refuses with
    \`nothing_to_do\` (section 4: never falls back to the whole period)."""
    base = union_hours(roster, when) if when else list(roster["hours"])
    # ruled(empty-exception): an exception whose clock times select no shift ("except wednesday
    # before 05:00") raises \`no_shift_matches\` like a stated window, rather than being ignored.
    removed = set(union_hours(roster, excepts)) if excepts else set()
    hours = [h for h in base if h not in removed]
    skipped = [h for h in base if h in removed]
    if base and not hours:
        raise refusal("nothing_to_do")
    return hours, skipped
`,y=`"""Stdlib validators for the three formats (README.md; schema/*.json are the same rules as documentation).

Forms are contract version 1.2 (contract-v1.md, contract-v1.1.md and contract-v1.2.md); every version 0,
1 or 1.1 document is a valid version 1.2 one. Version 1.1 adds \`when\` / \`except\` on \`cant_do\` / \`only_do\` and
the \`days\` items \`outside\` and \`day_after_tomorrow\` (neither is a range or stretch end). Version 1.2 adds
the roster settings \`set_hours\`, \`set_shifts\`, \`fill_roster\`, \`clear_roster\` (\`_check_setting\`) and the
\`not_supported\` reason \`scoped_setting\`. Version 1.5 (contract-v1.5.md) adds the form \`rename\` (a person or a post: the
planner looks the name up) and the query kind \`workload\` with its \`rank\` (\`_check_query\`).

Each validator returns a list of error strings; an empty list means valid.
"""
import copy
import datetime
import re
from typing import Any, Dict, List, Optional

from roster import DAY_TOKENS, RANGE_FROM, RANGE_TO, WEEKDAYS, bare_hour, minutes

HHMM = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")
UNTIL = re.compile(r"^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$")  # version 1, section 6: also 24:00
PARSER_CLARIFY = {
    "person_or_post": ["person", "post"],
    "remove_scope": ["from_roster", "from_shifts"],
    "pairing": [],
    "no_referent": [],
    "contradiction": [],
    "time_unplaceable": [],
    "which_action": [],
}
# version 1.2: \`which_end\` (choices \`start\`, \`end\`) for a set_hours with longer / shorter
PLANNER_QUESTIONS = ["which_person", "which_post", "offer_add", "create_or_reuse", "which_day_and_shift", "no_shift_matches", "day_outside_period", "which_end"]
WHICH_END = ["start", "end"]
# Pilot ruling R7: two people for one post and shift is one \`assign\` with two people; the parser no
# longer emits not_supported(two_in_one_shift). The key stays as the planner's own outcome.
NOT_SUPPORTED = ["custom_shift", "scoped_post_rule", "outside_period", "move", "condition", "other", "scoped_setting"]
PLANNER_REFUSALS = ["not_on_roster", "already_on_roster", "nothing_to_do", "no_days", "no_such_shift", "no_feasible_pairing", "two_in_one_shift", "invalid_forms"]
NOT_DONE_REASONS = NOT_SUPPORTED + [r for r in PLANNER_REFUSALS if r != "invalid_forms"]
NOT_DONE_ACTIONS = ["assign", "unassign", "swap", "replace", "add_person", "ensure_person", "remove_person", "add_post", "remove_post", "rename", "cant_work", "only_work", "cant_do", "only_do", "lift_rule", "query", "not_supported"]
WAITING = ["kept", "replaced", "dropped", "still_waiting"]
REFUSALS = NOT_SUPPORTED + PLANNER_REFUSALS
QUERY_KINDS = ["who_is_on", "shifts_of", "who_is_free", "workload"]
# version 1.5: \`rank\` of a \`workload\` query (required there, never on another kind)
WORKLOAD_RANKS = ["most", "fewest", "both", "all"]
NOTE_KEYS = ["read_as", "replaces", "also_on", "still_unavailable", "similar_exists", "skipped", "still_holds", "ambiguous_rule"]
# version 1.2: one pass-through change per setting form (the goal as written, in canonical form)
SETTING_FORMS = ["set_hours", "set_shifts", "fill_roster", "clear_roster"]
# version 1.5: rename_person / rename_post {person|post, name}
CHANGE_OPS = ["add_person", "remove_person", "rename_person", "add_post", "remove_post", "rename_post", "set_cell", "set_availability"] + SETTING_FORMS
# version 1.2 key order (contract-v1.2.md, "Schema and canonical form")
SET_HOURS_KEYS = ["start", "end", "longer", "shorter"]
SHIFT_NUMBERS = ["count", "length", "max_length", "min_length", "min_break", "max_shifts_each", "max_hours_each"]
SET_SHIFTS_KEYS = SHIFT_NUMBERS + ["goal", "by", "feel", "max"]
SHIFT_COUNTS = ("count", "max_shifts_each")   # whole numbers; the other numbers are amounts HH:MM
GOALS = ["more", "fewer"]
FEELS = ["easier", "harder", "looser", "tighter"]

# form -> (required fields, optional fields)
FORM_FIELDS = {
    "assign": (["who", "where"], ["when", "except"]),
    "unassign": (["who"], ["where", "when", "except"]),
    "swap": (["who"], ["where", "when"]),
    "replace": (["who", "with"], ["where", "when", "except"]),
    "add_person": (["name", "store_as"], []),
    "ensure_person": (["name", "store_as"], []),
    "remove_person": (["name"], []),
    "add_post": (["name", "store_as"], []),
    "remove_post": (["name"], []),
    # version 1.5: a person or a post, whichever the name is on the roster
    "rename": (["name", "store_as"], []),
    "cant_work": (["who"], ["when", "except"]),
    "only_work": (["who"], ["when", "except"]),
    # version 1.1, section 1: a post rule may carry \`when\` / \`except\` (the planner refuses a limit)
    "cant_do": (["who", "where"], ["when", "except"]),
    "only_do": (["who", "where"], ["when", "except"]),
    "lift_rule": (["who"], ["where", "when"]),
    "query": (["kind"], ["rank", "who", "where", "when"]),
    "clarify": (["said", "why"], ["choices", "who", "where", "when", "except"]),
    "not_supported": (["said", "why"], []),
    # version 1.2 (contract-v1.2.md): which keys must be present is checked in _check_setting
    "set_hours": ([], SET_HOURS_KEYS),
    "set_shifts": ([], SET_SHIFTS_KEYS),
    "fill_roster": ([], []),
    "clear_roster": ([], []),
}


def _is_str(x: Any) -> bool:
    return isinstance(x, str) and x.strip() != ""


def _keys(obj: Dict, allowed: List[str], where: str, errs: List[str]) -> None:
    for k in obj:
        if k not in allowed:
            errs.append(f"{where}: unknown field '{k}'")


# ----------------------------------------------------------------- forms


def validate_forms(doc: Any, waiting_card: Optional[bool] = None) -> List[str]:
    """\`waiting_card\`: whether the fixture has a waiting card (None: not checked). With one,
    \`about_card\` (\`edit\` | \`new\`) is required unless every form is a \`query\`; without one it must be
    absent (sections 1 and 9)."""
    errs: List[str] = []
    if not isinstance(doc, dict) or not isinstance(doc.get("forms"), list):
        return ["top level must be {\\"forms\\": [...]}"]
    _keys(doc, ["forms", "about_card"], "top", errs)
    if "about_card" in doc and doc["about_card"] not in ("edit", "new"):
        errs.append("about_card: 'edit' or 'new'")
    if waiting_card is False and "about_card" in doc:
        errs.append("about_card: only when a card is waiting")
    pure_query = bool(doc["forms"]) and all(isinstance(f, dict) and f.get("form") == "query" for f in doc["forms"])
    if waiting_card and "about_card" not in doc and not pure_query:
        errs.append("about_card: required while a card is waiting (unless the sentence is only a query)")
    ids: Dict[str, str] = {}
    for n, form in enumerate(link_same_as_by_name(doc["forms"])):
        where = f"forms[{n}]"
        if not isinstance(form, dict) or form.get("form") not in FORM_FIELDS:
            errs.append(f"{where}: unknown form {form.get('form') if isinstance(form, dict) else form!r}")
            continue
        req, opt = FORM_FIELDS[form["form"]]
        _keys(form, ["form"] + req + opt, where, errs)
        for f in req:
            if f not in form:
                errs.append(f"{where}: missing '{f}'")
        _check_form(form, where, errs, ids)
    return errs


#: The \`id\` given to an earlier reference that a \`same_as\` reached by its name (never a parser id).
NAME_LINK = "\\x00name-link:"


def is_name_link(local_id: Any) -> bool:
    return isinstance(local_id, str) and local_id.startswith(NAME_LINK)


def _refs_in_order(forms: List[Any]):
    """(kind, reference, its names) for every reference, in the order \`same_as\` may point back:
    form by form, fields \`name\`, \`who\`, \`with\`, \`where\` (a group's \`except\` people in place)."""
    for form in forms:
        if not isinstance(form, dict):
            continue
        for field in ("name", "who", "with", "where"):
            value = form.get(field)
            if field == "name":
                items = [value]
                # version 1.5: the name of a \`rename\` may be a person or a post (ANY_KIND)
                kind = "post" if form.get("form") in ("add_post", "remove_post") else ANY_KIND if form.get("form") == "rename" else "person"
            else:
                items = value if isinstance(value, list) else []
                kind = "post" if field == "where" else "person"
            for ref in items:
                if not isinstance(ref, dict):
                    continue
                if "group" in ref:
                    for r in ref.get("except") if isinstance(ref.get("except"), list) else []:
                        if isinstance(r, dict):
                            yield "person", r, [r.get("said")]
                    continue
                names = [ref.get("said")]
                if field == "name" and form.get("form") in ("add_person", "add_post", "rename"):
                    names.append(form.get("store_as"))
                yield kind, ref, names


#: Version 1.5: the kind of the \`name\` of a \`rename\` (a person or a post) for a link by name.
ANY_KIND = "any"


def _same_kind(a: str, b: str) -> bool:
    return a == b or ANY_KIND in (a, b)


def _fold(text: Any) -> Optional[str]:
    return text.strip().casefold() if isinstance(text, str) else None


def link_same_as_by_name(forms: Any) -> Any:
    """Tolerance added after the first scoring (contract-v1.1.md, last section). A \`same_as\` that
    matches no \`id\` declared before it, but whose value equals (trimmed, case-folded) the \`said\` (or,
    for \`add_person\` / \`add_post\`, the \`store_as\`) of exactly one earlier reference of the same kind
    (person / post), is a link to that reference: the reference is given an \`id\` (NAME_LINK + n) if
    it has none, and the \`same_as\` points at it, so it behaves exactly as an \`id\` link. Zero or two
    or more matches: left as it is. Forms that need no link are returned as they are (the same objects)."""
    if not isinstance(forms, list):
        return forms
    out = copy.deepcopy(forms)
    declared: set = set()
    earlier: List = []
    links, changed = 0, False
    for kind, ref, names in _refs_in_order(out):
        value = ref.get("same_as")
        if isinstance(value, str) and "id" not in ref and value not in declared:
            key = _fold(value)
            hits = [r for (k, r, ns) in earlier if _same_kind(k, kind) and key in {_fold(n) for n in ns if isinstance(n, str)}]
            if key and len(hits) == 1:
                target = hits[0]
                if "id" not in target:
                    target["id"] = NAME_LINK + str(links)
                    links += 1
                    declared.add(target["id"])
                ref["same_as"] = target["id"]
                changed = True
        if isinstance(ref.get("id"), str):
            declared.add(ref["id"])
        earlier.append((kind, ref, names))
    return out if changed else forms


def _check_form(form: Dict, where: str, errs: List[str], ids: Dict[str, str]) -> None:
    kind = form["form"]
    # references are checked in field order so that \`same_as\` only points backwards
    for field in ("name", "who", "with", "where"):
        if field not in form:
            continue
        if field == "name":
            _check_ref(form["name"], f"{where}.name", errs, ids, allow_group=False)
            continue
        refs = form[field]
        if not isinstance(refs, list):
            errs.append(f"{where}.{field}: must be a list")
            continue
        for i, r in enumerate(refs):
            _check_ref(r, f"{where}.{field}[{i}]", errs, ids, allow_group=(field == "who" and kind not in ("swap", "replace")))
    if kind == "swap" and isinstance(form.get("who"), list) and len(form["who"]) != 2:
        errs.append(f"{where}.who: swap takes exactly two people")
    if kind == "replace":
        for f in ("who", "with"):
            if isinstance(form.get(f), list) and len(form[f]) != 1:
                errs.append(f"{where}.{f}: replace takes exactly one person")
    if kind in ("assign", "cant_do", "only_do") and isinstance(form.get("where"), list) and not form["where"]:
        errs.append(f"{where}.where: must name at least one post")
    if kind in ("assign", "unassign", "cant_work", "only_work", "cant_do", "only_do", "lift_rule") and isinstance(form.get("who"), list) and not form["who"]:
        errs.append(f"{where}.who: must name at least one person")
    for field in ("when", "except"):
        if field in form:
            if not isinstance(form[field], list):
                errs.append(f"{where}.{field}: must be a list of windows")
                continue
            for i, w in enumerate(form[field]):
                _check_window(w, f"{where}.{field}[{i}]", errs)
    if "store_as" in form and not _is_str(form["store_as"]):
        errs.append(f"{where}.store_as: must be a non-empty string")
    if kind == "query":
        _check_query(form, where, errs)
    if kind == "clarify":
        if form.get("why") not in PARSER_CLARIFY:
            errs.append(f"{where}.why: one of {sorted(PARSER_CLARIFY)}")
        if not isinstance(form.get("said"), str):
            errs.append(f"{where}.said: must be a string")
        ch = form.get("choices", [])
        if not isinstance(ch, list) or any(not isinstance(c, str) for c in ch):
            errs.append(f"{where}.choices: a list of fixed keys")
        if form.get("why") == "pairing":
            for f in ("who", "where"):
                if not form.get(f):
                    errs.append(f"{where}.{f}: a pairing clarify carries who / where / when / except (section 8)")
        elif any(f in form for f in ("who", "where", "when", "except")):
            errs.append(f"{where}: who / where / when / except only on a pairing clarify")
    if kind == "not_supported":
        if form.get("why") not in NOT_SUPPORTED:
            errs.append(f"{where}.why: one of {NOT_SUPPORTED}")
        if not isinstance(form.get("said"), str):
            errs.append(f"{where}.said: must be a string")
    if kind in SETTING_FORMS:
        _check_setting(form, where, errs)


def _check_query(form: Dict, where: str, errs: List[str]) -> None:
    """The kind; version 1.5: \`workload\` takes \`rank\` (required) and optional \`when\` / \`where\`, never \`who\` (a named
    person is \`shifts_of\`); every other kind never takes \`rank\`."""
    if form.get("kind") not in QUERY_KINDS:
        errs.append(f"{where}.kind: one of {QUERY_KINDS}")
    if form.get("kind") == "workload":
        if form.get("rank") not in WORKLOAD_RANKS:
            errs.append(f"{where}.rank: one of {WORKLOAD_RANKS} (required with kind workload)")
        if "who" in form:
            errs.append(f"{where}.who: not with kind workload (a named person is shifts_of)")
    elif "rank" in form:
        errs.append(f"{where}.rank: only with kind workload")


# ----------------------------------------------------------------- version 1.2 settings


def _amount(v: Any) -> bool:
    """An amount of time HH:MM, more than zero."""
    return isinstance(v, str) and bool(HHMM.match(v)) and v != "00:00"


def _whole(v: Any) -> bool:
    """A whole number of 1 or more (not a boolean)."""
    return isinstance(v, int) and not isinstance(v, bool) and v >= 1


BARE = re.compile(r"^(0[1-9]|1[0-2]):[0-5][0-9]$")  # version 1.2: a 12-hour time, hour 01 to 12


def _hours_end(v: Any) -> bool:
    """\`start\` / \`end\` of set_hours (exactly one key in the object shapes): a clock time HH:MM; {"bare": HH:MM}, a
    12-hour time whose half of the day was not said (passed through unresolved); or {"earlier"|"later": amount}."""
    if isinstance(v, str):
        return bool(HHMM.match(v))
    if not (isinstance(v, dict) and len(v) == 1):
        return False
    key, value = next(iter(v.items()))
    if key == "bare":
        return isinstance(value, str) and bool(BARE.match(value))
    return key in ("earlier", "later") and _amount(value)


def _check_setting(form: Dict, where: str, errs: List[str]) -> None:
    """Contract version 1.2, sections 1 to 3 and "Schema and canonical form". A key that does not apply is
    absent, never null; \`max\` only \`true\`; \`by\` only with \`goal\`."""
    kind = form["form"]
    if kind == "set_hours":
        keys = [k for k in SET_HOURS_KEYS if k in form]
        if not keys:
            errs.append(f"{where}: set_hours needs start, end, longer or shorter")
        for k in ("start", "end"):
            if k in form and not _hours_end(form[k]):
                errs.append(f"{where}.{k}: a clock time HH:MM, {{bare: HH:MM}} (01-12), or {{earlier|later: HH:MM}}")
        for k in ("longer", "shorter"):
            if k in form and not _amount(form[k]):
                errs.append(f"{where}.{k}: an amount HH:MM, more than zero")
        side = [k for k in keys if k in ("start", "end")]
        no_side = [k for k in keys if k in ("longer", "shorter")]
        if no_side and side:
            errs.append(f"{where}: longer / shorter never come with start / end")
        if len(no_side) == 2:
            errs.append(f"{where}: longer or shorter, not both")
        return
    if kind == "set_shifts":
        numbers = [k for k in SHIFT_NUMBERS if k in form]
        goal, feel = "goal" in form, "feel" in form
        if not (numbers or goal or feel):
            errs.append(f"{where}: set_shifts needs a goal: a number ({', '.join(SHIFT_NUMBERS)}), goal or feel")
        if sum((bool(numbers), goal, feel)) > 1:
            errs.append(f"{where}: one kind of goal per set_shifts: a number wins over a direction or feeling, a direction over a feeling")
        for k in numbers:
            ok = _whole(form[k]) if k in SHIFT_COUNTS else _amount(form[k])
            if not ok:
                errs.append(f"{where}.{k}: " + ("a whole number, 1 or more" if k in SHIFT_COUNTS else "an amount HH:MM, more than zero"))
        if goal and form["goal"] not in GOALS:
            errs.append(f"{where}.goal: one of {GOALS}")
        if feel and form["feel"] not in FEELS:
            errs.append(f"{where}.feel: one of {FEELS}")
        if "by" in form:
            if not goal:
                errs.append(f"{where}.by: only with goal")
            if not _whole(form["by"]):
                errs.append(f"{where}.by: a whole number, 1 or more")
        if "max" in form:
            if form["max"] is not True:
                errs.append(f"{where}.max: only true (absent otherwise)")
            if not (goal or feel):
                errs.append(f"{where}.max: only with goal or feel")


def _check_ref(ref: Any, where: str, errs: List[str], ids: Dict[str, str], allow_group: bool) -> None:
    if not isinstance(ref, dict):
        errs.append(f"{where}: a reference is an object")
        return
    if "group" in ref:
        if not allow_group:
            errs.append(f"{where}: a group is not allowed here")
        if ref.get("group") != "all":
            errs.append(f"{where}: the only group is 'all'")
        _keys(ref, ["group", "except"], where, errs)
        for i, r in enumerate(ref.get("except", [])):
            _check_ref(r, f"{where}.except[{i}]", errs, ids, allow_group=False)
        return
    _keys(ref, ["said", "id", "same_as"], where, errs)
    if not _is_str(ref.get("said")):
        errs.append(f"{where}.said: must be a non-empty string")
    if "id" in ref and "same_as" in ref:
        errs.append(f"{where}: a reference has \`id\` or \`same_as\`, not both")
    if "id" in ref:
        if not _is_str(ref["id"]) or ref["id"] in ids:
            errs.append(f"{where}.id: must be a new non-empty string")
        else:
            ids[ref["id"]] = where
    if "same_as" in ref and ref["same_as"] not in ids:
        errs.append(f"{where}.same_as: '{ref['same_as']}' is not an earlier id")


def _check_window(w: Any, where: str, errs: List[str]) -> None:
    if not isinstance(w, dict):
        errs.append(f"{where}: a window is an object")
        return
    if "start" in w or "end" in w:
        _check_stretch(w, where, errs)
        return
    _keys(w, ["days", "shifts", "from", "until"], where, errs)
    days = w.get("days")
    if days is None:
        errs.append(f"{where}.days: missing")
    else:
        items = [days] if isinstance(days, str) else days
        if not isinstance(items, list) or not items or any(not _day_item(d) for d in items):
            errs.append(f"{where}.days: 'all' or a list of weekday names / {DAY_TOKENS} / ranges {{from, to}}")
    shifts = w.get("shifts")
    if shifts is None:
        errs.append(f"{where}.shifts: missing")
    else:
        items = [shifts] if isinstance(shifts, str) else shifts
        if not isinstance(items, list) or not items or any(not _is_str(s) for s in items):
            errs.append(f"{where}.shifts: 'all' or a list of shift words / HH:MM")
    for f, pattern in (("from", HHMM), ("until", UNTIL)):
        v = w.get(f)
        # tolerance after the first scoring: a bare hour is HH:00 ("24" only as an \`until\`)
        if v is not None and not (isinstance(v, str) and (pattern.match(v) or bare_hour(v, end_of_day=f == "until"))):
            errs.append(f"{where}.{f}: HH:MM or null" + (" (or 24:00)" if f == "until" else ""))


def _day_item(d: Any) -> bool:
    """A weekday name, a day token, or (version 1, section 1) a range {"from", "to"}."""
    if isinstance(d, str):
        return d.lower() in WEEKDAYS + DAY_TOKENS
    return (isinstance(d, dict) and set(d) == {"from", "to"} and _day_end(d["from"], RANGE_FROM)
            and _day_end(d["to"], RANGE_TO))


def _day_end(v: Any, allowed: List[str]) -> bool:
    return isinstance(v, str) and v.lower() in allowed


def _check_stretch(w: Dict, where: str, errs: List[str]) -> None:
    """Version 1, section 2: {"start": {"day", "at"}, "end": {"day", "at"}}; never with version 0 keys."""
    _keys(w, ["start", "end"], where, errs)
    for f, allowed in (("start", RANGE_FROM), ("end", RANGE_TO)):
        p = w.get(f)
        if not isinstance(p, dict):
            errs.append(f"{where}.{f}: {{day, at}}")
            continue
        _keys(p, ["day", "at"], f"{where}.{f}", errs)
        if not _day_end(p.get("day"), allowed):
            errs.append(f"{where}.{f}.day: one of {allowed}")
        at = p.get("at")
        if at is not None and not _is_str(at):
            errs.append(f"{where}.{f}.at: HH:MM, a shift word or null")
        elif isinstance(at, str) and ":" in at and not HHMM.match(at):
            errs.append(f"{where}.{f}.at: HH:MM, a shift word or null")


# ----------------------------------------------------------------- fixture


def validate_fixture(fx: Any) -> List[str]:
    errs: List[str] = []
    if not isinstance(fx, dict):
        return ["fixture must be an object"]
    _keys(fx, ["mode", "start_date", "today", "weekend", "weekdays", "shifts", "people", "posts", "assignments", "unavailable", "waiting_card", "note", "close", "open"], "fixture", errs)
    mode = fx.get("mode")
    if mode not in ("7d", "24h"):
        errs.append("mode: '7d' or '24h'")
    for f in ("start_date", "today"):
        v = fx.get(f)
        if v is None and (mode == "7d"):
            errs.append(f"{f}: required for a 7-day roster")
        elif v is not None:
            try:
                datetime.date.fromisoformat(v)
            except (TypeError, ValueError):
                errs.append(f"{f}: an ISO date")
    for f in ("weekend", "weekdays"):
        v = fx.get(f, [])
        if not isinstance(v, list) or any(not isinstance(d, str) or d.lower() not in WEEKDAYS for d in v):
            errs.append(f"{f}: a list of weekday names")
    shifts = fx.get("shifts")
    starts: List[str] = []
    if not isinstance(shifts, list) or not shifts:
        errs.append("shifts: a non-empty list")
    else:
        for i, s in enumerate(shifts):
            if not isinstance(s, dict) or not isinstance(s.get("start"), str) or not HHMM.match(s["start"]):
                errs.append(f"shifts[{i}]: {{label, start HH:MM}}")
                continue
            _keys(s, ["label", "start"], f"shifts[{i}]", errs)
            starts.append(s["start"])
        # ruled(shift-order): the guide does not say how a shift list that wraps past midnight
        # (18:00, 02:00) is placed on days. Fixtures must list starts in increasing clock order.
        if starts != sorted(starts) or len(set(starts)) != len(starts):
            errs.append("shifts: starts must be unique and in increasing clock order")
    close = fx.get("close")
    if close is not None and (not isinstance(close, str) or not HHMM.match(close)):
        errs.append("close: HH:MM (the end of the operating day)")
    # version 1.6, "The operating day": \`open\` is one of the starts, and going round the clock from it every
    # start comes before \`close\` (a \`close\` equal to \`open\` is a day that never closes)
    open_ = fx.get("open")
    if open_ is not None and (not isinstance(open_, str) or open_ not in starts):
        errs.append("open: a shift start of the roster (the start of the operating day)")
    elif open_ is not None and isinstance(close, str) and HHMM.match(close) and close != open_:
        ahead = lambda t: (minutes(t) - minutes(open_)) % (24 * 60)  # noqa: E731
        if any(ahead(s) >= ahead(close) for s in starts if s != open_):
            errs.append("close: after every shift start of the operating day (going round the clock from open)")
    people = _entities(fx.get("people"), "people", errs)
    posts = _entities(fx.get("posts"), "posts", errs)

    def cell_ok(c: Any, where: str, fields: List[str]) -> None:
        if not isinstance(c, dict):
            errs.append(f"{where}: an object")
            return
        _keys(c, fields, where, errs)
        day = c.get("day")
        if mode == "7d" and (not isinstance(day, str) or day.lower() not in WEEKDAYS):
            errs.append(f"{where}.day: a weekday name")
        if mode == "24h" and day is not None:
            errs.append(f"{where}.day: null in a 24-hour roster")
        if c.get("shift") not in starts:
            errs.append(f"{where}.shift: a shift start of the roster")
        if c.get("post") not in posts:
            errs.append(f"{where}.post: a post id")
        if c.get("person") not in people:
            errs.append(f"{where}.person: a person id")

    seen = set()
    for i, a in enumerate(fx.get("assignments", [])):
        cell_ok(a, f"assignments[{i}]", ["post", "day", "shift", "person"])
        if isinstance(a, dict):
            key = (a.get("post"), (a.get("day") or "").lower(), a.get("shift"))
            if key in seen:
                errs.append(f"assignments[{i}]: two people in one cell")
            seen.add(key)
    for i, u in enumerate(fx.get("unavailable", [])):
        cell_ok(u, f"unavailable[{i}]", ["person", "post", "day", "shift"])
    if "waiting_card" in fx:
        wc = fx["waiting_card"]
        if not isinstance(wc, dict):
            errs.append("waiting_card: {\\"forms\\": [...]}")
        else:
            errs += ["waiting_card: " + e for e in validate_forms(wc)]
    return errs


def _entities(items: Any, where: str, errs: List[str]) -> List[str]:
    if not isinstance(items, list):
        errs.append(f"{where}: a list of {{id, name}}")
        return []
    ids = []
    for i, e in enumerate(items):
        if not isinstance(e, dict) or not _is_str(e.get("id")) or not _is_str(e.get("name")):
            errs.append(f"{where}[{i}]: {{id, name}}")
            continue
        _keys(e, ["id", "name"], f"{where}[{i}]", errs)
        if e["id"] in ids or e["id"].startswith("new:"):
            errs.append(f"{where}[{i}].id: unique, and not starting with 'new:'")
        ids.append(e["id"])
    return ids


# ----------------------------------------------------------------- response


def validate_response(r: Any, gold: bool = True) -> List[str]:
    errs: List[str] = []
    if not isinstance(r, dict):
        return ["response must be an object"]
    kind = r.get("kind")
    common = ["kind", "waiting_card", "tied_to"] + (["flags", "alternatives", "note"] if gold else [])
    fields = {
        "card": ["changes", "notes", "not_done", "blocked", "confirmable", "answers"],
        "answer": ["answers", "notes", "not_done"],
        "question": ["reason", "answer_mode", "choices", "said"],
        "refusal": ["reason", "said"],
    }
    if kind not in fields:
        return [f"kind: one of {sorted(fields)}"]
    _keys(r, common + fields[kind], "response", errs)
    if r.get("waiting_card") not in [None] + WAITING:
        errs.append(f"waiting_card: one of {WAITING}")
    if r.get("tied_to") not in (None, "edit", "new"):
        errs.append("tied_to: 'edit' or 'new'")
    if kind == "card":
        for f in ("changes", "notes", "not_done", "blocked"):
            if not isinstance(r.get(f, []), list):
                errs.append(f"{f}: a list")
        if not isinstance(r.get("confirmable"), bool):
            errs.append("confirmable: true or false")
        for i, c in enumerate(r.get("changes", [])):
            if not isinstance(c, dict) or c.get("op") not in CHANGE_OPS:
                errs.append(f"changes[{i}].op: one of {CHANGE_OPS}")
    if kind in ("card", "answer"):
        for i, n in enumerate(r.get("notes", [])):
            if not isinstance(n, dict) or n.get("key") not in NOTE_KEYS:
                errs.append(f"notes[{i}].key: one of {NOTE_KEYS}")
        for i, n in enumerate(r.get("not_done", [])):
            if not isinstance(n, dict) or n.get("why") not in NOT_DONE_REASONS:
                errs.append(f"not_done[{i}].why: one of {NOT_DONE_REASONS}")
            elif n.get("action") not in NOT_DONE_ACTIONS:
                errs.append(f"not_done[{i}].action: one of {NOT_DONE_ACTIONS}")
            elif not isinstance(n.get("target"), dict) or any(not isinstance(n["target"].get(k, []), list) for k in ("people", "posts")):
                errs.append(f"not_done[{i}].target: {{people: [...], posts: [...]}}")
        for i, a in enumerate(r.get("answers", [])):
            if not isinstance(a, dict) or a.get("query") not in QUERY_KINDS or a.get("on") not in ("roster", "card") or not isinstance(a.get("rows"), list):
                errs.append(f"answers[{i}]: {{query, on: roster|card, rows}}")
            elif a["query"] == "workload" and a.get("rank") not in WORKLOAD_RANKS:
                errs.append(f"answers[{i}].rank: one of {WORKLOAD_RANKS}")
    if kind == "question":
        if r.get("reason") not in list(PARSER_CLARIFY) + PLANNER_QUESTIONS:
            errs.append("reason: a question reason of section 8")
        if r.get("answer_mode") not in ("choices", "free_text"):
            errs.append("answer_mode: 'choices' or 'free_text'")
        ch = r.get("choices", [])
        if not isinstance(ch, list):
            errs.append("choices: a list")
        else:
            for i, c in enumerate(ch):
                if not isinstance(c, dict) or len(c) != 1 or next(iter(c)) not in ("use", "create", "key", "pair", "slot"):
                    errs.append(f"choices[{i}]: one of {{use}}, {{create}}, {{key}}, {{pair}}, {{slot}}")
                elif "slot" in c and (not isinstance(c["slot"], dict) or set(c["slot"]) != {"day", "shift"}):
                    errs.append(f"choices[{i}].slot: {{day, shift}}")
    if kind == "refusal" and r.get("reason") not in REFUSALS:
        errs.append(f"reason: one of {REFUSALS}")
    for i, alt in enumerate(r.get("alternatives", []) if gold else []):
        errs += [f"alternatives[{i}]: {e}" for e in validate_response(alt, gold=False)]
    return errs
`,g=`"""Name resolution: the resolver settings of contract version 0 (label guide, section 2).

PROVISIONAL. Every tunable value is a named constant in the SETTINGS block below and is documented
in README.md ("Resolver settings"). Tune them on pilot data here, in one place.

How a \`said\` is resolved against a list of roster entries (people or posts):

1. Normalise \`said\` and every entry's name (\`normalise\`).
2. Exact: entries whose full name equals \`said\`, and for people, entries whose first name equals
   \`said\`. One entry: resolved. Two or more (two Danas): ambiguous. A first name that only one
   person has is therefore an alias; a shared first name fits every person who has it.
3. Hebrew only, when step 2 found nothing: the leading prefix letters of the first word are
   stripped (every depth up to MAX_PREFIX_LENGTH) and step 2 is tried on each stripped form. If the
   full word is also a close spelling of an entry the stripped forms do not reach, the name
   matches both with and without the prefix: ambiguous. Otherwise one entry is resolved (no note:
   a prefix is grammar, not a misspelling) and two or more are ambiguous.
4. Close spelling: every entry gets the best similarity of any of its keys (full name, first name)
   to \`said\` or any stripped form. Below MIN_SIMILARITY an entry is not close. The best entry is
   used ("read as", a note) only when it beats the runner-up (whatever its similarity) by at least
   MARGIN; otherwise every entry within MARGIN of the best is a candidate and the planner asks.
   A person whose best match is short (SHORT_FUZZY_LENGTH) is marked \`short\`: offered, not used.
5. Nothing close: not on the roster.
"""
import unicodedata
from typing import Dict, List, Optional, Sequence, Tuple

# ======================================================================= SETTINGS (contract v0)

#: Similarity (1 - edit distance / longer length) at or above which a spelling is "close".
MIN_SIMILARITY = {"en": 0.75, "he": 0.75}
#: How far the best close entry must be ahead of the runner-up to be used without a question.
MARGIN = {"en": 0.10, "he": 0.10}
#: A \`said\` shorter than this (after normalisation) is only ever matched exactly.
MIN_FUZZY_LENGTH = {"en": 3, "he": 3}
#: Pilot ruling R2 (an exception to D1, pending Gilad's confirmation): a close spelling where the
#: shorter of the typed name (after any prefix strip) and the matched name word has at most this
#: many letters is offered (a question), never used. Applies to people (SHORT_FUZZY_KINDS).
SHORT_FUZZY_LENGTH = {"en": 4, "he": 4}
SHORT_FUZZY_KINDS = ("person",)
#: Letters that attach to the front of a Hebrew word (and, in, to, the, from, that, as).
HEBREW_PREFIX_LETTERS = "ובלהמשכ"
#: Longest run of prefix letters that is tried ("ושב", "וכש", "מה" ...).
MAX_PREFIX_LENGTH = 3
#: A stripped form must keep at least this many letters.
MIN_STEM_LENGTH = 2
#: Only first names that exactly one person has count as an alias (a shared one is ambiguous).
FIRST_NAME_ALIASES = "unique"
#: Hebrew final letters are folded to their regular form before comparing.
HEBREW_FINALS = {"ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ"}
#: Characters folded to one apostrophe / one double quote (geresh, gershayim, typographic quotes).
APOSTROPHES = "'׳’‘\`"
DOUBLE_QUOTES = '"״“”'
#: Characters read as a space between words (hyphen, maqaf, underscore).
WORD_SEPARATORS = "-־_/"
#: Characters dropped entirely.
DROPPED_PUNCTUATION = ".,;:!?()[]{}"

# =======================================================================


def is_hebrew(text: str) -> bool:
    return any("א" <= ch <= "ת" for ch in text)


def lang_of(text: str) -> str:
    return "he" if is_hebrew(text) else "en"


def normalise(text: str) -> str:
    """NFKC, case folding, Hebrew points removed, finals folded, quotes unified, spaces collapsed."""
    text = unicodedata.normalize("NFKC", text).casefold()
    out = []
    for ch in text:
        if "֑" <= ch <= "ׇ" and ch not in "־׀׃׆":
            continue  # cantillation marks and niqqud
        if ch in HEBREW_FINALS:
            ch = HEBREW_FINALS[ch]
        elif ch in APOSTROPHES:
            ch = "'"
        elif ch in DOUBLE_QUOTES:
            ch = '"'
        elif ch in WORD_SEPARATORS:
            ch = " "
        elif ch in DROPPED_PUNCTUATION:
            continue
        out.append(ch)
    return " ".join("".join(out).split())


def edit_distance(a: str, b: str) -> int:
    """Optimal string alignment distance: insertions, deletions, substitutions, adjacent swaps."""
    prev2: List[int] = []
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                cur[j] = min(cur[j], prev2[j - 2] + 1)
        prev2, prev = prev, cur
    return prev[len(b)]


def similarity(a: str, b: str) -> float:
    if not a and not b:
        return 1.0
    return 1.0 - edit_distance(a, b) / max(len(a), len(b))


def strip_variants(said_norm: str) -> List[str]:
    """Hebrew: the forms of \`said\` with 1..MAX_PREFIX_LENGTH prefix letters removed from its first word."""
    if not is_hebrew(said_norm):
        return []
    first, _, rest = said_norm.partition(" ")
    out = []
    for n in range(1, MAX_PREFIX_LENGTH + 1):
        head, stem = first[:n], first[n:]
        if len(head) < n or any(ch not in HEBREW_PREFIX_LETTERS for ch in head) or len(stem) < MIN_STEM_LENGTH:
            break
        out.append((stem + " " + rest).strip())
    return out


def keys_of(name: str, kind: str) -> List[str]:
    """The keys an entry is matched on: its full name, and for a person of two or more words, the first."""
    full = normalise(name)
    words = full.split(" ")
    return [full, words[0]] if kind == "person" and len(words) > 1 else [full]


# ruled(full-vs-first): "dana" fits Dana (whole name) and Dana Cohen (first name). The full
# name is not preferred: both fit exactly, so the planner asks.
# ruled(english-article): an English article ("the gate") is not stripped; the parser is
# expected to copy only the name. Hebrew ה is handled as a prefix letter.
def _exact(text: str, entries: Sequence[Tuple[str, str]], kind: str) -> List[str]:
    return [eid for eid, name in entries if text in keys_of(name, kind)]


def resolve(said: str, entries: Sequence[Tuple[str, str]], kind: str) -> Dict:
    """Resolve \`said\` against (id, name) entries of one kind ("person" or "post").

    Returns {"status": "exact" | "close" | "ambiguous" | "none", "id": the entry or None,
    "candidates": ids to ask about, "close": every id at or above MIN_SIMILARITY}.
    """
    s = normalise(said)
    lang = lang_of(s)
    ids = _exact(s, entries, kind)
    if ids:
        return _result("exact" if len(ids) == 1 else "ambiguous", ids)
    variants = strip_variants(s)
    stripped: List[str] = []
    for v in variants:
        stripped += [i for i in _exact(v, entries, kind) if i not in stripped]
    if stripped:
        whole_close = [i for i, sc in _scores([s], entries, kind) if sc >= MIN_SIMILARITY[lang]]
        if any(i not in stripped for i in whole_close):
            # the name matches both with and without the prefix
            return _result("ambiguous", stripped + [i for i in whole_close if i not in stripped])
        return _result("exact" if len(stripped) == 1 else "ambiguous", stripped)
    if len(s) < MIN_FUZZY_LENGTH[lang]:
        return _result("none", [])
    ranked = _scores([s] + variants, entries, kind)
    close = [i for i, sc in ranked if sc >= MIN_SIMILARITY[lang]]
    if not close:
        return _result("none", [])
    best = ranked[0][1]
    runner = ranked[1][1] if len(ranked) > 1 else 0.0
    if best - runner >= MARGIN[lang] - 1e-9:
        eid = ranked[0][0]
        short = kind in SHORT_FUZZY_KINDS and _match_length([s] + variants, _name_of(eid, entries), kind) <= SHORT_FUZZY_LENGTH[lang]
        return {"status": "close", "id": eid, "candidates": [eid], "close": close, "short": short}
    # section 2: "clearly ahead" is measured against the next closest entry even when that entry is
    # below MIN_SIMILARITY, and such an entry is a candidate ("dani": Dana 0.75, Daniel 0.67)
    tied = [i for i, sc in ranked if best - sc < MARGIN[lang] - 1e-9]
    return {"status": "ambiguous", "id": None, "candidates": tied, "close": close}


def _name_of(eid: str, entries: Sequence[Tuple[str, str]]) -> str:
    return next(n for i, n in entries if i == eid)


def _match_length(forms: List[str], name: str, kind: str) -> int:
    """R2: the length (letters, spaces not counted) of the shorter of the typed form and the name
    key in the pair that gives the entry its best similarity (first such pair in a fixed order).
    A match on the whole name (typed form and key both two or more words) is exempt from the
    short-name rule: its length counts as unlimited."""
    best, length = -1.0, 0
    for f in forms:
        for k in keys_of(name, kind):
            sc = similarity(f, k)
            if sc > best + 1e-9:
                whole = len(f.split(" ")) >= 2 and len(k.split(" ")) >= 2
                best, length = sc, 10 ** 6 if whole else min(len(f.replace(" ", "")), len(k.replace(" ", "")))
    return length


def _result(status: str, ids: List[str]) -> Dict:
    return {"status": status, "id": ids[0] if status == "exact" else None, "candidates": ids, "close": ids}


def _scores(forms: List[str], entries: Sequence[Tuple[str, str]], kind: str) -> List[Tuple[str, float]]:
    """Every entry with its best similarity to any form, best first (ties in roster order)."""
    scored = []
    for eid, name in entries:
        keys = keys_of(name, kind)
        scored.append((eid, max(similarity(f, k) for f in forms for k in keys)))
    return sorted(scored, key=lambda x: -x[1])


def exact_ids(said: str, entries: Sequence[Tuple[str, str]], kind: str) -> List[str]:
    """Entries that fit \`said\` exactly, directly or after stripping a Hebrew prefix."""
    s = normalise(said)
    ids = _exact(s, entries, kind)
    for v in strip_variants(s):
        ids += [i for i in _exact(v, entries, kind) if i not in ids]
    return ids


def script_of(text: str) -> Optional[str]:
    """The script of the first letter of \`text\` (the first word of its Unicode name: LATIN, HEBREW,
    CYRILLIC, ARABIC ...), or None when it has no letters ("007")."""
    for ch in text:
        if ch.isalpha():
            return unicodedata.name(ch, "UNKNOWN").split(" ")[0]
    return None


def cross_script(said: str, entries: Sequence[Tuple[str, str]]) -> bool:
    """R10: the typed name is in a script none of the roster's names use (Latin "Avi" on a Hebrew
    roster, Cyrillic on a Latin one). Such a name cannot be matched by spelling. A name with no
    letters is never cross-script."""
    mine = script_of(said)
    names = {script_of(n) for _, n in entries} - {None}
    return mine is not None and bool(names) and mine not in names


def capitalise(said: str) -> str:
    """The stored form of a new name typed without capitals: each word capitalised (section 3)."""
    if any(ch.isupper() for ch in said):
        return said.strip()
    return " ".join(w[:1].upper() + w[1:] for w in said.split())


def candidates_sorted(ids: List[str], entries: Sequence[Tuple[str, str]]) -> List[str]:
    order = {eid: n for n, (eid, _) in enumerate(entries)}
    return sorted(set(ids), key=lambda i: order.get(i, 10 ** 9))


def best_name(eid: str, entries: Sequence[Tuple[str, str]]) -> Optional[str]:
    for i, n in entries:
        if i == eid:
            return n
    return None
`;const k={planner:p,refs:u,rules:_,queries:m,roster:w,validate:y,resolver:g},o=self;let a=null,d=null;async function x(n){const t=await(await import(n.module)).loadPyodide({indexURL:n.indexURL,stdLibURL:n.stdLibURL,lockFileURL:n.lockFileURL,packages:[]});a=h(t,k)}o.onmessage=n=>{const e=n.data;if(e.type==="init")d??(d=x(e.urls)),d.then(()=>o.postMessage({type:"ready"}),t=>o.postMessage({type:"failed",message:t instanceof Error?t.message:String(t)}));else if(e.type==="plan"){if(!a){o.postMessage({type:"result",id:e.id,ok:!1,error:"planner not started"});return}try{o.postMessage({type:"result",id:e.id,ok:!0,text:a(e.fixture,e.forms,e.answers)})}catch(t){const s=t instanceof Error?t.message:String(t),r=s.trim().split(`
`).pop()??s;o.postMessage({type:"result",id:e.id,ok:!1,error:r})}}};
