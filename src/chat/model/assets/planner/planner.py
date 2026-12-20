"""Reference planner: plan(fixture, forms, answers) -> response (label guide, contract version 1).

Version 1 (contract-v1.md) adds ranges of days and stretches across days to windows (roster.py),
the forms `only_work` and `replace`, and an optional `where` on `swap`. Version 0 forms keep their
responses, except that an `until` of 00:00 now means the end of the day.

Version 1.1 (contract-v1.1.md): windows with `days` `outside` are dropped with an `outside_period`
line (`_drop_outside`), a `cant_do` / `only_do` limited in time is refused `scoped_post_rule`
(`_scoped_post_rule`), both before any name is looked up and in the shape of a `not_supported` form;
part-of-day words and `day_after_tomorrow` are placed in roster.py; an unlinked pronoun in refs.py.

Version 1.2 (contract-v1.2.md): the roster settings `set_hours`, `set_shifts`, `fill_roster` and
`clear_roster` are not computed here (`_setting`). Each is checked (validate.py), a `set_hours` with
`longer` / `shorter` asks `which_end` (choices `start`, `end`) unless that question was answered, and
otherwise each passes its goal through as one change whose `op` is the form's name and whose other
keys are the form's, in canonical order. On the card they stand around the roster's own changes in
the order the app applies them (`_assemble`): `clear_roster`, then people / posts / cells /
availability, then `set_hours` and `set_shifts`, then `fill_roster`.

Version 1.5 (contract-v1.5.md): `rename` changes the name of a person or a post in place (refs.rename_entity; one
change `rename_person` {person, name} or `rename_post` {post, name}), and the query kind `workload` answers how the
shifts are shared (queries.answer: rows {person, shifts, hours}).

Pure and deterministic. The forms are run in sentence order against a working copy of the roster;
the card is the difference between the roster before and after, plus the notes, "Not done" lines and
blocked rows the guide asks for. The guide's "When one part of a sentence cannot go ahead" (section
6) is followed in order:

1. invalid forms fail the whole response (refusal `invalid_forms`);
2. any question (a `clarify` form or one the planner raises) holds the whole sentence: the first in
   sentence order is the response;
3. a part that cannot be done becomes a "Not done" line naming the action, its target and the
   reason; every change it would have made is discarded (its state is rolled back), including a
   person created only for it (an `ensure_person` / `offer_add` creation no surviving change uses);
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
    """`answers`: prior answers to planner questions about this sentence, e.g.
    {"reason": "offer_add", "said": "ami", "choice": {"type": "create", "name": "Ami"}} or
    {"reason": "which_person", "said": "dana", "choice": {"type": "use", "entry": "dana_l"}}.
    Reasons applied: which_person, which_post, offer_add, create_or_reuse, and which_day_and_shift
    for `tonight` on a 24-hour roster ({"reason": "which_day_and_shift", "said": "tonight",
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
            # tolerances added after the first scoring: a `same_as` naming its reference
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
    roster["answers"] = answers  # read by `tonight` (a slot answer to which_day_and_shift)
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
    """The "Not done" line of a `not_supported` form; alone in the request it becomes the refusal
    (`_assemble`). Version 1.1 refusals by sections 1 and 2 use exactly this shape."""
    line = {"action": "not_supported", "target": {"people": [], "posts": []}, "why": why, "said": said}
    ctx["not_done"].append((index, line))


# ---------------------------------------------------------------- version 1.2 settings

_SETTING_KEYS = {"set_hours": SET_HOURS_KEYS, "set_shifts": SET_SHIFTS_KEYS, "fill_roster": [], "clear_roster": []}


def _setting(ctx: Dict, index: int, form: Dict) -> None:
    """Contract version 1.2, section 5: the planner does not compute a roster for a setting form. A
    `set_hours` with `longer` / `shorter` (which end was not said) asks `which_end`; an answer turns it
    into a move of that end (`_which_end`). Every other setting form is one change: `op` the form's
    name, then the form's keys as written, in canonical order (a `{"bare": "10:00"}` time is passed on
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
    """A prior answer to `which_end`: {"choice": {"type": "key", "key": "end"}} or {"choice": {"key": "end"}}.
    `said` is not read (the question has none). Any other value is no answer, so the question is asked again."""
    for a in answers:
        if a.get("reason") != "which_end":
            continue
        c = a.get("choice") if isinstance(a.get("choice"), dict) else {}
        if c.get("key") in WHICH_END and c.get("type", "key") == "key":
            return c["key"]
    return None


def _which_end(ctx: Dict, goal: Dict) -> Dict:
    """Section 1 and 4: "add two hours" names neither end, so the planner asks `which_end`. Answered,
    the same amount goes on that end (contract-v1.2.md section 4, "the same amount, now on end or
    start"): longer moves the start earlier or the end later; shorter the start later or the end
    earlier.
    ruled(which-end-answer): one answer settles every `longer` / `shorter` of the sentence."""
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
        return False  # `outside` is not a stretch end (rejected by validate_forms)
    days = window.get("days", "all")
    items = [days] if isinstance(days, str) else list(days)
    return any(isinstance(d, str) and d.lower() == OUTSIDE for d in items)


def _drop_outside(form: Dict):
    """Version 1.1, section 2: (the form without its windows outside the period, or None when it
    stated `when` windows and none is left; whether any window was dropped)."""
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
    # ruled(outside-except-only): "the form stated windows and none is left" is read for `when`; a
    # form whose only outside windows were in `except` runs with that exception removed
    if form.get("when") and not out.get("when"):
        return None, True
    return out, True


def _is_whole_period(window: Dict) -> bool:
    """Version 1.1, section 1: `days` all, `shifts` all, no clock times (not a stretch)."""
    if is_stretch(window) or window.get("from") or window.get("until"):
        return False

    def all_of(v: Any) -> bool:
        items = [v] if isinstance(v, str) else list(v)
        return bool(items) and all(isinstance(x, str) and x.strip().lower() == "all" for x in items)

    return all_of(window.get("days", "all")) and all_of(window.get("shifts", "all"))


def _scoped_post_rule(form: Dict) -> bool:
    """Version 1.1, section 1: a `cant_do` / `only_do` limited to part of the period. A `when` of
    whole-period windows with no `except` is not a limit.
    ruled(whole-period-when): every `when` window must be the whole period (days all, shifts all,
    no times); `days` such as `weekdays`+`weekend` or a range covering the period still refuse.
    `lift_rule` with both `where` and `when` keeps its version 0 refusal (rules.lift_rule)."""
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
        # a person staged by an answered `offer_add` is kept for later forms; it is dropped at the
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
    # version 1, section 5: an optional `where` limits the exchange to those posts
    posts = refs.resolve_posts(ctx, form.get("where", [])) or list(ctx["state"]["posts"])
    hours, _ = scope(ctx["roster"], form.get("when", []), [])
    cells = ctx["state"]["cells"]
    moves = [((p, d, s), b if cells.get((p, d, s)) == a else a) for (d, s) in hours for p in posts if a != b and cells.get((p, d, s)) in (a, b)]
    # swap-contest (ruled, reading kept): only `assign` writes count toward a contested cell
    for cell, person in moves:  # every cell read before any is written
        cells[cell] = person


def _replace(ctx: Dict, form: Dict, index: int) -> None:
    """Version 1, section 4: `with` takes over the cells `who` holds on `where` within `when` minus
    `except`, selected exactly as `unassign` selects them (an empty `when` is every shift held
    there; never a shift `who` does not hold). Each cell handed over carries the `replaces` note and
    `also_on` exactly as an `assign` over a held cell does, so one `replace` gives the response of
    the version 0 pair (`unassign` the holder, `assign` the other). A blocked cell is a blocked row.
    A `who` removed from the roster earlier in the request hands over the cells held at its start
    (point 6); no `replaces` note then, as for an `assign` into a cell whose holder was removed.
    Nothing held, or `who` and `with` the same person: `nothing_to_do`."""
    leaving = refs.resolve_ref(ctx, form["who"][0], "person", removed=True)
    taking = refs.resolve_ref(ctx, form["with"][0], "person", put=True)
    named = refs.resolve_posts(ctx, form.get("where", []))
    posts = named or list(ctx["state"]["posts"])
    hours, skipped = scope(ctx["roster"], form.get("when", []), form.get("except", []))
    if leaving == taking:
        raise refusal("nothing_to_do")
    # CONTRACT-GAP(replace-skipped): the spec is silent; an exception is reported as the version 0
    # pair reports it: one `skipped` note for the unassignment and one for the assignment
    _skipped(ctx, skipped, [leaving], named)
    _skipped(ctx, skipped, [taking], named)
    cells = ctx["state"]["cells"]
    # contract-v1.md section 4, point 6: `who` removed from the roster by an earlier form of this
    # request hands over the cells they held when the request started
    holding = ctx["orig"]["cells"] if leaving not in ctx["state"]["people"] else cells
    # CONTRACT-GAP(replace-contest): as `swap` (swap-contest), these writes never make a contested cell
    held = [(p, d, s) for (d, s) in hours for p in posts if holding.get((p, d, s)) == leaving]
    if not held:
        # said here, not left to the no-change test: a person staged by `offer_add` changes the state
        raise refusal("nothing_to_do")
    for cell in held:
        cells[cell] = taking
        ctx["assigned"].add(cell)  # read for `replaces` and `also_on`, as an assign's cell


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
    """Version 1, section 3: the times a person can work. Allowed hours: `when` minus `except`. A
    rule of whole days (every `when` window a version 0 window with all shifts and no times) governs
    every day of the period; otherwise it governs the days its `when` selects, minus any day an
    `except` removes in full. On the governed days every hour that is not allowed is closed on every
    post, as `cant_work` would close it. It only closes; no `skipped` note."""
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
    # query-except (ruled, reading kept): a `query` with `except` is invalid.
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
    # read-as-dropped (ruled, reading kept): a `read_as` note of a form that lost its cells to a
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
    # ruled(setting-query): a card whose changes include a version 1.2 setting still answers `on`
    # `card` when confirmable, computed on the cells the planner knows (settings are not applied)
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
    them: `clear_roster` first (so "start over and put noa on the gate" keeps Noa), then the roster's
    changes, then `set_hours` and `set_shifts` (sentence order), then `fill_roster` (so "put noa on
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
    """Pilot ruling R4: a rule (`cant_work`, `only_work`, `cant_do`, `only_do`) assigns and removes nothing. When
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
    created. An `ensure_person` or answered `offer_add` creation that no surviving change uses is
    dropped."""
    used = {c.get("person") for c in changes if c["op"] in ("set_cell", "set_availability")}
    drop = {k for k, form in ctx["created"].items() if form in ("ensure_person", "offer_add") and k not in used}
    for k in drop:
        ctx["state"]["people"].pop(k, None)
    return [c for c in changes if not (c["op"] == "add_person" and c["key"] in drop)]
