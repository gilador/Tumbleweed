"""Roster snapshot and time windows (label guide, sections 4 and 6; contract-v1.md sections 1, 2, 6).

A fixture is loaded into a plain dict (the "roster"). An hour is the pair (day, start): `day` is a
lower-case weekday name in a 7-day roster and None in a 24-hour roster; `start` is the shift's
start "HH:MM". A cell is (post, day, start).

The working state the planner edits is a separate dict (see `initial_state`).
"""
import datetime
import re
from typing import Any, Dict, List, Optional, Set, Tuple

WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
#: Version 1.1 adds `day_after_tomorrow` (section 4) and `outside` (section 2).
DAY_TOKENS = ["all", "today", "tomorrow", "tonight", "weekdays", "weekend", "day_after_tomorrow", "outside"]
#: Version 1.1, section 2: a time the roster period does not contain (handled by the planner).
OUTSIDE = "outside"
#: Version 1: the ends of a range of days ({"from", "to"}) and of a stretch ({"start": {"day"}, "end": {"day"}}).
# ruled(day-after-tomorrow-range): version 1.1 adds `day_after_tomorrow` as a `days` item only; it
# is not a range or stretch end (neither is `outside`, by section 2).
RANGE_FROM = WEEKDAYS + ["today", "tomorrow"]
RANGE_TO = RANGE_FROM + ["end"]
#: Version 1, section 6: an `until` that means the end of the day.
END_OF_DAY = ("00:00", "24:00")
#: Pilot ruling R5: the shift label that `tonight` looks for, in each roster language.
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
    "24" is "24:00" only where 24:00 is accepted (`end_of_day`: an `until`). Anything else: None.
    The one place this tolerance is read: `validate` (from / until) and `clock_forms` (the planner)."""
    if not isinstance(text, str) or not BARE_HOUR.match(text):
        return None
    hour = int(text)
    if hour <= 23:
        return "%02d:00" % hour
    return "24:00" if hour == 24 and end_of_day else None


def _bare_shift(roster: Dict[str, Any], text: Any) -> Any:
    """A `shifts` item or a stretch's `at` that is a bare hour, as its clock string, unless the roster
    has a shift labelled exactly that (a roster word wins, as over part-of-day words). 24:00 is not
    accepted in these places, so neither is "24"."""
    clock = bare_hour(text)
    return clock if clock and not _label_hits(roster, text) else text


def clock_forms(roster: Dict[str, Any], forms: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """The forms with every bare hour in a window read as its clock string (`bare_hour`): `shifts`
    items, `from`, `until` and a stretch's `at`. Windows are copied, references are not (they keep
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
    """Minutes from `frm` forward to the next `to` on the clock (1 to 24 hours; the same time is a whole day)."""
    return (minutes(to) - minutes(frm)) % (24 * 60) or 24 * 60


def opening_start(starts: List[str], open_: Optional[str], close: Optional[str]) -> str:
    """Version 1.6, "The operating day": the effective opening start. `open` when it is one of the starts;
    otherwise, with `close`, the first start at or after `close` going round the clock; otherwise the
    earliest start. `starts` is in clock order."""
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
    `close` (the end of the operating day, HH:MM) comes first. A `close` equal to the effective opening start
    never comes first (the day never closes); a valid fixture's `close` falls after its last shift of the
    operating day (validate_fixture), so it only cuts that shift.

    Version 1.6: `order` is the operating order (operating_order) that position words index."""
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
    """The days a window's `days` field names. Raises a question or refusal for days it cannot place."""
    items = [days] if isinstance(days, str) else list(days)
    out: Set[Optional[str]] = set()
    for raw in items:
        if isinstance(raw, dict):
            out |= set(range_days(roster, raw))
            continue
        d = raw.lower()
        if d == "tonight":
            continue  # placed with its shift by `tonight_hour` (R5)
        if d == "all":
            out |= set(roster["days"])
        elif roster["mode"] == "24h":
            # a 24-hour roster has no weekdays: today is accepted, any other day is refused (section 4).
            # ruled(today-24h): `today` is accepted whatever the fixture's `today` date is, as
            # in stage 1; `all` days is the one day.
            if d != "today":
                raise refusal("no_days", raw)
            out.add(None)
        elif d in WEEKDAYS:
            out.add(d)
        elif d in ("today", "tomorrow", "day_after_tomorrow"):
            # version 1.1, section 4: `day_after_tomorrow` is `tomorrow` one day later, with the same
            # question past the end of the period (and `no_days` on a 24-hour roster, above)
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
    """Version 1: the position in the period of one end of a range or stretch: a weekday, `today`,
    `tomorrow` or `end` (the last day). A 24-hour roster has one day: `today` and `end` are it, any
    other day is refused `no_days` (as in version 0). `today` / `tomorrow` outside the period ask
    `day_outside_period`."""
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

    - both ends weekday names (a `to` of today / tomorrow is read as its weekday name): the names
      going forward through the week from `from` to `to`, each the day of that name in the period,
      as if listed ("friday to monday" on a Sunday-start period is Fri, Sat, Sun, Mon);
    - `from` today / tomorrow: forward from that day to `to`, never back to earlier days of the
      period, stopping at the period's last day if `to` is not reached;
    - `to` end: to the period's last day."""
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
    """Pilot ruling R5: `tonight` is the roster's one night-labelled shift, as the upcoming night.

    - no shift labelled night (NIGHT_LABELS), or more than one: `which_day_and_shift`;
    - a night starting at 12:00 or later: that shift on today's date;
    - a night starting 00:00-04:59: on a 7-day roster, that shift on tomorrow's date (past the end
      of the period: `day_outside_period`); on a 24-hour roster, `which_day_and_shift`;
    - a night starting 05:00-11:59: `which_day_and_shift`.
    Another shift is never substituted. (`today` with the night label keeps its plain meaning.)"""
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
    """A prior answer to the `tonight` question choosing a slot: {"slot": {"day", "shift"}} or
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
    """A shift word as compared with the roster's labels; version 1.1 reads `1st`..`4th` as
    `first`..`fourth`."""
    word = text.strip().lower()
    return ORDINALS.get(word, word)


def _label_hits(roster: Dict[str, Any], word: str) -> Set[str]:
    word = _shift_word(word)
    return {s for s, label in roster["labels"].items() if label and _shift_word(label) == word}


def running_at(roster: Dict[str, Any], clock: str) -> Optional[str]:
    """Version 1.1, section 3, corrected by version 1.6: the one shift whose span (roster.load, wrapped
    spans too) contains a clock time, or None when no shift is running then (after `close`). Without
    `close` a shift runs up to the next start and the last one wraps past midnight, so a shift is always
    running (a roster with one shift: that shift)."""
    t = minutes(clock)
    for s in roster["starts"]:
        lo, hi = roster["spans"][s]
        if (t - lo) % (24 * 60) < hi - lo:
            return s
    return None


def shift_set(roster: Dict[str, Any], shifts: Any, part_of_day: bool = True) -> Set[str]:
    """The shift starts a window's `shifts` field names: shift words, start times or `all`.

    Version 1.1, section 3: a word that is neither a roster word nor a start time and is a
    part-of-day word (PART_OF_DAY, plurals too) selects the one shift running at the table's time,
    on the window's own days (also for a stretch's `at`).

    Version 1.6: a position word (POSITIONS, `1st`..`4th` too) that is no roster word selects the shift
    at that place in the roster's operating order (`order`, roster.load), not clock order; a place the roster
    lacks is `no_such_shift`. A part-of-day word with no shift running at its time (after `close`) is
    `no_such_shift` too."""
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

    `from` missing is 00:00; `until` missing is the end of the day (24:00). Clock times are read
    on the day's own clock: "until 03:00" never reaches into the next calendar day.
    """
    s, e = roster["spans"][start]
    lo = minutes(frm) if frm else 0
    hi = _until_minutes(until)
    return s < hi and e > lo


def _until_minutes(until: Optional[str]) -> int:
    """`until` missing is the end of the day; so is `00:00` or `24:00` (version 1, section 6)."""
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
        # a range that fits no shift word is `clarify` (`time_unplaceable`). CONTRACT-GAP(overnight-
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
    last shift. The same day with the end not after the start asks `time_unplaceable`; a stretch
    that selects nothing asks `no_shift_matches`."""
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
    """`noon` / `midday` as a stretch's `at` is the clock time 12:00 (as in version 1), unless the
    roster has a shift with that word."""
    if isinstance(at, str) and at.strip().lower() in POINT_WORDS and not _label_hits(roster, at):
        return POINT_WORDS[at.strip().lower()]
    return at


def _at_shift(roster: Dict[str, Any], at: str, last: bool) -> str:
    """The shift a shift word names (the first of several with the label, or the last when `last`)."""
    # version 1.1, section 3: a stretch's `at` takes a part-of-day word on the same terms as `shifts`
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
    """The days a window removes in full (version 1, section 3, for `only_work`): a version 0 window
    with `shifts: "all"` and no times names whole days; a stretch covers a day in full when it
    selects every shift of that day."""
    if is_stretch(window):
        hours = set(stretch_hours(roster, window))
        return {d for d in roster["days"] if all((d, s) in hours for s in roster["starts"])}
    if is_whole_days(window):
        return day_set(roster, window.get("days", "all"))
    return set()


def is_whole_days(window: Dict[str, Any]) -> bool:
    """A version 0 window with `shifts: "all"` and no `from` or `until`."""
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
    """(hours, skipped): the base (`when`, or the whole period when `when` is empty) minus the
    exceptions, and the hours of the base an exception removed. Callers decide beforehand what an
    empty `when` means for their form. A stated base that the exceptions empty refuses with
    `nothing_to_do` (section 4: never falls back to the whole period)."""
    base = union_hours(roster, when) if when else list(roster["hours"])
    # ruled(empty-exception): an exception whose clock times select no shift ("except wednesday
    # before 05:00") raises `no_shift_matches` like a stated window, rather than being ignored.
    removed = set(union_hours(roster, excepts)) if excepts else set()
    hours = [h for h in base if h not in removed]
    skipped = [h for h in base if h in removed]
    if base and not hours:
        raise refusal("nothing_to_do")
    return hours, skipped
