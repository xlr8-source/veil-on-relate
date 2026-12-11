// Template chosen by the source id prefix (c:, e:, p:), same as CONTROLS. Never traversed by an ownership query.
UNWIND $rows AS r
MATCH (a:$$LABEL_A$$ {id: r.src}), (b:Company {id: r.dst})
CREATE (a)-[:OFFICER_OF {id: r.id, role: r.role, role_class: r.role_class, nominee: r.nominee, appointed_on: r.appointed_on}]->(b)
