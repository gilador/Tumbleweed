"""Build the committed parity fixture for the free-text engine (render + planner), from the stage 2 data.

  python3 packages/core/scripts/make-free-text-fixtures.py [--data DATA]

Reads (never writes) the stage 2 data folder and writes
packages/core/src/chat/model/__tests__/__fixtures__/freeTextParity.json:

  {"fixtures": {<id>: <fixture>}, "rows": [{id, set, fixture, sentence, waiting, forms, continuation,
   render, plan, plan_continuation}], "planner_extra": [{id, fixture, waiting, forms, answers, plan}]}

`render` is the real `render_input.render(fixture, sentence)` and `plan` the real planner's
response to the row's gold forms (and `plan_continuation` to the gold forms with the continuation's
answers), both computed here with the Python sources in scripts/stage2. A row becomes
(fixture, sentence) exactly as scripts/stage2/eval/common.py `load_set` does it.
"""
import argparse
import copy
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
STAGE2 = os.path.join(REPO, "scripts", "stage2")
sys.path.insert(0, os.path.join(STAGE2, "contract"))
sys.path.insert(0, os.path.join(STAGE2, "eval"))

import render_input  # noqa: E402
from planner import plan  # noqa: E402

OUT = os.path.join(REPO, "packages", "core", "src", "chat", "model", "__tests__", "__fixtures__",
                   "freeTextParity.json")

# set -> (fixture ids to take rows from, max rows); rows with a continuation are always taken
PICK = {
    "fresh2_en": (["te_en_07", "te_en_10", "te_en_13", "te_en_15"], 14),
    "fresh2_he": (["te_he_09", "te_he_04", "te_he_11", "te_he_01"], 12),
    "test_en_wait": (["te_en_07", "te_en_08", "te_en_09"], 8),
    "test_he_wait": (["te_he_01", "te_he_05", "te_he_10"], 8),
}


def read_jsonl(path):
    with open(path, encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]


def load_fixture(data, fid):
    hits = glob.glob(os.path.join(data, "fixtures", "*", fid + ".json"))
    if not hits:
        raise SystemExit("no fixture " + fid)
    with open(hits[0], encoding="utf-8") as fh:
        return json.load(fh)


def pick(rows, fixtures, n):
    ok = [r for r in rows if r["fixture"] in fixtures]
    cont = [r for r in ok if r.get("continuation")]
    rest = [r for r in ok if not r.get("continuation")]
    # round-robin over the fixtures so each contributes
    by_fx = {f: [r for r in rest if r["fixture"] == f] for f in fixtures}
    out = list(cont)
    i = 0
    while len(out) < n and any(by_fx.values()):
        f = fixtures[i % len(fixtures)]
        if by_fx[f]:
            out.append(by_fx[f].pop(0))
        i += 1
    order = {r["id"]: k for k, r in enumerate(rows)}
    return sorted(out, key=lambda r: order[r["id"]])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=os.environ.get("STAGE2_DATA", "/Users/gilador/tumbleweed/stage2/data"))
    a = ap.parse_args()
    fixtures, rows = {}, []
    for set_name, (fx_ids, n) in PICK.items():
        for row in pick(read_jsonl(os.path.join(a.data, "sets_v11", set_name + ".jsonl")), fx_ids, n):
            fid = row["fixture"]
            if fid not in fixtures:
                fixtures[fid] = load_fixture(a.data, fid)
            fixture = copy.deepcopy(fixtures[fid])
            if row.get("waiting") is not None:  # as common.load_set
                fixture["waiting_card"] = row["waiting"]
            cont = row.get("continuation")
            rows.append({
                "id": row["id"], "set": set_name, "fixture": fid, "sentence": row["sentence"],
                "waiting": row.get("waiting"), "forms": row["forms"], "continuation": cont,
                "render": render_input.render(fixture, row["sentence"]),
                "plan": plan(copy.deepcopy(fixture), copy.deepcopy(row["forms"])),
                "plan_continuation": plan(copy.deepcopy(fixture), copy.deepcopy(row["forms"]),
                                          copy.deepcopy(cont["answers"])) if cont else None,
            })
    # invalid forms come back as the planner's own refusal
    extra = []
    base = rows[0]
    wait = next(r for r in rows if r["waiting"] is not None)
    for eid, src, forms, answers in [
        ("invalid-unknown-form", base, {"forms": [{"form": "dance", "who": [{"said": "x"}]}]}, None),
        ("invalid-not-a-list", base, {"forms": "assign"}, None),
        ("invalid-empty-object", base, {}, None),
        ("invalid-with-waiting-card", wait, {"forms": [{"form": "assign"}]}, None),
        ("bare-list-of-forms", base, base["forms"]["forms"], None),
    ] + [
        # contract version 1.2: the setting forms pass through; set_hours longer / shorter asks which_end
        ("v12-set-hours-bare", base, {"forms": [{"form": "set_hours", "start": "08:00", "end": {"bare": "04:00"}}]}, None),
        ("v12-which-end", base, {"forms": [{"form": "set_hours", "longer": "02:00"}]}, None),
        ("v12-which-end-answered", base, {"forms": [{"form": "set_hours", "longer": "02:00"}]},
         [{"reason": "which_end", "said": "", "choice": {"type": "key", "key": "end"}}]),
        ("v12-redo-and-feel", base, {"forms": [{"form": "fill_roster"}, {"form": "set_shifts", "feel": "looser"},
                                                {"form": "clear_roster"}]}, None),
        ("v12-shift-numbers", base, {"forms": [{"form": "set_shifts", "max_length": "02:00", "min_break": "03:00"}]}, None),
        ("v12-scoped-setting", base, {"forms": [{"form": "not_supported", "why": "scoped_setting", "said": "go easier on maya"}]}, None),
    ] + [
        # contract version 1.5: rename (a person or a post, in place), the workload query, work and rest together
        ("v15-rename-person", base, {"forms": [{"form": "rename", "name": {"said": "Noga"}, "store_as": "Nogi"}]}, None),
        ("v15-rename-post", base, {"forms": [{"form": "rename", "name": {"said": "Roof"}, "store_as": "Roof Deck"}]}, None),
        ("v15-rename-not-on-roster", base, {"forms": [{"form": "rename", "name": {"said": "Zebulun"}, "store_as": "Zeb"}]}, None),
        ("v15-rename-taken", base, {"forms": [{"form": "rename", "name": {"said": "Noga"}, "store_as": "Idit Levi"}]}, None),
        ("v15-rename-then-assign", base, {"forms": [
            {"form": "rename", "name": {"said": "Noga"}, "store_as": "Nogi"},
            {"form": "assign", "who": [{"said": "Nogi"}], "where": [{"said": "Landing"}],
             "when": [{"days": "all", "shifts": ["morning"]}]}]}, None),
        ("v15-workload-most", base, {"forms": [{"form": "query", "kind": "workload", "rank": "most"}]}, None),
        ("v15-workload-both-where", base, {"forms": [{"form": "query", "kind": "workload", "rank": "both",
                                                     "where": [{"said": "Landing"}]}]}, None),
        ("v15-workload-all-when", base, {"forms": [{"form": "query", "kind": "workload", "rank": "all",
                                                   "when": [{"days": "all", "shifts": ["night"]}]}]}, None),
        ("v15-set-shifts-work-rest", base, {"forms": [{"form": "set_shifts", "length": "04:00", "min_break": "08:00"}]}, None),
    ]:
        fixture = copy.deepcopy(fixtures[src["fixture"]])
        if src["waiting"] is not None:
            fixture["waiting_card"] = src["waiting"]
        extra.append({"id": eid, "fixture": src["fixture"], "waiting": src["waiting"], "forms": forms,
                      "answers": answers, "plan": plan(fixture, copy.deepcopy(forms), copy.deepcopy(answers))})
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump({"source": "scripts/stage2 render_input + planner over sets_v11 rows; see "
                             "packages/core/scripts/make-free-text-fixtures.py",
                   "fixtures": fixtures, "rows": rows, "planner_extra": extra},
                  fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    print("%d rows, %d fixtures, %d extra -> %s (%d bytes)" % (len(rows), len(fixtures), len(extra), OUT,
                                                               os.path.getsize(OUT)))


if __name__ == "__main__":
    main()
