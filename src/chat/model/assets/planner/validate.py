"""Stdlib validators for the three formats (README.md; schema/*.json are the same rules as documentation).

Forms are contract version 1.2 (contract-v1.md, contract-v1.1.md and contract-v1.2.md); every version 0,
1 or 1.1 document is a valid version 1.2 one. Version 1.1 adds `when` / `except` on `cant_do` / `only_do` and
the `days` items `outside` and `day_after_tomorrow` (neither is a range or stretch end). Version 1.2 adds
the roster settings `set_hours`, `set_shifts`, `fill_roster`, `clear_roster` (`_check_setting`) and the
`not_supported` reason `scoped_setting`. Version 1.5 (contract-v1.5.md) adds the form `rename` (a person or a post: the
planner looks the name up) and the query kind `workload` with its `rank` (`_check_query`).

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
# version 1.2: `which_end` (choices `start`, `end`) for a set_hours with longer / shorter
PLANNER_QUESTIONS = ["which_person", "which_post", "offer_add", "create_or_reuse", "which_day_and_shift", "no_shift_matches", "day_outside_period", "which_end"]
WHICH_END = ["start", "end"]
# Pilot ruling R7: two people for one post and shift is one `assign` with two people; the parser no
# longer emits not_supported(two_in_one_shift). The key stays as the planner's own outcome.
NOT_SUPPORTED = ["custom_shift", "scoped_post_rule", "outside_period", "move", "condition", "other", "scoped_setting"]
PLANNER_REFUSALS = ["not_on_roster", "already_on_roster", "nothing_to_do", "no_days", "no_such_shift", "no_feasible_pairing", "two_in_one_shift", "invalid_forms"]
NOT_DONE_REASONS = NOT_SUPPORTED + [r for r in PLANNER_REFUSALS if r != "invalid_forms"]
NOT_DONE_ACTIONS = ["assign", "unassign", "swap", "replace", "add_person", "ensure_person", "remove_person", "add_post", "remove_post", "rename", "cant_work", "only_work", "cant_do", "only_do", "lift_rule", "query", "not_supported"]
WAITING = ["kept", "replaced", "dropped", "still_waiting"]
REFUSALS = NOT_SUPPORTED + PLANNER_REFUSALS
QUERY_KINDS = ["who_is_on", "shifts_of", "who_is_free", "workload"]
# version 1.5: `rank` of a `workload` query (required there, never on another kind)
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
    # version 1.1, section 1: a post rule may carry `when` / `except` (the planner refuses a limit)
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
    """`waiting_card`: whether the fixture has a waiting card (None: not checked). With one,
    `about_card` (`edit` | `new`) is required unless every form is a `query`; without one it must be
    absent (sections 1 and 9)."""
    errs: List[str] = []
    if not isinstance(doc, dict) or not isinstance(doc.get("forms"), list):
        return ["top level must be {\"forms\": [...]}"]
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


#: The `id` given to an earlier reference that a `same_as` reached by its name (never a parser id).
NAME_LINK = "\x00name-link:"


def is_name_link(local_id: Any) -> bool:
    return isinstance(local_id, str) and local_id.startswith(NAME_LINK)


def _refs_in_order(forms: List[Any]):
    """(kind, reference, its names) for every reference, in the order `same_as` may point back:
    form by form, fields `name`, `who`, `with`, `where` (a group's `except` people in place)."""
    for form in forms:
        if not isinstance(form, dict):
            continue
        for field in ("name", "who", "with", "where"):
            value = form.get(field)
            if field == "name":
                items = [value]
                # version 1.5: the name of a `rename` may be a person or a post (ANY_KIND)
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


#: Version 1.5: the kind of the `name` of a `rename` (a person or a post) for a link by name.
ANY_KIND = "any"


def _same_kind(a: str, b: str) -> bool:
    return a == b or ANY_KIND in (a, b)


def _fold(text: Any) -> Optional[str]:
    return text.strip().casefold() if isinstance(text, str) else None


def link_same_as_by_name(forms: Any) -> Any:
    """Tolerance added after the first scoring (contract-v1.1.md, last section). A `same_as` that
    matches no `id` declared before it, but whose value equals (trimmed, case-folded) the `said` (or,
    for `add_person` / `add_post`, the `store_as`) of exactly one earlier reference of the same kind
    (person / post), is a link to that reference: the reference is given an `id` (NAME_LINK + n) if
    it has none, and the `same_as` points at it, so it behaves exactly as an `id` link. Zero or two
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
    # references are checked in field order so that `same_as` only points backwards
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
    """The kind; version 1.5: `workload` takes `rank` (required) and optional `when` / `where`, never `who` (a named
    person is `shifts_of`); every other kind never takes `rank`."""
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
    """`start` / `end` of set_hours (exactly one key in the object shapes): a clock time HH:MM; {"bare": HH:MM}, a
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
    absent, never null; `max` only `true`; `by` only with `goal`."""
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
        errs.append(f"{where}: a reference has `id` or `same_as`, not both")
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
        # tolerance after the first scoring: a bare hour is HH:00 ("24" only as an `until`)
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
    # version 1.6, "The operating day": `open` is one of the starts, and going round the clock from it every
    # start comes before `close` (a `close` equal to `open` is a day that never closes)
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
            errs.append("waiting_card: {\"forms\": [...]}")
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
