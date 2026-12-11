// Loader template. $rows = batch of Person rows from the snapshot. A row that omits an optional key reads as null, and a null
// property is not stored, so a node carries the PERSON_ALLOW_LIST keys its row holds, except `reach`. The opaque cross-company key
// (k:...) is never loaded: the store is what the downloadable store zip and the tab pack are made from, and no k: id may be in
// either. The build-time analytics read each person's reach from the snapshot rows instead (analytics.attach_reach).
UNWIND $rows AS r
CREATE (:Person {
  id: r.id, display: r.display, kind: r.kind, nationality: r.nationality, country_of_residence: r.country_of_residence,
  not_ranked: r.not_ranked
})
