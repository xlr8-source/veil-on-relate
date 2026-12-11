"""The product name has one source (config.PRODUCT_NAME) and one mirror for the TS side (contracts/product.json).

The title is "VEIL", with "powered by Relate" as the credit line under it (owner order 15 Nov). Both retired
titles (RETIRED_TITLES: the "on Relate" form and the "Relate" first form) are banned in every scanned file. The scan is not case
sensitive and also catches a title written with a hyphen, an underscore, no separator, a no-break space or a line break between
the words. Letters on either side stop a match ("unveil on related work"). The word VEIL alone is NOT banned: brand assets, the
header lockup and the credit line use it. The one exemption is the CHANGELOG history section (see CHANGELOG_HISTORY_HEADINGS).
"""
import json
import re
from pathlib import Path

from ubograph import config

REPO = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".venv", ".git", "__pycache__", "ubograph.egg-info", ".pytest_cache", "node_modules"}
# The two retired titles. Built from words so this file can say them; the scan catches both everywhere it scans.
RETIRED_TITLES = ("VEIL on Relate", "Relate VEIL")
# The only exemption: CHANGELOG.md sections that record the older renames as history. Exempt by exact heading, and only
# that section's lines, and the heading may occur only once. A new entry, or a retired title anywhere else in the changelog, still fails the scan.
CHANGELOG = "CHANGELOG.md"
CHANGELOG_HISTORY_HEADINGS = ("### Added (S0 product name)",)
_SEP = "[\\s_\u2010-\u2015\u2212-]*"  # whitespace (incl. nbsp and line breaks), underscore, any dash, or nothing


def _name_pattern(name):
    """The words in order, any separator (or none) between them, and no letter touching either end."""
    words = _SEP.join(re.escape(w) for w in name.split())
    return "(?<![A-Za-z])" + words + "(?![A-Za-z])"


NAME_RE = re.compile("|".join(_name_pattern(n) for n in RETIRED_TITLES), re.IGNORECASE)
# The only strings that may carry the retired slug: the owner-approved repo and site addresses (stripped before matching).
ALLOWED_STRINGS = ("github.com/xlr8-source/veil-on-relate", "veil-on-relate.pages.dev")


def _has_retired_title(text):
    for allowed in ALLOWED_STRINGS:
        text = re.sub(re.escape(allowed), " ", text, flags=re.IGNORECASE)
    return bool(NAME_RE.search(text))


def _candidates(repo):
    """Paths a commit could hold: tracked plus untracked-but-not-ignored (so .factory/ and build output are skipped).
    Falls back to walking the tree only when git is missing or the folder is not a repository."""
    import subprocess
    try:
        r = subprocess.run(["git", "-C", str(repo), "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                           capture_output=True, check=True)
    except (OSError, subprocess.CalledProcessError):
        return sorted(p.relative_to(repo) for p in repo.rglob("*"))
    return sorted(Path(raw.decode("utf-8", errors="surrogateescape")) for raw in set(r.stdout.split(b"\0")) if raw)


def _files(repo=REPO):
    for rel in _candidates(repo):
        p = repo / rel
        if not p.is_file() or set(rel.parts) & SKIP_DIRS:
            continue
        if rel.parts[0] == "tests" and p.suffix == ".py":
            continue  # test code builds the name from the constant; it is not user-facing text
        yield rel.as_posix(), p


def test_constant_is_the_agreed_name():
    assert config.PRODUCT_NAME == "VEIL"


def test_json_mirror_agrees_with_the_constant():
    data = json.loads((REPO / "contracts" / "product.json").read_text(encoding="utf-8"))
    assert data == {"product_name": config.PRODUCT_NAME}


def _without_changelog_history(text):
    """The changelog minus the lines of the exempt history sections (a section runs to the next heading of any level)."""
    kept, exempt = [], False
    for line in text.splitlines():
        if line.startswith("#"):
            exempt = line.strip() in CHANGELOG_HISTORY_HEADINGS
        if not exempt:
            kept.append(line)
    return "\n".join(kept)


def _hits(repo=REPO):
    hits = []
    for rel, p in _files(repo):
        try:
            text = p.read_bytes().decode("utf-8", errors="ignore")
        except OSError:
            hits.append("UNREADABLE:" + rel)  # a file the scan cannot read fails the test (never a silent skip)
            continue
        if rel == CHANGELOG:
            lines = [ln.strip() for ln in text.splitlines()]
            if any(lines.count(h) > 1 for h in CHANGELOG_HISTORY_HEADINGS):
                hits.append(rel)  # a second copy of the exempt heading would hide new text: the exemption is one section, once
                continue
            text = _without_changelog_history(text)
        if _has_retired_title(text) or NAME_RE.search(rel):
            hits.append(rel)
    return hits


def test_name_is_not_written_anywhere_else():
    hits = _hits()
    assert hits == [], "a retired title is written in: %s (the title is config.PRODUCT_NAME, credit line powered by Relate)" % hits


def test_config_assigns_the_name_exactly_once():
    text = (REPO / "src/ubograph/config.py").read_text(encoding="utf-8")
    assert len(re.findall(r"^PRODUCT_NAME\s*=", text, re.M)) == 1
    assert not NAME_RE.search(text)  # neither retired title lingers, not even in a comment


def test_changelog_exemption_is_only_the_named_history_section(tmp_path):
    old = RETIRED_TITLES[0]
    exempt = CHANGELOG_HISTORY_HEADINGS[0]
    root = _scratch_repo(tmp_path)
    log = root / CHANGELOG
    # quoted inside the exempt section: allowed
    log.write_text("# Changelog\n### Added (S9 new)\n- fine\n" + exempt + "\n- it replaces " + old + ".\n")
    _git_add(root, CHANGELOG)
    assert _hits(root) == []
    # quoted in any other section, or above the first heading, or in a section whose heading only starts like the exempt one: caught
    for text in ("# Changelog\n- " + old + " first\n",
                 "# Changelog\n### Added (S9 new)\n- title " + old + "\n" + exempt + "\n- ok\n",
                 "# Changelog\n" + exempt + "\n- ok\n### Added (S9 new)\n- title " + old + "\n",
                 "# Changelog\n" + exempt + " more\n- " + old + "\n",
                 "# Changelog\n" + exempt + "\n- ok\n## [Unreleased]\n- " + RETIRED_TITLES[1] + "\n"):
        log.write_text(text)
        assert _hits(root) == [CHANGELOG], text
    # the exemption is for the changelog only: the same section in another file is caught
    (root / "NOTES.md").write_text(exempt + "\n- " + old + "\n")
    log.write_text("# Changelog\n")
    _git_add(root, "NOTES.md")
    assert _hits(root) == ["NOTES.md"]


def test_a_duplicate_exempt_heading_is_a_hit_even_with_a_clean_body(tmp_path):
    exempt = CHANGELOG_HISTORY_HEADINGS[0]
    root = _scratch_repo(tmp_path)
    log = root / CHANGELOG
    log.write_text("# Changelog\n" + exempt + "\n- history\n")
    _git_add(root, CHANGELOG)
    assert _hits(root) == []  # once is the history section
    for text in ("# Changelog\n" + exempt + "\n- history\n" + exempt + "\n- " + RETIRED_TITLES[0] + "\n",
                 "# Changelog\n" + exempt + "\n- history\n### Added (S9)\n- x\n" + exempt + "\n- clean\n"):
        log.write_text(text)
        assert _hits(root) == [CHANGELOG], text


def test_the_exempt_heading_occurs_exactly_once_in_the_real_changelog():
    lines = [ln.strip() for ln in (REPO / CHANGELOG).read_text(encoding="utf-8").splitlines()]
    for heading in CHANGELOG_HISTORY_HEADINGS:
        assert lines.count(heading) == 1, heading


def test_the_real_changelog_quotes_no_retired_title_outside_the_history_section():
    text = _without_changelog_history((REPO / CHANGELOG).read_text(encoding="utf-8"))
    assert not _has_retired_title(text)
    assert any(h in (REPO / CHANGELOG).read_text(encoding="utf-8") for h in CHANGELOG_HISTORY_HEADINGS)


SEPARATORS = ("", " ", "  ", "-", "_", "\u00a0", "\u202f", "\n", "\r\n", " - ", "\t", "\u2011")


def _spaced(title, sep):
    return sep.join(title.split())


def test_scan_catches_both_retired_titles_in_any_case_with_any_separator():
    for title in RETIRED_TITLES:
        for sep in SEPARATORS:
            for fmt in (str.lower, str.upper, str.title, lambda x: x):
                s = fmt(_spaced(title, sep))
                assert NAME_RE.search("title: " + s + "!"), repr(s)
    for s in ("VEIL on Relate", "veil on relate", "VEIL-ON-RELATE", "veil_on_relate", "VeilOnRelate", "VEILonRelate",
              "VEIL\non\nRelate", "VEIL\u00a0on\u00a0Relate", "x_veil_on_relate_y", "(VEIL on Relate)", "1VEIL on Relate2",
              "Relate VEIL", "relate veil", "RELATE-VEIL", "relate_veil", "RelateVEIL", "Relate\nVEIL", "Relate\u00a0VEIL"):
        assert NAME_RE.search(s), repr(s)


def test_scan_does_not_ban_the_word_veil_or_the_credit_line():
    for s in ("VEIL", "veil", "<title>VEIL, powered by Relate</title>", "VEIL\npowered by Relate", "powered by Relate",
              "VEIL by Relate", "VEIL (powered by Relate)", "VEIL lockup", "VEIL-light.svg", "VEIL, powered by Relate by Neo4j"):
        assert not NAME_RE.search(s), repr(s)


def test_scan_leaves_normal_text_alone():
    for s in ("unveil on related work", "relate", "Relate", "veil on", "on Relate", "VEIL on the Relate team",
              "veil on related", "unveil on relate", "veil on relates", "Relate graph store", "VEIL alone",
              "relatedb.ai", "relate to veils", "related veil", "Relate VEILS", "prevail on relate", "VEIL of Relate",
              "Relate and VEIL", "veil  relate", "VEIL, Relate"):
        assert not NAME_RE.search(s), repr(s)


def test_the_constant_is_not_a_retired_title():
    assert not NAME_RE.search(config.PRODUCT_NAME)
    for title in RETIRED_TITLES:
        assert config.PRODUCT_NAME != title
        assert NAME_RE.fullmatch(title)


def test_scan_covers_the_user_facing_places():
    rels = {rel for rel, _ in _files()}
    assert "README.md" in rels
    assert any(r.startswith("src/") for r in rels)
    assert any(r.startswith("contracts/") for r in rels)


def _scratch_repo(tmp_path):
    import subprocess
    root = tmp_path / "r"
    root.mkdir()
    subprocess.run(["git", "-C", str(root), "init", "-q"], check=True, capture_output=True)
    (root / ".gitignore").write_text(".factory/\n/runs/\n")
    return root


def _git_add(root, *paths):
    import subprocess
    subprocess.run(["git", "-C", str(root), "add", *paths], check=True, capture_output=True)


def test_scan_lists_what_a_commit_could_hold_and_skips_ignored_paths(tmp_path):
    root = _scratch_repo(tmp_path)
    (root / ".factory").mkdir()
    (root / ".factory" / "plan.md").write_text("notes about " + RETIRED_TITLES[0])
    (root / "runs").mkdir()
    (root / "runs" / "out.txt").write_text(RETIRED_TITLES[0])
    (root / "kept.md").write_text("fine")
    (root / "untracked.md").write_text("fine too")  # untracked but not ignored: a commit could hold it
    _git_add(root, ".gitignore", "kept.md")
    rels = {rel for rel, _ in _files(root)}
    assert {"kept.md", "untracked.md", ".gitignore"} <= rels
    assert not any(r.startswith((".factory/", "runs/")) for r in rels)


def test_an_ignored_file_holding_the_name_does_not_fail_the_scan_but_a_tracked_one_does(tmp_path):
    root = _scratch_repo(tmp_path)
    (root / ".factory").mkdir()
    (root / ".factory" / "plan.md").write_text(RETIRED_TITLES[0])
    assert _hits(root) == []
    (root / "doc.md").write_text("title: " + RETIRED_TITLES[0])
    _git_add(root, "doc.md")
    assert _hits(root) == ["doc.md"]


def test_a_tracked_file_the_scan_cannot_read_fails_instead_of_being_skipped(tmp_path, monkeypatch):
    root = _scratch_repo(tmp_path)
    (root / "doc.md").write_text("fine")
    (root / "ok.md").write_text("fine")
    _git_add(root, "doc.md", "ok.md")
    assert _hits(root) == []
    real = Path.read_bytes

    def broken(self):
        if self.name == "doc.md":
            raise PermissionError("denied")
        return real(self)

    monkeypatch.setattr(Path, "read_bytes", broken)
    assert _hits(root) == ["UNREADABLE:doc.md"]


def test_the_name_in_a_file_name_is_caught(tmp_path):
    root = _scratch_repo(tmp_path)
    (root / "notes-veil_on_relate.md").write_text("fine")
    _git_add(root, "notes-veil_on_relate.md")
    assert _hits(root) == ["notes-veil_on_relate.md"]


def test_only_the_two_owner_approved_repo_strings_are_allowed():
    for ok in ("github.com/xlr8-source/veil-on-relate", "https://github.com/xlr8-source/veil-on-relate/tree/main",
               "veil-on-relate.pages.dev", "https://veil-on-relate.pages.dev/"):
        assert not _has_retired_title(ok), ok
    for bad in ("VEIL on Relate", "veil-on-relate", "see veil-on-relate here", "github.com/other/veil-on-relate",
                "veil_on_relate", "veil-on-relate.example.com", "VEIL on Relate github.com/xlr8-source/veil-on-relate",
                "veil-on-relate github.com/xlr8-source/veil-on-relate"):
        assert _has_retired_title(bad), bad
