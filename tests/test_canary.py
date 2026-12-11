import base64
import os
import shutil
import subprocess
import sys
import urllib.parse
from pathlib import Path

import pytest

import canary

TESTS = Path(__file__).resolve().parent


def test_canaries_are_distinct_and_not_key_shaped_in_source():
    assert len(set(canary.CANARIES.values())) == 2
    source = (TESTS / "canary.py").read_text()
    for v in canary.CANARIES.values():
        assert v not in source  # built from parts


@pytest.mark.parametrize("which", list(canary.CANARIES))
def test_scanner_finds_every_form_and_reports_paths_only(tmp_path, which):
    value = canary.CANARIES[which]
    forms = {
        "raw": value,
        "basic_colon": base64.b64encode((value + ":").encode()).decode(),
        "basic": base64.b64encode(value.encode()).decode(),
        "urlenc": urllib.parse.quote(value, safe=""),
        "first12": value[:12],
        "last8": value[-8:],
    }
    d = tmp_path / "scan"
    d.mkdir()
    try:
        for name, form in forms.items():
            (d / (name + ".txt")).write_text("x " + form + " y")
        (d / "clean.txt").write_text("nothing")
        hits = canary.scan_dirs([d])
        assert sorted(Path(h).name for h in hits) == sorted(n + ".txt" for n in forms)
        assert all(value not in h for h in hits)
    finally:
        shutil.rmtree(d)  # never leave a canary behind for the session scan


def test_allow_list_skips_dotenv_only(tmp_path):
    d = tmp_path / "scan"
    d.mkdir()
    try:
        (d / ".env").write_text("ANTHROPIC_API_KEY=" + canary.CANARY_ANTHROPIC)
        assert canary.scan_dirs([d]) == []
        (d / "other.env").write_text("ANTHROPIC_API_KEY=" + canary.CANARY_ANTHROPIC)
        assert [Path(h).name for h in canary.scan_dirs([d])] == ["other.env"]
    finally:
        shutil.rmtree(d)


def test_missing_dir_is_fine(tmp_path):
    assert canary.scan_dirs([tmp_path / "nope"]) == []


def test_canaries_are_planted_for_every_test_and_home_is_tmp(tmp_path):
    for name, value in canary.CANARIES.items():
        assert os.environ[name] == value
    assert os.environ["HOME"].startswith(str(tmp_path))
    assert os.environ["UBOGRAPH_DATA_DIR"].startswith(str(tmp_path))
    assert os.environ["UBOGRAPH_ENV_FILE"].startswith(str(tmp_path))


def _inner_project(tmp_path, body):
    proj = tmp_path / "inner"
    (proj / "tests").mkdir(parents=True)
    shutil.copy(TESTS / "conftest.py", proj / "tests" / "conftest.py")
    shutil.copy(TESTS / "canary.py", proj / "tests" / "canary.py")
    (proj / "tests" / "test_inner.py").write_text(body)
    return proj


def _run_inner(proj, tmp_path):
    base = tmp_path / "inner-basetemp"
    try:
        r = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "--basetemp", str(base),
                            str(proj / "tests")], cwd=str(proj), capture_output=True, text=True)
    finally:
        shutil.rmtree(base, ignore_errors=True)  # it holds the planted canary
    return r


def test_session_finish_scan_fails_the_run_on_a_leak(tmp_path):
    proj = _inner_project(tmp_path, (
        "import os\n"
        "def test_leaks(tmp_path):\n"
        "    (tmp_path / 'notes.txt').write_text('key ' + os.environ['ANTHROPIC_API_KEY'])\n"
    ))
    r = _run_inner(proj, tmp_path)
    out = r.stdout + r.stderr
    assert r.returncode != 0
    assert "CANARY LEAK" in out and "notes.txt" in out
    for v in canary.CANARIES.values():
        assert v not in out


def test_session_finish_scan_passes_a_clean_run_and_allows_a_tmp_dotenv(tmp_path):
    proj = _inner_project(tmp_path, (
        "import os\n"
        "def test_clean(tmp_path):\n"
        "    (tmp_path / '.env').write_text('ANTHROPIC_API_KEY=' + os.environ['ANTHROPIC_API_KEY'])\n"
        "    (tmp_path / 'ok.txt').write_text('nothing')\n"
    ))
    r = _run_inner(proj, tmp_path)
    assert r.returncode == 0, r.stdout + r.stderr
