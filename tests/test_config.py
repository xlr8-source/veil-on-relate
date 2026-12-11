import base64
import logging
import urllib.parse
from pathlib import Path

import pytest

from ubograph import config

import canary
from canary import CANARY_ANTHROPIC, CANARY_OPENAI, TESTVAL_DOTENV_KEY


def env_path(tmp_path):
    return tmp_path / "cfg" / ".env"


def write_env_file(tmp_path, text):
    p = env_path(tmp_path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)
    return p


def reveal(k):
    return None if k is None else k.reveal()


# ---------- resolution order ----------

def test_env_beats_dotenv(tmp_path, monkeypatch):
    write_env_file(tmp_path, "ANTHROPIC_API_KEY=%s\n" % TESTVAL_DOTENV_KEY)
    monkeypatch.setenv("ANTHROPIC_API_KEY", CANARY_ANTHROPIC)
    assert reveal(config.secret("ANTHROPIC_API_KEY")) == CANARY_ANTHROPIC
    assert config.secret_source("ANTHROPIC_API_KEY") == "env"


def test_dotenv_beats_nothing_when_env_missing(tmp_path, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    write_env_file(tmp_path, "ANTHROPIC_API_KEY=%s\n" % TESTVAL_DOTENV_KEY)
    assert reveal(config.secret("ANTHROPIC_API_KEY")) == TESTVAL_DOTENV_KEY
    assert config.secret_source("ANTHROPIC_API_KEY") == "dotenv"


def test_none_when_unset_everywhere(monkeypatch):
    for n in config.SECRET_NAMES:
        monkeypatch.delenv(n)
        assert config.secret(n) is None
        assert config.secret_source(n) == "none"


def test_empty_env_value_counts_as_unset(tmp_path, monkeypatch):
    write_env_file(tmp_path, "OPENAI_API_KEY=%s\n" % TESTVAL_DOTENV_KEY)
    monkeypatch.setenv("OPENAI_API_KEY", "")
    assert reveal(config.secret("OPENAI_API_KEY")) == TESTVAL_DOTENV_KEY


def test_unknown_names_refused():
    with pytest.raises(ValueError):
        config.secret("PATH")
    with pytest.raises(ValueError):
        config.setting("ANTHROPIC_API_KEY")  # a secret is never read as a plain setting
    with pytest.raises(ValueError):
        config.setting("HOME")


def test_setting_order(tmp_path, monkeypatch):
    assert config.setting("UBOGRAPH_MODEL") is None
    write_env_file(tmp_path, "UBOGRAPH_MODEL=from-dotenv\n")
    assert config.setting("UBOGRAPH_MODEL") == "from-dotenv"
    monkeypatch.setenv("UBOGRAPH_MODEL", "from-env")
    assert config.setting("UBOGRAPH_MODEL") == "from-env"


def test_dotenv_not_pushed_into_environ(tmp_path, monkeypatch):
    import os

    monkeypatch.delenv("OPENAI_API_KEY")
    write_env_file(tmp_path, "OPENAI_API_KEY=%s\n" % TESTVAL_DOTENV_KEY)
    assert config.secret("OPENAI_API_KEY") is not None
    assert "OPENAI_API_KEY" not in os.environ  # children never inherit keys by accident


def test_cache_dropped_on_demand(tmp_path, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY")
    p = write_env_file(tmp_path, "OPENAI_API_KEY=%s\n" % TESTVAL_DOTENV_KEY)
    assert reveal(config.secret("OPENAI_API_KEY")) == TESTVAL_DOTENV_KEY
    p.write_text("OPENAI_API_KEY=other-" + TESTVAL_DOTENV_KEY + "\n")
    config.drop_cache()
    assert reveal(config.secret("OPENAI_API_KEY")) == "other-" + TESTVAL_DOTENV_KEY


# ---------- ai_settings ----------

def test_ai_settings_defaults_and_rules(tmp_path, monkeypatch):
    for n in config.SECRET_NAMES:
        monkeypatch.delenv(n)
    s = config.ai_settings()  # no key at all: anthropic, key None
    assert (s.provider, s.key, s.model, s.base_url) == ("anthropic", None, None, None)
    monkeypatch.setenv("OPENAI_API_KEY", CANARY_OPENAI)
    assert config.ai_settings().provider == "anthropic" and config.ai_settings().key is None  # needs a base URL too
    monkeypatch.setenv("OPENAI_BASE_URL", "http://localhost:11434/v1")
    s = config.ai_settings()
    assert s.provider == "openai_compat" and s.base_url == "http://localhost:11434/v1"
    assert reveal(s.key) == CANARY_OPENAI
    monkeypatch.setenv("ANTHROPIC_API_KEY", CANARY_ANTHROPIC)  # anthropic key beats the compatible one
    assert config.ai_settings().provider == "anthropic" and reveal(config.ai_settings().key) == CANARY_ANTHROPIC
    monkeypatch.setenv("UBOGRAPH_PROVIDER", "openai_compat")  # explicit choice beats all
    monkeypatch.setenv("UBOGRAPH_MODEL", "some-model")
    s = config.ai_settings()
    assert s.provider == "openai_compat" and s.model == "some-model" and reveal(s.key) == CANARY_OPENAI
    with pytest.raises(Exception):
        s.model = "x"  # frozen


# ---------- SecretKey ----------

def test_secretkey_never_shows_value():
    k = config.SecretKey(CANARY_ANTHROPIC)
    for rendered in (repr(k), str(k), "%s" % k, "%r" % k, f"{k}", f"{k!r}", format(k, ">20"), "{}".format(k)):
        assert CANARY_ANTHROPIC not in rendered and "<secret>" in rendered
    assert k.reveal() == CANARY_ANTHROPIC
    try:
        raise RuntimeError("failed with %r" % (k,))
    except RuntimeError as e:
        assert CANARY_ANTHROPIC not in str(e) and CANARY_ANTHROPIC not in repr(e)
    assert CANARY_ANTHROPIC not in repr({"key": k}) and CANARY_ANTHROPIC not in repr([k])


def test_secretkey_cannot_be_pickled_or_copied_into_json():
    import json
    import pickle

    k = config.SecretKey(CANARY_ANTHROPIC)
    with pytest.raises(TypeError):
        pickle.dumps(k)
    with pytest.raises(TypeError):
        json.dumps({"k": k})


def test_secretkey_rejects_empty_and_non_str():
    with pytest.raises(ValueError):
        config.SecretKey("")
    with pytest.raises(TypeError):
        config.SecretKey(b"bytes")


# ---------- redact and assert_clean ----------

def test_redact_removes_all_forms():
    config.register_secret(CANARY_ANTHROPIC)
    forms = [CANARY_ANTHROPIC, base64.b64encode((CANARY_ANTHROPIC + ":").encode()).decode(),
             base64.b64encode(CANARY_ANTHROPIC.encode()).decode(), urllib.parse.quote(CANARY_ANTHROPIC, safe="")]
    text = "a %s b Authorization: Basic %s c Bearer %s d %s" % (forms[0], forms[1], CANARY_ANTHROPIC, forms[3])
    out = config.redact(text)
    for f in forms:
        assert f not in out
    assert out.count("<secret>") >= 4
    assert out.startswith("a <secret> b")


def test_redact_of_a_basic_header_with_the_encoded_key():
    config.register_secret(CANARY_ANTHROPIC)
    header = "Basic " + base64.b64encode((CANARY_ANTHROPIC + ":").encode()).decode()
    assert CANARY_ANTHROPIC not in config.redact(header)
    assert header.split()[1] not in config.redact(header)


def test_redact_registers_resolved_keys_by_itself():
    # the env has the canaries; nothing registered them explicitly
    assert CANARY_OPENAI not in config.redact("x %s y" % CANARY_OPENAI)


def test_redact_ignores_tiny_values():
    config.register_secret("abc")
    assert config.redact("abc abc") == "abc abc"


def test_assert_clean_raises_without_the_value():
    config.register_secret(CANARY_ANTHROPIC)
    config.assert_clean("nothing here", "somewhere")
    with pytest.raises(config.SecretLeak) as e:
        config.assert_clean("text %s text" % CANARY_ANTHROPIC, "replay writer")
    assert CANARY_ANTHROPIC not in str(e.value) and CANARY_ANTHROPIC not in repr(e.value)
    assert "replay writer" in str(e.value)
    with pytest.raises(config.SecretLeak):
        config.assert_clean(("x" + CANARY_ANTHROPIC).encode(), "bytes")
    with pytest.raises(config.SecretLeak):
        config.assert_clean({"a": [CANARY_OPENAI]}, "nested data")
    with pytest.raises(config.SecretLeak):
        config.assert_clean("Basic " + base64.b64encode(CANARY_ANTHROPIC.encode()).decode(), "b64")
    with pytest.raises(config.SecretLeak):
        config.assert_clean(urllib.parse.quote_plus(CANARY_OPENAI), "url")


def test_logging_filter_redacts_message_args_and_exception(capsys):
    config.install_log_redaction()
    log = logging.getLogger("ubograph.test")
    handler = logging.StreamHandler()
    log.addHandler(handler)
    log.setLevel(logging.DEBUG)
    import io

    buf = io.StringIO()
    handler.setStream(buf)
    try:
        try:
            raise RuntimeError("upstream said " + CANARY_ANTHROPIC)
        except RuntimeError:
            log.error("failed for %s", CANARY_ANTHROPIC, exc_info=True)
    finally:
        log.removeHandler(handler)
        config.uninstall_log_redaction()
    assert CANARY_ANTHROPIC not in buf.getvalue() and "<secret>" in buf.getvalue()


# ---------- S-7: exceptions that never reach cli.main are redacted too ----------

def _boom():
    try:
        raise RuntimeError("upstream echoed " + CANARY_ANTHROPIC)
    except RuntimeError:
        import sys

        return sys.exc_info()


def test_sys_excepthook_is_redacted_and_restored(capsys):
    import sys

    before = sys.excepthook
    config.install_log_redaction()
    try:
        assert sys.excepthook is not before
        sys.excepthook(*_boom())
    finally:
        config.uninstall_log_redaction()
    err = capsys.readouterr().err
    assert CANARY_ANTHROPIC not in err and "<secret>" in err and "Traceback" in err and "RuntimeError" in err
    assert sys.excepthook is before


def test_threading_excepthook_is_redacted_and_restored(capsys):
    import threading

    before = threading.excepthook
    config.install_log_redaction()
    try:
        assert threading.excepthook is not before

        def work():
            raise RuntimeError("worker thread echoed " + CANARY_OPENAI)

        t = threading.Thread(target=work, name="store-worker")
        t.start()
        t.join()
    finally:
        config.uninstall_log_redaction()
    err = capsys.readouterr().err
    assert CANARY_OPENAI not in err and "<secret>" in err
    assert "store-worker" in err and "RuntimeError" in err
    assert threading.excepthook is before


def test_excepthooks_redact_chained_causes_and_all_encodings(capsys):
    import sys

    config.install_log_redaction()
    try:
        try:
            try:
                raise ValueError("inner " + base64.b64encode(CANARY_ANTHROPIC.encode()).decode())
            except ValueError as e:
                raise RuntimeError("outer") from e
        except RuntimeError:
            sys.excepthook(*sys.exc_info())
    finally:
        config.uninstall_log_redaction()
    err = capsys.readouterr().err
    assert base64.b64encode(CANARY_ANTHROPIC.encode()).decode() not in err and err.count("<secret>") >= 1
    assert "outer" in err and "inner" in err


def test_nested_install_restores_the_original_hooks():
    import sys
    import threading

    sys_before, thr_before = sys.excepthook, threading.excepthook
    config.install_log_redaction()
    config.install_log_redaction()
    config.uninstall_log_redaction()
    assert sys.excepthook is not sys_before  # the outer install is still active
    config.uninstall_log_redaction()
    assert sys.excepthook is sys_before and threading.excepthook is thr_before


def test_a_failing_hook_never_raises(capsys, monkeypatch):
    import sys

    config.install_log_redaction()
    try:
        monkeypatch.setattr(config, "redact", lambda text: (_ for _ in ()).throw(RuntimeError("guard broke")))
        sys.excepthook(*_boom())  # must not raise, and must not print the unredacted text
    finally:
        config.uninstall_log_redaction()
    assert CANARY_ANTHROPIC not in capsys.readouterr().err


def test_cli_main_installs_and_removes_the_hooks():
    import sys
    import threading

    from ubograph import cli

    sys_before, thr_before = sys.excepthook, threading.excepthook
    seen = {}

    def peek(argv):
        seen["sys"], seen["thr"] = sys.excepthook is not sys_before, threading.excepthook is not thr_before
        return 0

    cli.COMMANDS["stats"], old = "test_config:_peek", cli.COMMANDS["stats"]
    globals()["_peek"] = peek
    try:
        assert cli.main(["stats"]) == 0
    finally:
        cli.COMMANDS["stats"] = old
        del globals()["_peek"]
    assert seen == {"sys": True, "thr": True}
    assert sys.excepthook is sys_before and threading.excepthook is thr_before


# ---------- S-6 (option A): the lazy guard stays; the MCP rule is "never reveals, returns or sends a key" ----------

def test_forbid_reveal_blocks_reveal_and_restores():
    key = config.secret("ANTHROPIC_API_KEY")
    assert key.reveal() == CANARY_ANTHROPIC
    with config.forbid_reveal():
        with pytest.raises(config.SecretLeak) as e:
            key.reveal()
        assert CANARY_ANTHROPIC not in str(e.value)
    assert key.reveal() == CANARY_ANTHROPIC


def test_forbid_reveal_nests_and_is_exception_safe():
    key = config.secret("ANTHROPIC_API_KEY")
    with config.forbid_reveal():
        with config.forbid_reveal():
            pass
        with pytest.raises(config.SecretLeak):
            key.reveal()
    with pytest.raises(RuntimeError):
        with config.forbid_reveal():
            raise RuntimeError("x")
    assert key.reveal() == CANARY_ANTHROPIC


def test_reveal_counter_counts_only_reveal_calls():
    start = config.reveal_calls()
    key = config.secret("ANTHROPIC_API_KEY")
    config.redact("nothing here")  # the lazy guard resolves every key but never reveals one
    config.assert_clean("nothing here", "t")
    assert config.reveal_calls() == start
    key.reveal()
    key.reveal()
    assert config.reveal_calls() == start + 2


def test_lazy_guard_still_registers_every_key_inside_forbid_reveal():
    """Option A: keys are still registered for redaction in any process that logs, with no reveal() call."""
    start = config.reveal_calls()
    with config.forbid_reveal():
        out = config.redact(" ".join([CANARY_ANTHROPIC, CANARY_OPENAI]))
    assert out == "<secret> <secret>"
    assert config.reveal_calls() == start


# ---------- .env parser ----------

@pytest.mark.parametrize("text,expected", [
    ("A=1\n", {"A": "1"}),
    ("# comment\n\nA=1\n   \n# more\nB=2", {"A": "1", "B": "2"}),
    ('A="quoted value"\nB=\'single\'\n', {"A": "quoted value", "B": "single"}),
    ("A=\n", {"A": ""}),
    ("A=1\nA=2\n", {"A": "2"}),  # duplicate: last wins
    ("A=$B\nB=x\n", {"A": "$B", "B": "x"}),  # no interpolation
    ("A=x # not a comment\n", {"A": "x # not a comment"}),  # no inline comments, values are literal
    ('A="unterminated\n', {"A": '"unterminated'}),
    ("A=b=c\n", {"A": "b=c"}),
    ("  A = 1  \n", {"A": "1"}),
    ('A=""\n', {"A": ""}),
    ("A=1\r\nB=2\r\n", {"A": "1", "B": "2"}),
])
def test_dotenv_table(tmp_path, text, expected):
    p = tmp_path / "t.env"
    p.write_text(text)
    assert config.dotenv_read(p) == expected


def test_dotenv_export_prefix_and_bad_lines_skipped_with_line_number_only(tmp_path, caplog):
    p = tmp_path / "t.env"
    p.write_text("export A=1\nnonsense line with %s\n1BAD=2\nOK=fine\n" % TESTVAL_DOTENV_KEY)
    with caplog.at_level(logging.WARNING, logger="ubograph.config"):
        out = config.dotenv_read(p)
    assert out == {"OK": "fine"}
    text = caplog.text
    assert "line 1" in text and "line 2" in text and "line 3" in text
    assert TESTVAL_DOTENV_KEY not in text and "nonsense" not in text


def test_dotenv_missing_file_is_empty(tmp_path):
    assert config.dotenv_read(tmp_path / "nope") == {}


# ---------- env_file location ----------

def test_env_file_from_env_var(tmp_path, monkeypatch):
    monkeypatch.setenv("UBOGRAPH_ENV_FILE", str(tmp_path / "x" / ".env"))
    assert config.env_file() == tmp_path / "x" / ".env"


def test_env_file_default_is_the_repo_env_for_an_editable_install(monkeypatch):
    monkeypatch.delenv("UBOGRAPH_ENV_FILE")
    root = config.repo_root()
    assert root is not None and (root / "pyproject.toml").is_file()
    assert config.env_file() == root / ".env"


def test_env_file_falls_back_to_home_config_when_not_in_a_repo(monkeypatch):
    monkeypatch.delenv("UBOGRAPH_ENV_FILE")
    monkeypatch.setattr(config, "repo_root", lambda: None)
    assert config.env_file() == Path.home() / ".config" / "ubograph" / "env"


def test_name_lists_match_env_example():
    repo = Path(__file__).resolve().parent.parent
    names = [l.split("=", 1)[0] for l in (repo / ".env.example").read_text().splitlines()
             if l.strip() and not l.startswith("#")]
    assert set(names) == set(config.ALL_NAMES)
    assert set(config.SECRET_NAMES) == {"ANTHROPIC_API_KEY", "OPENAI_API_KEY"}
