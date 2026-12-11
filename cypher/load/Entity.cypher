// Loader template. `tri` is null for an Entity without a name (no vector, not in the vector index).
UNWIND $rows AS r
CREATE (:Entity:Named {
  id: r.id, kind: r.kind, name: r.name, country: r.country, country_class: r.country_class, reg_number: r.reg_number,
  source: r.source,
  tri: CASE WHEN r.tri IS NULL THEN null ELSE vector(r.tri, 128, FLOAT32) END
})
