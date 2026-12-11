"""S1a: verify-public (design 3.5, 14.1.6). Each D-09 violation is caught on a synthetic snapshot; tiny passes.

Snapshots here are built by copying `snapshots/tiny` into tmp and rewriting rows by hand, because the writer itself refuses
most of these violations. `rewrite` recomputes the file hashes, so the hash check is not what catches them.
"""
import copy
import gzip as gz_mod
import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from ubograph import cli, privacy
from ubograph import snapshot as sn
from ubograph.canonical import canonical
from ubograph.fixtures import tiny

REPO = Path(__file__).resolve().parent.parent
TINY = REPO / "snapshots" / "tiny"
SENTINEL = "SENTINEL-Jane-Q-Citizen-1971"
KINDS = {"Company": "node", "Entity": "node", "Person": "node", "CONTROLS": "rel", "MAYBE_SAME": "rel", "OFFICER_OF": "rel"}


def load(root, label):
    group = "nodes" if KINDS[label] == "node" else "rels"
    return [json.loads(l) for l in (Path(root) / group / (label + ".jsonl")).read_text(encoding="utf-8").splitlines()]


def rewrite(root, **changes):
    """Replace the rows of some labels (sorted by id), then fix every hash and count in the manifest."""
    root = Path(root)
    m = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    for f in m["files"]:
        if f["label"] in changes:
            rows = sorted(changes[f["label"]], key=lambda r: r["id"])
            blob = "".join(canonical(r) + "\n" for r in rows).encode("utf-8")
            (root / f["path"]).write_bytes(blob)
            f["rows"] = len(rows)
            f["sha256"] = hashlib.sha256(blob).hexdigest()
            m["counts"]["nodes" if f["kind"] == "node" else "rels"][f["label"]] = len(rows)
    (root / "manifest.json").write_text(json.dumps(m, indent=2) + "\n", encoding="utf-8")


@pytest.fixture
def snap(tmp_path):
    out = tmp_path / "snap"
    shutil.copytree(TINY, out)
    return out


def codes(problems):
    return sorted({p.split(":", 1)[0] for p in problems})


def test_the_committed_tiny_snapshot_passes():
    assert privacy.verify_public(TINY) == []
    assert privacy.verify_public(TINY, strict=False) == []


def test_a_copy_of_tiny_passes_and_a_gz_build_passes(snap, tmp_path):
    assert privacy.verify_public(snap) == []
    nodes, rels = tiny.tiny_rows()
    out = tmp_path / "gz"
    sn.write_snapshot(out, name="tiny", kind="invented", preset="tiny", nodes=nodes, rels=rels, persons="scoped", source=None,
                      officers_source="invented", created_at=tiny.CREATED_AT, builder=tiny.BUILDER, gz=True)
    assert privacy.verify_public(out) == []


def test_accepts_str_and_path(snap):
    assert privacy.verify_public(str(snap)) == privacy.verify_public(snap) == []


# ---- Person violations ----

def test_extra_person_key_is_caught_and_its_value_is_not_echoed(snap):
    persons = load(snap, "Person")
    persons[0]["name"] = SENTINEL
    rewrite(snap, Person=persons)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("schema:") and "Person p:P1" in p and "name" in p for p in problems), problems
    assert SENTINEL not in "\n".join(problems)


# S1r: nationality and country_of_residence moved from this list to the allow-list (owner rulings 14 Nov); their own tests are below.
@pytest.mark.parametrize("key", ["date_of_birth", "address", "occupation"])
def test_each_forbidden_person_field_is_caught(snap, key):
    persons = load(snap, "Person")
    persons[1][key] = SENTINEL
    rewrite(snap, Person=persons)
    problems = privacy.verify_public(snap)
    assert "schema" in codes(problems) and SENTINEL not in "\n".join(problems)


def test_real_looking_person_display_is_caught(snap):
    persons = load(snap, "Person")
    persons[0]["display"] = "Jane Citizen"
    rewrite(snap, Person=persons)
    problems = privacy.verify_public(snap)
    assert "schema" in codes(problems) and "Jane" not in "\n".join(problems)


def test_person_with_two_rels_is_caught(snap):
    controls = load(snap, "CONTROLS")
    extra = copy.deepcopy(controls[0])
    extra.update(id="r:900", src="p:P1", dst="c:ZZ000120")
    controls.append(extra)
    rewrite(snap, CONTROLS=controls)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("person.rels:") and "p:P1" in p and "2" in p for p in problems), problems


def test_person_with_no_rel_is_caught(snap):
    persons = load(snap, "Person") + [{"id": "p:P9", "display": "Person B", "kind": "individual"}]
    rewrite(snap, Person=persons)
    assert any(p.startswith("person.rels:") and "p:P9" in p for p in privacy.verify_public(snap))


def test_person_with_one_controls_and_one_officer_of_is_caught(snap):
    officer = load(snap, "OFFICER_OF")
    officer.append({"id": "o:900", "src": "p:P1", "dst": "c:ZZ000102", "role": "director", "role_class": "director",
                    "nominee": False, "appointed_on": None})
    rewrite(snap, OFFICER_OF=officer)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("person.rels:") and "p:P1" in p for p in problems), problems


def test_officer_person_with_a_controls_rel_is_caught(snap):
    persons = load(snap, "Person")
    persons[0]["kind"] = "officer"  # P1 holds a CONTROLS rel
    rewrite(snap, Person=persons)
    assert any(p.startswith("person.kind:") and "p:P1" in p for p in privacy.verify_public(snap))


def test_psc_person_with_an_officer_of_rel_is_caught(snap):
    persons = load(snap, "Person")
    next(p for p in persons if p["id"] == "p:P5")["kind"] = "individual"  # P5 holds an OFFICER_OF rel
    rewrite(snap, Person=persons)
    assert any(p.startswith("person.kind:") and "p:P5" in p for p in privacy.verify_public(snap))


def test_a_person_is_never_a_destination(snap):
    controls = load(snap, "CONTROLS")
    controls.append({"id": "r:901", "src": "c:ZZ000101", "dst": "p:P1", "strength": 1, "bands": ["other"],
                     "held_via": ["direct"], "notified_on": None})
    rewrite(snap, CONTROLS=controls)
    assert privacy.verify_public(snap)  # schema (dst must be a company) and the dangling check both object


# ---- Entity violations ----

def test_named_entity_without_number_is_caught(snap):
    entities = load(snap, "Entity")
    e = next(e for e in entities if e["id"] == "e:E1")
    e["reg_number"] = None
    rewrite(snap, Entity=entities)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("entity.named_without_number:") and "e:E1" in p for p in problems), problems
    assert "Cedar" not in "\n".join(problems)


def test_blank_number_counts_as_no_number(snap):
    entities = load(snap, "Entity")
    next(e for e in entities if e["id"] == "e:E1")["reg_number"] = "  "
    rewrite(snap, Entity=entities)
    assert "entity.named_without_number" in codes(privacy.verify_public(snap))


def test_officer_entity_without_number_but_with_a_name_is_caught(snap):
    entities = load(snap, "Entity")
    next(e for e in entities if e["id"] == "e:E5")["name"] = "Some Firm Limited"
    rewrite(snap, Entity=entities)
    assert any(p.startswith("entity.named_without_number:") and "e:E5" in p for p in privacy.verify_public(snap))


def test_officer_entity_without_number_with_two_rels_is_caught(snap):
    officer = load(snap, "OFFICER_OF")
    officer.append({"id": "o:901", "src": "e:E5", "dst": "c:ZZ000120", "role": "corporate-secretary",
                    "role_class": "secretary", "nominee": False, "appointed_on": None})
    rewrite(snap, OFFICER_OF=officer)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("entity.officer_rels:") and "e:E5" in p and "2" in p for p in problems), problems


def test_officer_entity_without_number_with_a_maybe_same_is_caught(snap):
    maybe = load(snap, "MAYBE_SAME") + [{"id": "m:900", "src": "e:E5", "dst": "c:ZZ000120", "score": 950, "basis": "number"}]
    rewrite(snap, MAYBE_SAME=maybe)
    assert "entity.officer_rels" in codes(privacy.verify_public(snap))


def test_officer_entity_without_number_and_no_rel_is_caught(snap):
    officer = [r for r in load(snap, "OFFICER_OF") if r["src"] != "e:E5"]
    rewrite(snap, OFFICER_OF=officer)
    assert "entity.officer_rels" in codes(privacy.verify_public(snap))


def test_officer_entity_with_a_number_may_have_many_rels(snap):
    # e:E4 has a number and two OFFICER_OF rels in tiny: allowed, it is a corporate secretary firm
    assert sum(1 for r in load(snap, "OFFICER_OF") if r["src"] == "e:E4") == 2
    assert privacy.verify_public(snap) == []


# ---- strings that point at a person ----

@pytest.mark.parametrize("field,value", [("country", "/officers/abc123/appointments"), ("country", "see appointments"),
                                         ("reg_number", "x/officers/9")])
def test_forbidden_strings_in_an_entity_row_are_caught(snap, field, value):
    entities = load(snap, "Entity")
    next(e for e in entities if e["id"] == "e:E1")[field] = value
    rewrite(snap, Entity=entities)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("string.forbidden:") and "e:E1" in p and field in p for p in problems), problems
    assert value not in "\n".join(problems)


def test_forbidden_string_in_a_rel_row_is_caught(snap):
    officer = load(snap, "OFFICER_OF")
    officer[0]["role"] = "appointments"  # slug-valid, so only this check can catch it
    rewrite(snap, OFFICER_OF=officer)
    assert "string.forbidden" in codes(privacy.verify_public(snap))


def test_forbidden_string_in_a_list_value_is_caught(snap):
    companies = load(snap, "Company")
    companies[0]["statements"] = ["appointments"]
    rewrite(snap, Company=companies)
    assert "string.forbidden" in codes(privacy.verify_public(snap))


def test_a_path_in_a_name_is_caught_but_the_plain_word_in_a_company_name_is_not(snap):
    companies = load(snap, "Company")
    companies[0]["name"] = "Dental Appointments Ltd"  # ordinary names may contain this word
    rewrite(snap, Company=companies)
    assert privacy.verify_public(snap) == []
    companies[0]["name"] = "x /officers/abc/appointments"
    rewrite(snap, Company=companies)
    assert "string.forbidden" in codes(privacy.verify_public(snap))
    companies[0]["name"] = "x /appointments"
    rewrite(snap, Company=companies)
    assert "string.forbidden" in codes(privacy.verify_public(snap))


def test_forbidden_string_in_the_manifest_is_caught(snap):
    m = json.loads((snap / "manifest.json").read_text())
    m["name"] = "tiny /officers/x"
    (snap / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    assert "string.forbidden" in codes(privacy.verify_public(snap))


# ---- invented snapshots do not need Git or live-source metadata ----

def real_manifest(snap):
    """Keep legacy fixture call sites on the only supported manifest contract."""
    assert json.loads((snap / "manifest.json").read_text())["kind"] == "invented"


def git(root, *args):
    subprocess.run(["git", "-C", str(root), *args], check=True, capture_output=True)


def test_invented_snapshot_passes_in_a_git_worktree_without_source_exemptions(tmp_path):
    repo = tmp_path / "repo"
    (repo / "snapshots").mkdir(parents=True)
    git(repo, "init", "-q")
    snap = repo / "snapshots" / "demo"
    shutil.copytree(TINY, snap)
    assert privacy.verify_public(snap) == []
    assert privacy.verify_public(snap, strict=False) == []


# ---- structure and robustness ----

def test_counts_mode_with_person_rows_is_caught(snap):
    m = json.loads((snap / "manifest.json").read_text())
    m["privacy"] = {"persons": "counts"}
    (snap / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    assert privacy.verify_public(snap)  # Person rows, person rels and the missing count keys are all violations


def test_dangling_endpoint_is_caught(snap):
    controls = load(snap, "CONTROLS")
    controls[0]["dst"] = "c:ZZ999999"
    rewrite(snap, CONTROLS=controls)
    assert any(p.startswith("integrity:") and "CONTROLS r:001" in p and "dst" in p for p in privacy.verify_public(snap))


def test_company_with_an_address_key_is_caught(snap):
    companies = load(snap, "Company")
    companies[0]["address"] = SENTINEL
    rewrite(snap, Company=companies)
    problems = privacy.verify_public(snap)
    assert "schema" in codes(problems) and SENTINEL not in "\n".join(problems)


def test_hash_mismatch_is_caught_in_strict_mode_only(snap):
    m = json.loads((snap / "manifest.json").read_text())
    next(f for f in m["files"] if f["label"] == "Person")["sha256"] = "f" * 64
    (snap / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    assert any(x.startswith("manifest.sha256:") for x in privacy.verify_public(snap))
    assert privacy.verify_public(snap, strict=False) == []


def test_missing_manifest_missing_file_and_garbage_never_raise(snap, tmp_path):
    assert any(p.startswith("manifest:") for p in privacy.verify_public(tmp_path / "nowhere"))
    (snap / "nodes" / "Entity.jsonl").write_text("{not json\n")
    assert any(p.startswith("files:") for p in privacy.verify_public(snap))
    (snap / "nodes" / "Entity.jsonl").unlink()
    assert any(p.startswith("files:") for p in privacy.verify_public(snap))
    (snap / "manifest.json").write_text("{{{")
    assert any(p.startswith("manifest:") for p in privacy.verify_public(snap))


def test_non_object_rows_do_not_raise(snap):
    (snap / "nodes" / "Person.jsonl").write_text('[1,2]\n"x"\n')
    assert privacy.verify_public(snap)


def test_a_violation_message_never_holds_a_row_value(snap):
    persons = load(snap, "Person")
    persons[0].update(name=SENTINEL, date_of_birth=SENTINEL)
    entities = load(snap, "Entity")
    entities[0]["country"] = "/officers/" + SENTINEL
    rewrite(snap, Person=persons, Entity=entities)
    assert SENTINEL not in "\n".join(privacy.verify_public(snap))


# ---- S1a-fix B1: any file the manifest does not name is a violation ----

def gz_build(out, overwrite=False):
    nodes, rels = tiny.tiny_rows()
    sn.write_snapshot(out, name="tiny", kind="invented", preset="tiny", nodes=nodes, rels=rels, persons="scoped", source=None,
                      officers_source="invented", created_at=tiny.CREATED_AT, builder=tiny.BUILDER, gz=True,
                      overwrite=overwrite)


def test_a_stale_jsonl_next_to_a_gz_build_is_caught(snap):
    # a jsonl build, then a gz rebuild over the same folder: the old Person file is never deleted and still ships
    (snap / "nodes" / "Person.jsonl").write_text('{"id":"p:P1","name":"%s"}\n' % SENTINEL, encoding="utf-8")
    gz_build(snap, overwrite=True)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("files.unlisted:") and "nodes/Person.jsonl" in p for p in problems), problems
    assert SENTINEL not in "\n".join(problems)


def test_a_stale_gz_next_to_a_jsonl_manifest_is_caught(snap):
    (snap / "rels" / "CONTROLS.jsonl.gz").write_bytes(b"stale")
    assert any(p.startswith("files.unlisted:") and "rels/CONTROLS.jsonl.gz" in p for p in privacy.verify_public(snap))


@pytest.mark.parametrize("rel", ["debug.json", "notes.txt", "nodes/debug.log", "extra/deep/Person.jsonl", ".hidden"])
def test_any_other_file_in_the_folder_is_caught(snap, rel):
    target = snap / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(SENTINEL, encoding="utf-8")
    problems = privacy.verify_public(snap)
    assert any(p.startswith("files.unlisted:") and rel in p for p in problems), problems
    assert SENTINEL not in "\n".join(problems)


def test_an_unlisted_file_with_an_odd_name_is_caught_without_its_name(snap):
    (snap / ("Jane Citizen 1971 " + SENTINEL + ".json")).write_text("{}", encoding="utf-8")
    problems = privacy.verify_public(snap)
    assert any(p.startswith("files.unlisted:") for p in problems)
    assert "Jane" not in "\n".join(problems) and SENTINEL not in "\n".join(problems)


@pytest.mark.parametrize("name", ["abcdefghijklmnopqrstuvwxyz0.json", "cache/Abcdefghijklmnopqrstuvwxy_0.json", "psc-abcdefghijklmnopqrstuvwxyz0.txt"])
def test_an_unlisted_file_named_like_a_ch_key_is_caught_without_its_name(snap, name):
    (snap / name).parent.mkdir(exist_ok=True)
    (snap / name).write_text("{}", encoding="utf-8")
    problems = privacy.verify_public(snap)
    assert any(p.startswith("files.unlisted:") for p in problems)
    assert "abcdefghijklmnopqrstuvwxy" not in "\n".join(problems).lower()


def test_an_unlisted_file_is_caught_in_no_strict_mode_too(snap):
    (snap / "debug.json").write_text("{}", encoding="utf-8")
    assert any(p.startswith("files.unlisted:") for p in privacy.verify_public(snap, strict=False))


def test_empty_folders_and_the_listed_files_are_fine(snap):
    (snap / "empty").mkdir()
    assert privacy.verify_public(snap) == []


def test_a_symlink_in_the_folder_is_caught(snap, tmp_path):
    outside = tmp_path / "outside.json"
    outside.write_text("{}", encoding="utf-8")
    (snap / "link.json").symlink_to(outside)
    assert any(p.startswith("files.unlisted:") for p in privacy.verify_public(snap))


def test_a_manifest_that_points_at_a_wrong_name_leaves_the_real_file_unlisted(snap):
    m = json.loads((snap / "manifest.json").read_text())
    next(f for f in m["files"] if f["label"] == "Person")["path"] = "nodes/%s.jsonl" % SENTINEL
    (snap / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    problems = privacy.verify_public(snap)
    assert any(p.startswith("files.unlisted:") and "nodes/Person.jsonl" in p for p in problems), problems
    assert SENTINEL not in "\n".join(problems)


# ---- S1a-fix B2: a placeholder registration number is not a number ----

@pytest.mark.parametrize("number", ["N/A", "NA", "NONE", "UNKNOWN", "0", "00000000", "-", " ", "n/a"])
def test_a_placeholder_number_does_not_let_a_name_ship(snap, number):
    entities = load(snap, "Entity")
    e = next(e for e in entities if e["id"] == "e:E1")
    e["reg_number"] = number
    e["name"] = "Jane Citizen"
    rewrite(snap, Entity=entities)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("entity.named_without_number:") and "e:E1" in p for p in problems), problems
    assert "Jane" not in "\n".join(problems)


def test_a_placeholder_number_on_an_officer_entity_is_treated_as_no_number(snap):
    entities = load(snap, "Entity")
    e = next(e for e in entities if e["id"] == "e:E5")
    e["reg_number"] = "N/A"
    rewrite(snap, Entity=entities)
    officer = load(snap, "OFFICER_OF") + [{"id": "o:902", "src": "e:E5", "dst": "c:ZZ000120", "role": "corporate-secretary",
                                           "role_class": "secretary", "nominee": False, "appointed_on": None}]
    rewrite(snap, OFFICER_OF=officer)
    assert "entity.officer_rels" in codes(privacy.verify_public(snap))


def test_a_real_number_with_a_name_is_still_fine(snap):
    assert next(e for e in load(snap, "Entity") if e["id"] == "e:E1")["reg_number"] == "B100"
    assert privacy.verify_public(snap) == []


# ---- S1a-fix S1: a message never repeats a row or manifest value, not even through the id ----

def test_a_malformed_person_id_is_not_echoed(snap):
    persons = load(snap, "Person") + [{"id": "p:" + SENTINEL, "display": "Person A", "kind": "individual"}]
    rewrite(snap, Person=persons)
    problems = privacy.verify_public(snap)
    text = "\n".join(problems)
    assert SENTINEL not in text and "Jane" not in text
    assert any(p.startswith("schema:") and "Person line" in p and "id" in p for p in problems), problems


def test_a_malformed_id_with_two_rels_names_a_line_not_the_id(snap):
    persons = load(snap, "Person")
    persons.append({"id": "p:" + SENTINEL, "display": "Person A", "kind": "individual"})
    rewrite(snap, Person=persons)
    text = "\n".join(privacy.verify_public(snap))
    assert SENTINEL not in text
    assert "person.rels: Person line" in text


def test_a_malformed_relationship_id_and_endpoints_are_not_echoed(snap):
    controls = load(snap, "CONTROLS")
    controls.append({"id": "r:" + SENTINEL, "src": "e:" + SENTINEL, "dst": "p:" + SENTINEL, "strength": 1,
                     "bands": ["other"], "held_via": ["direct"], "notified_on": None})
    rewrite(snap, CONTROLS=controls)
    text = "\n".join(privacy.verify_public(snap))
    assert text and SENTINEL not in text


def test_a_non_string_id_is_not_echoed(snap):
    persons = load(snap, "Person")
    persons[0]["id"] = ["x", SENTINEL]
    (snap / "nodes" / "Person.jsonl").write_text("".join(json.dumps(p) + "\n" for p in persons), encoding="utf-8")
    assert SENTINEL not in "\n".join(privacy.verify_public(snap, strict=False))


def test_an_unknown_key_name_is_not_echoed_but_a_known_forbidden_one_is_named(snap):
    persons = load(snap, "Person")
    persons[0][SENTINEL] = "x"
    persons[1]["date_of_birth"] = "1971-01-01"
    rewrite(snap, Person=persons)
    problems = privacy.verify_public(snap)
    text = "\n".join(problems)
    assert SENTINEL not in text and "1971" not in text
    assert any("date_of_birth" in p for p in problems)


def test_manifest_values_are_not_echoed(snap):
    m = json.loads((snap / "manifest.json").read_text())
    m["format"] = SENTINEL
    m[SENTINEL] = SENTINEL
    next(f for f in m["files"] if f["label"] == "Company")["path"] = "nodes/" + SENTINEL
    m["files"][0]["rows"] = SENTINEL
    (snap / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    problems = privacy.verify_public(snap)
    assert any(p.startswith("manifest:") for p in problems)
    assert SENTINEL not in "\n".join(problems)


@pytest.mark.parametrize("field, value", [("format", SENTINEL), ("kind", SENTINEL), ("preset", SENTINEL), ("name", 5),
                                          ("privacy", {"persons": SENTINEL}), ("counts", SENTINEL), ("files", SENTINEL),
                                          ("source", SENTINEL), ("builder", SENTINEL), ("created_at", SENTINEL)])
def test_a_bad_manifest_field_gives_a_message_without_the_value(snap, field, value):
    m = json.loads((snap / "manifest.json").read_text())
    m[field] = value
    (snap / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    problems = privacy.verify_public(snap)
    assert any(p.startswith("manifest:") for p in problems), problems
    assert SENTINEL not in "\n".join(problems)


def test_a_manifest_file_path_is_not_echoed_when_the_file_cannot_be_read(snap):
    m = json.loads((snap / "manifest.json").read_text())
    next(f for f in m["files"] if f["label"] == "Person")["path"] = "nodes/%s.jsonl" % SENTINEL
    (snap / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    assert SENTINEL not in "\n".join(privacy.verify_public(snap))
    (snap / "nodes" / ("%s.jsonl" % SENTINEL)).write_bytes(b"\xff\xfe")
    assert SENTINEL not in "\n".join(privacy.verify_public(snap))


def test_a_bad_row_gives_its_file_line_and_field_never_the_value(snap):
    companies = load(snap, "Company")
    companies[0]["status"] = SENTINEL + " has spaces"
    rewrite(snap, Company=companies)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("schema:") and "status" in p for p in problems), problems
    assert SENTINEL not in "\n".join(problems)


# ---- S1a-fix S4: an officer Entity with no number must hold exactly one OFFICER_OF ----

def test_officer_entity_without_number_holding_only_a_controls_is_caught(snap):
    officer = [r for r in load(snap, "OFFICER_OF") if r["src"] != "e:E5"]
    rewrite(snap, OFFICER_OF=officer)
    controls = load(snap, "CONTROLS") + [{"id": "r:903", "src": "e:E5", "dst": "c:ZZ000120", "strength": 1,
                                          "bands": ["other"], "held_via": ["direct"], "notified_on": None}]
    rewrite(snap, CONTROLS=controls)
    problems = privacy.verify_public(snap)
    assert any(p.startswith("entity.officer_rels:") and "e:E5" in p for p in problems), problems


def test_officer_entity_without_number_holding_only_a_maybe_same_is_caught(snap):
    officer = [r for r in load(snap, "OFFICER_OF") if r["src"] != "e:E5"]
    rewrite(snap, OFFICER_OF=officer)
    maybe = load(snap, "MAYBE_SAME") + [{"id": "m:901", "src": "e:E5", "dst": "c:ZZ000120", "score": 900, "basis": "number"}]
    rewrite(snap, MAYBE_SAME=maybe)
    assert "entity.officer_rels" in codes(privacy.verify_public(snap))


# ---- S1a-fix S5: duplicate ids ----

def test_a_duplicate_person_row_is_caught(snap):
    persons = load(snap, "Person")
    dup = copy.deepcopy(persons[0])
    dup["display"] = "Person Z"
    rewrite(snap, Person=persons + [dup])
    problems = privacy.verify_public(snap)
    assert "schema: Person file has duplicate ids" in problems, problems


def test_a_duplicate_controls_row_is_caught(snap):
    controls = load(snap, "CONTROLS")
    rewrite(snap, CONTROLS=controls + [copy.deepcopy(controls[0])])
    assert "schema: CONTROLS file has duplicate ids" in privacy.verify_public(snap)


def test_a_duplicate_malformed_id_is_caught_without_printing_it(snap):
    persons = load(snap, "Person")
    bad = {"id": "p:" + SENTINEL, "display": "Person A", "kind": "individual"}
    rewrite(snap, Person=persons + [bad, copy.deepcopy(bad)])
    problems = privacy.verify_public(snap)
    assert "schema: Person file has duplicate ids" in problems
    assert SENTINEL not in "\n".join(problems)


def test_the_same_id_in_two_files_is_caught(snap):
    entities = load(snap, "Entity")
    e = copy.deepcopy(entities[0])
    companies = load(snap, "Company")
    companies[0]["id"] = e["id"]
    rewrite(snap, Company=companies)
    assert any(p.startswith("schema:") and "more than one file" in p for p in privacy.verify_public(snap))


# ---- the command ----

def test_cli_verify_public_exit_codes(snap, capsys):
    assert cli.main(["verify-public", str(TINY)]) == 0
    out = capsys.readouterr().out
    assert "ok" in out.lower()
    persons = load(snap, "Person")
    persons[0]["name"] = SENTINEL
    rewrite(snap, Person=persons)
    assert cli.main(["verify-public", str(snap)]) == 1
    cap = capsys.readouterr()
    assert "Person p:P1" in cap.out + cap.err and SENTINEL not in cap.out + cap.err
    assert cli.main(["verify-public"]) == 2
    assert cli.main(["verify-public", str(snap), "--bogus"]) == 2
    assert cli.main(["verify-public", str(snap / "missing")]) == 1


def test_cli_no_strict_flag(snap):
    entities = load(snap, "Entity")
    next(e for e in entities if e["id"] == "e:E1")["country"] = "Luxembourg"
    rewrite(snap, Entity=entities)
    m = json.loads((snap / "manifest.json").read_text())
    next(f for f in m["files"] if f["label"] == "Person")["sha256"] = "e" * 64
    (snap / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    assert cli.main(["verify-public", str(snap)]) == 1
    assert cli.main(["verify-public", str(snap), "--no-strict"]) == 0


def test_verify_public_is_no_longer_a_stub():
    from ubograph import stubs
    assert not stubs.is_stub(privacy.verify_public) and not stubs.is_stub(privacy.cmd_verify_public)


# ---- S1a-fix2 N2: a Person's display must match its kind (design 3.5.2) ----
def _set_person(snap, pid, **fields):
    persons = load(snap, "Person")
    next(p for p in persons if p["id"] == pid).update(fields)
    rewrite(snap, Person=persons)


def _display_problems(snap):
    return [p for p in privacy.verify_public(snap) if p.startswith("person.display:")]


@pytest.mark.parametrize("pid,display", [
    ("p:P5", "Person Q"),               # an officer shown as a controller
    ("p:P5", "Protected person"),
    ("p:P1", "Director A"),             # a controller shown as an officer
    ("p:P1", "Protected person"),       # an individual shown as protected
    ("p:P4", "Person A"),               # a protected person shown as a plain person
    ("p:P4", "Secretary B"),
])
def test_display_that_does_not_match_the_kind_is_caught(snap, pid, display):
    _set_person(snap, pid, display=display)
    problems = _display_problems(snap)
    assert len(problems) == 1 and pid in problems[0] and display not in problems[0], problems


@pytest.mark.parametrize("pid,kind,display", [
    ("p:P1", "individual", "Person B"), ("p:P1", "beneficial_owner", "Person AB"),
    ("p:P4", "protected", "Protected person"),
    ("p:P5", "officer", "Director C"), ("p:P5", "officer", "Secretary A"), ("p:P5", "officer", "Member A"),
    ("p:P5", "officer", "Manager Z"), ("p:P5", "officer", "Officer A"),
])
def test_display_that_matches_the_kind_is_fine(snap, pid, kind, display):
    _set_person(snap, pid, kind=kind, display=display)
    assert _display_problems(snap) == []


def test_display_check_never_echoes_the_display_value(snap):
    _set_person(snap, "p:P1", display="Director A")
    assert not any("Director A" in p for p in privacy.verify_public(snap))


# ---- S1a-sec: the string.forbidden line never prints a key the contract does not know (R1) ----

def _forbidden_lines(snap):
    return [p for p in privacy.verify_public(snap) if p.startswith("string.forbidden:")]


def test_forbidden_line_hides_an_unknown_top_level_key(snap):
    companies = load(snap, "Company")
    companies[0][SENTINEL] = "see /officers/x/appointments"
    rewrite(snap, Company=companies)
    problems = privacy.verify_public(snap)
    assert SENTINEL not in "\n".join(problems)
    lines = _forbidden_lines(snap)
    assert len(lines) == 1 and "a field the contract does not allow" in lines[0], lines


def test_forbidden_line_never_prints_a_nested_key(snap):
    companies = load(snap, "Company")
    companies[0][SENTINEL] = {SENTINEL + "-inner": "appointments"}  # unknown top-level key, nested unknown key
    companies[1]["name"] = {SENTINEL + "-inner": "/officers/x"}  # known top-level key, nested unknown key
    rewrite(snap, Company=companies)
    problems = privacy.verify_public(snap)
    assert SENTINEL not in "\n".join(problems)
    lines = _forbidden_lines(snap)
    assert any("a field the contract does not allow" in p for p in lines), lines
    assert any(p.endswith("field name points at an officer's appointments") for p in lines), lines


# ---- S1a-sec: a gzip bomb is refused by the capped reader, not inflated ----

def _bomb_snapshot(tmp_path, label="Company", size=64 << 20, payload=b"\x00", rows=None):
    out = tmp_path / "bomb"
    gz_build(out)
    m = json.loads((out / "manifest.json").read_text())
    f = next(f for f in m["files"] if f["label"] == label)
    if rows is not None:
        f["rows"] = rows
    blob = gz_mod.compress(payload * size, compresslevel=9)
    (out / f["path"]).write_bytes(blob)
    f["sha256"] = hashlib.sha256(blob).hexdigest()
    (out / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    return out, f


def test_a_gzip_bomb_is_a_violation_and_is_never_fully_inflated(tmp_path, monkeypatch):
    out, f = _bomb_snapshot(tmp_path)
    limit = min(f["rows"] * sn.MAX_ROW_BYTES, sn.HARD_MAX_FILE_BYTES)
    assert limit < (64 << 20)
    seen = []
    real = sn._inflate_capped

    def spy(blob, lim, path, max_lines=None):
        seen.append(lim)
        return real(blob, lim, path, max_lines)

    monkeypatch.setattr(sn, "_inflate_capped", spy)
    monkeypatch.setattr(gz_mod, "decompress", lambda *a, **k: pytest.fail("uncapped gzip.decompress"))
    problems = privacy.verify_public(out)
    assert seen == [limit] or limit in seen, seen
    assert any(p.startswith("files:") and "Company" in p and "cannot be read" in p for p in problems), problems
    assert not any("line 1 is not valid JSON" in p for p in problems), problems


def test_a_normal_gz_build_still_passes_with_the_capped_reader(tmp_path):
    out = tmp_path / "gzok"
    gz_build(out)
    assert privacy.verify_public(out) == []


# ---- verify-public has no Git or live-source dependency ----

def test_verify_public_does_not_invoke_git_for_invented_data(snap, monkeypatch):
    def boom(*a, **k):
        raise AssertionError("verify-public must not invoke Git")

    monkeypatch.setattr(subprocess, "run", boom)
    assert privacy.verify_public(snap) == []


# ---- a symlinked snapshot folder or file is a violation ----

def test_a_symlinked_snapshot_folder_is_a_violation_for_real(tmp_path):
    target = tmp_path / "elsewhere" / "real-1k"
    shutil.copytree(TINY, target)
    real_manifest(target)
    link = tmp_path / "link-real-1k"
    link.symlink_to(target, target_is_directory=True)
    for strict in (True, False):
        problems = privacy.verify_public(link, strict=strict)
        assert any(p.startswith("files.symlink:") for p in problems), (strict, problems)
    assert not any(p.startswith("files.symlink:") for p in privacy.verify_public(target))


def test_a_symlinked_file_pointing_outside_is_a_violation_for_real(tmp_path):
    snap = tmp_path / "plain" / "real-1k"
    shutil.copytree(TINY, snap)
    real_manifest(snap)
    outside = tmp_path / "outside-Person.jsonl"
    path = snap / "nodes" / "Person.jsonl"
    outside.write_bytes(path.read_bytes())
    path.unlink()
    path.symlink_to(outside)
    problems = privacy.verify_public(snap, strict=False)
    assert any(p.startswith("files.symlink:") for p in problems), problems


def test_a_symlinked_subfolder_pointing_outside_is_a_violation_for_real(tmp_path):
    snap = tmp_path / "plain" / "real-1k"
    shutil.copytree(TINY, snap)
    real_manifest(snap)
    moved = tmp_path / "moved-nodes"
    shutil.move(str(snap / "nodes"), str(moved))
    (snap / "nodes").symlink_to(moved, target_is_directory=True)
    assert any(p.startswith("files.symlink:") for p in privacy.verify_public(snap, strict=False))


# ---- S1a-sec-fix S2: a newline-heavy .gz with a lying row count stays within twice the cap ----

def test_a_newline_heavy_gz_with_a_false_row_count_stays_under_2x_the_cap(tmp_path, monkeypatch):
    import tracemalloc

    cap = 4 << 20
    monkeypatch.setattr(sn, "HARD_MAX_FILE_BYTES", cap)
    out, _ = _bomb_snapshot(tmp_path, size=cap, payload=b"\n", rows=10**9)
    tracemalloc.start()
    try:
        problems = privacy.verify_public(out)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    print("PEAK_BYTES", peak, "CAP", cap, "RATIO %.2f" % (peak / cap))
    assert peak < 2 * cap, (peak, cap)
    assert any("Company" in p and p.startswith("files") for p in problems), problems  # reported, not a traceback


def test_a_gz_file_with_bad_lines_still_reports_each_line(tmp_path):
    out, _ = _bomb_snapshot(tmp_path, size=3, payload=b"x\n", rows=3)
    problems = privacy.verify_public(out)
    assert sum("Company line" in p and "not valid JSON" in p for p in problems) == 3, problems


# ---- S1a-sec-fix S3: a manifest path with a lone surrogate is a violation line, never a traceback ----

@pytest.mark.parametrize("bad", ["\udc80", "\ud800"])
def test_a_manifest_path_with_a_lone_surrogate_never_raises(tmp_path, bad):
    snap = tmp_path / "snapshot"
    shutil.copytree(TINY, snap)
    m = json.loads((snap / "manifest.json").read_text())
    f = next(f for f in m["files"] if f["label"] == "Company")
    f["path"] = "nodes/" + bad + ".jsonl"
    (snap / "manifest.json").write_text(json.dumps(m))  # ensure_ascii keeps the lone surrogate as a \udXXX escape
    try:
        (snap / "nodes" / os.fsdecode(os.fsencode(bad + ".jsonl"))).write_bytes(b"{}\n")
    except (UnicodeError, OSError):
        pass  # \ud800 cannot name a file at all; \udc80 names the file with byte 0x80
    problems = privacy.verify_public(snap)  # must not raise
    assert problems and all(isinstance(p, str) for p in problems)
    assert any(p.startswith(("manifest", "files")) for p in problems)


def test_a_symlinked_manifest_pointing_outside_is_a_violation_for_real(tmp_path):
    snap = tmp_path / "plain" / "real-1k"
    shutil.copytree(TINY, snap)
    real_manifest(snap)
    outside = tmp_path / "outside-manifest.json"
    outside.write_bytes((snap / "manifest.json").read_bytes())
    (snap / "manifest.json").unlink()
    (snap / "manifest.json").symlink_to(outside)
    assert any(p.startswith("files.symlink:") for p in privacy.verify_public(snap, strict=False))


# ---- S1-harden 1: tiny rows with a false row count, up to the row ceiling, stay within twice the byte cap ----

def _tiny_rows_snapshot(tmp_path, lines, rows):
    out, _ = _bomb_snapshot(tmp_path, size=lines, payload=b"{}\n", rows=rows)
    return out


def _peak_of_verify(out):
    import tracemalloc
    tracemalloc.start()
    try:
        problems = privacy.verify_public(out)
        return problems, tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()


@pytest.mark.parametrize("factor", [1, 4])  # exactly the ceiling (the worst the reader accepts), and four times it
def test_tiny_rows_with_a_false_row_count_stay_under_2x_the_cap(tmp_path, monkeypatch, factor):
    cap = 4 << 20
    ceiling = cap // 128  # the real ratio: 256 MiB to 2,000,000 rows
    monkeypatch.setattr(sn, "HARD_MAX_FILE_BYTES", cap)
    monkeypatch.setattr(sn, "HARD_MAX_ROWS", ceiling)
    out = _tiny_rows_snapshot(tmp_path, ceiling * factor, rows=10**9)
    problems, peak = _peak_of_verify(out)
    print("PEAK_BYTES", peak, "CAP", cap, "RATIO %.2f" % (peak / cap), "problems", len(problems))
    assert peak < 2 * cap, (peak, cap)
    assert any(p.startswith("manifest:") for p in problems), problems  # the false count itself is a violation
    assert len(problems) < 200, len(problems)  # no message per row


def test_a_row_count_above_the_ceiling_is_a_manifest_violation_that_names_no_value(tmp_path, monkeypatch):
    out, _ = _bomb_snapshot(tmp_path, size=3, payload=b"{}\n", rows=10**9)
    problems = privacy.verify_public(out)
    assert "manifest: a files entry holds more rows than the row ceiling allows" in problems, problems
    assert not any("1000000000" in p for p in problems)


def test_at_most_20_schema_messages_are_listed_per_file(tmp_path):
    out, _ = _bomb_snapshot(tmp_path, size=60, payload=b"{}\n", rows=60)
    problems = privacy.verify_public(out)
    listed = [p for p in problems if p.startswith("schema: Company line")]
    assert len(listed) == 20, len(listed)
    assert any(p.startswith("schema: ") and "Company" in p and "40 more violations" in p for p in problems), problems


# ---- S1-harden 2: a deep manifest, the 20-line limit and the RecursionError line ----

def test_a_manifest_nested_100000_deep_is_a_violation_line_not_a_traceback(snap):
    (snap / "manifest.json").write_text("[" * 100000 + "]" * 100000, encoding="utf-8")
    assert privacy.verify_public(snap) == ["manifest: manifest.json cannot be read as JSON"]
    (snap / "manifest.json").write_text('{"a":' * 100000 + "1" + "}" * 100000, encoding="utf-8")
    assert privacy.verify_public(snap) == ["manifest: manifest.json cannot be read as JSON"]


def test_a_row_nested_100000_deep_is_a_bad_line_not_a_traceback(snap):
    rows = load(snap, "Company")
    blob = ("[" * 100000 + "]" * 100000 + "\n").encode() + "".join(canonical(r) + "\n" for r in rows).encode()
    (snap / "nodes" / "Company.jsonl").write_bytes(blob)
    problems = privacy.verify_public(snap, strict=False)
    assert "files: nodes/Company line 1 is not valid JSON" in problems, problems


def test_at_most_20_bad_lines_are_listed_per_file_and_the_rest_are_counted(tmp_path):
    out, _ = _bomb_snapshot(tmp_path, size=25, payload=b"x\n", rows=25)
    problems = privacy.verify_public(out)
    listed = [p for p in problems if p.startswith("files: nodes/Company line") and "not valid JSON" in p]
    assert len(listed) == 20, len(listed)
    assert "files: nodes/Company has 5 more bad lines (not listed)" in problems, problems


# ---- S1-harden 3: trailing newline in the privacy.py patterns ----

def test_a_file_name_with_a_trailing_newline_is_not_a_plain_name(snap):
    (snap / "extra\n").write_text("x", encoding="utf-8")
    problems = privacy.verify_public(snap)
    assert [p for p in problems if p.startswith("files.unlisted:")] == ["files.unlisted: a file with an unusual name (1)"], problems
    assert not any("\n" in p for p in problems)


def test_a_person_display_with_a_trailing_newline_does_not_match_its_kind(snap, monkeypatch):
    import re
    monkeypatch.setattr(sn, "_DISPLAY", re.compile(r"(?s).*"))  # let the schema pass so only the kind check is under test
    persons = load(snap, "Person")
    assert persons[0]["kind"] in ("individual", "beneficial_owner") and persons[0]["display"] == "Person A"
    persons[0]["display"] = "Person A\n"
    rewrite(snap, Person=persons)
    problems = privacy.verify_public(snap, strict=False)
    assert any(p.startswith("person.display:") for p in problems), problems


def test_an_id_with_a_trailing_newline_is_never_printed_as_an_id(snap):
    companies = load(snap, "Company")
    companies[0]["id"] += "\n"
    companies[0]["number"] += "\n"
    rewrite(snap, Company=companies)
    problems = privacy.verify_public(snap, strict=False)
    assert any(p.startswith("schema: Company line") for p in problems), problems
    assert not any("\n" in p for p in problems), problems


# ---- S1-harden 4: the schema message knows `district` ----

def test_a_bad_district_says_bad_value_for_district(snap):
    companies = load(snap, "Company")
    companies[0]["district"] = "m1 1aa"
    rewrite(snap, Company=companies)
    problems = privacy.verify_public(snap, strict=False)
    assert ["schema: Company %s: bad value for district" % companies[0]["id"]] == [p for p in problems if p.startswith("schema:")], problems


def test_a_good_district_passes_and_a_row_with_district_and_one_unknown_key_says_one_other(snap):
    companies = load(snap, "Company")
    companies[0]["district"] = "M1"
    rewrite(snap, Company=companies)
    assert privacy.verify_public(snap, strict=False) == []
    companies[1]["district"] = "SW1A"
    companies[1][SENTINEL] = 1
    rewrite(snap, Company=companies)
    problems = [p for p in privacy.verify_public(snap, strict=False) if p.startswith("schema:")]
    assert problems == ["schema: Company %s has key(s) the contract does not allow (1 other)" % companies[1]["id"]], problems


def test_district_is_a_key_the_contract_knows():
    assert "district" in privacy._known_keys()


# =====================================================================================================================
# S1r: real-data rules. All ids and names below are invented. No UK register identifier is used or printed.
# =====================================================================================================================

REACH_A = "k:abcdefghijklmnopqrstuvwxyz"  # the opaque salted form: "k:" and 26 lowercase base32 letters
REACH_B = "k:bcdefghijklmnopqrstuvwxyz2"
PLANTED_CH_KEY = "abcdefghijklmnopqrstuvwxyz0"  # 27 characters: the shape of a published UK register key (invented)

def make_real(snap):
    """Compatibility helper: keep this fixture on the invented-only manifest contract."""
    real_manifest(snap)


def _person_problems(snap, *prefixes):
    return [p for p in privacy.verify_public(snap, strict=False) if p.split(":", 1)[0] in prefixes]


@pytest.fixture
def real(snap):
    make_real(snap)
    return snap


# ---- display ----

# ---- fictional displays ----

@pytest.mark.parametrize("display", ["Jane Doe", "Jane D", "Jane d.", "Jane Mary D.", "Dr D.", "Mr D.", "Dame D.", "Prof D.", "J.K. R.", "Jane  D.", "Jane D.\n", " Jane D.", "Jane1 D.", "Jane DD.", "Name not shown\n"])
def test_person_displays_must_use_the_fictional_role_vocabulary(snap, display):
    _set_person(snap, "p:P1", display=display)
    problems = _person_problems(snap, "schema", "person.display")
    assert problems and display not in "\n".join(problems)


def test_fictional_display_passes_and_invalid_display_is_not_echoed(snap):
    assert privacy.verify_public(snap) == []
    _set_person(snap, "p:P1", display="Jane Example")
    problems = privacy.verify_public(snap, strict=False)
    assert any(p.startswith("person.display:") for p in problems)
    assert "Jane Example" not in "\n".join(problems)


# ---- corporate owners ----

def test_corporate_owner_keeps_full_name(real):
    entities = load(real, "Entity")
    named = [e for e in entities if e["name"] is not None]
    assert named, "tiny must hold an Entity that is named"
    named[0]["name"] = "Hollow Oak Group Holdings Limited"
    rewrite(real, Entity=entities)
    assert privacy.verify_public(real, strict=False) == []
    companies = load(real, "Company")
    companies[0]["name"] = "Brindle Mill Foods Limited"
    rewrite(real, Company=companies)
    assert privacy.verify_public(real, strict=False) == []


def test_corporate_owner_name_that_looks_like_a_person_display_is_not_cut(real):
    entities = load(real, "Entity")
    next(e for e in entities if e["name"] is not None)["name"] = "Jane D. Holdings Limited"
    rewrite(real, Entity=entities)
    assert privacy.verify_public(real, strict=False) == []  # the display rule applies to Person rows only


# ---- allow-list: unpublished fields, birth fields ----

@pytest.mark.parametrize("key", ["address", "residential_address", "occupation", "title", "middle_names", "forename", "surname",
                                 "name", "links", "snippet", "description", "kind_of_person", "email", "phone", "age", SENTINEL])
def test_unpublished_person_fields_refused(real, key):
    persons = load(real, "Person")
    persons[0][key] = SENTINEL
    rewrite(real, Person=persons)
    problems = privacy.verify_public(real, strict=False)
    assert "schema" in codes(problems)
    assert SENTINEL not in "\n".join(problems)


@pytest.mark.parametrize("key", ["date_of_birth", "dob", "birth", "birth_year", "birth_month", "birth_day", "year_of_birth",
                                 "month_of_birth", "born", "birthYear", "dateOfBirth", "date_of_birth_year"])
def test_birth_fields_refused(real, key):
    persons = load(real, "Person")
    persons[0][key] = SENTINEL
    rewrite(real, Person=persons)
    problems = privacy.verify_public(real, strict=False)
    assert "schema" in codes(problems), problems
    assert SENTINEL not in "\n".join(problems)


def test_birth_fields_have_no_switch(real, monkeypatch):
    import inspect
    assert list(inspect.signature(privacy.verify_public).parameters) == ["snapshot_dir", "strict"]
    for var in ("UBOGRAPH_ALLOW_BIRTH", "ALLOW_BIRTH", "UBOGRAPH_BIRTH_MONTH_YEAR", "UBOGRAPH_BIRTH"):
        monkeypatch.setenv(var, "1")
    persons = load(real, "Person")
    persons[0]["birth_year"] = 1971
    rewrite(real, Person=persons)
    assert "schema" in codes(privacy.verify_public(real, strict=False))


def test_nationality_and_residence_pass_as_published(real):
    persons = load(real, "Person")
    persons[0].update(nationality="British", country_of_residence="England")
    persons[1].update(nationality="French", country_of_residence=None)
    persons[2].update(nationality=None)
    rewrite(real, Person=persons)
    assert privacy.verify_public(real, strict=False) == []


@pytest.mark.parametrize("field", ["nationality", "country_of_residence"])
@pytest.mark.parametrize("bad", [5, True, ["British"], {"a": "b"}, "", "x" * 65, "two\nlines"])
def test_nationality_and_residence_that_are_not_a_plain_string_fail(real, field, bad):
    persons = load(real, "Person")
    persons[0][field] = bad
    rewrite(real, Person=persons)
    problems = privacy.verify_public(real, strict=False)
    assert ["schema: Person p:P1: bad value for %s" % field] == [p for p in problems if p.startswith("schema:")], problems


@pytest.mark.parametrize("field", ["nationality", "country_of_residence"])
@pytest.mark.parametrize("bad", ["born 1980-05", "05/1980", "1971", "Doe1", "x-" + "abcdefghijklmnopqrstuvwxyz0"])
def test_nationality_and_residence_with_a_digit_fail_and_the_value_is_not_printed(real, field, bad):
    persons = load(real, "Person")
    persons[0][field] = bad
    rewrite(real, Person=persons)
    problems = privacy.verify_public(real, strict=False)
    assert "schema: Person p:P1: bad value for %s" % field in problems, problems
    assert bad not in "\n".join(problems) and "1980" not in "\n".join(problems)


# ---- reach: a person may span companies only through the opaque salted key ----

def _add_second_company_link(snap, pid="p:P1", dst="c:ZZ000102", rid="r:901"):
    controls = load(snap, "CONTROLS")
    controls.append({"id": rid, "src": pid, "dst": dst, "strength": 1, "bands": ["shares_25_50"], "held_via": ["direct"],
                     "notified_on": None})
    rewrite(snap, CONTROLS=controls)


def _set_reach(snap, pid, reach, **extra):
    persons = load(snap, "Person")
    row = next(p for p in persons if p["id"] == pid)
    if reach is None:
        row.pop("reach", None)
    else:
        row["reach"] = reach
    row.update(extra)
    rewrite(snap, Person=persons)


def test_person_reach_only_by_salted_psc_key(real):
    # (1) a person shared by two companies WITHOUT a reach id is a violation
    _add_second_company_link(real)
    problems = _person_problems(real, "person.rels")
    assert any("p:P1" in p for p in problems), problems
    # (2) the same person WITH an opaque salted reach id is fine
    _set_reach(real, "p:P1", REACH_A)
    assert privacy.verify_public(real, strict=False) == []
    # (3) a reach id of any other shape is a violation, and the value is never printed
    for bad in ("k:abc", "r:" + "a" * 26, "k:" + "A" * 26, PLANTED_CH_KEY, "k:" + "a" * 27, "a" * 26):
        _set_reach(real, "p:P1", bad)
        problems = privacy.verify_public(real, strict=False)
        assert "schema" in codes(problems), (bad, problems)
        assert bad not in "\n".join(problems)


def test_a_person_with_one_company_and_no_reach_id_is_fine(real):
    assert privacy.verify_public(real, strict=False) == []


def test_person_to_person_links_stay_a_violation(real):
    for reach in (None, REACH_A):
        _set_reach(real, "p:P1", reach)
        controls = load(real, "CONTROLS")
        controls = [c for c in controls if c["id"] != "r:900"]
        controls.append({"id": "r:900", "src": "p:P1", "dst": "p:P2", "strength": 1, "bands": ["other"], "held_via": ["direct"],
                         "notified_on": None})
        rewrite(real, CONTROLS=controls)
        problems = privacy.verify_public(real, strict=False)
        assert any(p.startswith("person.rels:") and "ends at a Person" in p for p in problems), (reach, problems)
        assert any(p.startswith("schema:") for p in problems), (reach, problems)


def test_a_reach_person_with_no_company_is_a_violation(real):
    persons = load(real, "Person") + [{"id": "p:P9", "display": "Eve F.", "kind": "individual", "reach": REACH_B}]
    rewrite(real, Person=persons)
    assert any(p.startswith("person.rels:") and "p:P9" in p for p in privacy.verify_public(real, strict=False))


def test_a_reach_id_appears_on_one_kind_only(real):
    # reach is for individual PSCs only: officer, protected and beneficial_owner persons may not carry it
    for pid, kind in (("p:P5", "officer"), ("p:P4", "protected")):
        _set_reach(real, pid, REACH_A)
        assert any(p.startswith("person.reach:") and pid in p and "kind" in p for p in _person_problems(real, "person.reach")), pid
        _set_reach(real, pid, None)
    # one reach id on two kinds is a violation (even where each row is alone allowed)
    _set_reach(real, "p:P1", REACH_A)
    _set_reach(real, "p:P5", REACH_A)
    messages = _person_problems(real, "person.reach")
    assert any("more than one kind" in m for m in messages), messages
    _set_reach(real, "p:P5", None)
    # the same reach id on two Person rows of one kind is also refused: one person is one row
    _set_reach(real, "p:P2", REACH_A)
    messages = _person_problems(real, "person.reach")
    assert any("more than one Person row" in m for m in messages), messages
    assert REACH_A not in "\n".join(privacy.verify_public(real, strict=False))


def test_the_reach_value_is_never_printed(real):
    _set_reach(real, "p:P1", REACH_A)
    _set_reach(real, "p:P2", REACH_A)
    assert REACH_A not in "\n".join(privacy.verify_public(real, strict=False))
    assert REACH_A[2:] not in "\n".join(privacy.verify_public(real, strict=False))


# ---- reach cap: not ranked ----

def _many_companies(snap, n):
    """Give p:P1 CONTROLS links to n companies in total, adding invented companies as needed."""
    companies = load(snap, "Company")
    controls = [c for c in load(snap, "CONTROLS") if c["src"] != "p:P1"]
    template = copy.deepcopy(companies[0])
    ids = [c["id"] for c in companies]
    while len(ids) < n:
        i = len(ids)
        number = "ZZ%06d" % i
        row = copy.deepcopy(template)
        row.update(id="c:" + number, number=number, name="Invented %d Ltd" % i)
        companies.append(row)
        ids.append(row["id"])
    for k, cid in enumerate(ids[:n]):
        controls.append({"id": "r:8%04d" % k, "src": "p:P1", "dst": cid, "strength": 1, "bands": ["shares_25_50"],
                         "held_via": ["direct"], "notified_on": None})
    rewrite(snap, Company=companies, CONTROLS=controls)


def test_reach_cap_100(real):
    _many_companies(real, 100)
    _set_reach(real, "p:P1", REACH_A)
    assert privacy.verify_public(real, strict=False) == []  # exactly 100 companies: ranked
    # B1: a flag at exactly 100 companies in the snapshot is allowed: the count over 100 is register-wide and a store is a sample
    _set_reach(real, "p:P1", REACH_A, not_ranked=True)
    assert privacy.verify_public(real, strict=False) == []
    _many_companies(real, 101)
    _set_reach(real, "p:P1", REACH_A, not_ranked=False)
    assert any(p.startswith("person.not_ranked:") and "p:P1" in p for p in privacy.verify_public(real, strict=False))
    persons = load(real, "Person")
    persons[0].pop("not_ranked", None)
    rewrite(real, Person=persons)
    assert any(p.startswith("person.not_ranked:") and "p:P1" in p for p in privacy.verify_public(real, strict=False))
    _set_reach(real, "p:P1", REACH_A, not_ranked=True)
    assert privacy.verify_public(real, strict=False) == []  # over 100 companies and flagged: shown per company, not ranked


def test_a_flagged_person_on_a_sample_of_the_register_passes(real):
    # B1: ingest counted the reach id over the whole register (say 3,000 companies); the store holds a sample, here 1 company, then 2
    assert len({c["dst"] for c in load(real, "CONTROLS") if c["src"] == "p:P1"}) == 1
    _set_reach(real, "p:P1", REACH_A, not_ranked=True)
    assert privacy.verify_public(real, strict=False) == []
    _add_second_company_link(real)
    assert privacy.verify_public(real, strict=False) == []
    _many_companies(real, 100)
    assert privacy.verify_public(real, strict=False) == []
    # the other direction stays: more than 100 companies in the snapshot MUST carry the flag
    _many_companies(real, 101)
    _set_reach(real, "p:P1", REACH_A, not_ranked=False)
    assert any(p.startswith("person.not_ranked:") and "p:P1" in p for p in privacy.verify_public(real, strict=False))
    _set_reach(real, "p:P1", REACH_A, not_ranked=True)
    assert privacy.verify_public(real, strict=False) == []


def test_not_ranked_without_a_reach_id_is_a_violation(real):
    _set_reach(real, "p:P1", None, not_ranked=True)
    assert any(p.startswith("person.not_ranked:") and "p:P1" in p for p in privacy.verify_public(real, strict=False))


def test_a_not_ranked_person_can_never_appear_in_a_ranking_field():
    people = [{"id": "p:P1", "display": "Jane D.", "kind": "individual", "reach": REACH_A, "not_ranked": True},
              {"id": "p:P2", "display": "Mary O.", "kind": "individual", "reach": REACH_B}]
    ranked = sn.rankable_people(people)
    assert [p["id"] for p in ranked] == ["p:P2"]
    # the contract names no ranking field on any row, so a flagged person has nowhere to appear in the shipped data
    for label in sn.NODE_LABELS + sn.REL_TYPES:
        keys = set(sn._FIELDS[label]) | set(sn._ALWAYS_OPTIONAL.get(label, {}))  # noqa: SLF001
        assert not any("rank" in k and k != "not_ranked" for k in keys), label


# ---- no UK register identifier in any key or value ----

def _plant(snap, label, key, value, *, row=0):
    rows = load(snap, label)
    rows[row][key] = value
    rewrite(snap, **{label: rows})


def test_no_ch_identifier_in_public_output(real):
    assert privacy.verify_public(real, strict=False) == []
    base = "https://api.invalid"
    planted = [
        ("Person", "nationality", PLANTED_CH_KEY),                                   # the 27 character key shape
        ("Person", "country_of_residence", base + "/officers/" + "x" * 5 + "/appointments"),
        ("Person", "nationality", base + "/persons-with-significant-control/individual/" + "x" * 5),
        ("Person", "nationality", "see notifications"),
        ("Person", "nationality", "see appointments"),
        ("Entity", "country", base + "/persons-with-significant-control/abc/notifications"),
        ("Entity", "country", PLANTED_CH_KEY),
        ("Company", "category", "notifications"),
        ("Company", "origin", "x/officers/abc"),
    ]
    for n, (label, key, value) in enumerate(planted):
        d = real.parent / ("planted-%d" % n)
        shutil.copytree(real, d)
        _plant(d, label, key, value)
        problems = privacy.verify_public(d, strict=False)
        hit = [p for p in problems if p.startswith(("ch.identifier:", "string.forbidden:"))]
        assert hit, (label, key, problems)
        assert value not in "\n".join(problems), (label, key)


@pytest.mark.parametrize("key", ["officer_id", "officerId", "psc_id", "pscId", "appointments", "appointments_link", "notifications",
                                 "persons_with_significant_control", "links", "self_link", "ch_id", "ch_key", "officer_appointments_key",
                                 "psc-id"])
def test_a_ch_identifier_key_name_is_a_violation_on_any_row(real, key):
    for label in ("Person", "Company", "CONTROLS"):
        d = real.parent / ("k-%s-%d" % (label, abs(hash(key)) % 10**8))
        shutil.copytree(real, d)
        _plant(d, label, key, 1)
        problems = privacy.verify_public(d, strict=False)
        assert any(p.startswith("ch.identifier:") for p in problems), (label, key, problems)
        if key not in privacy._known_keys():  # noqa: SLF001 - a contract key name may be named; any other key name is never printed
            assert key not in "\n".join(problems)


def test_a_ch_identifier_in_the_manifest_is_a_violation(real):
    m = json.loads((real / "manifest.json").read_text())
    m["name"] = "uk /persons-with-significant-control/x/notifications"
    (real / "manifest.json").write_text(json.dumps(m, indent=2) + "\n")
    assert "string.forbidden" in codes(privacy.verify_public(real, strict=False))


def test_a_person_id_with_the_ch_key_shape_is_a_violation(real):
    persons = load(real, "Person")
    persons[0]["id"] = "p:" + PLANTED_CH_KEY[:27]
    controls = [dict(c, src=persons[0]["id"]) if c["src"] == "p:P1" else c for c in load(real, "CONTROLS")]
    rewrite(real, Person=persons, CONTROLS=controls)
    assert any(p.startswith("ch.identifier:") for p in privacy.verify_public(real, strict=False))
    assert PLANTED_CH_KEY not in "\n".join(privacy.verify_public(real, strict=False))


def test_the_ch_identifier_scan_does_not_flag_names_numbers_or_plain_words(real):
    companies = load(real, "Company")
    companies[0]["name"] = "Dental Appointments Notifications Pneumonoultramicroscopic Ltd"
    rewrite(real, Company=companies)
    entities = load(real, "Entity")
    entities[0]["reg_number"] = "A" * 27
    rewrite(real, Entity=entities)
    problems = privacy.verify_public(real, strict=False)
    assert not any(p.startswith("ch.identifier:") for p in problems), problems


def test_a_27_character_lowercase_slug_is_not_read_as_a_key_but_a_mixed_one_is(real):
    slug = "psc-statements-are-slugs-ok"  # 27 characters, lower case and hyphens only (invented)
    assert len(slug) == 27
    companies = load(real, "Company")
    companies[0]["statements"] = [slug]
    rewrite(real, Company=companies)
    assert not any(p.startswith("ch.identifier:") for p in privacy.verify_public(real, strict=False))
    companies[0]["statements"] = [slug.replace("ok", "0k")]
    rewrite(real, Company=companies)
    assert any(p.startswith("ch.identifier:") for p in privacy.verify_public(real, strict=False))


def test_a_salted_reach_id_is_not_a_ch_identifier(real):
    _set_reach(real, "p:P1", REACH_A)
    problems = privacy.verify_public(real, strict=False)
    assert not any(p.startswith("ch.identifier:") for p in problems) and problems == []


# ---- S1r-fix S2: the key scan sees a key next to "-" or "_" and in the four free-text fields ----

KEY = PLANTED_CH_KEY
KEY_UP = "Abcdefghijklmnopqrstuvwxy_0"  # 27 characters: capital, underscore and digit (invented)


def _ch_codes(snap, label, key, value):
    d = snap.parent / ("s2-%s-%s-%d" % (label, key, abs(hash(value)) % 10**8))
    shutil.copytree(snap, d)
    _plant(d, label, key, value)
    problems = privacy.verify_public(d, strict=False)
    return problems


@pytest.mark.parametrize("value", [
    "x-" + KEY, KEY + "_x", "psc-" + KEY, "psc_" + KEY, KEY + "-x", "x_" + KEY, "-" + KEY + "-", "_" + KEY_UP, KEY_UP + "-",
    "see " + KEY + " here", "prefix-" + KEY_UP + "-suffix",
])
@pytest.mark.parametrize("label,key", [("Entity", "country"), ("Person", "nationality"), ("Company", "origin"), ("Entity", "country_class")])
def test_a_ch_key_next_to_a_hyphen_or_underscore_is_caught(real, label, key, value):
    problems = _ch_codes(real, label, key, value)
    assert any(p.startswith("ch.identifier:") for p in problems), (label, key, value)
    assert value not in "\n".join(problems) and KEY not in "\n".join(problems) and KEY_UP not in "\n".join(problems)


@pytest.mark.parametrize("label,key,value", [
    ("Entity", "name", KEY), ("Entity", "name", "Acme " + KEY), ("Entity", "name", "Acme " + KEY_UP + " Ltd"),
    ("Entity", "reg_number", KEY), ("Entity", "reg_number", "psc-" + KEY), ("Entity", "reg_number", KEY + "_x"),
    ("Company", "name", "Acme " + KEY), ("Company", "name", KEY_UP), ("Company", "name", "Acme (" + KEY + ")"),
    ("Company", "number", KEY),
])
def test_the_ch_key_scan_covers_names_reg_numbers_and_company_numbers(real, label, key, value):
    problems = _ch_codes(real, label, key, value)
    assert any(p.startswith("ch.identifier:") for p in problems), (label, key, problems)
    assert KEY not in "\n".join(problems) and KEY_UP not in "\n".join(problems)


@pytest.mark.parametrize("label,key,value", [
    ("Company", "name", "A1-Fast-Plumbers-And-Heating-Engineers Ltd"), ("Company", "name", "24-Hour-Plumbing-And-Heating-Services Ltd"),
    ("Company", "name", "Pneumonoultramicroscopicsilicovolcanoconiosis Ltd"), ("Company", "name", "Smith & Sons 1999 Holdings Limited"),
    ("Entity", "name", "Hollow Oak Group Holdings Limited"), ("Entity", "reg_number", "SC123456"), ("Entity", "reg_number", "A" * 27),
    ("Entity", "reg_number", "1" * 27), ("Entity", "reg_number", "HRB 12345 B"),
])
def test_the_ch_key_scan_leaves_real_names_and_numbers_alone(real, label, key, value):
    assert not any(p.startswith("ch.identifier:") for p in _ch_codes(real, label, key, value))


# ---- S1r-fix2 R1: a lower-case slug with a number in it is a register value, not a key ----

SECTION_30_SLUGS = (
    "priv-ltd-sect-30-private-limited-company-section-30-of-the-companies-act",  # bulk CompanyCategory slug
    "private-limited-shares-section-30-exemption",                                 # API company_type
)


@pytest.mark.parametrize("slug", SECTION_30_SLUGS)
@pytest.mark.parametrize("label,key", [("Company", "category"), ("Company", "status"), ("Company", "origin")])
def test_a_lowercase_slug_with_a_number_is_not_a_ch_key(real, slug, label, key):
    assert len(slug) >= 27 and not sn.looks_like_ch_key(slug)
    assert not any(p.startswith("ch.identifier:") for p in _ch_codes(real, label, key, slug))


@pytest.mark.parametrize("value", [
    "psc-" + PLANTED_CH_KEY, "psc-abcdefghijklmnopqrstuvwxyz0", "section-30-" + PLANTED_CH_KEY, PLANTED_CH_KEY + "-x",
    "abcdefghijklmnopqrstuvwxyz0-abcdef", "a1-abcdefghijklmnopqrstuvwxyz-abc",
])
def test_a_lowercase_key_is_still_caught_when_a_part_mixes_letters_and_digits(value):
    assert sn.looks_like_ch_key(value), value


def test_the_key_rule_misses_no_random_key_with_a_digit():
    """A fixed-seed probe: 20,000 keys of the real alphabet, and 20,000 of the hardest subspace (no capital, no underscore, no hyphen)."""
    import random
    import string

    rng = random.Random(20261115)
    b64url = string.ascii_letters + string.digits + "-_"
    low = string.ascii_lowercase + string.digits
    missed, digit_bearing = [], 0
    for alphabet in (b64url, low):
        n = 0
        while n < 20000:
            key = "".join(rng.choice(alphabet) for _ in range(27))
            if not any(c.isdigit() for c in key):
                continue
            n += 1
            digit_bearing += 1
            if not sn.looks_like_ch_key(key):
                missed.append(len(missed))  # never keep the key itself
    assert digit_bearing == 40000 and missed == []


@pytest.mark.parametrize("value", [
    "Acme/" + KEY, "Acme:" + KEY, "Acme." + KEY + " Ltd", KEY + "'s Ltd", "psc=" + KEY, "Acme/" + KEY_UP, "Acme=" + KEY_UP + "=",
])
@pytest.mark.parametrize("label", ["Company", "Entity"])
def test_a_key_after_a_separator_inside_a_name_is_caught(real, label, value):
    problems = _ch_codes(real, label, "name", value)
    assert any(p.startswith("ch.identifier:") for p in problems), (label, value)
    assert KEY not in "\n".join(problems) and KEY_UP not in "\n".join(problems)


@pytest.mark.parametrize("value", ["Acme/24-Hour-Plumbing-And-Heating-Services Ltd", "A1-Fast-Plumbers-And-Heating-Engineers Ltd (UK)"])
def test_real_hyphenated_names_after_a_separator_still_pass(real, value):
    assert not any(p.startswith("ch.identifier:") for p in _ch_codes(real, "Company", "name", value))


# ---- S1r-fix N2: an invented snapshot has ZZ company numbers only ----

def _renumber(snap, old, new):
    """Rename company c:<old> to c:<new> everywhere (rows are rewritten and the hashes fixed)."""
    companies = load(snap, "Company")
    for c in companies:
        if c["number"] == old:
            c.update(id="c:" + new, number=new)
    changes = {"Company": companies}
    for label in ("CONTROLS", "MAYBE_SAME", "OFFICER_OF"):
        rows = load(snap, label)
        for r in rows:
            for end in ("src", "dst"):
                if r[end] == "c:" + old:
                    r[end] = "c:" + new
        changes[label] = rows
    rewrite(snap, **changes)


def test_an_invented_snapshot_with_a_non_zz_company_number_fails(snap):
    assert privacy.verify_public(snap) == [] and all(c["number"].startswith("ZZ") for c in load(snap, "Company"))
    first = load(snap, "Company")[0]["number"]
    _renumber(snap, first, "AB123456")
    problems = privacy.verify_public(snap, strict=False)
    assert [p.split(":", 1)[0] for p in problems] == ["invented.numbers"], problems
    assert "AB123456" not in "\n".join(problems) and "invented snapshot" in problems[0]


def test_an_invented_snapshot_dressed_with_real_form_people_and_real_numbers_fails(snap):
    for p in load(snap, "Company"):
        _renumber(snap, p["number"], "Q" + p["number"][1:])
    _set_person(snap, "p:P1", display="Jane D.", nationality="British", reach=REACH_A)
    _add_second_company_link(snap)
    assert "invented.numbers" in codes(privacy.verify_public(snap, strict=False))


def test_non_zz_company_numbers_fail_in_every_snapshot(real):
    assert privacy.verify_public(real, strict=False) == []
    first = load(real, "Company")[0]["number"]
    _renumber(real, first, "AB123456")
    assert "invented.numbers" in codes(privacy.verify_public(real, strict=False))


def _set_entity_number(snap, eid, number):
    entities = load(snap, "Entity")
    next(e for e in entities if e["id"] == eid)["reg_number"] = number
    rewrite(snap, Entity=entities)


def test_an_invented_snapshot_with_a_real_shaped_uk_entity_number_fails(snap):
    uk = [e for e in load(snap, "Entity") if e["country_class"] == "uk" and e["reg_number"]]
    assert uk and all(e["reg_number"].startswith("ZZ") for e in uk) and privacy.verify_public(snap) == []
    _set_entity_number(snap, uk[0]["id"], "07959424")
    problems = privacy.verify_public(snap, strict=False)
    assert [p.split(":", 1)[0] for p in problems] == ["invented.numbers"], problems
    assert "07959424" not in "\n".join(problems) and "entity" in problems[0]


def test_the_entity_number_rule_rejects_register_shapes_for_every_entity(snap):
    others = [e for e in load(snap, "Entity") if e["country_class"] != "uk" and e["reg_number"]]
    assert others and not any(e["reg_number"].startswith("ZZ") for e in others)
    assert privacy.verify_public(snap) == []  # foreign and offshore numbers are not UK register numbers
    uk = next(e for e in load(snap, "Entity") if e["country_class"] == "uk" and e["reg_number"])
    _set_entity_number(snap, uk["id"], "07959424")
    assert "invented.numbers" in codes(privacy.verify_public(snap, strict=False))


# ---- S1-harden2 item 6 (S1w F2): the shape of an entity number is checked in an invented snapshot, whatever its class ----

@pytest.mark.parametrize("country_class", ["unknown", "foreign", "cd_ot", "uk"])
@pytest.mark.parametrize("number", ["07959424", "SC123456", "AB123456", "OC999999"])
def test_an_invented_entity_number_shaped_like_a_companies_house_number_fails_whatever_its_class(snap, country_class, number):
    entities = load(snap, "Entity")
    target = next(e for e in entities if e["country_class"] != "uk" and e["reg_number"])
    target.update(country_class=country_class, reg_number=number)
    rewrite(snap, Entity=entities)
    problems = privacy.verify_public(snap, strict=False)
    assert [p.split(":", 1)[0] for p in problems] == ["invented.numbers"], problems
    assert number not in "\n".join(problems) and "entity" in problems[0]


@pytest.mark.parametrize("number", ["B100", "9001", "X77", "1234567", "123456789", "A1234567", "ABC12345", "ZZ123456", "ZZ999999"])
def test_other_shapes_and_zz_numbers_still_pass_in_an_invented_snapshot_in_every_class(snap, number):
    for country_class in ("unknown", "foreign", "cd_ot"):
        entities = load(snap, "Entity")
        next(e for e in entities if e["country_class"] != "uk" and e["reg_number"]).update(country_class=country_class, reg_number=number)
        rewrite(snap, Entity=entities)
        assert privacy.verify_public(snap, strict=False) == [], (country_class, number)


@pytest.mark.parametrize("number", ["07959424\n", "SC123456\n", "\uff10\uff17\uff19\uff15\uff19\uff14\uff12\uff14"])
def test_a_shape_check_on_an_entity_number_is_a_full_match(snap, number):
    """A trailing newline or full-width digits must not hide or fake the shape: either way the number is refused or the
    row is refused by the schema, never waved through as a clean entity."""
    entities = load(snap, "Entity")
    next(e for e in entities if e["country_class"] != "uk" and e["reg_number"]).update(reg_number=number)
    rewrite(snap, Entity=entities)
    problems = privacy.verify_public(snap, strict=False)
    assert any(p.startswith("invented.numbers:") for p in problems), problems


def test_the_shape_rule_applies_to_every_supported_snapshot(snap):
    entities = load(snap, "Entity")
    next(e for e in entities if e["country_class"] != "uk" and e["reg_number"]).update(country_class="foreign", reg_number="07959424")
    rewrite(snap, Entity=entities)
    assert "invented.numbers" in codes(privacy.verify_public(snap, strict=False))


# bytes. Measured (tracemalloc, demo snapshot): 23.9 MB before S1-harden2, 10.2 MB after (10,202,364 in S1-harden3). The bound is about 2x the
# measured peak, so it does not break across Python versions, and it is still under the old 23.9 MB.
PEAK_BOUND_DEMO = 20 << 20


# ---- S1-harden2 item 4: verify-public keeps only the fields it checks later, not every field of every row ----

def test_verify_public_keeps_only_the_person_fields_it_checks_after_the_row_pass(monkeypatch):
    seen = []
    real_reach = sn.reach_problems

    def spy(persons, companies_of):
        seen.extend(persons)
        return real_reach(persons, companies_of)

    monkeypatch.setattr(sn, "reach_problems", spy)
    assert privacy.verify_public(REPO / "snapshots" / "demo") == []
    full = load(REPO / "snapshots" / "demo", "Person")
    assert len(seen) == len(full) > 100
    kept = set().union(*(p.keys() for p in seen))
    assert kept <= set(privacy._KEEP["Person"]), kept
    assert sum(len(p) for p in seen) < sum(len(p) for p in full)  # fewer fields than the rows hold


def test_a_later_check_that_reads_a_dropped_field_fails_loudly(monkeypatch):
    """S1-harden3 S2: a kept row raises KeyError on any key outside _KEEP, so a new cross-row check that reads a dropped field
    cannot get None and pass without checking anything."""
    real_reach = sn.reach_problems

    def reads_a_dropped_field(persons, companies_of):
        for p in persons:
            p.get("name")  # Person.name is not in _KEEP["Person"]
        return real_reach(persons, companies_of)

    monkeypatch.setattr(sn, "reach_problems", reads_a_dropped_field)
    with pytest.raises(KeyError):
        privacy.verify_public(REPO / "snapshots" / "demo")


@pytest.mark.parametrize("label", sorted(privacy._KEEP))
def test_a_kept_row_refuses_every_read_outside_its_keep_list(label):
    kept = privacy._kept(label, {k: 1 for k in privacy._KEEP[label]} | {"zz_dropped": 2})
    assert dict(kept) == {k: 1 for k in privacy._KEEP[label]}
    for read in (lambda: kept["zz_dropped"], lambda: kept.get("zz_dropped"), lambda: "zz_dropped" in kept):
        with pytest.raises(KeyError):
            read()
    for key in privacy._KEEP[label]:  # the kept fields read as a dict does
        assert kept[key] == 1 and kept.get(key) == 1 and key in kept
    assert kept.get(privacy._KEEP[label][0], "d") == 1


def test_a_kept_field_that_the_row_lacks_reads_as_absent():
    kept = privacy._kept("Person", {"id": "p:A"})
    assert kept.get("reach") is None and "reach" not in kept and kept.get("reach", 7) == 7
    with pytest.raises(KeyError):
        kept["reach"]


def test_every_label_has_a_keep_list_that_holds_only_contract_fields():
    assert set(privacy._KEEP) == set(sn._FIELDS)
    for label, keep in privacy._KEEP.items():
        assert set(keep) <= set(sn._FIELDS[label]) | {"not_ranked", "reach"}, label


def test_verify_public_of_the_demo_snapshot_peaks_below_a_stated_bound():
    """The demo snapshot is 3.0 MB on disk (about 24 MB peak before this change). The peak is measured with tracemalloc."""
    import tracemalloc
    tracemalloc.start()
    try:
        assert privacy.verify_public(REPO / "snapshots" / "demo") == []
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    print("PEAK_BYTES", peak)
    assert peak < PEAK_BOUND_DEMO, peak


def test_the_row_pass_reports_in_the_same_order_as_before_a_messy_snapshot(snap):
    """Per-row messages are made while reading and printed where the old per-row loop printed them: after the file messages,
    before the cross-row messages, label by label and row by row."""
    companies = load(snap, "Company")
    companies[0]["status"] = "Active!"
    persons = load(snap, "Person")
    persons[0]["display"] = "Jane Smith"
    rewrite(snap, Company=companies, Person=persons)
    (snap / "nodes" / "stray.txt").write_text("x")
    problems = privacy.verify_public(snap, strict=False)
    kinds = [p.split(":", 1)[0] for p in problems]
    assert kinds.index("files.unlisted") < kinds.index("schema"), problems
    assert [p for p in problems if p.startswith("schema:")][0].count("Company") == 1, problems


def test_every_committed_invented_snapshot_has_zz_numbers_only():
    for d in sorted((REPO / "snapshots").iterdir()):
        if (d / "manifest.json").exists():
            kind = json.loads((d / "manifest.json").read_text())["kind"]
            if kind == "invented":
                assert privacy.verify_public(d) == [], d.name


# ---- fictional snapshots remain subject to filesystem privacy checks ----

def test_a_symlinked_demo_folder_is_not_a_shipped_snapshot(tmp_path):
    target = tmp_path / "snapshots" / "demo"
    shutil.copytree(TINY, target)
    link = tmp_path / "snapshots" / "demo-link"
    link.parent.mkdir(exist_ok=True)
    link.symlink_to(target, target_is_directory=True)
    assert any(p.startswith("files.symlink:") for p in privacy.verify_public(link))


def test_an_unlinked_invented_snapshot_passes_under_any_path(tmp_path):
    snap = tmp_path / "arbitrary" / "fixture"
    shutil.copytree(TINY, snap)
    assert privacy.verify_public(snap) == []


def test_a_symlinked_uk_folder_is_not_a_shipped_snapshot(tmp_path):
    repo = tmp_path / "repo"
    repo.mkdir()
    target = repo / "snapshots" / "demo"
    target.parent.mkdir()
    shutil.copytree(TINY, target)
    link = repo / "snapshots" / "uk"
    link.symlink_to(target, target_is_directory=True)
    assert any(p.startswith("files.symlink:") for p in privacy.verify_public(link))



# ---- the owner wording in contracts/ui_text.json ----

UI_TEXT = json.loads((REPO / "contracts" / "ui_text.json").read_text(encoding="utf-8"))
def test_data_notice_text_in_ui_text():
    notice = UI_TEXT["data_notice"]
    assert notice == UI_TEXT["data_label"]["long"] and "invented" in notice.lower()
    assert not any(term in notice.lower() for term in ("source: uk register", "as filed"))
    assert "stated control test" in UI_TEXT["ranking_notice"]
    assert "over 100 companies" in UI_TEXT["reach_threshold_notice"]
    assert "powerful" not in notice.lower()


def test_ui_text_labels_and_feature_names_are_the_owner_wording():
    assert UI_TEXT["features"]["ubo"] == "Ultimate beneficial owners, as worked out from this data"
    assert UI_TEXT["features"]["ubo_ranking"] == "UBOs ranked by companies they ultimately own or control"
    assert "formation or nominee service" in UI_TEXT["labels"]["not_ranked"]
    assert set(UI_TEXT["labels"]) == {"ubo", "connected", "officer", "not_ranked"}  # one label per sn.ubo_label result, plus not_ranked
    assert {sn.ubo_label("CONTROLS", ["shares_25_50"], "Person"), sn.ubo_label("CONTROLS", ["other"], "Person"),
            sn.ubo_label("OFFICER_OF", None, "Person")} \
        == {"ubo", "connected", "officer"}
    assert "powerful" not in json.dumps(UI_TEXT).lower()


def test_corrections_line_is_private_report():
    assert UI_TEXT["corrections_line"] == "If a name here matches a real company or person, report it privately and we will review it."
    assert UI_TEXT["corrections_link"].endswith("/security/advisories/new")
    assert "/issues" not in UI_TEXT["corrections_link"] and "{repo_url}" in UI_TEXT["corrections_link"]


def test_reach_id_contract_describes_the_fixture_seed_without_external_source():
    schema = (REPO / "contracts" / "snapshot.schema.json").read_text(encoding="utf-8")
    code = (REPO / "src" / "ubograph" / "snapshot.py").read_text(encoding="utf-8")
    assert "Fictional reach id generated from the demo fixture seed" in schema
    assert "derives that id from" in code and "fixed fixture seed" in code
    assert "HMAC" not in schema and "links.self" not in schema + code


def test_data_doc_says_the_same_in_plain_english():
    doc = (REPO / "docs" / "DATA.md").read_text(encoding="utf-8")
    for needle in ("invented", "first name", "nationality", "birth", "100 companies", "Name not shown", "private report", "review it", "not_ranked", "more than 100 companies"):
        assert needle in doc, needle
    assert "snapshots/uk" not in doc and "as filed with UK register" not in doc
    assert "powerful" not in doc.lower() and chr(0x2014) not in doc


# ---- S1-harden3-check nit: a kept row costs what a plain dict costs ----

def test_kept_rows_have_no_instance_dict():
    for cls in privacy._KEPT_CLASSES.values():  # noqa: SLF001
        row = cls({"id": "x"})
        assert not hasattr(row, "__dict__"), cls.__name__
