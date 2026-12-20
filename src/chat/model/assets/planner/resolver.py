"""Name resolution: the resolver settings of contract version 0 (label guide, section 2).

PROVISIONAL. Every tunable value is a named constant in the SETTINGS block below and is documented
in README.md ("Resolver settings"). Tune them on pilot data here, in one place.

How a `said` is resolved against a list of roster entries (people or posts):

1. Normalise `said` and every entry's name (`normalise`).
2. Exact: entries whose full name equals `said`, and for people, entries whose first name equals
   `said`. One entry: resolved. Two or more (two Danas): ambiguous. A first name that only one
   person has is therefore an alias; a shared first name fits every person who has it.
3. Hebrew only, when step 2 found nothing: the leading prefix letters of the first word are
   stripped (every depth up to MAX_PREFIX_LENGTH) and step 2 is tried on each stripped form. If the
   full word is also a close spelling of an entry the stripped forms do not reach, the name
   matches both with and without the prefix: ambiguous. Otherwise one entry is resolved (no note:
   a prefix is grammar, not a misspelling) and two or more are ambiguous.
4. Close spelling: every entry gets the best similarity of any of its keys (full name, first name)
   to `said` or any stripped form. Below MIN_SIMILARITY an entry is not close. The best entry is
   used ("read as", a note) only when it beats the runner-up (whatever its similarity) by at least
   MARGIN; otherwise every entry within MARGIN of the best is a candidate and the planner asks.
   A person whose best match is short (SHORT_FUZZY_LENGTH) is marked `short`: offered, not used.
5. Nothing close: not on the roster.
"""
import unicodedata
from typing import Dict, List, Optional, Sequence, Tuple

# ======================================================================= SETTINGS (contract v0)

#: Similarity (1 - edit distance / longer length) at or above which a spelling is "close".
MIN_SIMILARITY = {"en": 0.75, "he": 0.75}
#: How far the best close entry must be ahead of the runner-up to be used without a question.
MARGIN = {"en": 0.10, "he": 0.10}
#: A `said` shorter than this (after normalisation) is only ever matched exactly.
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
APOSTROPHES = "'׳’‘`"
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
    """Hebrew: the forms of `said` with 1..MAX_PREFIX_LENGTH prefix letters removed from its first word."""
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
    """Resolve `said` against (id, name) entries of one kind ("person" or "post").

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
    """Entries that fit `said` exactly, directly or after stripping a Hebrew prefix."""
    s = normalise(said)
    ids = _exact(s, entries, kind)
    for v in strip_variants(s):
        ids += [i for i in _exact(v, entries, kind) if i not in ids]
    return ids


def script_of(text: str) -> Optional[str]:
    """The script of the first letter of `text` (the first word of its Unicode name: LATIN, HEBREW,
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
