"""The public tree holds nothing of the factory that built it.

(a) No tracked path lives under .factory/ (that folder is local and ignored; a forced `git add -f` must turn this red).
(b) When the env UBOGRAPH_SCRUB_DENYLIST names a file, no tracked file contains any word listed there (case-insensitive). The list is
    private: blank lines and # comments are dropped (a blank line would match every file), and every failure message gives COUNTS and
    PATHS only, never a listed word and never a matched line. (b) is skipped when the env is unset.
The pure helpers at the top are tested with made-up words, so the rules hold without the private file.
"""
import os
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
ENV = "UBOGRAPH_SCRUB_DENYLIST"


def in_git():
    r = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    return r.returncode == 0 and Path(r.stdout.strip()).resolve() == REPO.resolve()


needs_git = pytest.mark.skipif(not in_git(), reason="not a git work tree of this repo (archive copy)")


def parse_denylist(text):
    """The words of a denylist: one per line, blank lines and # comments dropped, trimmed, lower-cased as bytes."""
    words = []
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            words.append(line.lower().encode("utf-8"))
    return words


def tracked_files(repo=REPO):
    out = subprocess.run(["git", "-C", str(repo), "ls-files", "-z"], capture_output=True, check=True).stdout
    return [p for p in out.decode("utf-8").split("\0") if p]


def under_factory(paths):
    return [p for p in paths if p == ".factory" or p.startswith(".factory/")]


def scrub_hits(paths, words, read):
    """{path: number of distinct listed words in it} for every path with at least one hit. `read(path)` returns the bytes."""
    hits = {}
    for path in paths:
        data = read(path).lower()
        n = sum(1 for w in words if w in data)
        if n:
            hits[path] = n
    return hits


def report(hits):
    """The failure text: how many files, which paths and how many words each. Never a word, never a line."""
    lines = [f"{len(hits)} tracked file(s) hold words from the private denylist:"]
    lines += [f"  {path}: {n} word(s)" for path, n in sorted(hits.items())]
    return "\n".join(lines)


# ---- the rules, on made-up data -------------------------------------------------------------------------------------
def test_a_blank_or_comment_line_is_not_a_word():
    words = parse_denylist("# a comment\n\n   \nAlpha Beta\n  gamma  \n#delta\n")
    assert words == [b"alpha beta", b"gamma"]
    # the trap: a blank word matches every file
    assert scrub_hits(["x"], [b""], lambda p: b"anything") == {"x": 1}
    assert scrub_hits(["x"], words, lambda p: b"anything") == {}


def test_scan_is_case_insensitive_and_counts_distinct_words():
    words = parse_denylist("one\ntwo\nthree\n")
    files = {"a.txt": b"ONE and Two and one again", "b.txt": b"nothing here", "c.txt": b"three"}
    assert scrub_hits(sorted(files), words, files.__getitem__) == {"a.txt": 2, "c.txt": 1}


def test_failure_message_gives_counts_and_paths_only():
    words = parse_denylist("secretterm\n")
    hits = scrub_hits(["docs/a.md"], words, lambda p: b"line with SecretTerm inside")
    text = report(hits)
    assert "docs/a.md" in text and "1 tracked file" in text
    assert "secretterm" not in text.lower()
    assert "line with" not in text


def test_factory_paths_are_found_at_the_root_only():
    assert under_factory(["a.md", ".factory/x.md", "docs/.factory/y", ".factory"]) == [".factory/x.md", ".factory"]


# ---- the real tree ---------------------------------------------------------------------------------------------------
@needs_git
def test_no_tracked_path_under_factory():
    bad = under_factory(tracked_files())
    assert not bad, f"{len(bad)} tracked path(s) under .factory/: {bad[:5]}"


@needs_git
@pytest.mark.skipif(not os.environ.get(ENV), reason=f"{ENV} is not set")
def test_no_tracked_file_holds_a_denylisted_word():
    path = Path(os.environ[ENV]).expanduser()
    assert path.is_file(), f"{ENV} names a file that does not exist"
    words = parse_denylist(path.read_text(encoding="utf-8"))
    assert words, "the denylist holds no words"
    hits = scrub_hits(tracked_files(), words, lambda p: (REPO / p).read_bytes() if (REPO / p).is_file() else b"")
    assert not hits, report(hits)
