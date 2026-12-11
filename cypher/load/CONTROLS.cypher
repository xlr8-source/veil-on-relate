// Template chosen by the source id prefix: $$LABEL_A$$ is Company (c:), Entity (e:) or Person (p:). The target is a Company or an Entity.
UNWIND $rows AS r
MATCH (a:$$LABEL_A$$ {id: r.src}), (b:$$LABEL_B$$ {id: r.dst})
CREATE (a)-[:CONTROLS {id: r.id, strength: r.strength, bands: r.bands, held_via: r.held_via, notified_on: r.notified_on}]->(b)
