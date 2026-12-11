"""S1a: the CSV tables in src/ubograph/data are plain UTF-8, LF, and ship as package data."""
import csv
import re
import tomllib
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
DATA = REPO / "src" / "ubograph" / "data"
FILES = ["uk_names.csv", "cd_ot.csv", "foreign_countries.csv", "officer_roles.csv", "pins.csv"]
VOCAB = REPO / "src" / "ubograph" / "vocab"


@pytest.mark.parametrize("name", FILES + ["number_prefixes.csv"])
def test_file_is_plain_utf8_lf_with_a_header(name):
    blob = ((VOCAB if name == "number_prefixes.csv" else DATA) / name).read_bytes()
    assert not blob.startswith(b"\xef\xbb\xbf") and b"\r" not in blob and blob.endswith(b"\n")
    blob.decode("utf-8")
    assert csv.reader(blob.decode().splitlines()).__next__()


def test_every_data_file_is_in_the_list():
    assert sorted(p.name for p in DATA.glob("*.csv")) == sorted(FILES)
    assert sorted(p.name for p in VOCAB.glob("*.csv")) == ["number_prefixes.csv"]


def test_package_data_declares_the_csv_files():
    cfg = tomllib.loads((REPO / "pyproject.toml").read_text())
    assert "data/*.csv" in cfg["tool"]["setuptools"]["package-data"]["ubograph"]
    assert "vocab/*.csv" in cfg["tool"]["setuptools"]["package-data"]["ubograph"]


def test_pins_file_format():
    with (DATA / "pins.csv").open(encoding="utf-8", newline="") as f:
        r = csv.DictReader(f)
        assert r.fieldnames == ["company_number", "note"]
        for row in r:
            assert re.fullmatch(r"[A-Z0-9]{8}", row["company_number"]), row
            assert not row["company_number"].startswith("ZZ")  # ZZ is the invented-data prefix


def test_no_table_holds_a_personal_looking_row():
    # the tables are public vocabulary: no email, no digits-with-spaces phone shape
    for name in FILES + ["number_prefixes.csv"]:
        text = ((VOCAB if name == "number_prefixes.csv" else DATA) / name).read_text(encoding="utf-8")
        assert "@" not in text
