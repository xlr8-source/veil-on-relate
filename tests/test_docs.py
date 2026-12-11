import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".venv", ".git", "__pycache__", "ubograph.egg-info", ".pytest_cache"}
WRONG_SITE = "relate" + ".run"  # built in two parts so this file does not contain it
RIGHT_SITE = "https://relatedb.ai"


def text_files():
    for p in sorted(REPO.rglob("*")):
        if p.is_file() and not (set(p.relative_to(REPO).parts) & SKIP_DIRS) and p.suffix in {
                ".md", ".py", ".toml", ".json", ".txt", ".cfg", ".lock", ""}:
            yield p


def test_readme_links_to_the_official_relate_site_and_docs():
    readme = (REPO / "README.md").read_text(encoding="utf-8")
    assert "[Relate](%s)" % RIGHT_SITE in readme
    assert "https://relatedb.ai/docs/" in readme


def test_no_file_links_to_the_wrong_relate_site():
    bad = [str(p.relative_to(REPO)) for p in text_files() if WRONG_SITE in p.read_text(encoding="utf-8", errors="ignore")]
    assert bad == []


def test_readme_has_try_asking_markers_and_catalogue_status():
    readme = (REPO / "README.md").read_text(encoding="utf-8")
    start, end = "<!-- try-asking:start -->", "<!-- try-asking:end -->"
    assert readme.count(start) == 1 and readme.count(end) == 1
    assert readme.index(start) < readme.index(end)
    before = readme[:readme.index(start)]
    assert before.rstrip().splitlines()[-1] == "## Try asking"  # the markers sit directly under the heading
    assert "docs/TRY-ASKING.md" not in readme  # the file is not written yet, so the README links nothing there
    assert "The full catalogue of questions to try is not written yet" in readme


def test_gitignore_covers_store_build_leftovers():
    lines = (REPO / ".gitignore").read_text(encoding="utf-8").splitlines()
    assert "/store/.old-*/" in lines and "/store/.tmp-*/" in lines


# ---------------------------------------------------------------------------------------------- OWNER-1008 ADD
# The public repo is one fresh commit, so the two disclosure docs say how the entry was built in plain words and quote no commit id
# or count a judge cannot check. The same line sits in both. (The origin copy is pinned by web/src/pages/about/about.test.tsx.)
BUILT_LINE = ("How it was built: in a private repository from 14 Nov 2026, then published here as one snapshot. "
              "AI agents co-wrote most of the code, under review gates.")
HISTORY_CLAIMS = re.compile(
    r"rev-list|\bgit log\b|\b\d[\d,]* (?:plain )?commits\b|\bcommits? on \d+|\bmerges\b"
    r"|(?<![0-9A-Za-z_])(?=[0-9a-f]*[0-9])(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![0-9A-Za-z_])")


def _doc(name):
    return (REPO / "docs" / name).read_text(encoding="utf-8")


def test_both_disclosure_docs_carry_the_same_plain_build_line():
    for name in ("DISCLOSURE.md", "AI-USE.md"):
        text = _doc(name)
        assert text.count(BUILT_LINE) == 1, name
        assert chr(0x2014) not in BUILT_LINE and ";" not in BUILT_LINE  # the voice guide: no em dash, no semicolon
        assert max(len(s.split()) for s in re.split(r"(?<=\.)\s+", BUILT_LINE)) <= 20  # one sentence is at most 20 words


def test_the_build_line_sits_in_the_short_version_after_the_origin_paragraph_and_near_the_top_of_ai_use():
    d = _doc("DISCLOSURE.md")
    short = d[d.index("## The short version"):d.index("## What this entry takes from VEIL")]
    assert "No code or data from it is in this repository." in short
    assert short.index("No code or data from it is in this repository.") < short.index(BUILT_LINE)
    a = _doc("AI-USE.md")
    assert a.index(BUILT_LINE) < a.index("## Relate capabilities used")


def test_the_disclosure_docs_quote_no_commit_id_and_no_count_tied_to_a_history_the_public_repo_lacks():
    for name in ("DISCLOSURE.md", "AI-USE.md"):
        assert HISTORY_CLAIMS.findall(_doc(name)) == [], name


def test_ai_use_does_not_claim_an_mcp_server_the_code_does_not_have():
    """U1-COPY-ITEMS item 2: cmd_mcp is a stub and the feature catalogue says not_built, so AI-USE counts no MCP server as used."""
    feats = json.loads((REPO / "contracts" / "relate_features.json").read_text(encoding="utf-8"))
    rows = [f for f in (feats["items"]) if f.get("id") == "mcp"]
    assert rows and rows[0]["status"] == "not_built"
    text = _doc("AI-USE.md")
    assert "(store build, CLI)" in text and "CLI, MCP server" not in text
    assert "(the MCP server)" not in text
    assert "not used by any code yet; the MCP server is planned" in text


# ---------------------------------------------------------------------------------------------- OWNER-1018 docs part (U1-PRODUCT-BOARD P2-2, S1 to S7)
def _readme():
    return (REPO / "README.md").read_text(encoding="utf-8")


def _section(text, heading):
    """The body of `## heading`, up to the next `## ` heading (or the end)."""
    start = text.index("\n## %s\n" % heading) + 1
    rest = text[start:]
    nxt = rest.find("\n## ", 1)
    return rest if nxt < 0 else rest[:nxt]


def test_readme_first_screen_tells_the_story_and_the_notice_pile_sits_under_licence():
    """S2 and S3: no 'work in progress' on a contest entry, and the reference notices no longer stand between the pitch and Use case."""
    text = _readme()
    first = text[:text.index("\n## Use case\n")]
    assert "Status:" not in text and "work in progress" not in text.lower()
    assert text.count("\nWhat is in: see CHANGELOG.md.\n") == 1 and "What is in: see CHANGELOG.md." in first
    assert "Who is really behind this company?" in first and "Every company, person and holding in the demo is invented." in first
    assert len([ln for ln in first.splitlines() if ln.strip()]) <= 7  # title, pitch, powered by, invented-data notice, registers line, what is in
    licence = _section(text, "Licence")
    for line in ("The Python package is still called `ubograph`.",
                 "Country names: FCDO list, Open Government Licence v3.0.",
                 "World outline on the Insights map: Natural Earth 110m land, public domain.",
                 "Country names and company-number prefix formats are public reference lists."):
        assert text.count(line) == 1 and line in licence and line not in first, line


def test_readme_try_asking_lists_the_five_no_key_questions_and_the_store_backs_the_names():
    """S1: the five chips Explore offers, in its order, from the same files the page reads. The names are checked against the demo snapshot."""
    ui = json.loads((REPO / "contracts" / "ui_text.json").read_text(encoding="utf-8"))["explore"]["live_examples"]
    replays = json.loads((REPO / "web" / "src" / "fixtures" / "demo-replays.json").read_text(encoding="utf-8"))["items"]
    expected = [replays[0]["question"], *ui.values(), replays[1]["question"]]
    assert len(expected) == 5 and expected[0] == "Who controls Brindle Property Ltd?" and expected[-1] == "What is Jane D.'s date of birth?"
    text = _readme()
    body = text[text.index("<!-- try-asking:start -->"):text.index("<!-- try-asking:end -->")]
    assert [ln[2:] for ln in body.splitlines() if ln.startswith("- ")] == expected
    assert "The full catalogue of questions to try is not written yet" in text  # kept word for word (test above)
    rows = lambda name: [json.loads(ln) for ln in (REPO / "snapshots" / "demo" / "nodes" / name).read_text(encoding="utf-8").splitlines()]
    assert "Brindle Property Ltd" in {r["name"] for r in rows("Company.jsonl")}
    people = rows("Person.jsonl")
    assert "Jane D." in {r["display"] for r in people}
    assert not [k for r in people for k in r if "birth" in k.lower() or k.lower() == "dob"]  # the data holds no date of birth, so the refusal is true
    assert "the data holds no dates of birth" in body


def test_readme_layout_names_the_site_and_the_terminal_verifier():
    layout = _section(_readme(), "Layout")
    assert "- `web/` the site: Explore, Trace, Insights, Ask and the Relate WASM tab engine." in layout
    assert "- `tools/verify.py` the terminal verifier behind `make verify`." in layout
    assert (REPO / "web" / "src" / "core" / "relate").is_dir() and (REPO / "tools" / "verify.py").is_file()


def test_readme_brand_note_is_true_in_the_private_tree_and_the_public_tree():
    flat = " ".join(_readme().split())
    assert "this private repository" not in flat
    assert "a build from the author's private working copy includes the standalone Neo4j logo unmodified, once, on Home" in flat


def test_readme_use_case_says_one_thing_about_keys_and_no_window_dates_ship():
    text = _readme()
    use = _section(text, "Use case")
    assert ("Ask plays worked examples with no key. For live answers, run Ask locally with your own AI key "
            "or paste the key in the page (see Keys).") in use
    assert "9 to 17 Dec" not in use and "a build with no door" not in use
    keys = _section(text, "Keys")
    assert "9 to 17" not in text and "capped key" not in text and "planned 9" not in text
    assert "The public site has no AI and no key slot." in keys
    assert "point your agent CLI at this repo and ask it to follow AGENTS.md" in keys
    agents = (REPO / "AGENTS.md").read_text(encoding="utf-8")
    assert agents.count("## Run live Ask with your own key") == 1
    assert "9 to 17" not in _doc("AI-USE.md")


def test_the_unreferenced_docs_devpost_stub_is_gone():
    """S6: the real draft lives outside the repo; the stub was a data notice nothing linked to."""
    assert not (REPO / "docs" / "DEVPOST.md").exists()


def test_disclosure_says_the_two_courier_prime_font_files_are_third_party_and_unchanged():
    """OWNER-1008 ADD-2: the two woff2 files are the public OFL release, so DISCLOSURE says so in one plain line."""
    d = _doc("DISCLOSURE.md")
    rows = [r for r in d.splitlines() if r.startswith("|") and "Courier Prime" in r]
    assert len(rows) == 1
    row = rows[0]
    assert "CourierPrime-Regular.woff2" in row and "CourierPrime-Bold.woff2" in row
    assert "Third-party" in row and "SIL Open Font Licence 1.1" in row and "unchanged from the public release" in row
    assert chr(0x2014) not in row and ";" not in row  # the voice guide: no em dash, no semicolon
    for name in ("CourierPrime-Regular.woff2", "CourierPrime-Bold.woff2"):
        assert (REPO / "web" / "public" / "fonts-hero" / "courier-prime" / name).is_file()


def test_readme_top_names_the_site_and_how_to_get_live_ask():
    """PAGES-1095: one line near the top: the Pages site needs no key; live Ask runs locally with your own key."""
    top = _readme().split("\n## ", 1)[0]
    assert "https://veil-on-relate.pages.dev (no key needed; live Ask = run locally with your own key)" in top
