import fnmatch
import json
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent


def in_git():
    r = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    return r.returncode == 0 and Path(r.stdout.strip()).resolve() == REPO.resolve()


needs_git = pytest.mark.skipif(not in_git(), reason="not a git work tree of this repo (archive copy)")


def candidate_files():
    """What `git add -A` would commit: tracked plus untracked-and-not-ignored."""
    out = subprocess.run(["git", "-C", str(REPO), "ls-files", "--cached", "--others", "--exclude-standard"],
                         capture_output=True, text=True, check=True).stdout
    return [l for l in out.splitlines() if l]


@pytest.fixture
def scratch_repo(tmp_path):
    """A fresh git repo that has only our .gitignore: works in a clone and in an archive copy."""
    root = tmp_path / "scratch"
    root.mkdir()
    subprocess.run(["git", "-C", str(root), "init", "-q"], check=True)
    (root / ".gitignore").write_text((REPO / ".gitignore").read_text())
    return root


def ignored(root, rel):
    return subprocess.run(["git", "-C", str(root), "check-ignore", "-q", rel]).returncode == 0


SHOULD_BE_IGNORED = [
    ".venv/lib/x.py", ".env", ".env.local", ".env.tmp", "data/raw/a.zip", "data/staging/stage.sqlite",
    "data/officers/officers.sqlite", "snapshots/real-10k/manifest.json", "snapshots/real-1k/nodes/Company.jsonl.gz",
    "store/real-10k/x.parquet", "store/.tmp-demo-123/wal", "runs/real/q.json", "eval/real/results.jsonl",
    ".dev.vars", ".wrangler/state", "worker/secret.key", "ch-api-key.txt", "ch-api-key", "__pycache__/x.pyc",
    ".pytest_cache/v", "tools/wasm-smoke/node_modules/pkg/index.js", "tools/deploy/node_modules/pkg/index.js", ".factory/anything.md",
]
SHOULD_BE_TRACKED = [
    "snapshots/tiny/manifest.json", "snapshots/demo/manifest.json", "store/demo/data.parquet", "runs/demo/q01.json",
    "eval/demo/questions.json", ".env.example", "contracts/golden/tiny/owners_of__c1.json", "src/ubograph/cli.py",
    "src/ubograph/data/uk_names.csv", "tools/check_secrets.py",
]


@pytest.mark.parametrize("rel", SHOULD_BE_IGNORED)
def test_ignored(scratch_repo, rel):
    assert ignored(scratch_repo, rel), rel


@pytest.mark.parametrize("rel", SHOULD_BE_TRACKED)
def test_not_ignored(scratch_repo, rel):
    assert not ignored(scratch_repo, rel), rel


def test_gitattributes_marks_store_binary():
    assert "store/** binary" in (REPO / ".gitattributes").read_text().splitlines()


GIT_LF_ONLY = ["snapshots/tiny/manifest.json", "snapshots/tiny/nodes/Company.jsonl", "contracts/canonical_vectors.json",
               "contracts/golden/x.model.txt", "runs/demo/a.json", "eval/answers/a.json", "tests/expected/tiny_answers.json"]


def test_gitattributes_keeps_byte_exact_files_lf_only():
    lines = (REPO / ".gitattributes").read_text().splitlines()
    for pat in ("snapshots/** -text", "contracts/** -text", "runs/** -text", "eval/** -text", "tests/expected/** -text"):
        assert pat in lines, pat


def test_git_reports_text_unset_for_byte_exact_paths(scratch_repo):
    """With `-text` git never rewrites line endings (core.autocrlf=true included), so the shas in a snapshot hold."""
    (scratch_repo / ".gitattributes").write_text((REPO / ".gitattributes").read_text())
    for rel in GIT_LF_ONLY:
        out = subprocess.run(["git", "-C", str(scratch_repo), "check-attr", "text", "--", rel],
                             capture_output=True, text=True, check=True).stdout
        assert out.strip().endswith("text: unset"), (rel, out)


def _extensionless_text_files():
    out = []
    for rel in candidate_files():
        path = REPO / rel
        if "." in Path(rel).name or not path.is_file() or rel.startswith("store/"):
            continue
        if b"\0" not in path.read_bytes()[:4096]:
            out.append(rel)
    return out


@needs_git
def test_extensionless_text_files_and_shell_scripts_are_lf_in_every_checkout(scratch_repo):
    """N-B: `setup` starts with a shebang, so a CRLF checkout (core.autocrlf=true) would give `/bin/sh^M`. Every
    extensionless text file in the tree (setup, Makefile, LICENSE) and every *.sh must be pinned to eol=lf."""
    files = _extensionless_text_files() + ["tools/example.sh"]
    assert {"setup", "Makefile"} <= set(files)
    (scratch_repo / ".gitattributes").write_text((REPO / ".gitattributes").read_text())
    for rel in files:
        out = subprocess.run(["git", "-C", str(scratch_repo), "check-attr", "eol", "--", rel],
                             capture_output=True, text=True, check=True).stdout
        assert out.strip().endswith("eol: lf"), (rel, out)


def test_env_example_every_value_empty_and_names_present():
    seen = []
    for line in (REPO / ".env.example").read_text().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        assert "=" in line, line
        name, value = line.split("=", 1)
        assert value == "", "value must be empty on %s" % name
        seen.append(name)
    for must in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "UBOGRAPH_PROVIDER", "UBOGRAPH_MODEL",
                 "OPENAI_BASE_URL", "UBOGRAPH_DATA_DIR"):
        assert must in seen
    assert len(seen) == len(set(seen))


@needs_git
def test_dotenv_is_ignored_and_untracked_in_this_repo():
    assert ignored(REPO, ".env")
    r = subprocess.run(["git", "-C", str(REPO), "ls-files", "--error-unmatch", ".env"], capture_output=True)
    assert r.returncode != 0
    assert ".env.example" in candidate_files() or (REPO / ".env.example").exists()
    assert not ignored(REPO, ".env.example")


@needs_git
def test_nothing_real_or_secret_would_be_committed():
    files = candidate_files()
    bad_globs = ["*.venv*", ".venv/*", "data/*", "snapshots/real-*", "store/real-*", "store/.tmp-*", "runs/real/*",
                 "eval/real/*", "*.key", "ch-api-key*", ".dev.vars", ".wrangler/*", ".env", ".env.local", "*.egg-info/*",
                 "*__pycache__*", ".factory/*"]
    offenders = [f for f in files if any(fnmatch.fnmatch(f, g) for g in bad_globs)]
    assert offenders == []
    manifests = [f for f in files if f.endswith("manifest.json")]
    for m in manifests:
        data = json.loads((REPO / m).read_text())
        assert data.get("kind") != "real", m
