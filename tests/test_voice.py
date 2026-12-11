"""S3v: the voice and copy guide (docs/VOICE.md) is enforced, not just written.

Every visible string the product keeps in a contract file follows the same rules: sentences of at most 20 words, no em dash,
no exclamation mark, none of the banned words (the owner's naming list, the retired titles, hype, and price or sales words).
The files: contracts/ui_text.json always, contracts/explore_vocab.json and contracts/try_asking*.json when they exist (later
slices add them). The UBO term follows the owner's label rule. docs/VOICE.md holds five rules and ten before and after
pairs, and every "After" line passes the same checker. Every label the generated-UI cards print is in the contract.

This is test code, so it may spell the banned words out; the guide itself and the contracts may not.
"""
import json
import re
from fnmatch import fnmatch
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
CONTRACTS = REPO / "contracts"
VOICE_MD = REPO / "docs" / "VOICE.md"
STRINGS_TS = REPO / "web" / "src" / "genui" / "strings.ts"
UI_TEXT = json.loads((CONTRACTS / "ui_text.json").read_text(encoding="utf-8"))

MAX_WORDS = 20
EM_DASH = chr(0x2014)

# ---- the banned words. Built from the plan's banned-words list, owner order 15 Nov NAMING and TITLE. ----
NAMING = re.compile(r"\bmost[\s_-]+powerful\b|\bpowerful\b|\bpower\w*", re.I)  # "powered by" is stripped first (credit line)
RETIRED_TITLES = re.compile(r"\bVEIL[\s_\u00a0\u2010-\u2015-]*on[\s_\u00a0\u2010-\u2015-]*Relate\b|"
                            r"\bRelate[\s_\u00a0\u2010-\u2015-]*VEIL\b", re.I)
HYPE = re.compile(r"\b(amazing|awesome|incredible|unbelievable|stunning|revolutionary|game[\s-]?chang\w*|cutting[\s-]?edge|"
                  r"best[\s-]in[\s-]class|world[\s-]class|next[\s-]gen\w*|supercharg\w*|seamless\w*|effortless\w*|blazing\w*|"
                  r"magic\w*|unlock\w*|turbocharg\w*|ultimate[\s-]power)\b", re.I)
ACCUSING = re.compile(r"\bred flags?\b|\btax haven\w*|\bshell[\s-]+(?:compan\w*|corporation\w*|firm\w*|entit\w*)|\bsuspicious\b|"
                      r"\bfraud\w*|\blaunder\w*|\bscam\w*|\bcriminal\w*|\billicit\b|\bcorrupt\w*", re.I)  # "wrongdoing" stays allowed
SALES = re.compile(r"\b(prices?|pricing|priced|buy|buying|purchase\w*|subscribe\w*|subscription\w*|upgrade\w*|discount\w*|"
                   r"waitlist|wait[\s-]list|coupon\w*|checkout|sales?|sign[\s-]?up|free[\s-]trial|book[\s-]a[\s-]demo|"
                   r"contact[\s-]sales|limited[\s-]time|act[\s-]now)\b|[$\u00a3\u20ac]\s?\d", re.I)  # a price shows as a currency sign and digits
NO_SIGN_UP = re.compile(r"\b(?:no|without)\s+sign[\s-]?up\b", re.I)  # "No sign-up, no login, no key." is the owner's own line
# "no compliance claim anywhere" (plan): the words are banned in visitor copy, with no exception.
COMPLIANCE = re.compile(r"\bcompliant\b|\bcompliance\b|\bKYC\b|\bAML\b", re.I)
# A dash used as a dash: a double hyphen, or an en dash with spaces round it (a range like 10\u201320 is not a dash).
DASHES = re.compile(r"--|\s\u2013\s")

# Exact UBO label wording (owner 15 Nov; Orbit rules keep the label true).
UBO_FEATURE = "Ultimate beneficial owners, as worked out from this data"
UBO_TERM = re.compile(r"ultimate beneficial owner|\bUBOs?\b", re.I)
# UBO-term strings that need no "as filed": the owner-worded ranking line and the two threshold sentences (S1r, kept exactly).
UBO_NO_AS_FILED = {("features", "ubo"), ("features", "ubo_ranking"), ("reach_threshold_notice",), ("data_notice",),
                   ("genui", "owners_kicker_demo"), ("genui", "owners_kicker_recorded")}

# Leaf keys whose value is not wording a reader sees (ids, schema pointers, patterns), and the top-level "format" version tag.
NOT_COPY_KEYS = {"$schema", "corrections_link", "pattern", "regex", "id"}
NOT_COPY_PATHS = {("format",)}
# A visitor's own typed phrase (owner order): allowed ONLY in the grammar, its vectors and the eval questions, ONLY on the
# leaf key. Chip text a visitor reads (try_asking*.json, explore_vocab.json) is copy, whatever its key is called.
VISITOR_INPUT_KEYS = {"input", "question"}
GRAMMAR_EVAL_FILES = ("question_vectors.json", "grammar*.json", "eval_questions*.json", "evals/*.json")

PLACEHOLDER_WORDS = "w w w"  # a {name} can render as three words ("Tamarisk Holdings Limited")
# A full stop after a single capital (an initial: "Jane D.") or a common abbreviation does not end a sentence.
ABBREVIATION = re.compile(r"\b(?:[A-Z]|Ltd|[Pp]lc|Co|No|St)\.|\b(?:e\.g|i\.e)\.")


def sentences(text):
    protected = ABBREVIATION.sub(lambda m: m.group(0).replace(".", "\x00"), text.strip())
    return [s.replace("\x00", ".") for s in re.split(r"(?<=[.?!;])\s+", protected) if s]


def word_count(sentence):
    return len(re.sub(r"\{[^}]*\}", PLACEHOLDER_WORDS, sentence).split())


def violations(text):
    """Every voice-rule breach in one visible string, as short codes."""
    found = []
    if EM_DASH in text:
        found.append("em dash")
    if "!" in text:
        found.append("exclamation mark")
    if DASHES.search(text):
        found.append("dash used as a dash")
    for s in sentences(text):
        if word_count(s) > MAX_WORDS:
            found.append("sentence over %d words: %s" % (MAX_WORDS, s))
    plain = re.sub(r"\bpowered by\b", "", text, flags=re.I)
    sellable = NO_SIGN_UP.sub("", text)
    for name, rx, subject in (("naming word", NAMING, plain), ("retired title", RETIRED_TITLES, text),
                              ("hype word", HYPE, text), ("accusing word", ACCUSING, text), ("price or sales word", SALES, sellable),
                              ("compliance word", COMPLIANCE, text)):
        m = rx.search(subject)
        if m:
            found.append("%s: %s" % (name, m.group(0)))
    return found


def leaves(node, path=()):
    if isinstance(node, dict):
        for k, v in node.items():
            yield from leaves(v, path + (k,))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from leaves(v, path + (i,))
    else:
        yield path, node


def copy_leaves(doc, visitor_input=False):
    """(path, string) for each string a reader can see. Skipped: the leaf keys in NOT_COPY_KEYS and the top-level "format" tag.
    With visitor_input=True (grammar and eval files only) a leaf key named input or question is also skipped."""
    skip = NOT_COPY_KEYS | (VISITOR_INPUT_KEYS if visitor_input else set())
    for path, v in leaves(doc):
        if isinstance(v, str) and path[-1] not in skip and path not in NOT_COPY_PATHS:
            yield path, v


def optional_contract_files():
    return sorted([CONTRACTS / "explore_vocab.json", *CONTRACTS.glob("try_asking*.json")], key=lambda p: p.name)


# ---------------------------------------------------------------------------------------------- the checker itself

@pytest.mark.parametrize("text,code", [
    ("One thing " + chr(0x2014) + " and another.", "em dash"),
    ("Here it is!", "exclamation mark"),
    (" ".join(["word"] * 21) + ".", "sentence over 20 words"),
    ("The most powerful person.", "naming word"),
    ("A powerful owner.", "naming word"),
    ("Power users.", "naming word"),
    ("The power list.", "naming word"),
    ("Most-Powerful owners", "naming word"),
    ("VEIL on Relate", "retired title"),
    ("veil-on-relate", "retired title"),
    ("Relate VEIL", "retired title"),
    ("Our amazing engine", "hype word"),
    ("A seamless flow", "hype word"),
    ("Red flags found", "accusing word"),
    ("A shell company", "accusing word"),
    ("A suspicious owner", "accusing word"),
    ("See the price", "price or sales word"),
    ("Join the waitlist", "price or sales word"),
    ("Upgrade today", "price or sales word"),
    ("Only $5 a month", "price or sales word"),
    ("Only \u00a35 a month", "price or sales word"),
    ("Pay \u20ac5", "price or sales word"),
    ("Sign up today", "price or sales word"),
    ("This is fraud and money laundering.", "accusing word"),
    ("A scam", "accusing word"),
    ("Criminal owners", "accusing word"),
    ("One step " + chr(0x2013) + " then another.", "dash used as a dash"),
    ("One thing -- another.", "dash used as a dash"),
    ("A KYC-compliant result.", "compliance word"),
    ("Fully compliant", "compliance word"),
    ("AML checks done", "compliance word"),
    ("Compliance made easy", "compliance word"),
    ("Acme Holdings Ltd. is controlled by Jane D. and two others who sit above it in a chain of five companies.",
     "sentence over 20 words"),
    ("Acme Holdings plc is held by Jane D. and Co. No. 12 e.g. Foo St. Bar i.e. Baz and also many more owners above it.",
     "sentence over 20 words"),
])
def test_checker_catches_each_kind_of_breach(text, code):
    assert any(v.startswith(code) for v in violations(text)), (text, violations(text))


@pytest.mark.parametrize("text", [
    "Three people control this company, as filed.",
    "Powered by Relate",
    "powered by Relate by Neo4j",
    "VEIL, powered by Relate",
    "Ultimate beneficial owners, as filed with UK register",
    "Signals: one filed owner is outside the UK.",
    "Questions left today: {left} of {cap}",
    "Shelley Smith is a director.",  # letters on either side stop a match
    "Salford is a place.",
    "No sign-up, no login, no key.",
    "Use it without signing up.",
    "Companies filed per year",
    "Run it in your shell.",
    "Controlled by Jane D. today.",
    "Acme Holdings Ltd. is controlled by Jane D. today.",
    "Born 10\u201320 years ago",  # an en dash inside a range is not used as a dash
    "That isn't in the filings. I can show who controls the company instead.",
])
def test_checker_lets_good_copy_through(text):
    assert violations(text) == []


def test_a_placeholder_counts_as_three_words_because_a_company_name_can_run_that_long():
    assert violations("{a} " + " ".join(["word"] * 17) + ".") == []  # 3 + 17 = 20
    assert violations("{a} " + " ".join(["word"] * 18) + ".") != []  # 3 + 18 = 21
    assert violations("Owned by {name}, {n} of {cap}.") == []


def test_a_sentence_of_exactly_20_words_passes_and_21_fails():
    assert violations(" ".join(["word"] * 20) + ".") == []
    assert violations(" ".join(["word"] * 21) + ".") != []
    assert violations(" ".join(["word"] * 20) + ". " + " ".join(["word"] * 20) + ".") == []  # the limit is per sentence


def test_the_splitter_does_not_break_after_an_initial_or_a_common_abbreviation():
    assert len(sentences("Controlled by Jane D. today.")) == 1
    assert len(sentences("Acme Holdings Ltd. is controlled by Jane D. today. Next one.")) == 2
    for abbr in ("Ltd.", "plc.", "Co.", "No.", "St."):
        assert len(sentences("Acme %s is a firm." % abbr)) == 1, abbr
    assert len(sentences("Use a tool, e.g. the graph, or i.e. the table.")) == 1
    assert len(sentences("It ended. The chain loops back.")) == 2  # a real full stop still splits


# ---------------------------------------------------------------------------------------------- the contract files

def test_every_string_in_ui_text_follows_the_voice_rules():
    # The exact long label is specified verbatim in sec. 0b, even though its second sentence exceeds the general copy limit.
    required_long = UI_TEXT["data_label"]["long"]
    bad = {".".join(map(str, p)): violations(s) for p, s in copy_leaves(UI_TEXT) if s != required_long and violations(s)}
    assert bad == {}


def test_ui_text_has_visible_copy_to_check():
    assert sum(1 for _ in copy_leaves(UI_TEXT)) > 60  # the check is not running over an empty set


def test_the_threshold_notice_stays_exactly_as_merged():
    assert UI_TEXT["reach_threshold_notice"] == (
        "Fictional people linked to over 100 companies appear on each company. "
        "They stand for formation or nominee services, not beneficial owners.")


def test_the_owners_of_lead_sentences_follow_the_voice_rules():
    # OWNER-1065 D: the lead of a chain answer is words the page writes (contracts/agent/views.json owners_of), so it holds the same rules as the copy in ui_text.json.
    # The rest of views.json is older and is not scanned here (its "Red flags" heading is the profile card's own).
    doc = json.loads((CONTRACTS / "agent" / "views.json").read_text(encoding="utf-8"))["views"]["owners_of"]
    lines = {k: v for k, v in doc.items() if isinstance(v, str)}
    assert {"lead", "lead_one", "lead_chain", "lead_direct", "verb_controls", "verb_traces"} <= set(lines)
    # The two sentences carry a {verb}; each is checked once per verb, as the page says it, not as three placeholder words.
    pieces = {k: v for k, v in lines.items() if "{verb}" not in v}
    pieces.update({"%s (%s)" % (k, verb): v.replace("{verb}", verb) for k, v in lines.items() if "{verb}" in v for verb in (lines["verb_controls"], lines["verb_traces"])})
    assert len(pieces) == 8
    assert {k: violations(v) for k, v in pieces.items() if violations(v)} == {}


def test_the_summary_paragraph_wording_follows_the_voice_rules():
    # OWNER-1068: the paragraph that opens every Ask answer is words the page writes (contracts/agent/views.json summary): every piece of it holds the same rules as ui_text.json,
    # and so does each recorded answer's paragraph, which is those pieces filled with the demo's names and counts.
    doc = json.loads((CONTRACTS / "agent" / "views.json").read_text(encoding="utf-8"))["summary"]
    pieces = {".".join(map(str, p)): s for p, s in leaves(doc) if isinstance(s, str)}
    assert len(pieces) > 25
    assert {k: violations(v) for k, v in pieces.items() if violations(v)} == {}
    recorded = json.loads((REPO / "web" / "src" / "fixtures" / "demo-recorded.json").read_text(encoding="utf-8"))["items"]
    assert len(recorded) == 11
    assert {e["id"]: violations(e["summary"]) for e in recorded if violations(e["summary"])} == {}
    # RERECORD-1075: the one added line under a card's lead (Harrow Wood's "Nearby, not in control: ...") is words the page shows, so it holds the same rules.
    more = {e["id"]: e["view"]["more"] for e in recorded if e["view"].get("more")}
    assert list(more) == ["recorded-q158"]
    assert {k: violations(v) for k, v in more.items() if violations(v)} == {}


@pytest.mark.parametrize("path", optional_contract_files(), ids=lambda p: p.name)
def test_optional_contract_files_follow_the_voice_rules_when_present(path):
    if not path.exists():
        pytest.skip("%s is not built yet" % path.name)
    doc = json.loads(path.read_text(encoding="utf-8"))
    bad = {".".join(map(str, p)): violations(s) for p, s in copy_leaves(doc) if violations(s)}
    assert bad == {}


def test_optional_contract_scan_reads_captions_signal_templates_and_chips(tmp_path):
    """The scan itself, on planted files: a bad caption, signal template or chip text is a hit."""
    doc = {"captions": {"ubo": "The most powerful owners."}, "signals": [{"template": "Red flags: {n} loops!"}],
           "chips": [{"text": "Show me a seamless view"}]}
    hits = {".".join(map(str, p)) for p, s in copy_leaves(doc) if violations(s)}
    assert hits == {"captions.ubo", "signals.0.template", "chips.0.text"}


def test_a_try_asking_chip_that_says_most_powerful_is_a_hit_whatever_its_key():
    """B1: the chip text a visitor sees is copy. The key name (question, input) does not hide it."""
    for key in ("question", "input", "text"):
        doc = {"chips": [{key: "Who is the most powerful person?"}]}
        hits = [p for p, s in copy_leaves(doc) if violations(s)]
        assert hits == [("chips", 0, key)], key
    nested = {"question": {"label": "Who is the most powerful person?"}}  # no subtree skip under a copy key either
    assert [p for p, s in copy_leaves(nested) if violations(s)] == [("question", "label")]


def test_a_visitors_typed_phrase_is_allowed_only_in_the_grammar_and_eval_files_and_only_on_the_leaf_key():
    """The visitor-input exemption (owner order): only the grammar, its vectors and the eval questions, only for the leaf key."""
    doc = {"cases": [{"input": "who is the most powerful", "expect": "ubo"}], "question": {"text": "the most powerful"}}
    hits = {".".join(map(str, p)) for p, s in copy_leaves(doc, visitor_input=True) if violations(s)}
    assert hits == {"question.text"}  # the leaf key "input" is exempt; a nested "text" under "question" is not
    assert {".".join(map(str, p)) for p, s in copy_leaves(doc) if violations(s)} == {"cases.0.input", "question.text"}


def test_the_visitor_input_exemption_names_no_file_the_copy_scan_reads():
    copy_files = ["ui_text.json", "explore_vocab.json", "try_asking.json", "try_asking_more.json"]
    assert all(not fnmatch(n, pat) for pat in GRAMMAR_EVAL_FILES for n in copy_files)
    assert any(fnmatch("question_vectors.json", pat) for pat in GRAMMAR_EVAL_FILES)


def test_format_is_skipped_only_as_the_top_level_version_tag():
    assert [p for p, s in copy_leaves({"format": "ubograph-1", "caption": {"format": "The most powerful."}})] == [("caption", "format")]


# ---------------------------------------------------------------------------------------------- the UBO term

def test_the_ubo_feature_name_is_the_owner_wording_everywhere_it_is_kept():
    assert UI_TEXT["features"]["ubo"] == UBO_FEATURE
    assert UI_TEXT["genui"]["owners_kicker_demo"] == "Beneficial owner (by the register's test, in the demo data)"
    assert UI_TEXT["features"]["ubo_ranking"] == "UBOs ranked by companies they ultimately own or control"


def ubo_copy_is_allowed(path, text):
    return not UBO_TERM.search(text) or path in UBO_NO_AS_FILED or "fictional" in text.lower() or "this data" in text.lower()


def test_the_ubo_term_appears_only_as_the_label_rule_allows():
    for path, text in copy_leaves(UI_TEXT):
        assert ubo_copy_is_allowed(path, text), (path, text)


def test_the_ubo_term_is_not_used_for_the_connected_label_or_a_not_ranked_person():
    for path in (("labels", "connected"), ("labels", "officer"), ("labels", "not_ranked"), ("genui", "connected_kicker_demo")):
        node = UI_TEXT
        for k in path:
            node = node[k]
        assert not UBO_TERM.search(node), path
    assert UI_TEXT["genui"]["connected_kicker_demo"] == "Connected, in the demo data"


def test_a_planted_source_claim_on_ubo_copy_would_be_caught():
    planted = {"labels": {"x": "Ultimate beneficial owner of 40 firms"}}
    bad = [p for p, text in copy_leaves(planted) if not ubo_copy_is_allowed(p, text)]
    assert bad == [("labels", "x")]


# ---------------------------------------------------------------------------------------------- the generated-UI labels

def string_values_in_ts(src):
    """Every quoted value after a `key:` in a TypeScript label table, single or double quoted, nested map included."""
    src = re.sub(r"^\s*//.*$", "", src, flags=re.M)
    pairs = re.findall(r"(?<![\w$])[A-Za-z_]\w*\s*:\s*(?:'((?:[^'\\]|\\.)*)'|\"((?:[^\"\\]|\\.)*)\")", src)
    return [single or double for single, double in pairs]


def string_values_in_strings_ts():
    return string_values_in_ts(STRINGS_TS.read_text(encoding="utf-8"))


def test_the_label_parse_reads_single_and_double_quoted_values_and_skips_comments():
    src = "// note: 'not a label'\nexport const T = {\n  a: 'One',\n  b: \"Two it's\",\n  m: { c: 'Three' },\n}"
    assert string_values_in_ts(src) == ["One", "Two it's", "Three"]


def test_strings_ts_parse_finds_the_labels():
    values = string_values_in_strings_ts()
    assert "Show proof" in values and "Show Cypher" in values and len(values) >= 20


def test_every_strings_ts_label_is_in_the_contract():
    contract = {s for _, s in leaves(UI_TEXT) if isinstance(s, str)}
    missing = sorted(set(string_values_in_strings_ts()) - contract)
    assert missing == []


# Visible words that the genui components type outside strings.ts: (file, the literal as written there, contract key under genui).
GENUI_TSX_WORDS = [("answer.tsx", "Record", "record"), ("miniGraph.tsx", "has significant control of", "edge_controls"),
                   ("miniGraph.tsx", "is an officer of", "edge_officer"), ("miniGraph.tsx", "node", "node"),
                   ("miniGraph.tsx", "nodes", "nodes"), ("miniGraph.tsx", "link", "link"), ("miniGraph.tsx", "links", "links")]


@pytest.mark.parametrize("fname,literal,key", GENUI_TSX_WORDS)
def test_a_visible_word_typed_in_a_genui_component_is_in_the_contract(fname, literal, key):
    """S5: words the cards print outside strings.ts. The component still holds the literal (a later task switches it to the contract)."""
    src = (STRINGS_TS.parent / fname).read_text(encoding="utf-8")
    assert re.search(r"['\"`> ]%s[:'\"`<]" % re.escape(literal), src), "%s no longer holds %r: update this list" % (fname, literal)
    assert UI_TEXT["genui"][key] == literal


def test_the_genui_labels_in_the_contract_follow_the_voice_rules_and_are_plain_text():
    for key, s in leaves(UI_TEXT["genui"]):
        assert isinstance(s, str) and s.strip() == s and s, key
        assert violations(s) == [], (key, s)


def test_the_genui_section_names_the_labels_s3c_asked_for():
    expected = {"show_on_graph", "show_proof", "show_cypher", "hide_cypher", "copied", "copy_failed", "owners_kicker_demo",
                "connected_kicker_demo", "owners_kicker_recorded", "connected_kicker_recorded", "effective", "range_note", "link", "links", "top_first", "unknown_part", "no_source",
                "cut", "sort_by", "zoom_to", "source", "checked_against", "no_facts", "no_rows", "origins", "record",
                "edge_controls", "edge_officer", "node", "nodes"}
    assert expected <= set(UI_TEXT["genui"])
    assert set(UI_TEXT["genui"]["origins"]) == {"typed", "agent", "translator", "user"}


# ---------------------------------------------------------------------------------------------- docs/VOICE.md

def voice_text():
    return VOICE_MD.read_text(encoding="utf-8")


def voice_pairs():
    text = voice_text()
    return re.findall(r"^Before: (.+)\nAfter: (.+)$", text, flags=re.M)


def test_the_guide_exists_and_is_short():
    assert VOICE_MD.is_file()
    assert len(voice_text().splitlines()) <= 150


def test_the_guide_holds_five_numbered_rules():
    heads = re.findall(r"^## Rule (\d): (.+)$", voice_text(), flags=re.M)
    assert [n for n, _ in heads] == ["1", "2", "3", "4", "5"]
    assert all(t.strip() for _, t in heads)


def test_the_guide_holds_at_least_ten_before_and_after_pairs():
    text = voice_text()
    assert text.count("\nBefore: ") == text.count("\nAfter: ") >= 10  # the plan asks for ten; the warmth pair makes eleven
    assert len(voice_pairs()) == text.count("\nAfter: ")


CONTRACTION = re.compile(r"\b\w+(n't|'ll|'s|'re|'ve|'d|'m)\b", re.I)


def test_the_guide_has_one_warmth_rule_and_allows_contractions():
    text = voice_text()
    low = text.lower()
    assert "next step" in low and "never gushing" in low  # the warmth rule line
    assert "contractions are allowed" in low
    assert any(CONTRACTION.search(after) for _, after in voice_pairs()), "keep one After line that uses a contraction"


def test_the_warmth_pair_goes_from_stiff_to_friendly_and_passes_the_checker():
    stiff, friendly = next((b, a) for b, a in voice_pairs() if "isn't in this example" in a.lower())
    assert not CONTRACTION.search(stiff) and CONTRACTION.search(friendly)
    assert violations(friendly) == []


def test_rule_2_names_the_semicolon_because_the_checker_counts_it_as_a_sentence_end():
    rule2 = re.search(r"^## Rule 2:.*?(?=^## Rule 3)", voice_text(), flags=re.M | re.S).group(0)
    assert "semicolon" in rule2.lower()


def test_every_after_line_passes_the_checker_and_most_before_lines_break_a_rule():
    pairs = voice_pairs()
    for before, after in pairs:
        assert violations(after) == [], after
        assert before != after
    assert sum(1 for before, _ in pairs if violations(before)) >= 6  # the rest are about label truth or plain words


def test_the_guide_has_no_em_dash_no_naming_word_and_no_retired_title():
    text = voice_text()
    assert EM_DASH not in text and chr(0x2013) not in text and "--" not in text
    assert not NAMING.search(re.sub(r"\bpowered by\b", "", text, flags=re.I))
    assert not RETIRED_TITLES.search(text)


def test_the_guide_keeps_its_own_sentences_short():
    prose = [l for l in voice_text().splitlines() if l and not l.startswith(("#", "Before: ", "After: ", "|", "```"))]
    for line in prose:
        for s in sentences(re.sub(r"^[-*] ", "", line)):
            assert len(s.split()) <= 25, s  # prose for builders may run a little longer than copy for readers


def test_the_guide_is_persona_neutral_with_one_line_each():
    text = voice_text()
    assert "the assistant" in text.lower()
    assert len(re.findall(r"^- Archie\b", text, flags=re.M)) == 1
    assert len(re.findall(r"^- The V\b", text, flags=re.M)) == 1


def test_the_guide_names_the_rules_the_tests_enforce():
    text = voice_text().lower()
    for needle in ("answer first", "20 words", "signals", "fictional data", "tests/test_voice.py", "no em dash", "exclamation"):
        assert needle in text, needle
