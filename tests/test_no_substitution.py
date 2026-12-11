import re
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
ALLOWED = {"$$DEPTH$$", "$$LABEL_A$$", "$$LABEL_B$$"}
TOKEN = re.compile(r"\$\$[^$\s]*\$\$?|\$\$")


def scan(root: Path):
    """Return (file, token) for every `$$` token that is not allowed."""
    bad = []
    if not root.exists():
        return bad
    for p in sorted(root.rglob("*.cypher")):
        for tok in TOKEN.findall(p.read_text(encoding="utf-8")):
            if tok not in ALLOWED:
                bad.append((str(p.relative_to(root)), tok))
    return bad


def test_repo_cypher_has_only_the_allowed_tokens():
    assert scan(REPO / "cypher") == []


def test_scanner_flags_unknown_tokens(tmp_path):
    (tmp_path / "ok.cypher").write_text("MATCH p=(a)-[:CONTROLS*1..$$DEPTH$$]->(b) WHERE a:$$LABEL_A$$ RETURN p")
    assert scan(tmp_path) == []
    (tmp_path / "bad.cypher").write_text("MATCH (n) WHERE n.name = '$$NAME$$' AND x = $$ RETURN n")
    got = scan(tmp_path)
    assert ("bad.cypher", "$$NAME$$") in got
    assert any(f == "bad.cypher" for f, _ in got) and len(got) >= 2
