"""References, creation and removal (label guide, sections 2 and 3).

Every name is resolved against the roster of the fixture (resolver.py). A reference that carries
`id` binds it to what it resolved to and how (exact, close spelling, answered, created), so a later
`same_as` reaches the same entry and is treated exactly like the first mention (section 2).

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
    """The prior answer to `reason` about `said` as {"type": "use"|"create", "entry"|"name": ...}."""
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
    """The entry a reference names, or a question / refusal (section 2's table). `put` is true where
    the person is being put on a shift: an unknown name there asks `offer_add` (section 3).
    `removed` (the `who` of a version 1 `replace`): a person on the roster when the request started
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
    it, `rename_entity`) and, exactly only, still by its old one. None when no old name fits."""
    old = ctx.get("renamed", {}).get(kind)
    if not old:
        return None
    r = resolver.resolve(said, old, kind)
    return r if r["status"] == "exact" else None


#: Version 1.1, section 5: pronouns that may stand for a person without a `same_as` link.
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
    """Version 1.1, section 5: for a person reference with no `id`, no `same_as` and a pronoun as
    `said`, the one person reference of the nearest earlier form that names people, when it names
    exactly one; otherwise None (the pronoun is looked up as a name, as before).
    ruled(pronoun-nearest): "the nearest earlier form" is the nearest earlier form that names a
    person in `who` (or `name` of add_person / ensure_person / remove_person); forms naming no
    person are passed over. If that form names two people or a group, there is no fallback (an
    earlier form further back is not tried).
    ruled(pronoun-name): a `said` that is exactly a roster person's name (e.g. "בלה", which is also
    ב + לה) is that person, not a pronoun."""
    # an `id` given only because a later `same_as` named this reference (validate.NAME_LINK) does not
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
    """The pronoun reaches what its antecedent resolved to, exactly as a `same_as` link would. An
    antecedent in a form refused before any lookup (version 1.1, sections 1 and 2) is looked up here."""
    got = ctx["resolved"].get(id(earlier))
    deferred = ctx.get("deferred_refs", {}).get(id(earlier))
    if got is None and deferred is not None:
        got = resolve_ref(ctx, deferred[0], "person", put, removed)
    if isinstance(got, Outcome):
        raise refusal(got.response["reason"], ref["said"])
    if got is None:
        # ruled(pronoun-unresolved): an antecedent never looked up: not done, `not_on_roster`
        raise refusal("not_on_roster", ref["said"])
    if got not in _live(ctx, "person") and not _was_on_roster(ctx, "person", got, removed):
        raise refusal("not_on_roster", ref["said"])
    ctx["resolved"][id(ref)] = got
    if "id" in ref:
        # a name link (validate.link_same_as_by_name) to this pronoun: a later `same_as` reaches what
        # the antecedent reached
        ctx["bound"][ref["id"]] = {"kind": "person", "id": got, "how": ctx.get("how", {}).get(id(earlier), "exact"),
                                   "said": earlier["said"]}
    return got


def _offer_add(ctx: Dict, ref: Dict) -> str:
    """Section 3: an unknown person being put on a shift. Asks `offer_add` with create(<name>); with
    that answer given, the person is staged and the sentence continues. A staged person that no
    surviving change uses is not added.

    CONTRACT-GAP(offer-add-name): the offered name is `said` capitalised (section 3's storing rule);
    for Hebrew, an attached prefix cannot be told from the name without the roster, so it stays in
    the offered name. A gold `create` may list the accepted spellings."""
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
    """People named by a `who` list; `{"group": "all"}` is everyone on the roster minus its except."""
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
    later. Each is kept as a stand-in copy: an `id` given there is looked up by the first later
    `same_as` to it (and an unlinked pronoun reaching it), with that later form's terms."""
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
    is not on the roster; every reference that can be resolved is bound, so a later `same_as` still
    reaches it when this form is not done. The first refusal is raised at the end. `put` is for the
    people of `who`; the person of `with` (version 1 `replace`) is always being put on shifts."""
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
    """What a "Not done" line names: people and posts as roster ids or `new:` keys where they were
    resolved, `all` for a group, otherwise the name as said."""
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
    (R10) ask about a name typed in another script. Answers to `create_or_reuse`: `create`, `use`
    an entry, or `text` that is an entry's exact roster spelling."""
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
        # D2; ensure-several-close (ruled, reading kept): `use` for every close entry.
        choices = [{"create": store_as}] + _use_choices(ctx, r["close"], "person")
        raise question("create_or_reuse", choices, said)
    if resolver.cross_script(said, people):
        # R10: a name in a script none of the roster's names use cannot be matched and is not assumed
        # new. One listed choice, create(name); a typed answer may name an existing entry instead.
        raise question("create_or_reuse", [{"create": store_as}], said)
    _bind(ctx, ref, "person", _new_key(ctx, "person", store_as, "ensure_person"), "created")


def add_entity(ctx: Dict, form: Dict, kind: str) -> None:
    """`add_person` / `add_post`: never reuses. Exactly on the roster: not done, but the reference is
    bound to that entry, so a later mention still reaches it (rule 4: "an earlier form that found the
    person already there still satisfies a later reference"). Similar: created with a
    `similar_exists` note (D7; add-post-similar ruled: posts too). add-person-alias (ruled): a unique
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
    """`remove_person` / `remove_post`. A close spelling asks first (D1), also when reached through
    `same_as` from a first mention that was read as a close spelling (section 2).
    remove-post-close (ruled, reading kept): posts ask the same way."""
    ref = form["name"]
    reason = KIND_QUESTION[kind]
    if "same_as" in ref:
        eid = resolve_ref(ctx, ref, kind)
        b = ctx["bound"].get(ref["same_as"])  # read after: a deferred id is bound by this lookup
        if b and b["how"] == "close" and _answered_use(ctx, reason, b["said"], kind) != eid:
            raise question(reason, [{"use": eid}], b["said"])
    elif kind == "person" and pronoun_antecedent(ctx, ref) is not None:
        # version 1.1, section 5: an unlinked pronoun is treated exactly as a `same_as` link.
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
    """A prior answer to the `person_or_post` question about `said`: {"choice": {"key": "person"|"post"}}."""
    key = resolver.normalise(said)
    for a in ctx["answers"]:
        if a.get("reason") == "person_or_post" and resolver.normalise(a.get("said") or "") == key:
            c = a.get("choice") if isinstance(a.get("choice"), dict) else {}
            if c.get("key") in ("person", "post"):
                return c["key"]
    return None


def _rename_target(ctx: Dict, ref: Dict):
    """(kind, entry) the `name` of a `rename` reaches (contract-v1.5.md section 1). A `same_as` and an unlinked
    pronoun reach what they reach elsewhere. Otherwise the name is looked up among the people and the posts, with
    the `said` rules of `remove_person`: one entry exactly is used; a close spelling or two entries ask
    (which_person / which_post); nothing is `not_on_roster` (never an offer to add).
    ruled(rename-both): a name found among the people and among the posts asks `person_or_post`, unless exactly one
    of the two lookups is exact (then that one), or an answer to `person_or_post` says which."""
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
    """The words that found the entry: the reference's `said`, or for a `same_as` / an unlinked pronoun the `said` of
    the mention it reaches."""
    if "same_as" in ref and ref["same_as"] in ctx["bound"]:
        return ctx["bound"][ref["same_as"]]["said"]
    if "same_as" not in ref:
        earlier = pronoun_antecedent(ctx, ref)
        if earlier is not None:
            return earlier.get("said", ref["said"])
    return ref["said"]


def _new_name(current: str, said: str, store_as: str) -> str:
    """Version 1.5, ruled(rename-part): when `store_as` is one word and `said` (or a Hebrew prefix-stripped form of
    it) is a run of whole words of the current name but not all of it, that run is replaced and the rest kept
    ("Main Gate", said "gate", store_as "Entrance" -> "Main Entrance"); a one-word `said` that is a close spelling of
    one word of the name replaces that word. Otherwise `store_as` is the whole new name."""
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
    # a one-word `said` read by a close spelling ("Yosf" for "Yosef Cohen", after the question): the one word of the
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
    changes. Refused `already_on_roster` when another entry of the same kind has the new name (full name, compared
    after normalising), `nothing_to_do` when the name is already exactly the new one. A later form finds the entry by
    `same_as`, by its new name, and (exactly) by its old one.
    ruled(rename-part): a one-word `store_as` for a name said as part of a longer entry name replaces only that part
    ("Yosef" on "Yosef Cohen" to "Yossi" is "Yossi Cohen"; `_new_name`)."""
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
