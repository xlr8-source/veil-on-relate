"""Owner naming rulings (15 Nov NAMING): the feature is "Ultimate beneficial owners", never "powerful".

1. The tool id is view_ubo. The old id (OLD_TOOL_ID) lives nowhere in the repo except CHANGELOG history lines and test code.
2. The word "powerful" (any case) and the bare word "power" are written in no file the repo holds. The scan reads EVERY tracked or
   untracked-not-ignored text file and also every file name. It skips only (SKIP_GLOBS): tests/*.py, web/src/**/*.test.*,
   CHANGELOG.md and src/ubograph/fixtures/world.py (a comment that is never emitted). "powered by Relate" stays
   allowed (a word boundary: "power" does not match "powered").
3. One more exemption, from the runner's ruling: a visitor's own typed phrase ("who is the most powerful") may appear in an eval or
   grammar file, ONLY as the string value of the leaf key `input` or `question` (the same rule as tests/test_voice.py). Any answer,
   label or other string in the same file still fails.
   web/src/naming.test.ts is the TS twin of this scan and stays in force.
"""
import json
import os
import re
import shutil
import subprocess
import sys
from fnmatch import fnmatch
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
OLD_TOOL_ID = "view_" + "power"
NEW_TOOL_ID = "view_ubo"
POWERFUL = re.compile(r"powerful", re.I)  # the word, in any case, also inside a longer token or file name
POWER = re.compile(r"\bpower\b", re.I)  # the bare word; "powered" and "power_user" are other tokens
# Skipped by path (glob, or the web/src test rule in is_skipped). Test code spells the words to ban them; CHANGELOG.md is history;
# world.py holds one comment that quotes a visitor phrase and is never emitted.
SKIP_GLOBS = ("tests/*.py", "CHANGELOG.md", "src/ubograph/fixtures/world.py")
# Visitor phrases: eval and grammar files only (same lists as tests/test_voice.py), ONLY the leaf keys below.
VISITOR_INPUT_KEYS = {"input", "question"}
VISITOR_FILE_GLOBS = ("eval/*.json", "eval/*.jsonl", "contracts/question_vectors.json", "contracts/grammar*.json",
                      "contracts/eval_questions*.json", "contracts/evals/*.json")


# The ONE place that mirrors the repo's .gitignore for a tree with no git (the runner's `git archive` copy). A test below proves it
# lists exactly what git lists for every .gitignore line, so the two cannot drift.
PRUNE_ANY_DEPTH = (".factory", "__pycache__", ".pytest_cache", "*.egg-info", ".wrangler")  # directory names, at any depth
PRUNE_FROM_ROOT = (".venv", "data", "snapshots/real-*", "store/real-*", "store/.old-*", "store/.tmp-*", "runs/real",
                   "eval/real", "tools/wasm-smoke/node_modules", "tools/deploy/node_modules", "web/node_modules", "web/dist*")  # directory paths from the repo root
PRUNE_FILES = (".venv", ".env", ".env.*", "*.key", "ch-api-key*", ".dev.vars")  # file names, at any depth
KEEP_FILES = (".env.example",)  # the one negation in .gitignore


def _git_root(repo):
    """The repo path when it is itself the top of a git work tree, else None (no .git, or only some OUTER repo above it)."""
    r = subprocess.run(["git", "-C", str(repo), "rev-parse", "--show-toplevel"], capture_output=True)
    if r.returncode != 0:
        return None
    top = r.stdout.decode("utf-8", errors="surrogateescape").strip()
    return Path(top) if Path(top).resolve() == Path(repo).resolve() else None


def _pruned_dir(rel, name):
    return any(fnmatch(name, g) for g in PRUNE_ANY_DEPTH) or any(fnmatch(rel, g) for g in PRUNE_FROM_ROOT)


def _pruned_file(name):
    return name not in KEEP_FILES and any(fnmatch(name, g) for g in PRUNE_FILES)


def _walk(repo=REPO):
    """Repo-relative paths of every file under repo, skipping the ignored directories and files (no git needed), sorted."""
    out = []
    repo = Path(repo)
    for dirpath, dirnames, filenames in os.walk(repo):
        here = Path(dirpath).relative_to(repo).as_posix()
        prefix = "" if here == "." else here + "/"
        dirnames[:] = sorted(d for d in dirnames if not _pruned_dir(prefix + d, d) and d != ".git")
        out.extend(prefix + f for f in filenames if f != ".git" and not _pruned_file(f))  # a worktree has a .git FILE
    return sorted(out)


def _tracked(repo=REPO):
    """Tracked or untracked-not-ignored files per git; with no git work tree at the repo root, the pruned filesystem walk."""
    if _git_root(repo) is None:
        return _walk(repo)
    r = subprocess.run(["git", "-C", str(repo), "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                       capture_output=True, check=True)
    return sorted(raw.decode("utf-8", errors="surrogateescape") for raw in set(r.stdout.split(b"\0")) if raw)


def _is_test_code(rel):
    parts = rel.split("/")
    return parts[0] == "tests" or (parts[0] == "web" and re.search(r"\.test\.(ts|tsx)$", parts[-1]) is not None)


def is_skipped(rel):
    if any(fnmatch(rel, g) for g in SKIP_GLOBS):
        return True
    return rel.startswith("web/src/") and fnmatch(rel.rsplit("/", 1)[-1], "*.test.*")


def scanned_files(repo=REPO):
    """Repo-relative paths of every file the naming scan reads: all tracked or untracked-not-ignored files minus the skips."""
    return [rel for rel in _tracked(repo) if not is_skipped(rel) and (repo / rel).is_file()]


def _strip_visitor_input(node):
    """The document without the string values of leaf keys input and question (keys, other strings and nested objects stay)."""
    if isinstance(node, dict):
        return {k: ("" if k in VISITOR_INPUT_KEYS and isinstance(v, str) else _strip_visitor_input(v)) for k, v in node.items()}
    if isinstance(node, list):
        return [_strip_visitor_input(v) for v in node]
    return node


class _DuplicateKey(ValueError):
    pass


def _no_duplicate_keys(pairs):
    """object_pairs_hook: json.loads would keep the last of two equal keys and hide the first value, so a duplicate is an error."""
    keys = [k for k, _ in pairs]
    if len(keys) != len(set(keys)):
        raise _DuplicateKey("a key appears twice in one object")
    return dict(pairs)


def _text_to_scan(rel, data):
    """The text a ban is checked against. None for a binary file. A visitor-input file loses its input/question strings first;
    a file that does not parse is scanned whole (never a silent pass)."""
    if b"\0" in data:
        return None
    text = data.decode("utf-8", errors="ignore")
    if any(fnmatch(rel, g) for g in VISITOR_FILE_GLOBS):
        try:
            if rel.endswith(".jsonl"):
                return "\n".join(json.dumps(_strip_visitor_input(json.loads(ln, object_pairs_hook=_no_duplicate_keys)))
                                 for ln in text.splitlines() if ln.strip())
            return json.dumps(_strip_visitor_input(json.loads(text, object_pairs_hook=_no_duplicate_keys)))
        except ValueError:
            return text
    return text


def scan(rx, repo=REPO):
    hits = []
    for rel in scanned_files(repo):
        text = _text_to_scan(rel, (repo / rel).read_bytes())
        if rx.search(rel) or (text is not None and rx.search(text)):
            hits.append(rel)
    return hits


def _scratch(tmp_path, files):
    root = tmp_path / "r"
    root.mkdir(parents=True)
    subprocess.run(["git", "-C", str(root), "init", "-q"], check=True, capture_output=True)
    for rel, body in files.items():
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_text(body, encoding="utf-8")
    return root  # untracked and not ignored: the scan lists it


def test_scan_reads_every_text_file_and_skips_only_the_listed_paths():
    rels = set(scanned_files())
    assert {"README.md", "contracts/ui_text.json", "web/src/fixtures/agent_run.json", "docs/VOICE.md", "docs/STORE.md",
            "web/index.html", "web/app/index.html", "tools/check_secrets.py", "Makefile", "src/ubograph/config.py",
            "snapshots/demo/nodes/Company.jsonl", "cypher/schema.cypher", ".env.example"} <= rels
    assert not any(fnmatch(r, "tests/*.py") or r == "CHANGELOG.md" or r == "src/ubograph/fixtures/world.py"
                   for r in rels)
    assert not any(r.startswith("web/src/") and ".test." in r for r in rels)
    assert all(Path(REPO / r).is_file() for r in rels)


def test_no_file_says_powerful():
    assert scanned_files(), "no files to scan: an empty list would make 'no hits' true of nothing"
    hits = scan(POWERFUL)
    assert hits == [], "the feature is 'Ultimate beneficial owners'; the word powerful is banned in: %s" % hits


def test_the_snapshot_schema_says_company_size_weighting_not_power_weighting():
    text = (REPO / "contracts" / "snapshot.schema.json").read_text(encoding="utf-8")
    assert "company size weighting" in text
    assert not POWER.search(text)


def test_the_readme_says_where_to_see_what_is_in_and_has_no_status_note():
    """The old skeleton note became one true Status line; the U1 product board (S2) then asked for no 'work in progress' on a contest entry."""
    text = (REPO / "README.md").read_text(encoding="utf-8")
    assert "skeleton" not in text.lower() and "S0)" not in text
    assert "not implemented yet" not in text
    assert "work in progress" not in text.lower()
    assert not [ln for ln in text.splitlines() if ln.startswith("Status:")]
    assert text.splitlines().count("What is in: see CHANGELOG.md.") == 1


# Exact paths only (no glob). The Apache-2.0 licence text is third-party and must stay verbatim, so its "the power, direct or indirect"
# is not ours to reword.
POWER_EXEMPT_PATHS = {"web/brand-neo4j/LICENSE-relate-web-Apache-2.0.txt"}


def test_no_file_says_the_bare_word_power():
    assert scanned_files(), "no files to scan: an empty list would make 'no hits' true of nothing"
    hits = [h for h in scan(POWER) if h not in POWER_EXEMPT_PATHS]
    assert hits == [], "the bare word power is banned (only the licence text is exempt): %s" % hits


PLANTED_PLACES = ("eval/demo/q.json", "eval/q.jsonl", "src/ubograph/prompt.py", "src/ubograph/answers.txt", "src/ubograph/fixtures/other.py",
                  "contracts/chips.jsonl", "contracts/rules.yaml", "contracts/prompts/agent.md", "web/app/extra.html", "web/public/x.svg",
                  "web/scripts/build.mjs", "web/src/legacy.js", "web/src/chat/strings.ts", "tools/helper.py", "docs/sub/notes.md",
                  "README.md", "Makefile", "snapshots/demo/nodes/X.jsonl")


def test_a_planted_hit_is_found_in_every_place_the_scan_must_cover(tmp_path):
    for n, (rx, word) in enumerate(((POWERFUL, "The Most PoWeRfUl owners"), (POWER, "a POWER list"))):
        for rel in PLANTED_PLACES:
            root = _scratch(tmp_path / str(n) / rel.replace("/", "_"), {rel: word})
            assert scan(rx, root) == [rel], (rx.pattern, rel)
    # a powerful file NAME is a hit on its own, even when the body is clean
    root = _scratch(tmp_path / "name", {"contracts/powerful-chips.json": "{}"})
    assert scan(POWERFUL, root) == ["contracts/powerful-chips.json"]


def test_the_skipped_paths_are_not_scanned(tmp_path):
    skipped = ("tests/test_x.py", "web/src/a.test.ts", "web/src/chat/b.test.tsx",
               "CHANGELOG.md", "src/ubograph/fixtures/world.py")
    root = _scratch(tmp_path, {rel: "most powerful, power" for rel in skipped})
    assert scan(POWERFUL, root) == [] and scan(POWER, root) == []
    # the skips are exact: a sibling of a skipped file, and a non-test file under web/src, are scanned
    root2 = _scratch(tmp_path / "two", {"src/ubograph/fixtures/world2.py": "powerful", "web/src/a.ts": "powerful",
                                         "tests/data.json": "powerful", "docs/notes.md": "powerful", "CHANGELOG.txt": "powerful"})
    assert scan(POWERFUL, root2) == ["CHANGELOG.txt", "docs/notes.md", "src/ubograph/fixtures/world2.py", "tests/data.json", "web/src/a.ts"]


def test_bare_power_is_banned_but_powered_by_relate_is_not(tmp_path):
    ok = {"README.md": "powered by Relate", "docs/a.md": "VEIL, Powered By Relate by Neo4j", "src/a.py": "x = empowered; power_user = 1",
          "contracts/p.json": '{"t": "superpowers"}'}
    assert scan(POWER, _scratch(tmp_path, ok)) == []
    bad = {"a.md": "Power", "b.md": "the (power) list", "c.md": "power-user", "d.md": "no power.", "e/power.md": "x"}
    assert scan(POWER, _scratch(tmp_path / "bad", bad)) == sorted(bad)


def test_a_visitor_phrase_is_allowed_only_as_an_input_or_question_value(tmp_path):
    phrase = "who is the most powerful"
    ok = {"eval/demo/q.json": json.dumps({"cases": [{"input": phrase, "expect": "ubo"}, {"question": phrase}]}),
          "eval/q.jsonl": json.dumps({"input": phrase}) + "\n" + json.dumps({"question": phrase, "answer": "Ultimate beneficial owners"}) + "\n",
          "contracts/question_vectors.json": json.dumps([{"input": phrase}]),
          "contracts/grammar_v2.json": json.dumps({"question": phrase}),
          "contracts/evals/set.json": json.dumps({"input": phrase})}
    assert scan(POWERFUL, _scratch(tmp_path, ok)) == []
    # the same phrase under any other key, in a nested object under input, in a list, or as a key, still fails
    for rel, doc in (("eval/demo/a.json", {"input": phrase, "answer": "the most powerful owner"}),
                     ("eval/demo/b.json", {"cases": [{"expect": {"label": "Most powerful"}}]}),
                     ("eval/demo/c.json", {"input": {"text": phrase}}),
                     ("eval/demo/d.json", {"input": [phrase]}),
                     ("eval/demo/e.json", {"powerful": 1}),
                     ("eval/f.jsonl", {"input": phrase, "answer": "powerful"}),
                     ("contracts/question_vectors.json", [{"input": "ok", "caption": "Powerful"}])):
        r = _scratch(tmp_path / rel.replace("/", "_"), {rel: json.dumps(doc) + "\n"})
        assert scan(POWERFUL, r) == [rel], rel
    # outside the eval and grammar files the exemption does not exist, even for the same keys
    for rel in ("contracts/ui_text.json", "contracts/try_asking.json", "web/src/fixtures/q.json", "docs/q.json", "src/ubograph/q.json"):
        r = _scratch(tmp_path / ("x" + rel.replace("/", "_")), {rel: json.dumps({"input": phrase})})
        assert scan(POWERFUL, r) == [rel], rel
    # a file that does not parse is scanned whole
    bad = _scratch(tmp_path / "broken", {"eval/demo/z.json": '{"input": "' + phrase + '"'})
    assert scan(POWERFUL, bad) == ["eval/demo/z.json"]


def test_the_old_tool_id_is_gone_and_the_new_one_is_in_the_contracts():
    hits = []
    for rel in _tracked():
        p = REPO / rel
        if _is_test_code(rel) or rel == "CHANGELOG.md" or not p.is_file():
            continue
        if OLD_TOOL_ID in p.read_bytes().decode("utf-8", errors="ignore") or OLD_TOOL_ID in rel:
            hits.append(rel)
    assert hits == [], "the tool id is %s now; still the old id in: %s" % (NEW_TOOL_ID, hits)
    for rel in ("contracts/examples/ui/agent_run.json", "contracts/examples/ui/table.json", "web/src/fixtures/agent_run.json"):
        assert NEW_TOOL_ID in (REPO / rel).read_text(encoding="utf-8"), rel


def test_no_test_asserts_the_old_tool_id_either():
    for rel in ("tests/test_ui_schema.py",):
        assert OLD_TOOL_ID not in (REPO / rel).read_text(encoding="utf-8"), rel


# ---- S1-harden2 item 7: three residuals of the S0 review (duplicate JSON keys, nested node_modules, an empty file list) ----
# (the guard against an empty list is in test_no_file_says_powerful and test_no_file_says_the_bare_word_power above)

def test_a_duplicate_key_in_an_eval_file_does_not_hide_the_first_value(tmp_path):
    """json.loads keeps the LAST of two equal keys, so {"answer": "powerful", "answer": "x"} used to look clean."""
    dup_object = '{"input": "ok", "answer": "the most powerful", "answer": "fine"}'
    dup_nested = '{"cases": [{"expect": {"label": "powerful", "label": "x"}}]}'
    r = _scratch(tmp_path, {"eval/demo/a.json": dup_object, "eval/demo/b.json": dup_nested, "eval/c.jsonl": dup_object + "\n"})
    assert scan(POWERFUL, r) == ["eval/c.jsonl", "eval/demo/a.json", "eval/demo/b.json"]
    # a duplicate key is not a way to hide the visitor exemption either: the file is read whole, input value and all
    d = _scratch(tmp_path / "d", {"eval/demo/z.json": '{"input": "who is the most powerful", "input": "ok"}'})
    assert scan(POWERFUL, d) == ["eval/demo/z.json"]
    # and a file with no duplicate still gets the exemption
    e = _scratch(tmp_path / "e", {"eval/demo/y.json": '{"input": "who is the most powerful", "x": "ok"}'})
    assert scan(POWERFUL, e) == []


def test_node_modules_is_pruned_only_where_gitignore_says_so(tmp_path):
    """.gitignore ignores /web/node_modules/, /tools/wasm-smoke/node_modules/ and /tools/deploy/node_modules/ only. A node_modules anywhere else is listed by git, so
    the scan must read it (before, the walk pruned any node_modules at any depth and the drift guard did not notice)."""
    files = {"src/node_modules/a.js": "powerful", "docs/x/node_modules/b.md": "powerful", "web/src/node_modules/c.js": "powerful",
             "web/node_modules/d.js": "powerful", "tools/wasm-smoke/node_modules/e.js": "powerful", "tools/deploy/node_modules/f.js": "powerful", "ok.md": "fine"}
    git_root = _scratch(tmp_path / "g", files)
    (git_root / ".gitignore").write_text((REPO / ".gitignore").read_text(encoding="utf-8"), encoding="utf-8")
    listed = scan(POWERFUL, git_root)
    assert listed == ["docs/x/node_modules/b.md", "src/node_modules/a.js", "web/src/node_modules/c.js"], listed
    shutil.rmtree(git_root / ".git")
    assert scan(POWERFUL, git_root) == listed  # the same with no git
    assert "node_modules" not in PRUNE_ANY_DEPTH


def test_the_drift_guard_covers_a_nested_node_modules():
    assert "src/node_modules/x.js" in DRIFT_KEPT and "web/src/node_modules/x.js" in DRIFT_KEPT


@pytest.mark.parametrize("real_test", ["test_no_file_says_powerful", "test_no_file_says_the_bare_word_power"])
def test_the_real_tree_scans_fail_when_the_file_list_is_empty(monkeypatch, real_test):
    """An empty list would make 'no hits' true of nothing."""
    globals()[real_test]()  # passes on the real tree
    monkeypatch.setattr(sys.modules[__name__], "_tracked", lambda repo=REPO: [])
    with pytest.raises(AssertionError, match="no files"):
        globals()[real_test]()


# ---- outside a git work tree (the runner's `git archive` copy has no .git): the scans still RUN, over a filesystem walk ----

def _plain(tmp_path, files):
    """A tree with no .git anywhere above it (tmp_path is under the system temp dir): the fallback walk must list it."""
    root = tmp_path / "plain"
    for rel, body in files.items():
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_text(body, encoding="utf-8")
    return root


def test_a_planted_hit_is_found_in_a_tree_without_git_and_node_modules_is_not_scanned(tmp_path):
    root = _plain(tmp_path, {"README.md": "ok", "src/ubograph/a.py": "The Most Powerful owners", "docs/b.md": "a power list",
                             "web/node_modules/pkg/index.js": "powerful power view_" + "power",
                             "web/dist-site/app.js": "powerful", "web/dist/app.js": "power",
                             "src/ubograph/__pycache__/x.pyc.txt": "powerful", ".venv/lib/x.py": "powerful",
                             "tools/wasm-smoke/node_modules/m.js": "powerful", "tools/deploy/node_modules/w.js": "powerful",
                             ".pytest_cache/n": "powerful"})
    assert not (root / ".git").exists()
    assert scan(POWERFUL, root) == ["src/ubograph/a.py"]
    assert scan(POWER, root) == ["docs/b.md"]
    assert _tracked(root) == ["README.md", "docs/b.md", "src/ubograph/a.py"]


def test_a_tree_without_git_inside_another_git_tree_is_still_walked(tmp_path):
    parent = tmp_path / "outer"
    parent.mkdir()
    subprocess.run(["git", "-C", str(parent), "init", "-q"], check=True, capture_output=True)
    (parent / ".gitignore").write_text("*\n", encoding="utf-8")  # the outer repo would list nothing at all
    inner = _plain(parent, {"a.md": "powerful"}).parent / "plain"
    assert scan(POWERFUL, inner) == ["a.md"]


def _gitignore_samples():
    """One sample path per .gitignore line (plus a nested copy of every unanchored one), built from the pattern itself."""
    samples = []
    for line in (REPO / ".gitignore").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        neg = line.startswith("!")
        pat = line.lstrip("!")
        is_dir, anchored = pat.endswith("/"), pat.startswith("/") or "/" in pat.rstrip("/")
        path = pat.strip("/").replace("*", "x") + ("/file.txt" if is_dir else "")
        samples.append(path)
        if not anchored:
            samples.append("sub/" + path)
        assert not neg or not is_dir, "a negated directory pattern is not modelled; extend the fallback and this test: " + line
    return samples


# files git must list and the walk must too; the nested node_modules ones are the part of .gitignore that is anchored to two paths only
DRIFT_KEPT = ["README.md", "src/a.py", "web/src/a.ts", "web/package-lock.json", "snapshots/demo/n.jsonl", "store/demo/m.json",
              "snapshots/real.md", "data.md", "eval/real.md", ".env.example", "sub/.env.example", "src/node_modules/x.js",
              "web/src/node_modules/x.js"]


def test_the_fallback_walk_lists_exactly_what_git_lists_for_every_gitignore_pattern(tmp_path):
    """Drift guard: every .gitignore line gets a sample path in a real git repo carrying the repo's own .gitignore; the walk must
    list the same files as git. A new .gitignore pattern that PRUNE_* does not cover makes this fail."""
    root = tmp_path / "g"
    root.mkdir()
    subprocess.run(["git", "-C", str(root), "init", "-q"], check=True, capture_output=True)
    (root / ".gitignore").write_text((REPO / ".gitignore").read_text(encoding="utf-8"), encoding="utf-8")
    kept = DRIFT_KEPT
    samples = _gitignore_samples()
    assert len(samples) >= 15 and ".env.example" in samples
    for rel in samples + kept:
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_text("x", encoding="utf-8")
    from_git = _tracked(root)
    assert from_git == sorted(set(kept) | {".gitignore"} | {s for s in samples if s.endswith("example")}), from_git
    shutil.rmtree(root / ".git")  # now the same files, with no git: the walk must agree
    assert _tracked(root) == from_git


def test_the_fallback_walk_agrees_with_git_on_the_real_tree():
    if _git_root(REPO) is None:
        return  # a git archive copy: nothing to compare with
    assert _walk(REPO) == _tracked(REPO)
