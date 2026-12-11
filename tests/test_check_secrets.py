import base64
import os
import subprocess
import sys
from pathlib import Path

import pytest

from canary import TESTVAL_PLANTED

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "tools" / "check_secrets.py"


def git(root, *args):
    subprocess.run(["git", "-C", str(root), *args], check=True, capture_output=True)


def make_repo(tmp_path):
    root = tmp_path / "r"
    root.mkdir()
    git(root, "init", "-q")
    (root / ".gitignore").write_text(".env\n")
    return root


def run(root, tmp_path, extra_env=None):
    env = {k: v for k, v in os.environ.items() if not k.endswith("_API_KEY")}
    env["HOME"] = str(tmp_path / "home")
    env["UBOGRAPH_ENV_FILE"] = str(tmp_path / "cfg" / ".env")
    env.update(extra_env or {})
    return subprocess.run([sys.executable, str(SCRIPT), "--root", str(root)], capture_output=True, text=True,
                          env=env, cwd=str(tmp_path))


def key_file(tmp_path):
    f = tmp_path / "keys" / "secret.env"
    f.parent.mkdir()
    f.write_text("OPENAI_API_KEY=" + TESTVAL_PLANTED + "\n")
    return f


def all_output(r):
    return r.stdout + r.stderr


def test_plant_in_tracked_file_reports_path_and_exits_1_without_the_value(tmp_path):
    root = make_repo(tmp_path)
    (root / "notes.txt").write_text("harmless\nthe key is %s ok\n" % TESTVAL_PLANTED)
    git(root, "add", "notes.txt")
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1
    assert "notes.txt" in all_output(r)
    out = all_output(r)
    assert TESTVAL_PLANTED not in out
    assert base64.b64encode(TESTVAL_PLANTED.encode()).decode() not in out
    assert TESTVAL_PLANTED[:12] not in out and TESTVAL_PLANTED[-8:] not in out


def test_finds_untracked_unignored_files_and_encoded_forms(tmp_path):
    root = make_repo(tmp_path)
    b64 = base64.b64encode((TESTVAL_PLANTED + ":").encode()).decode()
    (root / "new.txt").write_text("Authorization: Basic %s\n" % b64)
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1 and "new.txt" in all_output(r)
    assert b64 not in all_output(r) and TESTVAL_PLANTED not in all_output(r)


def test_value_from_env_and_dotenv_is_also_checked(tmp_path):
    root = make_repo(tmp_path)
    (root / "a.txt").write_text(TESTVAL_PLANTED)
    r = run(root, tmp_path, {"ANTHROPIC_API_KEY": TESTVAL_PLANTED})
    assert r.returncode == 1 and "a.txt" in all_output(r) and TESTVAL_PLANTED not in all_output(r)
    cfg = tmp_path / "cfg"
    cfg.mkdir()
    (cfg / ".env").write_text("OPENAI_API_KEY=%s\n" % TESTVAL_PLANTED)
    r = run(root, tmp_path)
    assert r.returncode == 1 and TESTVAL_PLANTED not in all_output(r)


def test_ignored_files_are_not_scanned_and_clean_repo_exits_0(tmp_path):
    root = make_repo(tmp_path)
    (root / ".env").write_text("OPENAI_API_KEY=%s\n" % TESTVAL_PLANTED)  # ignored: this is where a key may live
    (root / "ok.txt").write_text("nothing here\n")
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 0, all_output(r)
    assert TESTVAL_PLANTED not in all_output(r)


def test_key_shaped_pattern_is_flagged(tmp_path):
    root = make_repo(tmp_path)
    (root / "p.txt").write_text("x " + "sk-" + "ant-" + "zz9-" + "A" * 30 + " y\n")
    r = run(root, tmp_path)
    assert r.returncode == 1 and "p.txt" in all_output(r) and "A" * 30 not in all_output(r)


def test_companies_house_style_key_pattern_is_still_scanned():
    mod = _load_script()
    key = b"a1" * 16
    assert mod.scan_stream(__import__("io").BytesIO(b"Authorization: " + key), {}) == {"Companies House style API key": 1}


def test_staged_diff_is_scanned_even_if_the_file_is_ignored_later(tmp_path):
    root = make_repo(tmp_path)
    (root / "s.txt").write_text(TESTVAL_PLANTED)
    git(root, "add", "s.txt")
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1
    assert "staged" in all_output(r) or "tracked" in all_output(r)


def test_missing_key_file_is_fine(tmp_path):
    root = make_repo(tmp_path)
    (root / "ok.txt").write_text("fine\n")
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(tmp_path / "does-not-exist")})
    assert r.returncode == 0


# ---- fail-open fixes (S0-sec): scan the index, never skip, report what cannot be scanned ----

def _load_script():
    import importlib.util
    spec = importlib.util.spec_from_file_location("check_secrets_under_test", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _clean_out(r):
    out = all_output(r)
    assert TESTVAL_PLANTED not in out
    assert base64.b64encode(TESTVAL_PLANTED.encode()).decode() not in out
    assert TESTVAL_PLANTED[:12] not in out and TESTVAL_PLANTED[-8:] not in out
    return out


def test_key_in_a_staged_binary_file_is_caught(tmp_path):
    root = make_repo(tmp_path)
    (root / "blob.bin").write_bytes(b"\x00\x01\xff\xfe" * 50 + TESTVAL_PLANTED.encode() + b"\x00\x89PNG\r\n" * 10)
    git(root, "add", "blob.bin")
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1
    assert "blob.bin" in _clean_out(r)


def test_key_in_a_file_larger_than_max_bytes_is_caught_not_skipped(tmp_path):
    mod = _load_script()
    assert mod.MAX_BYTES == 20_000_000  # the old skip threshold must not be a skip any more
    root = make_repo(tmp_path)
    big = root / "big.dat"
    with big.open("wb") as f:
        f.write(b"A" * (mod.MAX_BYTES + 5_000_000))
        f.write(TESTVAL_PLANTED.encode())
        f.write(b"B" * 1000)
    git(root, "add", "big.dat")
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1
    assert "big.dat" in _clean_out(r)


def test_key_in_a_file_deleted_from_the_worktree_after_staging_is_caught(tmp_path):
    root = make_repo(tmp_path)
    (root / "gone.txt").write_text("k=%s\n" % TESTVAL_PLANTED)
    git(root, "add", "gone.txt")
    (root / "gone.txt").unlink()
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1
    assert "gone.txt" in _clean_out(r)


def test_key_replaced_in_the_worktree_but_still_staged_is_caught(tmp_path):
    root = make_repo(tmp_path)
    (root / "swap.txt").write_text("k=%s\n" % TESTVAL_PLANTED)
    git(root, "add", "swap.txt")
    (root / "swap.txt").write_text("clean now\n")
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1
    assert "swap.txt" in _clean_out(r)


def test_key_across_every_chunk_boundary_is_caught_once(tmp_path):
    mod = _load_script()
    needle = TESTVAL_PLANTED.encode()
    chunk = mod.CHUNK_BYTES
    for offset in range(len(needle) + 1):
        pad = chunk - offset
        data = b"x" * pad + needle + b"y" * 50
        hits = mod.scan_stream(iter_in_chunks(data, chunk), {"OPENAI_API_KEY": [needle]})
        assert hits == {"value of OPENAI_API_KEY": 1}, offset


def iter_in_chunks(data, size):
    import io
    return io.BytesIO(data)


def test_key_straddling_a_chunk_boundary_in_a_staged_file_is_caught_end_to_end(tmp_path):
    mod = _load_script()
    root = make_repo(tmp_path)
    needle = TESTVAL_PLANTED.encode()
    data = b"z" * (mod.CHUNK_BYTES - 7) + needle + b"z" * 10
    (root / "edge.dat").write_bytes(data)
    git(root, "add", "edge.dat")
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1 and "edge.dat" in _clean_out(r)


def test_key_shaped_pattern_across_a_chunk_boundary_is_caught_once(tmp_path):
    mod = _load_script()
    key = ("sk-" + "ant-" + "zz9-" + "A" * 30).encode()
    for offset in (1, 5, 8, 20, len(key) - 1):
        data = b"q" * (mod.CHUNK_BYTES - offset) + key + b"q" * 40
        hits = mod.scan_stream(iter_in_chunks(data, mod.CHUNK_BYTES), {})
        assert hits == {"anthropic-style key": 1}, offset


def test_unscannable_file_is_reported_as_unscanned_and_exits_nonzero(tmp_path):
    root = make_repo(tmp_path)
    (root / "pipe").write_text("fine\n")
    git(root, "add", "pipe")
    (root / "pipe").unlink()
    os.mkfifo(root / "pipe")  # a tracked path that is now a fifo: reading it would hang, so it cannot be scanned
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    out = _clean_out(r)
    assert r.returncode != 0
    assert "UNSCANNED" in out and "pipe" in out
    assert "clean" not in out.lower().replace("unscanned", "")


def test_unreadable_untracked_file_is_unscanned(tmp_path):
    if os.geteuid() == 0:
        pytest.skip("root reads everything")
    root = make_repo(tmp_path)
    f = root / "secret.txt"
    f.write_text("x\n")
    f.chmod(0)
    try:
        r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    finally:
        f.chmod(0o600)
    assert r.returncode != 0 and "UNSCANNED" in all_output(r) and "secret.txt" in all_output(r)


def test_symlink_target_text_is_scanned(tmp_path):
    root = make_repo(tmp_path)
    os.symlink("/nonexistent/" + TESTVAL_PLANTED, root / "link")
    env = {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))}
    r = run(root, tmp_path, env)
    assert r.returncode == 1 and "link" in _clean_out(r)
    git(root, "add", "link")
    r = run(root, tmp_path, env)
    assert r.returncode == 1 and "link" in _clean_out(r)


def test_harmless_symlink_and_deleted_tracked_file_do_not_fail(tmp_path):
    root = make_repo(tmp_path)
    (root / "a.txt").write_text("fine\n")
    os.symlink("a.txt", root / "ln")
    git(root, "add", "a.txt", "ln")
    git(root, "-c", "user.name=t", "-c", "user.email=t", "commit", "-qm", "x")
    (root / "a.txt").unlink()
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 0, all_output(r)


def test_filename_that_holds_the_key_is_not_printed(tmp_path):
    root = make_repo(tmp_path)
    (root / ("note-" + TESTVAL_PLANTED + ".txt")).write_text("hello\n")
    git(root, "add", "-A")
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1
    _clean_out(r)


def test_git_failure_while_reading_blobs_is_unscanned_not_clean(tmp_path, monkeypatch):
    mod = _load_script()
    root = make_repo(tmp_path)
    (root / "a.txt").write_text("fine\n")
    git(root, "add", "a.txt")
    monkeypatch.setattr(mod, "index_blobs", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("git cat-file failed")))
    code = mod.main(["--root", str(root)])
    assert code != 0


# ---- S0-sec-fix: --root, UTF-16 / BOM, replace refs, honest "clean" line ----

def test_root_that_is_a_subdirectory_is_refused_not_reported_clean(tmp_path):
    root = make_repo(tmp_path)
    (root / "top.txt").write_text("k=%s\n" % TESTVAL_PLANTED)
    git(root, "add", "top.txt")
    (root / "sub").mkdir()
    (root / "sub" / "ok.txt").write_text("fine\n")
    git(root, "add", "sub/ok.txt")
    r = run(root / "sub", tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode != 0
    assert "top level" in all_output(r)
    assert "clean" not in r.stdout
    _clean_out(r)


def test_root_given_through_a_symlink_to_the_top_level_still_works(tmp_path):
    root = make_repo(tmp_path)
    (root / "a.txt").write_text("fine\n")
    git(root, "add", "a.txt")
    link = tmp_path / "link"
    link.symlink_to(root, target_is_directory=True)
    r = run(link, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 0, all_output(r)


@pytest.mark.parametrize("codec", ["utf-16-le", "utf-16-be", "utf-16", "utf-8-sig"])
def test_key_saved_as_utf16_or_with_a_bom_is_caught_in_index_and_worktree(tmp_path, codec):
    root = make_repo(tmp_path)
    (root / "ps.txt").write_bytes(("k=%s\r\n" % TESTVAL_PLANTED).encode(codec))
    env = {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))}
    r = run(root, tmp_path, env)  # untracked: worktree scan
    assert r.returncode == 1, all_output(r)
    assert "worktree:ps.txt" in _clean_out(r)
    git(root, "add", "ps.txt")
    r = run(root, tmp_path, env)
    assert r.returncode == 1
    assert "staged:ps.txt" in _clean_out(r)


def test_key_in_a_utf16_file_straddling_a_chunk_boundary_is_caught(tmp_path):
    mod = _load_script()
    import io
    needles = {"OPENAI_API_KEY": [TESTVAL_PLANTED.encode("utf-16-le")]}
    data = b"x" * 1000 + TESTVAL_PLANTED.encode("utf-16-le") + b"y" * 50
    for off in range(0, 40):
        pad = b"\0" * off
        assert mod.scan_stream(io.BytesIO(pad + data), needles, chunk_size=1000 + off + 7) == {"value of OPENAI_API_KEY": 1}


def test_loaded_values_include_utf16_needles(monkeypatch, tmp_path):
    mod = _load_script()
    monkeypatch.setenv("UBOGRAPH_ENV_FILE", str(key_file(tmp_path)))
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    got = mod.loaded_values()["OPENAI_API_KEY"]
    assert TESTVAL_PLANTED.encode("utf-16-le") in got
    assert TESTVAL_PLANTED.encode("utf-16-be") in got
    assert TESTVAL_PLANTED.encode("utf-8") in got


def test_git_replace_cannot_hide_a_staged_blob(tmp_path):
    root = make_repo(tmp_path)
    (root / "swap.txt").write_text("k=%s\n" % TESTVAL_PLANTED)
    git(root, "add", "swap.txt")
    bad = subprocess.run(["git", "-C", str(root), "rev-parse", ":swap.txt"], capture_output=True, text=True,
                         check=True).stdout.strip()
    (root / "clean.txt").write_text("harmless\n")
    good = subprocess.run(["git", "-C", str(root), "hash-object", "-w", "clean.txt"], capture_output=True, text=True,
                          check=True).stdout.strip()
    git(root, "replace", bad, good)
    (root / "swap.txt").write_text("harmless\n")
    (root / "clean.txt").unlink()
    r = run(root, tmp_path, {"UBOGRAPH_ENV_FILE": str(key_file(tmp_path))})
    assert r.returncode == 1, all_output(r)
    assert "staged:swap.txt" in _clean_out(r)


def test_clean_line_says_when_no_key_values_were_loaded(tmp_path):
    root = make_repo(tmp_path)
    (root / "a.txt").write_text("fine\n")
    git(root, "add", "a.txt")
    r = run(root, tmp_path)
    assert r.returncode == 0
    assert "patterns only" in r.stdout and "no key values loaded" in r.stdout


def test_committed_relate_stores_hold_no_key_shaped_string():
    """A store saved in Relate's default parquet format names its shards nodes/<range>-<32 hex>.parquet, a content hash that
    the 32-hex key pattern rightly reads as a key. The committed .rl stores (the demo and the 17c test fixtures) are
    written with `relate clone --to-snapshot-format json`, which has no such names, so the key scan needs no exception."""
    mod = _load_script()
    stores = sorted([*(REPO / "tests" / "fixtures" / "byod").glob("*.rl"), REPO / "web" / "public" / "data" / "demo" / "relate-demo.rl"])
    assert len(stores) >= 3
    for store in stores:
        with store.open("rb") as fp:
            assert mod.scan_stream(fp, {}) == {}, store.name


def test_a_32_hex_key_planted_in_a_tracked_text_file_is_still_caught(tmp_path):
    root = make_repo(tmp_path)
    (root / "notes.txt").write_text("api_key = " + "0123456789abcdef" * 2 + "\n")
    git(root, "add", "notes.txt")
    r = run(root, tmp_path)
    assert r.returncode == 1
    assert "notes.txt" in r.stdout and "Companies House style API key x1" in r.stdout
