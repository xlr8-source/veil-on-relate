// Store schema (design 4.2). The builder runs the statements in order, split on ";".
// A line "// @phase NAME" starts a phase. before_load runs on the empty store (an id index must exist before any
// relationship is loaded, or each MATCH by id scans every node). after_load runs once all nodes and relationships are in.

// @phase before_load
CREATE INDEX company_id FOR (n:Company) ON (n.id);
CREATE INDEX entity_id FOR (n:Entity) ON (n.id);
CREATE INDEX person_id FOR (n:Person) ON (n.id);
CREATE INDEX company_number FOR (n:Company) ON (n.number);

// @phase after_load
// One pair of indexes on the shared secondary label :Named (Company and Entity). Probed in test_relate_features.py.
CREATE FULLTEXT INDEX named_name FOR (n:Named) ON EACH [n.name];
CREATE VECTOR INDEX named_tri FOR (n:Named) ON (n.tri) OPTIONS {indexConfig: {`vector.dimensions`: 128, `vector.similarity_function`: 'cosine'}};
