"""Availability rules (label guide, sections 5, 6 "Post rules" and 7).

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
    exactly the named cells re-open. `full_before`: the grid was fully closed before the plan; then
    the card carries an `ambiguous_rule` note (pilot ruling R9), also for a lift of every rule."""
    if posts and hours is not None:
        # ruled(lift-both): `lift_rule` takes where OR when; both together is a post rule
        # limited to some hours, which version 0 does not support.
        raise refusal("scoped_post_rule")
    before = readable_rules(roster, state, person)
    if full_before:
        # Pilot ruling R9 (only for a grid fully closed before the plan, not one this plan filled): the grid cannot tell "off all week" from "can't do any post"; exactly the
        # named cells re-open and the card carries a visible `ambiguous_rule` note.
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
