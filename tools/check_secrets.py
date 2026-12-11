#!/usr/bin/env python3
"""Scan what would be committed for key values. Prints paths and counts only, never a value. Exit 1 on a hit.

Values are loaded at runtime through ubograph.config (process environment or the local .env),
so this script never needs a key pasted anywhere. It scans:
  1. every blob in the git index (what a commit would hold, binary files and large files included, even when the
     worktree copy has since been changed or deleted),
  2. every worktree file that `git add -A` could still stage: tracked and untracked-but-not-ignored (a symlink is
     scanned as its target text),
and looks for each loaded value in every form a leak takes (raw, Basic-auth base64, URL-encoded, UTF-16LE and UTF-16BE),
plus key-shaped
patterns for Anthropic and OpenAI project keys.

It never skips. Files are read in chunks that overlap by the longest needle, so size is no excuse. Anything it truly
cannot scan (an unreadable file, a fifo or socket, a git failure) is listed as UNSCANNED and the exit is non-zero
(3 when nothing was found but something was unscanned, 1 when key material was found).

The pattern scan also catches a Companies House style API key (32 hexadecimal characters), even though the app no longer loads it.

Usage: python tools/check_secrets.py [--root DIR]      (default: the git top level of the current directory;
       DIR must be that top level, a subdirectory is refused with exit 2). Git runs with GIT_NO_REPLACE_OBJECTS=1.
"""
from __future__ import annotations

import argparse
import os
import re
import stat
import subprocess
import sys
from pathlib import Path
from typing import BinaryIO, Iterator

from ubograph import config

# built from parts so this file never matches its own patterns
PATTERNS = {
    "anthropic-style key": re.compile(("sk-" + "ant-" + r"[A-Za-z0-9_\-]{20,}").encode()),
    "openai-project-style key": re.compile(("sk-" + "proj-" + r"[A-Za-z0-9_\-]{20,}").encode()),
    "Companies " + "House style API key": re.compile(rb"(?<![A-Fa-f0-9])[A-Fa-f0-9]{32}(?![A-Fa-f0-9])"),
}
MAX_BYTES = 20_000_000  # no longer a skip threshold: kept so callers and tests can see the old limit is gone
CHUNK_BYTES = 1 << 20
MIN_OVERLAP = 256  # at least this many bytes carried between chunks, for the unbounded key-shaped patterns


def _git_env() -> dict[str, str]:
    """Environment for every git call. Replace refs must not rewrite a blob we are about to scan: a staged blob
    swapped by `git replace` would otherwise read as its harmless stand-in while the written tree still holds it."""
    return {**os.environ, "GIT_NO_REPLACE_OBJECTS": "1"}


def git(root: Path, *args: str) -> bytes:
    r = subprocess.run(["git", "-C", str(root), *args], capture_output=True, env=_git_env())
    if r.returncode != 0:
        raise RuntimeError("git %s failed" % args[0])
    return r.stdout


def loaded_values() -> dict[str, list[bytes]]:
    """name -> encoded needles. Keys are names, never values."""
    out: dict[str, list[bytes]] = {}
    for name in config.SECRET_NAMES:
        key = config.secret(name)
        if key is None:
            continue
        value = key.reveal()
        if len(value) >= config.MIN_SECRET_LEN:
            needles = [f.encode("utf-8") for f in config.secret_forms(value)]
            # Windows PowerShell 5 `>` writes UTF-16LE; add both byte orders of the raw value. A UTF-8 BOM only
            # prefixes the text, so the raw UTF-8 needle already matches inside such a file.
            for codec in ("utf-16-le", "utf-16-be"):
                needles.append(value.encode(codec))
            out[name] = needles
    return out


def scan_blob(blob: bytes, needles: dict[str, list[bytes]]) -> dict[str, int]:
    """Scan a whole in-memory blob (used for short things such as path names)."""
    import io
    return scan_stream(io.BytesIO(blob), needles)


def scan_stream(fp: BinaryIO, needles: dict[str, list[bytes]], chunk_size: int | None = None) -> dict[str, int]:
    """Scan a binary stream in chunks. Each chunk is searched together with the last `overlap` bytes of the one before
    it, so a value cut by a chunk boundary is still found. A match is counted once, by its absolute start offset."""
    chunk_size = chunk_size or CHUNK_BYTES
    forms = [(("value of " + name), f) for name, fs in needles.items() for f in fs]
    longest = max([len(f) for _, f in forms] + [MIN_OVERLAP])
    overlap = longest - 1
    counts: dict[str, int] = {}
    recent: set[tuple[str, int]] = set()  # (label, absolute start) of matches that may reappear in the next buffer
    tail = b""
    tail_start = 0  # absolute offset of tail[0]
    while True:
        data = fp.read(chunk_size)
        if not data:
            break
        buf = tail + data
        seen: set[tuple[str, int]] = set()
        for label, f in forms:
            pos = buf.find(f)
            while pos != -1:
                seen.add((label, tail_start + pos))
                pos = buf.find(f, pos + 1)
        for label, rx in PATTERNS.items():
            for m in rx.finditer(buf):
                seen.add((label, tail_start + m.start()))
        for hit in seen - recent:
            counts[hit[0]] = counts.get(hit[0], 0) + 1
        keep = min(overlap, len(buf))
        tail_start += len(buf) - keep
        tail = buf[len(buf) - keep:]
        recent = {h for h in seen if h[1] >= tail_start}
    return counts


class _Limited:
    """The next `size` bytes of a pipe, as a stream that stops at the blob's end."""

    def __init__(self, fp: BinaryIO, size: int):
        self.fp, self.left = fp, size

    def read(self, n: int = -1) -> bytes:
        if self.left <= 0:
            return b""
        n = self.left if n is None or n < 0 else min(n, self.left)
        data = self.fp.read(n)
        if not data:
            raise RuntimeError("git cat-file ended early")
        self.left -= len(data)
        return data

    def drain(self) -> None:
        while self.left > 0:
            self.read(min(self.left, CHUNK_BYTES))


def _clean_path(raw: bytes) -> str:
    text = raw.decode("utf-8", errors="backslashreplace")
    return "".join(ch if ch.isprintable() else "\\x%02x" % ord(ch) for ch in text)


def index_entries(root: Path) -> list[tuple[str, bytes, bytes]]:
    """(mode, blob id, path) for every index entry, every merge stage included."""
    out = []
    for rec in git(root, "ls-files", "-s", "-z").split(b"\0"):
        if not rec:
            continue
        meta, _, path = rec.partition(b"\t")
        mode, oid, _stage = meta.split(b" ")
        out.append((mode.decode(), oid, path))
    return out


def index_blobs(root: Path, needles: dict[str, list[bytes]], entries=None):
    """Scan every index blob through one `git cat-file --batch`. Returns (hits, unscanned, scanned) where hits is a
    list of (path bytes, hits dict). Raises RuntimeError when git itself fails."""
    entries = index_entries(root) if entries is None else entries
    hits: list[tuple[bytes, dict[str, int]]] = []
    unscanned: list[tuple[bytes, str]] = []
    scanned = 0
    todo = [e for e in entries if e[0] != "160000"]  # a gitlink is a commit id of another repo, not content
    if not todo:
        return hits, unscanned, scanned
    proc = subprocess.Popen(["git", "-C", str(root), "cat-file", "--batch"], stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=_git_env())
    try:
        for _mode, oid, path in todo:
            proc.stdin.write(oid + b"\n")
            proc.stdin.flush()
            header = proc.stdout.readline().split()
            if len(header) != 3 or header[1] != b"blob":
                if len(header) == 2 and header[1] == b"missing":
                    unscanned.append((path, "blob missing from the object store"))
                    continue
                raise RuntimeError("git cat-file gave an unexpected answer")
            body = _Limited(proc.stdout, int(header[2]))
            found = scan_stream(body, needles)
            for k, v in scan_blob(path, needles).items():  # the file name is committed too
                found[k] = found.get(k, 0) + v
            body.drain()
            proc.stdout.read(1)  # the newline git adds after each blob
            scanned += 1
            if found:
                hits.append((path, found))
    finally:
        try:
            proc.stdin.close()
        except OSError:
            pass
        proc.kill()
        proc.wait()
    return hits, unscanned, scanned


def worktree_files(root: Path, needles: dict[str, list[bytes]]):
    """Scan every tracked or untracked-unignored path as it is on disk. Returns (hits, unscanned, scanned)."""
    hits: list[tuple[bytes, dict[str, int]]] = []
    unscanned: list[tuple[bytes, str]] = []
    scanned = 0
    listing = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard")
    for raw in sorted(set(p for p in listing.split(b"\0") if p)):
        path = os.path.join(bytes(root), raw)
        try:
            st = os.lstat(path)
        except FileNotFoundError:
            continue  # deleted from the worktree: the index scan holds what is left of it
        except OSError as e:
            unscanned.append((raw, "cannot stat (%s)" % type(e).__name__))
            continue
        try:
            if stat.S_ISLNK(st.st_mode):
                import io
                found = scan_stream(io.BytesIO(os.readlink(path)), needles)
            elif stat.S_ISREG(st.st_mode):
                with open(path, "rb") as fp:
                    found = scan_stream(fp, needles)
            elif stat.S_ISDIR(st.st_mode):
                continue  # a nested repository: git stores only its commit id
            else:
                unscanned.append((raw, "not a regular file or symlink"))
                continue
        except OSError as e:
            unscanned.append((raw, "cannot read (%s)" % type(e).__name__))
            continue
        scanned += 1
        for k, v in scan_blob(raw, needles).items():
            found[k] = found.get(k, 0) + v
        if found:
            hits.append((raw, found))
    return hits, unscanned, scanned


def _where(kind: str, path: bytes, needles) -> str:
    """kind:path for a report line. A name that itself holds key material is withheld, never printed."""
    if scan_blob(path, needles):
        return "%s:<path withheld, the name holds key material>" % kind
    return "%s:%s" % (kind, _clean_path(path))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--root", default=None, help="repository root (default: git top level of the cwd)")
    args = ap.parse_args(argv)
    try:
        start = Path(args.root).resolve() if args.root else Path.cwd()
        root = Path(git(start, "rev-parse", "--show-toplevel").decode().strip()).resolve()
    except (RuntimeError, OSError):
        sys.stderr.write("check-secrets: not a git repository (or git is missing)\n")
        return 2
    if args.root and start != root:
        # git ls-files from a subdirectory lists only that subdirectory, so the scan would look clean while the rest
        # of the repository was never read.
        sys.stderr.write("check-secrets: --root is not the repository top level (the top level is the parent that holds "
                         ".git). Nothing was scanned. Omit --root or pass the top level.\n")
        return 2
    needles = loaded_values()
    problems: list[tuple[str, dict[str, int]]] = []
    unscanned: list[str] = []
    counts = {"staged": 0, "worktree": 0}
    for kind, scan in (("staged", index_blobs), ("worktree", worktree_files)):
        try:
            hits, skipped, n = scan(root, needles)
        except (RuntimeError, OSError) as e:
            unscanned.append("%s: everything (%s)" % (kind, type(e).__name__))
            continue
        counts[kind] = n
        problems += [(_where(kind, p, needles), h) for p, h in hits]
        unscanned += ["%s (%s)" % (_where(kind, p, needles), why) for p, why in skipped]
    if problems:
        print("check-secrets: FOUND key material in %d place(s). Values are not printed." % len(problems))
        for where, hits in problems:
            print("  %s: %s" % (where, ", ".join("%s x%d" % (k, v) for k, v in sorted(hits.items()))))
    if unscanned:
        print("check-secrets: UNSCANNED %d item(s). The result cannot be trusted until these are scanned or removed." % len(unscanned))
        for u in unscanned:
            print("  UNSCANNED %s" % u)
    if problems:
        return 1
    if unscanned:
        return 3
    if not needles:
        print("check-secrets: clean for key-shaped patterns only, no key values loaded (%d staged blobs and %d worktree "
              "files scanned). A leaked key value could not be detected." % (counts["staged"], counts["worktree"]))
        return 0
    print("check-secrets: clean (%d staged blobs and %d worktree files scanned, %d key value(s) loaded)"
          % (counts["staged"], counts["worktree"], len(needles)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
