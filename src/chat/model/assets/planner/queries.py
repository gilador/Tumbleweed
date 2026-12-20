"""Queries (label guide, section 6 "Queries") and the pairing question (section 8).

An answer is {"query": kind, "on": "roster" | "card", "rows": [...]}, rows in roster order:

- `who_is_on`, `shifts_of`: one row {post, day, shift, person} per held cell in scope.
- `who_is_free`: one row {post, day, shift, person} per free person and hour; `post` is null when
  the question names no post (free for at least one post) and a post id when it names posts.
  "Free" (as stage 1 answer.ts): the person holds no post in that hour and is available for the
  post (or for any post when none is named).
- `workload` (version 1.5): {"query", "on", "rank", "posts", "slots", "rows"}, rows {person, shifts, hours}
  (`_workload`); `posts` / `slots` the question's scope (null when it named none).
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
    """Contract-v1.5.md section 2. Per person on the roster: the cells held within the question's hours (`when`) on
    its posts (`where`; every post when absent): `shifts` the count, `hours` their length (each shift runs to the next
    start, the last one to `close` when the fixture has it: roster.load), a whole number when whole. A person holding nothing counts, with 0.
    Rows: `all` everyone, most shifts first; `most` / `fewest` everyone at that end (ties kept); `both` the most rows
    then the fewest rows, each with `end` (when everyone has the same, both ends list everyone). Ties and `all` are
    ordered by shifts, then hours (more first; fewer first at the fewest end), then roster order. Nobody holding any
    shift in scope: no rows, whatever the rank. `posts` (ids) and `slots` ({day, shift}, roster order) say the scope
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
    refusal `no_feasible_pairing` (raised here as a refusal).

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
