"""Settings, keys and the data directory (design sections 15.1 to 15.5).

Rules this module enforces:
- A key is resolved at runtime only: process environment, then the local .env.
- A key lives in memory only inside a SecretKey, whose repr, str and format are "<secret>".
- redact() and assert_clean() know every key this process has resolved, in every encoded form.
- Nothing here writes a key anywhere, logs one, or copies one into os.environ.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import re
import sys
import threading
import traceback
import urllib.parse
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

log = logging.getLogger("ubograph.config")

# The product title: the single source, with "powered by Relate" as the credit line under it. Mirrored in contracts/product.json
# for the TS side (a test keeps them equal). tests/test_product_name.py bans the two retired titles everywhere.
PRODUCT_NAME = "VEIL"

# ---- names (the complete list, 15.2) ----
SECRET_NAMES: tuple[str, ...] = ("ANTHROPIC_API_KEY", "OPENAI_API_KEY")
SETTING_NAMES: tuple[str, ...] = (
    "UBOGRAPH_PROVIDER", "UBOGRAPH_MODEL", "OPENAI_BASE_URL", "UBOGRAPH_DATA_DIR",
    "UBOGRAPH_OPENAI_TOKENS_PARAM", "UBOGRAPH_OPENAI_NO_TEMPERATURE",
)
ALL_NAMES: tuple[str, ...] = SECRET_NAMES + SETTING_NAMES

DATA_SUBDIRS: tuple[str, ...] = ("raw", "staging")
DEFAULT_DATA_DIRNAME = "relate-data"
MIN_SECRET_LEN = 8  # shorter values are never registered: redacting them would mangle ordinary text

_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*\Z")  # \Z, not $: "$" also matches before a trailing newline


class SecretLeak(Exception):
    """A registered secret was found where it must never be. The message never contains the value."""


# Reveal bookkeeping (design 15.5.3 item 8, option A). The MCP server never reveals, returns or sends a key and makes no
# outbound call that uses one. The lazy guard below still resolves every key in any process that logs, but it never calls
# reveal(), so a test can run the server inside `forbid_reveal()` and prove it.
_reveal_calls = 0
_forbid_depth = 0
_forbid_lock = threading.Lock()


def reveal_calls() -> int:
    """How many times SecretKey.reveal() has succeeded in this process. For tests (S2d)."""
    return _reveal_calls


@contextmanager
def forbid_reveal():
    """While active, SecretKey.reveal() raises SecretLeak (process-wide, nests, exception safe). For tests (S2d)."""
    global _forbid_depth
    with _forbid_lock:
        _forbid_depth += 1
    try:
        yield
    finally:
        with _forbid_lock:
            _forbid_depth -= 1


class SecretKey:
    """The one wrapper for a key value. repr, str and format give "<secret>"; reveal() is for HTTP header builders only."""

    __slots__ = ("_v",)

    def __init__(self, value: str):
        if not isinstance(value, str):
            raise TypeError("a key must be a str")
        if not value:
            raise ValueError("a key must not be empty")
        object.__setattr__(self, "_v", value)

    def reveal(self) -> str:
        global _reveal_calls
        if _forbid_depth:
            raise SecretLeak("SecretKey.reveal() was called where revealing a key is forbidden")
        _reveal_calls += 1
        return self._v

    def __repr__(self) -> str:
        return "<secret>"

    def __str__(self) -> str:
        return "<secret>"

    def __format__(self, spec: str) -> str:
        return format("<secret>", spec)

    def __reduce__(self):
        raise TypeError("SecretKey cannot be pickled")

    def __copy__(self):
        raise TypeError("SecretKey cannot be copied")

    def __deepcopy__(self, memo):
        raise TypeError("SecretKey cannot be copied")

    def __setattr__(self, name, value):
        raise AttributeError("SecretKey is read-only")

    def __bool__(self) -> bool:
        return True


# ---- the .env file ----

def repo_root() -> Path | None:
    """Nearest ancestor of this file that holds pyproject.toml (an editable install is the repo), else None."""
    for parent in Path(__file__).resolve().parents:
        if (parent / "pyproject.toml").is_file():
            return parent
    return None


def env_file() -> Path:
    """UBOGRAPH_ENV_FILE, else <repo root>/.env, else ~/.config/ubograph/env."""
    explicit = os.environ.get("UBOGRAPH_ENV_FILE")
    if explicit:
        return Path(explicit).expanduser()
    root = repo_root()
    if root is not None:
        return root / ".env"
    return Path.home() / ".config" / "ubograph" / "env"


def dotenv_read(path: str | Path) -> dict[str, str]:
    """Parse a .env file. Never touches os.environ.

    NAME=value, '#' comment lines, blank lines, optional matching single or double quotes around the value.
    No `export` prefix, no interpolation, no inline comments (a value is literal). A duplicate name: last wins.
    A bad line is skipped with a warning that names only the line number.
    """
    p = Path(path)
    try:
        text = p.read_text(encoding="utf-8")
    except FileNotFoundError:
        return {}
    out: dict[str, str] = {}
    for number, raw in enumerate(text.splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        name, sep, value = line.partition("=")
        name = name.strip()
        if not sep or not _NAME_RE.match(name):
            log.warning("env file: line %d skipped (expected NAME=value)", number)
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        out[name] = value
    return out


_dotenv_cache: dict[str, tuple[int, int, dict[str, str]]] = {}


def _dotenv() -> dict[str, str]:
    p = env_file()
    try:
        st = p.stat()
    except OSError:
        return {}
    key = str(p)
    hit = _dotenv_cache.get(key)
    if hit and hit[0] == st.st_mtime_ns and hit[1] == st.st_size:
        return hit[2]
    data = dotenv_read(p)
    _dotenv_cache[key] = (st.st_mtime_ns, st.st_size, data)
    return data


# ---- registered secrets, redaction, leak guard ----

_registered: set[str] = set()
_resolved_once = False


def register_secret(value: str) -> None:
    if isinstance(value, str) and len(value) >= MIN_SECRET_LEN:
        _registered.add(value)


def secret_forms(value: str) -> list[str]:
    """Every form a leaked key can take: raw, Basic-auth base64 (with and without the colon), URL-encoded."""
    raw = value.encode("utf-8")
    forms = [
        value,
        base64.b64encode(raw + b":").decode("ascii"),
        base64.b64encode(raw).decode("ascii"),
        urllib.parse.quote(value, safe=""),
        urllib.parse.quote_plus(value),
    ]
    out: list[str] = []
    for f in forms:
        if f and f not in out:
            out.append(f)
    return out


def _ensure_registered() -> None:
    """Resolve every secret name once, so the guards know the values even if no caller asked for them."""
    global _resolved_once
    if _resolved_once:
        return
    _resolved_once = True
    for name in SECRET_NAMES:
        secret(name)


def _all_forms() -> list[str]:
    _ensure_registered()
    forms: list[str] = []
    for v in sorted(_registered, key=len, reverse=True):
        forms.extend(secret_forms(v))
    return sorted(set(forms), key=len, reverse=True)


def redact(text: str) -> str:
    """Replace every registered key, in every encoded form, with <secret>."""
    for f in _all_forms():
        if f in text:
            text = text.replace(f, "<secret>")
    return text


def assert_clean(data: Any, where: str) -> None:
    """Raise SecretLeak(where) if str, bytes or JSON-able data contains a registered key. The message has no value."""
    if isinstance(data, (bytes, bytearray)):
        blob = bytes(data)
    elif isinstance(data, str):
        blob = data.encode("utf-8", errors="surrogatepass")
    else:
        blob = json.dumps(data, ensure_ascii=False, default=str).encode("utf-8", errors="surrogatepass")
    for f in _all_forms():
        if f.encode("utf-8") in blob:
            raise SecretLeak("a secret value was found in %s" % where)


class _RedactingFactory:
    def __init__(self, inner):
        self.inner = inner

    def __call__(self, *args, **kwargs):
        rec = self.inner(*args, **kwargs)
        try:
            rec.msg = redact(rec.getMessage())
            rec.args = ()
            if rec.exc_info and rec.exc_info[0] is not None:
                rec.exc_text = redact(logging.Formatter().formatException(rec.exc_info))
        except Exception:  # a logging guard must never break the program
            rec.msg = "<log record dropped by the redaction guard>"
            rec.args = ()
        return rec


_factory_stack: list[Any] = []
_hook_stack: list[tuple[Any, Any]] = []


def _write_stderr(text: str) -> None:
    try:
        sys.stderr.write(text)
        sys.stderr.flush()
    except Exception:  # noqa: BLE001 - nothing to do if stderr is gone
        pass


def _redacted_traceback(exc_type, exc, tb, header: str = "") -> str:
    try:
        return redact(header + "".join(traceback.format_exception(exc_type, exc, tb)))
    except Exception:  # noqa: BLE001 - a guard must never print the raw text because it failed
        return "<error output dropped by the redaction guard>\n"


def _redacting_excepthook(exc_type, exc, tb) -> None:
    """sys.excepthook: uncaught exceptions on the main thread that never reach cli.main (FastMCP's event loop, ...)."""
    _write_stderr(_redacted_traceback(exc_type, exc, tb))


def _redacting_threading_excepthook(args) -> None:
    """threading.excepthook: uncaught exceptions in worker threads (the Store thread, section 5)."""
    if args.exc_type is SystemExit:  # the default hook ignores it too
        return
    name = args.thread.name if args.thread is not None else "<unknown>"
    _write_stderr(_redacted_traceback(args.exc_type, args.exc_value, args.exc_traceback,
                                      "Exception in thread %s:\n" % name))


def install_log_redaction() -> None:
    """Every log record (message, args, exception text) goes through redact() when it is created, and so does every
    traceback printed by sys.excepthook and threading.excepthook. Calls nest; uninstall restores the previous state."""
    inner = logging.getLogRecordFactory()
    _factory_stack.append(inner)
    logging.setLogRecordFactory(_RedactingFactory(inner))
    _hook_stack.append((sys.excepthook, threading.excepthook))
    sys.excepthook = _redacting_excepthook
    threading.excepthook = _redacting_threading_excepthook


def uninstall_log_redaction() -> None:
    if _factory_stack:
        logging.setLogRecordFactory(_factory_stack.pop())
    if _hook_stack:
        sys.excepthook, threading.excepthook = _hook_stack.pop()


# ---- resolution ----

def _resolve(name: str) -> tuple[str | None, str]:
    value = os.environ.get(name)
    if value:
        return value, "env"
    value = _dotenv().get(name)
    if value:
        return value, "dotenv"
    return None, "none"


def secret(name: str) -> SecretKey | None:
    """Resolve a key from the environment or .env. Registers it with the guards."""
    if name not in SECRET_NAMES:
        raise ValueError("not a secret name: %s" % name)
    value, _ = _resolve(name)
    if value is None:
        return None
    register_secret(value)
    return SecretKey(value)


def secret_source(name: str) -> str:
    """'env' | 'dotenv' | 'file' | 'none'. Never returns a value."""
    if name not in SECRET_NAMES:
        raise ValueError("not a secret name: %s" % name)
    return _resolve(name)[1]


def setting(name: str) -> str | None:
    """A non-secret setting: environment, then .env. A secret name is refused here."""
    if name not in SETTING_NAMES:
        raise ValueError("not a setting name: %s" % name)
    value, _ = _resolve(name)
    return value


@dataclass(frozen=True)
class AiSettings:
    provider: str
    model: str | None
    base_url: str | None
    key: SecretKey | None


def ai_settings() -> AiSettings:
    """provider = UBOGRAPH_PROVIDER, else anthropic when its key resolves, else openai_compat when its key and base URL
    both resolve, else anthropic with no key (no-key mode)."""
    explicit = setting("UBOGRAPH_PROVIDER")
    anthropic_key = secret("ANTHROPIC_API_KEY")
    openai_key = secret("OPENAI_API_KEY")
    base_url = setting("OPENAI_BASE_URL")
    if explicit:
        provider = explicit
    elif anthropic_key is not None:
        provider = "anthropic"
    elif openai_key is not None and base_url:
        provider = "openai_compat"
    else:
        provider = "anthropic"
    if provider == "anthropic":
        key = anthropic_key
    elif provider == "openai_compat":
        key = openai_key
    else:
        key = None
    return AiSettings(
        provider=provider,
        model=setting("UBOGRAPH_MODEL"),
        base_url=base_url if provider == "openai_compat" else None,
        key=key,
    )


# ---- the data directory (15.1) ----

def data_dir(override: str | Path | None = None) -> Path:
    """--data-dir flag, else env UBOGRAPH_DATA_DIR, else .env, else ~/relate-data. Creates nothing."""
    if override:
        return Path(override).expanduser()
    value = setting("UBOGRAPH_DATA_DIR")
    if value:
        return Path(value).expanduser()
    return Path.home() / DEFAULT_DATA_DIRNAME


def ensure_data_dir(path: str | Path | None = None) -> Path:
    """Create the data directory (parents too) with mode 700 on first write. Returns the path."""
    p = data_dir(path) if path is not None else data_dir()
    p.mkdir(parents=True, exist_ok=True)
    os.chmod(p, 0o700)
    return p


# ---- cache and test helpers ----

def drop_cache() -> None:
    """Forget the parsed .env (call after the file was written). Registered secrets stay registered."""
    global _resolved_once
    _dotenv_cache.clear()
    _resolved_once = False


def reset_state() -> None:
    """Tests only: forget the parse cache and every registered secret."""
    global _resolved_once
    _dotenv_cache.clear()
    _registered.clear()
    _resolved_once = False
