"""Build the reproducible public download from the verified fictional demo snapshot."""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from . import snapshot
from .fixtures.world import STORIES
from .privacy import verify_public
from .store import _build_directory, _read_with_sha

# What the ZIP drops. The browser pack drops the same keys except Person nationality and country_of_residence, which the tab ships
# (owner call #624, D-56); the ZIP stays redacted. tests/test_download.py compares this map to the shipped descriptor.
DROPS = {
    "Company": ("district",),
    "Entity": ("reg_number",),
    "Person": ("country_of_residence", "nationality", "reach"),
    "CONTROLS": ("notified_on",),
}
CSV_NAMES = {
    "Company": "companies", "Person": "persons", "Entity": "entities",
    "CONTROLS": "controls", "OFFICER_OF": "officer_of", "MAYBE_SAME": "maybe_same",
}
MAX_BYTES = 10 * 1024 * 1024
LICENSE = "Invented data. Free to use for any purpose (CC0 1.0). No real company or person is depicted.\n"


def sha256(blob: bytes) -> str:
    return hashlib.sha256(blob).hexdigest()


def public_rows(snap: snapshot.Snapshot) -> snapshot.Snapshot:
    def redact(groups: dict) -> dict:
        return {kind: [{k: v for k, v in row.items() if k not in DROPS.get(kind, ())}
                       for row in rows] for kind, rows in groups.items()}

    return snapshot.Snapshot(path=snap.path, manifest=snap.manifest, nodes=redact(snap.nodes), rels=redact(snap.rels))


def csv_bytes(rows: list[dict]) -> bytes:
    output = io.StringIO(newline="")
    fields = sorted({k for row in rows for k in row}, key=lambda k: (k != "id", k))
    writer = csv.DictWriter(output, fieldnames=fields, lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow({k: v if isinstance(v, str) else json.dumps(v, ensure_ascii=False) for k, v in row.items()})
    return output.getvalue().encode()


def jsonl(groups: dict) -> bytes:
    return "".join(snapshot.canonical({"type": kind, **row}) + "\n"
                   for kind, rows in sorted(groups.items()) for row in rows).encode()


def archive_store(store_dir: Path) -> dict[str, bytes]:
    """Name each parquet part by its id window, `<lo>-<hi>.parquet`, in place of Relate's random suffix.

    Relate 1.0.1 accepts this shape and `<lo>-<hi>-<32 lowercase hex>.parquet` and refuses a shorter, longer, split or
    numbered name (tests/test_download.py reopens the extracted store). A ZIP stores member names in the clear and a 32
    hex run reads as an API key to the secret scanners, so the window name is the only hash-free shape that opens."""
    entries = {path.relative_to(store_dir.parent).as_posix(): path.read_bytes()
               for path in store_dir.rglob("*") if path.is_file()}
    manifest_key = "store/manifest.json"
    manifest = json.loads(entries[manifest_key])
    for partition in ("node_parts", "rel_parts"):
        for part in manifest[partition]:
            old_name = part["path"]
            blob = entries.pop(f"store/{old_name}")
            new_name = f"{old_name.split('/', 1)[0]}/{part['id_lo']}-{part['id_hi']}.parquet"
            part["path"] = new_name
            assert f"store/{new_name}" not in entries, f"two parts share the id window {new_name}"
            entries[f"store/{new_name}"] = blob
    entries[manifest_key] = (json.dumps(manifest, indent=2) + "\n").encode()
    return entries


def build_download(snapshot_dir: Path, demo_dir: Path, golden: Path) -> dict:
    verified_sha = snapshot.manifest_sha256(snapshot_dir)
    if verify_public(snapshot_dir):
        raise ValueError("The snapshot must pass verify-public before export.")
    checked, manifest_sha = _read_with_sha(snapshot_dir)
    if manifest_sha != verified_sha:
        raise ValueError("The snapshot changed after verify-public.")
    public = public_rows(checked)
    repo = Path(__file__).resolve().parents[2]
    label = json.loads((repo / "contracts/ui_text.json").read_text())["data_label"]["long"]
    notices = (demo_dir / "download/README.txt").read_text(encoding="utf-8").split("\n\n")
    counts = public.manifest["counts"]
    readme = "\n\n".join([
        label,
        notices[1],
        "Open the redacted native store read-only from the extracted directory.\n    relate --database store --read-only",
        "Fictional stories\n" + "\n".join(
            "- " + ", ".join(story["companies"]) for story in STORIES.values()
        ) + "\n- Ostrevan Logistics and its overseas holding chain",
        "Snapshot counts\n" + "\n".join(f"{k}: {v:,}" for group in counts.values() for k, v in group.items()),
    ]) + "\n"

    meta_path = demo_dir / "meta.json"
    meta = json.loads(meta_path.read_text())
    if meta["snapshot"]["manifest_sha256"] != manifest_sha:
        raise ValueError("The demo page data has a different snapshot manifest.")

    with tempfile.TemporaryDirectory(prefix="relate-download-") as folder:
        store_dir = Path(folder) / "store"
        _build_directory(public, manifest_sha, store_dir, built_at=public.manifest["created_at"])
        entries = archive_store(store_dir)
        entries.update({
            "README.txt": readme.encode(),
            "LICENSE-DATA.txt": LICENSE.encode(),
            "jsonl/nodes.jsonl": jsonl(public.nodes),
            "jsonl/edges.jsonl": jsonl(public.rels),
            **{f"csv/{CSV_NAMES[kind]}.csv": csv_bytes(rows)
               for kind, rows in {**public.nodes, **public.rels}.items()},
        })
        entries["SHA256SUMS"] = "".join(f"{sha256(blob)}  {name}\n" for name, blob in sorted(entries.items())).encode()
        output = io.BytesIO()
        with ZipFile(output, "w") as zip_file:
            for name, blob in sorted(entries.items()):
                info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                zip_file.writestr(info, blob, compress_type=ZIP_DEFLATED, compresslevel=9)
    blob = output.getvalue()
    if len(blob) > MAX_BYTES:
        raise ValueError("The public download exceeds 10 MiB.")
    digest = sha256(blob)
    file = f"download/relate-demo-world-{digest[:8]}.zip"
    record = {"file": file, "bytes": len(blob), "sha256": digest}
    (demo_dir / file).write_bytes(blob)
    for older in (demo_dir / "download").glob("relate-demo-world-*.zip"):
        if older != demo_dir / file:
            older.unlink()  # a new digest replaces the old ZIP, so the site never ships two
    meta["download"] = record
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    golden.write_text(json.dumps(record, indent=2) + "\n")
    return record


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, default=Path("snapshots/demo"))
    parser.add_argument("--demo", type=Path, default=Path("web/public/data/demo"))
    parser.add_argument("--golden", type=Path, default=Path("contracts/golden/demo_download.json"))
    args = parser.parse_args()
    print(json.dumps(build_download(args.snapshot, args.demo, args.golden), sort_keys=True))


if __name__ == "__main__":
    main()
