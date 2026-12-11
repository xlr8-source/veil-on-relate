// Loader template. $rows = batch of Company rows from the snapshot plus `tri` (list of 128 floats, computed in Python
// from names.tri_vec(names.norm(name)); null when there is no name). `accounts` is a slug or null; `district` is an outward
// code or null (a row that omits the optional key reads as null).
UNWIND $rows AS r
CREATE (:Company:Named {
  id: r.id, number: r.number, name: r.name, status: r.status, category: r.category, incorporated: r.incorporated,
  sic: r.sic, origin: r.origin, address_shared: r.address_shared, statements: r.statements, exempt: r.exempt,
  officers_status: r.officers_status, accounts: r.accounts, district: r.district,
  tri: CASE WHEN r.tri IS NULL THEN null ELSE vector(r.tri, 128, FLOAT32) END
})
