import json
import re
import subprocess
import zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".venv", ".git", "__pycache__", ".pytest_cache", "node_modules", ".factory"}
# built from parts so this file does not match its own pattern
ANT = re.compile("sk-" + "ant-" + r"[A-Za-z0-9_\-]{8,}")
SECRET_NAMES = ("ANTHROPIC_API_KEY", "OPENAI_API_KEY")
# the one owner-approved placeholder `your-key` is exempt; anything longer than it (your-key2, your-key-x) is not
KEY_NAME = re.compile(
    r"\b(" + "|".join(SECRET_NAMES) + r")\b[ \t]*=[ \t]*[\"']?"
    r"(?!your-key(?![A-Za-z0-9_\-]))[A-Za-z0-9_\-]{8,}"
)


def repo_files():
    r = subprocess.run(["git", "-C", str(REPO), "ls-files", "--cached", "--others", "--exclude-standard"],
                       capture_output=True, text=True)
    if r.returncode == 0 and r.stdout.strip():
        rels = [l for l in r.stdout.splitlines() if l]
    else:  # an archive copy with no .git
        rels = [str(p.relative_to(REPO)) for p in REPO.rglob("*")
                if p.is_file() and not (set(p.relative_to(REPO).parts) & SKIP_DIRS)
                and not any(part.endswith(".egg-info") for part in p.parts)]
    return [REPO / r for r in rels if (REPO / r).is_file() and not (set(Path(r).parts) & SKIP_DIRS)]


def text_of(p):
    # compressed web font data: random bytes that can decode to false email hits
    if p.suffix.lower() in (".woff", ".woff2"):
        return ""
    try:
        if p.stat().st_size > 5_000_000:
            return ""
        return p.read_bytes().decode("utf-8", errors="ignore")
    except OSError:
        return ""


def test_no_anthropic_style_key_in_any_committable_file():
    hits = [str(p.relative_to(REPO)) for p in repo_files() if ANT.search(text_of(p))]
    assert hits == []


def test_no_non_empty_value_for_a_key_name():
    hits = [str(p.relative_to(REPO)) for p in repo_files() if KEY_NAME.search(text_of(p))]
    assert hits == []


def _assignment(name, value):
    # joined at run time so this file does not match its own key-name scan
    return name + "=" + value


def test_key_name_guard_lets_the_exact_placeholder_through():
    # the one owner-approved placeholder: your-key, then a space, a quote, or the end of the text
    for tail in (" make ai-dev", "", "\n", '"', "'", " "):
        for quote in ("", '"', "'"):
            text = _assignment("ANTHROPIC_API_KEY", quote + "your-key" + tail)
            assert not KEY_NAME.search(text), text


def test_key_name_guard_still_catches_anything_longer_than_the_placeholder():
    fake_ant = "sk-" + "ant-" + "api03-" + "A1b2C3d4E5f6G7h8I9j0"
    for name, value in (
        ("ANTHROPIC_API_KEY", "your-key2"),
        ("ANTHROPIC_API_KEY", "your-keyABCDEFGH"),
        ("ANTHROPIC_API_KEY", "your-key-x"),
        ("ANTHROPIC_API_KEY", "your-key_x"),
        ("ANTHROPIC_API_KEY", '"your-key2"'),
        ("OPENAI_API_KEY", "abcdefgh12"),
        ("OPENAI_API_KEY", "your-key2"),
        ("ANTHROPIC_API_KEY", fake_ant),
    ):
        text = _assignment(name, value) + " make ai-dev"
        assert KEY_NAME.search(text), text


def test_dotenv_is_never_a_committable_file():
    assert not any(p.name == ".env" for p in repo_files())


def test_text_of_skips_woff2_but_still_reads_png_svg_and_webp(tmp_path):
    # compressed font data is not text, so a .woff2 is skipped;
    # images, svg and ZIP can carry text (metadata, markup, member names), so they are still read
    # (webp carries EXIF and XMP chunks)
    # sample address built from parts so this file does not match the email scan
    sample = "probe" + "@" + "test.invalid"
    woff2 = tmp_path / "font.woff2"
    woff2.write_bytes(b"\x00\x01wOF2 " + sample.encode() + b" \xff\xfe")
    png = tmp_path / "image.png"
    png.write_bytes(b"\x89PNG\r\n\x1a\n tEXt " + sample.encode())
    svg = tmp_path / "image.svg"
    svg.write_text("<svg><title>" + sample + "</title></svg>")
    webp = tmp_path / "image.webp"
    webp.write_bytes(b"RIFF\x00\x00\x00\x00WEBPEXIF " + sample.encode())
    zipped = tmp_path / "archive.zip"
    zipped.write_bytes(b"PK\x03\x04 " + sample.encode())
    assert text_of(woff2) == ""
    assert sample in text_of(zipped)
    assert sample in text_of(webp)
    assert sample in text_of(png)
    assert sample in text_of(svg)


def test_the_key_scans_read_zip_bytes_so_a_key_named_member_is_caught(tmp_path):
    # a ZIP stores member names in the clear; both key scans must still see them
    # names built from parts so this file does not match its own scans
    named = "docs/" + "OPENAI_API" + "_KEY=" + "abcdefgh12345678" + ".txt"
    anthropic = "docs/" + "sk-" + "ant-" + "abcdefgh12345678" + ".txt"
    for member, pattern in ((named, KEY_NAME), (anthropic, ANT)):
        probe = tmp_path / "probe.zip"
        with zipfile.ZipFile(probe, "w") as archive:
            archive.writestr(member, "x")
        assert pattern.search(text_of(probe)), member


def test_the_only_committable_zip_is_the_one_scanned_member_by_member():
    # the email scan skips every .zip, so no other ZIP may slip in unread
    shipped = "web/public/data/demo/" + json.loads((REPO / "contracts/golden/demo_download.json").read_text())["file"]
    assert [p.relative_to(REPO).as_posix() for p in repo_files() if p.suffix.lower() == ".zip"] == [shipped]


def test_no_personal_identifiers_in_committable_files():
    # no author email anywhere; the licence line is the public handle
    email = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}")
    allowed = {"noreply@anthropic.com"}
    hits = []
    for p in repo_files():
        if p.suffix.lower() == ".zip":  # compressed bytes can look like an email; scan_members reads the one ZIP
            continue
        for m in email.findall(text_of(p)):
            if m not in allowed and not m.endswith("@types/node"):
                hits.append(str(p.relative_to(REPO)))
    assert hits == []
    lic = (REPO / "LICENSE").read_text()
    assert "MIT License" in lic and "Copyright (c) 2026 xlr8-source" in lic
    # the VEIL lockups are the author's brand (D-21): one exception line, all rights reserved
    brand = [ln for ln in lic.splitlines() if "web/public/brand/" in ln]
    assert len(brand) == 1 and "not covered by this licence" in brand[0] and "all rights reserved" in brand[0]
