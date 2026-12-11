// One row. No value here ever comes from the environment (no key can reach the store).
UNWIND $rows AS r
CREATE (:Meta {
  id: 'meta', snapshot_name: r.snapshot_name, snapshot_kind: r.snapshot_kind, preset: r.preset,
  manifest_sha256: r.manifest_sha256, format: r.format, built_at: r.built_at, relate_version: r.relate_version,
  officers_source: r.officers_source
})
