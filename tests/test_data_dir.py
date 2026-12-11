import ast
import os
import stat
from pathlib import Path

from ubograph import config

REPO = Path(__file__).resolve().parent.parent


def test_default_is_relate_data_under_home(monkeypatch, tmp_path):
    monkeypatch.delenv("UBOGRAPH_DATA_DIR")
    assert config.data_dir() == Path(os.environ["HOME"]) / "relate-data"
    assert str(config.data_dir()).startswith(str(tmp_path))  # a tmp HOME: never the owner's real folder


def test_env_override_and_tilde(monkeypatch, tmp_path):
    monkeypatch.setenv("UBOGRAPH_DATA_DIR", str(tmp_path / "elsewhere"))
    assert config.data_dir() == tmp_path / "elsewhere"
    monkeypatch.setenv("UBOGRAPH_DATA_DIR", "~/mydata")
    assert config.data_dir() == Path(os.environ["HOME"]) / "mydata"


def test_dotenv_also_accepted(monkeypatch, tmp_path):
    monkeypatch.delenv("UBOGRAPH_DATA_DIR")
    env = Path(os.environ["UBOGRAPH_ENV_FILE"])
    env.parent.mkdir(parents=True)
    env.write_text("UBOGRAPH_DATA_DIR=%s\n" % (tmp_path / "from-dotenv"))
    assert config.data_dir() == tmp_path / "from-dotenv"
    monkeypatch.setenv("UBOGRAPH_DATA_DIR", str(tmp_path / "from-env"))
    assert config.data_dir() == tmp_path / "from-env"  # the process environment wins


def test_flag_override_beats_everything(monkeypatch, tmp_path):
    monkeypatch.setenv("UBOGRAPH_DATA_DIR", str(tmp_path / "env"))
    assert config.data_dir(tmp_path / "flag") == tmp_path / "flag"
    assert config.data_dir("~/flagged") == Path(os.environ["HOME"]) / "flagged"


def test_data_dir_does_not_create_anything(tmp_path):
    d = config.data_dir()
    assert not d.exists()


def test_ensure_data_dir_creates_parents_mode_700(tmp_path):
    target = tmp_path / "a" / "b" / "data"
    got = config.ensure_data_dir(target)
    assert got == target and target.is_dir()
    assert stat.S_IMODE(target.stat().st_mode) == 0o700
    config.ensure_data_dir(target)  # idempotent


def test_layout_names_are_fixed():
    assert config.DATA_SUBDIRS == ("raw", "staging")


def test_no_repo_path_literals_for_working_data():
    bad = ("data/raw", "data/staging", "data/officers")
    offenders = []
    for path in sorted((REPO / "src").rglob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.startswith(bad):
                offenders.append("%s:%d" % (path.relative_to(REPO), node.lineno))
    assert offenders == []
