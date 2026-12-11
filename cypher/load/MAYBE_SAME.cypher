// Entity -> Company only. Never traversed by any ownership tool.
UNWIND $rows AS r
MATCH (a:Entity {id: r.src}), (b:Company {id: r.dst})
CREATE (a)-[:MAYBE_SAME {id: r.id, score: r.score, basis: r.basis}]->(b)
